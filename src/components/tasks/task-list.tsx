"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, GripVertical, ListTodo, MoreHorizontal, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import {
  clearCompletedTasksAction,
  createTaskAction,
  deleteTaskAction,
  reorderTasksAction,
  updateTaskAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import type { TaskDTO } from "@/server/tasks";
import { cn } from "@/lib/utils";

/** Task state lives in the room so several views (side panel, Focus Mode) share it. */
export function useTaskStore(initial: TaskDTO[]) {
  return useState(initial);
}

export function TaskList({
  store,
  className,
  headerExtra,
}: {
  store: ReturnType<typeof useTaskStore>;
  className?: string;
  headerExtra?: React.ReactNode;
}) {
  const [tasks, setTasks] = store;
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [showSubject, setShowSubject] = useState(false);
  const [showDone, setShowDone] = useState(true);
  const [dragId, setDragId] = useState<string | null>(null);
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const active = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const pct = tasks.length ? Math.round((done.length / tasks.length) * 100) : 0;

  const fail = (msg?: string) => toast(msg ?? "Couldn't save your task.", "error");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    const tempId = `temp-${Date.now()}`;
    const optimistic: TaskDTO = { id: tempId, title: t, subject: subject.trim() || null, done: false, position: Infinity, completedAt: null };
    setTasks((xs) => [...xs, optimistic]);
    setTitle("");
    const res = await createTaskAction({ title: t, subject: subject.trim() || null });
    if (res.ok) setTasks((xs) => xs.map((x) => (x.id === tempId ? res.data : x)));
    else {
      setTasks((xs) => xs.filter((x) => x.id !== tempId));
      setTitle(t);
      fail(res.error);
    }
  }

  async function patch(id: string, p: { title?: string; done?: boolean; subject?: string | null }) {
    const before = tasks;
    setTasks((xs) => xs.map((x) => (x.id === id ? { ...x, ...p, completedAt: p.done ? Date.now() : p.done === false ? null : x.completedAt } : x)));
    const res = await updateTaskAction(id, p);
    if (!res.ok) {
      setTasks(before);
      fail(res.error);
    }
  }

  async function remove(id: string) {
    const before = tasks;
    setTasks((xs) => xs.filter((x) => x.id !== id));
    const res = await deleteTaskAction(id);
    if (!res.ok) {
      setTasks(before);
      fail(res.error);
    }
  }

  async function reorder(nextActive: TaskDTO[]) {
    const before = tasks;
    const next = [...nextActive, ...done];
    setTasks(next);
    const res = await reorderTasksAction(next.map((t) => t.id).filter((id) => !id.startsWith("temp-")));
    if (!res.ok) {
      setTasks(before);
      fail(res.error);
    }
  }

  function move(id: string, delta: number) {
    const i = active.findIndex((t) => t.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= active.length) return;
    const next = [...active];
    [next[i], next[j]] = [next[j], next[i]];
    void reorder(next);
  }

  function dropOn(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const next = active.filter((t) => t.id !== dragId);
    const idx = next.findIndex((t) => t.id === targetId);
    const dragged = active.find((t) => t.id === dragId);
    if (!dragged || idx < 0) return;
    next.splice(idx, 0, dragged);
    void reorder(next);
  }

  return (
    <section aria-labelledby="tasks-title" className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex items-center justify-between gap-2 px-5 pt-4">
        <h2 id="tasks-title" className="flex items-center gap-2 text-[15px] font-bold whitespace-nowrap text-ink">
          <ListTodo className="size-4 text-accent" /> My Tasks
        </h2>
        {tasks.length > 0 && (
          <span className="text-xs font-semibold whitespace-nowrap text-muted tabular">
            {done.length}/{tasks.length} done
          </span>
        )}
      </div>
      {headerExtra && <div className="-ml-2 px-5 pt-1">{headerExtra}</div>}

      {tasks.length > 0 && (
        <div className="mx-5 mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Task progress">
          <div className="h-full rounded-full bg-sage-strong transition-[width] duration-500" style={{ width: `${pct}%` }} />
        </div>
      )}

      <form onSubmit={add} className="px-5 pt-3">
        <div className="flex gap-2">
          <Input
            ref={inputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a task…"
            aria-label="New task"
            maxLength={200}
          />
          <Button type="submit" size="icon" variant="soft" aria-label="Add task" disabled={!title.trim()}>
            <Plus />
          </Button>
        </div>
        {showSubject ? (
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (optional), e.g. Chemistry"
            aria-label="Task subject"
            className="mt-2 h-9"
            maxLength={40}
          />
        ) : (
          <button type="button" onClick={() => setShowSubject(true)} className="mt-1.5 flex items-center gap-1 text-xs font-medium text-muted hover:text-ink">
            <Tag className="size-3" /> Add a subject
          </button>
        )}
      </form>

      <div className="scrollbar-soft mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {tasks.length === 0 ? (
          <EmptyState icon={ListTodo} title="Nothing on your list yet">
            Add what you want to get done this session. Tasks stay with you in every room.
          </EmptyState>
        ) : (
          <>
            <ul className="space-y-0.5" aria-label="Active tasks">
              {active.map((t, i) => (
                <TaskItem
                  key={t.id}
                  task={t}
                  onToggle={() => patch(t.id, { done: true })}
                  onRename={(title) => patch(t.id, { title })}
                  onDelete={() => remove(t.id)}
                  onMoveUp={i > 0 ? () => move(t.id, -1) : undefined}
                  onMoveDown={i < active.length - 1 ? () => move(t.id, 1) : undefined}
                  dragging={dragId === t.id}
                  onDragStart={() => setDragId(t.id)}
                  onDragEnd={() => setDragId(null)}
                  onDrop={() => dropOn(t.id)}
                />
              ))}
            </ul>
            {active.length === 0 && <p className="px-2 py-3 text-center text-[13px] text-muted">All done — nice work. ✿</p>}

            {done.length > 0 && (
              <div className="mt-3">
                <div className="flex items-center justify-between px-2">
                  <button
                    type="button"
                    onClick={() => setShowDone((v) => !v)}
                    aria-expanded={showDone}
                    className="flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink"
                  >
                    <ChevronDown className={cn("size-3.5 transition-transform", !showDone && "-rotate-90")} />
                    Completed ({done.length})
                  </button>
                  {showDone && (
                    <button
                      type="button"
                      className="text-xs font-medium text-muted hover:text-danger"
                      onClick={async () => {
                        const before = tasks;
                        setTasks((xs) => xs.filter((x) => !x.done));
                        const res = await clearCompletedTasksAction();
                        if (!res.ok) {
                          setTasks(before);
                          fail(res.error);
                        }
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {showDone && (
                  <ul className="mt-1 space-y-0.5" aria-label="Completed tasks">
                    {done.map((t) => (
                      <TaskItem
                        key={t.id}
                        task={t}
                        onToggle={() => patch(t.id, { done: false })}
                        onRename={(title) => patch(t.id, { title })}
                        onDelete={() => remove(t.id)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function TaskItem({
  task,
  onToggle,
  onRename,
  onDelete,
  onMoveUp,
  onMoveDown,
  dragging,
  onDragStart,
  onDragEnd,
  onDrop,
}: {
  task: TaskDTO;
  onToggle: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  dragging?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDrop?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const pending = task.id.startsWith("temp-");
  const draggable = Boolean(onDragStart) && !editing && !pending;

  const commit = () => {
    setEditing(false);
    const t = draft.trim();
    if (t && t !== task.title) onRename(t);
    else setDraft(task.title);
  };

  return (
    <li
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart?.();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => onDrop && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      className={cn(
        "group flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2",
        dragging && "opacity-40",
        pending && "opacity-60",
      )}
    >
      {draggable && <GripVertical aria-hidden className="size-3.5 shrink-0 cursor-grab text-line-strong opacity-0 group-hover:opacity-100" />}
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        disabled={pending}
        onClick={onToggle}
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-md border-[1.5px] transition-colors",
          task.done ? "border-sage-strong bg-sage-strong text-white" : "border-line-strong hover:border-sage-strong",
        )}
      >
        {task.done && <Check className="size-3.5" strokeWidth={3} />}
      </button>

      {editing ? (
        <Input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              setDraft(task.title);
              setEditing(false);
            }
          }}
          aria-label="Task title"
          className="h-8"
          maxLength={200}
        />
      ) : (
        <div className="min-w-0 flex-1" onDoubleClick={() => !pending && setEditing(true)}>
          <p className={cn("truncate text-sm text-ink", task.done && "text-muted line-through decoration-line-strong")}>{task.title}</p>
          {task.subject && <p className="truncate text-[11px] font-medium text-muted">{task.subject}</p>}
        </div>
      )}

      {!editing && !pending && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Options for "${task.title}"`} className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setEditing(true)}>
              <Pencil /> Rename
            </MenuItem>
            {onMoveUp && (
              <MenuItem onSelect={onMoveUp}>
                <ArrowUp /> Move up
              </MenuItem>
            )}
            {onMoveDown && (
              <MenuItem onSelect={onMoveDown}>
                <ArrowDown /> Move down
              </MenuItem>
            )}
            <MenuItem danger onSelect={onDelete}>
              <Trash2 /> Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </li>
  );
}
