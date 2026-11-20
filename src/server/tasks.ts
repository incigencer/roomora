import { and, asc, eq, isNotNull, max, sql } from "drizzle-orm";
import type { Database } from "./db";
import { notes, tasks } from "./db/schema";

export type Task = typeof tasks.$inferSelect;
export type TaskDTO = { id: string; title: string; subject: string | null; done: boolean; position: number; completedAt: number | null };

export const toTaskDTO = (t: Task): TaskDTO => ({
  id: t.id,
  title: t.title,
  subject: t.subject,
  done: t.completedAt !== null,
  position: t.position,
  completedAt: t.completedAt?.getTime() ?? null,
});

const cleanTitle = (title: string) => {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!t) throw new Error("Task title can't be empty.");
  return t;
};
const cleanSubject = (s: string | null | undefined) => s?.trim().slice(0, 40) || null;

export async function listTasks(db: Database, userId: string): Promise<TaskDTO[]> {
  const rows = await db.select().from(tasks).where(eq(tasks.userId, userId)).orderBy(asc(tasks.position), asc(tasks.createdAt));
  return rows.map(toTaskDTO);
}

export async function createTask(db: Database, userId: string, input: { title: string; subject?: string | null }) {
  const count = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(eq(tasks.userId, userId));
  if ((count[0]?.n ?? 0) >= 500) throw new Error("You've reached the task limit. Clear some completed tasks first.");
  const [{ top }] = await db.select({ top: max(tasks.position) }).from(tasks).where(eq(tasks.userId, userId));
  const [row] = await db
    .insert(tasks)
    .values({ userId, title: cleanTitle(input.title), subject: cleanSubject(input.subject), position: (top ?? 0) + 1 })
    .returning();
  return toTaskDTO(row);
}

/** All mutations are scoped by userId, so a task id from another user simply matches nothing. */
export async function updateTask(
  db: Database,
  userId: string,
  taskId: string,
  patch: { title?: string; subject?: string | null; done?: boolean },
) {
  const set: Partial<typeof tasks.$inferInsert> = {};
  if (patch.title !== undefined) set.title = cleanTitle(patch.title);
  if (patch.subject !== undefined) set.subject = cleanSubject(patch.subject);
  if (patch.done !== undefined) set.completedAt = patch.done ? new Date() : null;
  const [row] = await db.update(tasks).set(set).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId))).returning();
  if (!row) throw new Error("Task not found.");
  return toTaskDTO(row);
}

export async function deleteTask(db: Database, userId: string, taskId: string) {
  await db.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
}

export async function clearCompletedTasks(db: Database, userId: string) {
  await db.delete(tasks).where(and(eq(tasks.userId, userId), isNotNull(tasks.completedAt)));
}

/** Persists a new order. Ids not owned by the user are ignored. */
export async function reorderTasks(db: Database, userId: string, orderedIds: string[]) {
  await db.transaction(async (tx) => {
    for (const [i, id] of orderedIds.slice(0, 500).entries()) {
      await tx.update(tasks).set({ position: i + 1 }).where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
    }
  });
}

/* ─────────────── Notes ─────────────── */

export type NoteDTO = { id: string; title: string; body: string; updatedAt: number };
const toNoteDTO = (n: typeof notes.$inferSelect): NoteDTO => ({ id: n.id, title: n.title, body: n.body, updatedAt: n.updatedAt.getTime() });

export async function listNotes(db: Database, userId: string): Promise<NoteDTO[]> {
  const rows = await db.select().from(notes).where(eq(notes.userId, userId)).orderBy(sql`${notes.updatedAt} desc`);
  return rows.map(toNoteDTO);
}

export async function createNote(db: Database, userId: string) {
  const [row] = await db.insert(notes).values({ userId, title: "", body: "" }).returning();
  return toNoteDTO(row);
}

export async function saveNote(db: Database, userId: string, noteId: string, patch: { title?: string; body?: string }) {
  const set: Partial<typeof notes.$inferInsert> = {};
  if (patch.title !== undefined) set.title = patch.title.slice(0, 120);
  if (patch.body !== undefined) set.body = patch.body.slice(0, 50_000);
  const [row] = await db.update(notes).set(set).where(and(eq(notes.id, noteId), eq(notes.userId, userId))).returning();
  if (!row) throw new Error("Note not found.");
  return toNoteDTO(row);
}

export async function deleteNote(db: Database, userId: string, noteId: string) {
  await db.delete(notes).where(and(eq(notes.id, noteId), eq(notes.userId, userId)));
}
