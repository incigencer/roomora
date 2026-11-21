"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Ban, CornerUpLeft, Flag, MessageCircle, MoreHorizontal, SendHorizontal, Trash2, X } from "lucide-react";
import { blockUserAction, reportMessageAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FieldHint, Label, Select, Textarea } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { useNow } from "@/lib/realtime/client";
import { CHAT_MAX_LENGTH, type ChatMessageDTO, type ChatReplyRef } from "@/lib/realtime/types";
import { cn } from "@/lib/utils";
import { EmojiPicker } from "./emoji-picker";

const time = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Within this many pixels of the end, the reader counts as "at the bottom". */
const NEAR_BOTTOM_PX = 80;

export function ChatPanel({
  roomId,
  viewerId,
  messages,
  blocked,
  canModerate,
  mutedUntil,
  onSend,
  onDelete,
  disabled,
  className,
}: {
  roomId: string;
  viewerId: string;
  messages: ChatMessageDTO[];
  blocked: Set<string>;
  canModerate: boolean;
  mutedUntil: number | null;
  onSend: (body: string, replyToId?: string | null) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [reporting, setReporting] = useState<ChatMessageDTO | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessageDTO | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const atBottomRef = useRef(true);
  const lastId = useRef<string | null>(null);
  const toast = useToast();
  const now = useNow(15_000);
  const muted = mutedUntil !== null && mutedUntil > now;
  const canWrite = !muted && !disabled;
  // A reply target that has since been deleted simply drops out of the composer.
  const replyTarget = replyingTo && messages.some((m) => m.id === replyingTo.id) ? replyingTo : null;

  // New messages scroll into view only if the reader is near the bottom (or sent it themselves);
  // someone reading older messages is never pulled down — they get a "new" pill instead.
  useLayoutEffect(() => {
    const el = scroller.current;
    const last = messages[messages.length - 1];
    if (!el || !last || last.id === lastId.current) return;
    const first = lastId.current === null;
    const prev = first ? -1 : messages.findIndex((m) => m.id === lastId.current);
    lastId.current = last.id;
    if (first || atBottomRef.current || last.author.id === viewerId) el.scrollTop = el.scrollHeight;
    else setUnseen((n) => n + (prev >= 0 ? messages.length - 1 - prev : 1));
  }, [messages, viewerId]);

  // Keep the newest message in view when the list area shrinks (reply bar opens, mobile keyboard…).
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (atBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await onSend(body, replyTarget?.id ?? null);
      setDraft("");
      setReplyingTo(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Message not sent.", "error");
    } finally {
      setSending(false);
    }
  }

  function startReply(m: ChatMessageDTO) {
    setReplyingTo(m);
    // After the menu closes and returns focus, move it to the composer.
    requestAnimationFrame(() => input.current?.focus());
  }

  /** Inserts at the caret (replacing any selection) and keeps the rest of the draft. */
  function insertEmoji(emoji: string) {
    const el = input.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    if (draft.length - (end - start) + emoji.length > CHAT_MAX_LENGTH) return;
    setDraft(draft.slice(0, start) + emoji + draft.slice(end));
    caret.current = start + emoji.length;
  }

  function restoreCaret() {
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      const at = caret.current ?? el.value.length;
      el.setSelectionRange(at, at);
      caret.current = null;
    });
  }

  function jumpTo(id: string) {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
    if (!el) return toast("That message is too old to show here.", "info");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(id);
    setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1600);
  }

  const visible = messages.filter((m) => !blocked.has(m.author.id));
  const hiddenCount = messages.length - visible.length;

  return (
    <section aria-label="Group chat" className={cn("flex min-h-0 flex-col", className)}>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
          atBottomRef.current = bottom;
          setAtBottom(bottom);
          if (bottom) setUnseen(0);
        }}
        className="scrollbar-soft relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {visible.length === 0 ? (
          <EmptyState icon={MessageCircle} title="Say hi 👋" className="py-8">
            Chat is best during breaks. Messages are visible to everyone in this room.
          </EmptyState>
        ) : (
          <ol className="space-y-0.5">
            {visible.map((m, i) => {
              const prev = visible[i - 1];
              const grouped = prev && prev.author.id === m.author.id && m.createdAt - prev.createdAt < 5 * 60_000 && !m.replyTo;
              const mine = m.author.id === viewerId;
              return (
                <li
                  key={m.id}
                  data-message-id={m.id}
                  className={cn(
                    "group flex gap-2.5 rounded-xl px-1.5 py-1 transition-colors duration-500 hover:bg-surface-2",
                    !grouped && "mt-2",
                    highlight === m.id && "bg-accent-soft hover:bg-accent-soft",
                  )}
                >
                  <div className="w-8 shrink-0">{!grouped && <UserAvatar name={m.author.displayName} color={m.author.avatarColor} image={m.author.image} size="sm" />}</div>
                  <div className="min-w-0 flex-1">
                    {!grouped && (
                      <p className="flex items-baseline gap-2">
                        <span className="truncate text-[13px] font-bold text-ink">{m.author.displayName}</span>
                        <time className="text-[11px] text-muted" dateTime={new Date(m.createdAt).toISOString()}>
                          {time(m.createdAt)}
                        </time>
                      </p>
                    )}
                    {m.replyTo && <ReplyQuote reply={m.replyTo} blocked={blocked.has(m.replyTo.author.id)} onJump={jumpTo} />}
                    <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-soft">{m.body}</p>
                  </div>
                  {canWrite && (
                    <button
                      onClick={() => startReply(m)}
                      className="grid size-7 shrink-0 place-items-center self-start rounded-lg text-muted opacity-0 group-hover:opacity-100 hover:bg-surface-3 focus-visible:opacity-100 pointer-coarse:opacity-100"
                      aria-label={`Reply to ${m.author.displayName}`}
                      title="Reply"
                    >
                      <CornerUpLeft className="size-4" />
                    </button>
                  )}
                  <Menu>
                    <MenuTrigger asChild>
                      <button
                        className="grid size-7 shrink-0 place-items-center self-start rounded-lg text-muted opacity-0 group-hover:opacity-100 hover:bg-surface-3 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                        aria-label="Message options"
                      >
                        <MoreHorizontal className="size-4" />
                      </button>
                    </MenuTrigger>
                    <MenuContent>
                      {canWrite && (
                        <MenuItem onSelect={() => startReply(m)}>
                          <CornerUpLeft /> Reply
                        </MenuItem>
                      )}
                      {(mine || canModerate) && (
                        <MenuItem
                          danger
                          onSelect={async () => {
                            try {
                              await onDelete(m.id);
                            } catch (e) {
                              toast(e instanceof Error ? e.message : "Couldn't delete.", "error");
                            }
                          }}
                        >
                          <Trash2 /> Delete message
                        </MenuItem>
                      )}
                      {!mine && (
                        <>
                          <MenuItem onSelect={() => setReporting(m)}>
                            <Flag /> Report message
                          </MenuItem>
                          <MenuItem
                            onSelect={async () => {
                              const res = await blockUserAction(m.author.id, true);
                              toast(res.ok ? `You won't see messages from ${m.author.displayName}.` : res.error, res.ok ? "success" : "error");
                            }}
                          >
                            <Ban /> Block {m.author.displayName}
                          </MenuItem>
                        </>
                      )}
                    </MenuContent>
                  </Menu>
                </li>
              );
            })}
          </ol>
        )}
        {hiddenCount > 0 && <p className="mt-2 text-center text-[11px] text-muted">{hiddenCount} message{hiddenCount === 1 ? "" : "s"} from blocked people hidden</p>}
      </div>

      {unseen > 0 && !atBottom && (
        <div className="relative">
          <button
            onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })}
            className="absolute -top-11 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-white shadow-soft"
          >
            <ArrowDown className="size-3" /> {unseen} new
          </button>
        </div>
      )}

      <form
        className="shrink-0 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {muted ? (
          <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-center text-[13px] text-muted">
            You&apos;re muted in this room until {new Date(mutedUntil!).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.
          </p>
        ) : (
          <>
            {replyTarget && (
              <div className="mb-2 flex items-center gap-2 rounded-xl bg-surface-2 py-1.5 pr-1.5 pl-3 text-[13px]" role="status">
                <CornerUpLeft className="size-3.5 shrink-0 text-accent" />
                <p className="min-w-0 flex-1 truncate text-ink-soft">
                  Replying to <span className="font-semibold text-ink">{replyTarget.author.displayName}</span>
                  <span className="text-muted"> · {replyTarget.body}</span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    input.current?.focus();
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-ink"
                  aria-label="Cancel reply"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-1.5">
              <textarea
                ref={input}
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, CHAT_MAX_LENGTH))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  } else if (e.key === "Escape" && replyTarget) {
                    e.preventDefault();
                    setReplyingTo(null);
                  }
                }}
                rows={1}
                placeholder={disabled ? "Connecting…" : replyTarget ? "Write a reply" : "Message the room"}
                aria-label="Message"
                disabled={disabled}
                className="scrollbar-soft max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted [field-sizing:content] focus:border-accent focus:outline-none"
              />
              <EmojiPicker onPick={insertEmoji} onClosed={restoreCaret} disabled={disabled} />
              <Button type="submit" size="icon" aria-label="Send message" disabled={!draft.trim() || sending || disabled}>
                <SendHorizontal />
              </Button>
            </div>
          </>
        )}
        {draft.length > CHAT_MAX_LENGTH - 80 && (
          <p className="mt-1 text-right text-[11px] text-muted tabular">
            {draft.length}/{CHAT_MAX_LENGTH}
          </p>
        )}
      </form>

      <ReportDialog roomId={roomId} message={reporting} onClose={() => setReporting(null)} />
    </section>
  );
}

