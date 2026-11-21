"use client";

import { useMemo, useRef, useState } from "react";
import { Popover as P } from "radix-ui";
import { Search, Smile } from "lucide-react";
import { EMOJI_GROUPS } from "@/lib/emoji";
import { cn } from "@/lib/utils";

const COLS = 8;

/**
 * Compact emoji picker for the chat composer. Radix Popover handles outside clicks, Escape and
 * focus trapping; arrow keys move through the grid. `onPick` gets the emoji, and the picker
 * closes and hands focus back via `onClosed` so the caller can restore the caret.
 */
export function EmojiPicker({ onPick, onClosed, disabled }: { onPick: (emoji: string) => void; onClosed?: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const grid = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EMOJI_GROUPS;
    return EMOJI_GROUPS.map((g) => ({ ...g, emojis: g.emojis.filter(([, name]) => name.includes(q)) })).filter((g) => g.emojis.length);
  }, [query]);

  const buttons = () => [...(grid.current?.querySelectorAll<HTMLButtonElement>("button[data-emoji]") ?? [])];

  function onGridKey(e: React.KeyboardEvent) {
    const all = buttons();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    let next: number | null = null;
    if (delta !== undefined) next = i + delta;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = all.length - 1;
    if (next === null) return;
    e.preventDefault();
    if (next < 0) return document.getElementById("emoji-search")?.focus();
    all[Math.min(next, all.length - 1)]?.focus();
  }

  return (
    <P.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <P.Trigger
        type="button"
        disabled={disabled}
        aria-label="Insert emoji"
        className="grid size-10 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-surface-2 data-[state=open]:text-ink"
      >
        <Smile className="size-5" />
      </P.Trigger>
      <P.Portal>
        <P.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onClosed?.();
          }}
          className="z-50 w-[min(19rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-surface p-2 shadow-soft-lg data-[state=open]:animate-pop"
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
            <input
              id="emoji-search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  buttons()[0]?.focus();
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  buttons()[0]?.click();
                }
              }}
              placeholder="Search emoji"
              aria-label="Search emoji"
              className="h-8 w-full rounded-lg border border-line bg-surface-2 pr-2 pl-8 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div ref={grid} onKeyDown={onGridKey} className="scrollbar-soft max-h-56 overflow-y-auto pr-0.5" role="group" aria-label="Emoji">
            {groups.length === 0 && <p className="py-6 text-center text-xs text-muted">No emoji found</p>}
            {groups.map((g) => (
              <div key={g.id} className="mb-1.5">
                <p className="px-1 pb-1 text-[11px] font-semibold text-muted">{g.label}</p>
                <div className="grid grid-cols-8 gap-0.5">
                  {g.emojis.map(([emoji, name]) => (
                    <button
                      key={emoji}
                      type="button"
                      data-emoji
                      title={name}
                      aria-label={name}
                      onClick={() => {
                        onPick(emoji);
                        setOpen(false);
                        setQuery("");
                      }}
                      className={cn("grid aspect-square place-items-center rounded-lg text-lg leading-none hover:bg-surface-2 focus:bg-accent-soft focus:outline-none")}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
