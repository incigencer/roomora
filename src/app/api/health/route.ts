import { getDb } from "@/server/db";
import { sql } from "drizzle-orm";
import { getHub } from "@/server/realtime";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, realtime: Boolean(getHub()) });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
