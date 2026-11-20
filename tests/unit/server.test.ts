import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/server/db";
import { user } from "@/server/db/schema";
import { getStudyStats, recordCompletedSessions, syncSegment, closeSegment } from "@/server/focus";
import { AccessError, createInvite, createRoom, joinRoom, revokeInvite } from "@/server/rooms";
import { applyCommand, initialState, TIMER_PRESETS, type TimerConfig } from "@/lib/timer/engine";

/** Integration tests against a real (in-memory) Postgres via PGlite, with the real migrations. */
let db: Database;
const MIN = 60_000;

async function makeUser(id: string) {
  await db.insert(user).values({ id, name: id, email: `${id}@example.com`, emailVerified: true });
  return id;
}

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  delete process.env.DATABASE_URL;
  const mod = await import("@/server/db");
  await mod.runMigrations();
  db = await mod.getDb();
}, 60_000);

describe("focus accounting with stored segments", () => {
  it("counts overlapping personal and group focus once", async () => {
    const u = await makeUser("acct-user");
    const cfg: TimerConfig = { ...TIMER_PRESETS.deep.config };
    const personalCfg: TimerConfig = { ...TIMER_PRESETS.classic.config };
    const t0 = Date.now() - 60 * MIN;

    // Group focus from t0 for 50 min (user present throughout); personal focus from t0+10 for 25 min.
    const group = applyCommand(initialState("g-run"), cfg, { type: "start" }, t0).state;
    await syncSegment(db, { userId: u, source: "group", roomId: null }, group, cfg, t0);
    const personal = applyCommand(initialState("p-run"), personalCfg, { type: "start" }, t0 + 10 * MIN).state;
    await syncSegment(db, { userId: u, source: "personal", roomId: null }, personal, personalCfg, t0 + 10 * MIN);
    await closeSegment(db, { userId: u, source: "group", roomId: null }, t0 + 50 * MIN);
    await closeSegment(db, { userId: u, source: "personal", roomId: null }, t0 + 35 * MIN);

    const stats = await getStudyStats(db, u, "UTC");
    expect(stats.totalMs).toBe(50 * MIN);
  });

  it("records a completed session only once even if processed repeatedly", async () => {
    const u = await makeUser("dedupe-user");
    const ev = { type: "phase_completed" as const, phase: "focus" as const, runId: "run-1", phaseIndex: 0, durationMs: 25 * MIN, endedAt: Date.now() };
    await recordCompletedSessions(db, [u], "personal", null, [ev]);
    await recordCompletedSessions(db, [u], "personal", null, [ev]);
    expect((await getStudyStats(db, u, "UTC")).completedSessions).toBe(1);
  });

  it("never counts a closed segment past its planned end", async () => {
    const u = await makeUser("cap-user");
    const cfg: TimerConfig = { ...TIMER_PRESETS.classic.config, autoStartBreaks: false };
    const t0 = Date.now() - 120 * MIN;
    const s = applyCommand(initialState("cap-run"), cfg, { type: "start" }, t0).state;
    await syncSegment(db, { userId: u, source: "personal", roomId: null }, s, cfg, t0);
    // Closed long after the 25-minute phase should have ended (e.g. server was down).
    await closeSegment(db, { userId: u, source: "personal", roomId: null }, t0 + 100 * MIN);
    expect((await getStudyStats(db, u, "UTC")).totalMs).toBe(25 * MIN);
  });
});

describe("room access control", () => {
  it("lets anyone join public rooms but requires an invite for private ones", async () => {
    const owner = await makeUser("owner-1");
    const stranger = await makeUser("stranger-1");
    const pub = await createRoom(db, owner, { name: "Open Library", visibility: "public" });
    await expect(joinRoom(db, pub.id, stranger)).resolves.toBeTruthy();

    const priv = await createRoom(db, owner, { name: "Secret Study", visibility: "private" });
    await expect(joinRoom(db, priv.id, stranger)).rejects.toBeInstanceOf(AccessError);
    await expect(joinRoom(db, priv.id, stranger, { inviteToken: "x".repeat(32) })).rejects.toBeInstanceOf(AccessError);

    const { token } = await createInvite(db, priv.id, owner);
    const joined = await joinRoom(db, priv.id, stranger, { inviteToken: token });
    expect(joined.membership.role).toBe("member");
  });

  it("enforces invite use limits and revocation", async () => {
    const owner = await makeUser("owner-2");
    const [a, b, c] = await Promise.all(["inv-a", "inv-b", "inv-c"].map(makeUser));
    const room = await createRoom(db, owner, { name: "Limited", visibility: "unlisted" });

    const limited = await createInvite(db, room.id, owner, { maxUses: 1 });
    await joinRoom(db, room.id, a, { inviteToken: limited.token });
    await expect(joinRoom(db, room.id, b, { inviteToken: limited.token })).rejects.toBeInstanceOf(AccessError);

    const revoked = await createInvite(db, room.id, owner);
    await revokeInvite(db, revoked.invite.id, owner);
    await expect(joinRoom(db, room.id, c, { inviteToken: revoked.token })).rejects.toBeInstanceOf(AccessError);
  });

  it("doesn't let members create invites for private rooms", async () => {
    const owner = await makeUser("owner-3");
    const member = await makeUser("member-3");
    const room = await createRoom(db, owner, { name: "Members only", visibility: "private" });
    const { token } = await createInvite(db, room.id, owner);
    await joinRoom(db, room.id, member, { inviteToken: token });
    await expect(createInvite(db, room.id, member)).rejects.toBeInstanceOf(AccessError);
  });
});
