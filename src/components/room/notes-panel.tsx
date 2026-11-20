"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, NotebookPen, Plus, Trash2 } from "lucide-react";
import { createNoteAction, deleteNoteAction, saveNoteAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import type { NoteDTO } from "@/server/tasks";
import { relativeTime } from "@/lib/utils";

/** Private notes with autosave. Never shared with anyone. */
export function NotesPanel({ initialNotes }: { initialNotes: NoteDTO[] }) {
  const [notes, setNotes] = useState(initialNotes);
  const [openId, setOpenId] = useState<string | null>(null);
  const toast = useToast();
  const open = notes.find((n) => n.id === openId) ?? null;

  async function add() {
    const res = await createNoteAction();
    if (!res.ok) return toast(res.error, "error");
    setNotes((n) => [res.data, ...n]);
    setOpenId(res.data.id);
  }

  if (open) {
    return (
      <NoteEditor
        note={open}
        onBack={() => setOpenId(null)}
        onChange={(n) => setNotes((xs) => xs.map((x) => (x.id === n.id ? n : x)))}
        onDelete={async () => {
          const res = await deleteNoteAction(open.id);
          if (!res.ok) return toast(res.error, "error");
          setNotes((xs) => xs.filter((x) => x.id !== open.id));
          setOpenId(null);
        }}
      />
    );
  }

  return (
    <section aria-labelledby="notes-title">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="notes-title" className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <NotebookPen className="size-4 text-accent" /> Notes
        </h2>
        <Button variant="soft" size="sm" onClick={add}>
          <Plus /> New
        </Button>
      </div>
      {notes.length === 0 ? (
        <EmptyState icon={NotebookPen} title="A quiet place for thoughts" className="py-6">
          Jot down formulas, ideas or questions for later. Notes are private to you.
        </EmptyState>
      ) : (
        <ul className="space-y-1">
          {notes.map((n) => (
            <li key={n.id}>
              <button onClick={() => setOpenId(n.id)} className="w-full rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-2">
                <p className="truncate text-sm font-semibold text-ink">{n.title || n.body.split("\n")[0] || "Untitled note"}</p>
                <p className="truncate text-xs text-muted">
                  {relativeTime(n.updatedAt)} · {n.body.slice(0, 60) || "Empty"}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NoteEditor({ note, onBack, onChange, onDelete }: { note: NoteDTO; onBack: () => void; onChange: (n: NoteDTO) => void; onDelete: () => void }) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ title, body });
  useEffect(() => {
    latest.current = { title, body };
  });

  const save = async () => {
    setStatus("saving");
    const res = await saveNoteAction(note.id, latest.current);
    if (res.ok) {
      onChange(res.data);
      setStatus("saved");
    } else setStatus("error");
  };

  const schedule = () => {
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 700);
  };

  // Flush pending edits when leaving the editor.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void saveNoteAction(note.id, latest.current);
      }
    },
    [note.id],
  );

  return (
    <section aria-label="Edit note" className="flex h-full flex-col">
      <div className="mb-2 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2">
          <ChevronLeft /> Notes
        </Button>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted" aria-live="polite">
            {status === "saving" ? "Saving…" : status === "error" ? "Couldn't save" : "Saved"}
          </span>
          <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label="Delete note">
            <Trash2 />
          </Button>
        </div>
      </div>
      <input
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
          schedule();
        }}
        placeholder="Title"
        aria-label="Note title"
        maxLength={120}
        className="mb-2 w-full bg-transparent px-1 text-base font-bold text-ink placeholder:text-muted focus:outline-none"
      />
      <textarea
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          schedule();
        }}
        placeholder="Start writing…"
        aria-label="Note body"
        className="scrollbar-soft min-h-56 w-full flex-1 resize-none rounded-xl bg-surface-2 p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:outline-none"
      />
    </section>
  );
}
