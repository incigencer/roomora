import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

/**
 * Upgrading an existing database: build it with the migrations production already has
 * (0000–0001), fill it with data, then apply the full set and check nothing was lost.
 */
const tmp = mkdtempSync(path.join(os.tmpdir(), "roomora-mig-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function migrationsUpTo(count: number) {
  const dir = path.join(tmp, `m${count}`);
  cpSync(path.join(process.cwd(), "drizzle"), dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.slice(0, count);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe("migration 0002 on a database with existing data", () => {
  it("is additive: existing users, rooms, messages and timers survive unchanged", async () => {
    const client = new PGlite();
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder: migrationsUpTo(2) });

    await client.exec(`
      insert into "user" (id, name, email, email_verified) values ('u1', 'Ada', 'ada@example.com', true);
      insert into profiles (user_id, username, display_name) values ('u1', 'ada', 'Ada');
      insert into user_preferences (user_id) values ('u1');
      insert into rooms (id, name, visibility, owner_id) values ('00000000-0000-4000-8000-000000000001', 'Old Room', 'private', 'u1');
      insert into room_members (room_id, user_id, role) values ('00000000-0000-4000-8000-000000000001', 'u1', 'owner');
      insert into group_timers (room_id, config, state) values ('00000000-0000-4000-8000-000000000001', '{"mode":"pomodoro"}', '{"status":"paused","version":7}');
      insert into personal_timers (user_id, config, state) values ('u1', '{"mode":"countdown"}', '{"status":"running","version":3}');
      insert into chat_messages (id, room_id, user_id, body) values ('m1', '00000000-0000-4000-8000-000000000001', 'u1', 'hello from before');
      insert into tasks (id, user_id, title, position) values ('t1', 'u1', 'Old task', 1);
    `);

    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });

    const one = async (q: string) => (await client.query<Record<string, unknown>>(q)).rows;
    expect(await one(`select name, email from "user"`)).toEqual([{ name: "Ada", email: "ada@example.com" }]);
    expect(await one(`select username from profiles`)).toEqual([{ username: "ada" }]);
    expect(await one(`select name, visibility from rooms`)).toEqual([{ name: "Old Room", visibility: "private" }]);
    expect(await one(`select role from room_members`)).toEqual([{ role: "owner" }]);
    expect(await one(`select state from group_timers`)).toEqual([{ state: { status: "paused", version: 7 } }]);
    expect(await one(`select state from personal_timers`)).toEqual([{ state: { status: "running", version: 3 } }]);
    expect(await one(`select body, reply_to_id from chat_messages`)).toEqual([{ body: "hello from before", reply_to_id: null }]);
    expect(await one(`select title from tasks`)).toEqual([{ title: "Old task" }]);
    for (const t of ["friendships", "room_invitations", "notifications"]) expect(await one(`select count(*)::int as n from ${t}`)).toEqual([{ n: 0 }]);
    // New tables are locked down for Supabase's Data API like the old ones.
    expect(await one(`select relname from pg_class where relname in ('friendships','room_invitations','notifications') and relrowsecurity order by relname`)).toEqual([
      { relname: "friendships" },
      { relname: "notifications" },
      { relname: "room_invitations" },
    ]);

    // Running the migrator again (every boot does) is a no-op.
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    await client.close();
  }, 60_000);
});
