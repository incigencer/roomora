import { pingDb } from "@/server/db";
import { getHub } from "@/server/realtime";

export const dynamic = "force-dynamic";

/** Used by Render's health check: healthy only when the database and realtime hub are up. */
export async function GET() {
  try {
    await pingDb();
    const realtime = Boolean(getHub());
    return Response.json({ ok: realtime, realtime }, { status: realtime ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