/** The quoted original above a reply. Clicking it scrolls to and highlights the original. */
function ReplyQuote({ reply, blocked, onJump }: { reply: ChatReplyRef; blocked: boolean; onJump: (id: string) => void }) {
  const unavailable = reply.body === null || blocked;
  const label = reply.body === null ? "Original message was deleted" : blocked ? "Message from someone you blocked" : reply.body;
  return (
    <button
      type="button"
      disabled={unavailable}
      onClick={() => onJump(reply.id)}
      className="mt-0.5 mb-1 flex max-w-full items-center gap-1.5 rounded-lg border-l-2 border-accent/60 bg-surface-2 px-2 py-1 text-left text-xs text-muted enabled:hover:bg-surface-3 disabled:cursor-default"
      aria-label={unavailable ? label : `In reply to ${reply.author.displayName}: ${reply.body}. Show original message`}
    >
      <CornerUpLeft className="size-3 shrink-0" />
      {unavailable ? (
        <span className="italic">{label}</span>
      ) : (
        <span className="min-w-0 truncate">
          <span className="font-semibold text-ink-soft">{reply.author.displayName}</span> {label}
        </span>
      )}
    </button>
  );
}

function ReportDialog({ roomId, message, onClose }: { roomId: string; message: ChatMessageDTO | null; onClose: () => void }) {
  const [reason, setReason] = useState("harassment");
  const [details, setDetails] = useState("");
  const [pending, setPending] = useState(false);
  const toast = useToast();
  return (
    <Dialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Report message" description="Reports are reviewed by the Roomora team. The person won't know who reported them.">
        {message && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setPending(true);
              const res = await reportMessageAction({ roomId, messageId: message.id, reason, details });
              setPending(false);
              toast(res.ok ? "Thanks — your report was sent." : res.error, res.ok ? "success" : "error");
              if (res.ok) {
                setDetails("");
                onClose();
              }
            }}
          >
            <blockquote className="rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-ink-soft">
              <span className="font-semibold text-ink">{message.author.displayName}:</span> {message.body}
            </blockquote>
            <div>
              <Label htmlFor="report-reason">Reason</Label>
              <Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="harassment">Harassment or bullying</option>
                <option value="inappropriate">Inappropriate content</option>
                <option value="spam">Spam</option>
                <option value="safety">Safety concern</option>
                <option value="other">Something else</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="report-details">Details (optional)</Label>
              <Textarea id="report-details" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
              <FieldHint>If someone is in danger, contact a trusted adult or local emergency services.</FieldHint>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                Send report
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
