"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Globe, Link2, Lock } from "lucide-react";
import { createRoomAction, updateRoomAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FieldError, FieldHint, Input, Label, Select, Switch, Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/states";
import { TimerConfigEditor } from "@/components/timer/timer-settings";
import { FriendPicker } from "@/components/friends/friend-picker";
import { ROOM_THEMES, SUBJECTS } from "@/lib/rooms";
import { TIMER_PRESETS, type TimerConfig } from "@/lib/timer/engine";
import { cn } from "@/lib/utils";

type Visibility = "public" | "unlisted" | "private";

const VIS: { id: Visibility; label: string; hint: string; icon: typeof Globe }[] = [
  { id: "public", label: "Public", hint: "Listed in Explore. Anyone signed in can join.", icon: Globe },
  { id: "unlisted", label: "Unlisted", hint: "Not listed. Joinable with an invite link.", icon: Link2 },
  { id: "private", label: "Private", hint: "Members only. Join by invitation.", icon: Lock },
];

const THEME_SWATCH: Record<string, string> = {
  lavender: "bg-lavender border-purple",
  sage: "bg-sage border-sage-strong",
  peach: "bg-peach border-peach-strong",
  rose: "bg-pink border-pink-strong",
  sky: "bg-sky border-sky-strong",
};

export interface RoomFormValue {
  name: string;
  description: string;
  subject: string;
  visibility: Visibility;
  maxParticipants: string;
  membersCanControlTimer: boolean;
  theme: string;
}

function RoomFields({ value, onChange }: { value: RoomFormValue; onChange: (v: RoomFormValue) => void }) {
  const set = (p: Partial<RoomFormValue>) => onChange({ ...value, ...p });
  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="room-name">Room name</Label>
        <Input id="room-name" required minLength={2} maxLength={60} value={value.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Late-night calculus" />
      </div>
      <div>
        <Label htmlFor="room-desc">Description (optional)</Label>
        <Textarea id="room-desc" rows={2} maxLength={280} value={value.description} onChange={(e) => set({ description: e.target.value })} placeholder="What's this room for?" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="room-subject">Subject</Label>
          <Select id="room-subject" value={value.subject} onChange={(e) => set({ subject: e.target.value })}>
            {SUBJECTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="room-max">Max participants (optional)</Label>
          <Input id="room-max" type="number" min={2} max={100} value={value.maxParticipants} onChange={(e) => set({ maxParticipants: e.target.value })} placeholder="No limit" />
        </div>
      </div>
      <div>
        <Label>Visibility</Label>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Visibility">
          {VIS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={value.visibility === v.id}
              onClick={() => set({ visibility: v.id })}
              className={cn(
                "rounded-xl border p-3 text-left transition-colors",
                value.visibility === v.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
              )}
            >
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                <v.icon className="size-3.5" /> {v.label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted">{v.hint}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <Label>Theme</Label>
        <div className="flex gap-2" role="radiogroup" aria-label="Room theme">
          {ROOM_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={value.theme === t.id}
              aria-label={t.label}
              title={t.label}
              onClick={() => set({ theme: t.id })}
              className={cn("size-8 rounded-full border-2 transition-transform", THEME_SWATCH[t.id], value.theme === t.id ? "scale-110" : "border-transparent")}
            />
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between gap-4 rounded-2xl bg-surface-2 p-3.5">
        <span>
          <span className="block text-[13px] font-semibold text-ink">Let everyone control the group timer</span>
          <span className="block text-xs text-muted">Otherwise only you and moderators can start, pause or reset it.</span>
        </span>
        <Switch label="Let everyone control the group timer" checked={value.membersCanControlTimer} onCheckedChange={(v) => set({ membersCanControlTimer: v })} />
      </label>
    </div>
  );
}

const toInput = (v: RoomFormValue) => ({
  name: v.name,
  description: v.description || null,
  subject: v.subject,
  visibility: v.visibility,
  maxParticipants: v.maxParticipants ? Number(v.maxParticipants) : null,
  membersCanControlTimer: v.membersCanControlTimer,
  theme: v.theme,
});

const EMPTY: RoomFormValue = { name: "", description: "", subject: "general", visibility: "public", maxParticipants: "", membersCanControlTimer: false, theme: "lavender" };

export function CreateRoomDialog({ trigger }: { trigger: React.ReactElement<{ onClick?: () => void }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<RoomFormValue>(EMPTY);
  const [timer, setTimer] = useState<TimerConfig>({ ...TIMER_PRESETS.deep.config, autoStartFocus: true });
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ id: string; inviteToken: string | null } | null>(null);
  const [sentCount, setSentCount] = useState(0);

  // The share dialog in the room picks up the one-time invite link from the URL fragment.
  const openRoom = (r: { id: string; inviteToken: string | null }) => router.push(`/r/${r.id}${r.inviteToken ? `#invite=${r.inviteToken}` : "#share"}`);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step === 1) {
      if (value.name.trim().length < 2) return setError("Give your room a name.");
      setError(null);
      return setStep(2);
    }
    if (step === 3) return created && openRoom(created);
    setPending(true);
    const res = await createRoomAction({ ...toInput(value), timer });
    setPending(false);
    if (!res.ok) return setError(res.error);
    // The room exists now; inviting friends is an optional extra step.
    setCreated(res.data);
    setStep(3);
  }

  return (
    <>
      <span onClick={() => setOpen(true)} className="contents">
        {trigger}
      </span>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          // Closing after the room was created still takes the owner into it.
          if (!o && created) return openRoom(created);
          setOpen(o);
          if (!o) {
            setStep(1);
            setError(null);
            setPending(false);
          }
        }}
      >
        <DialogContent
          wide
          title={step === 1 ? "Create a group room" : step === 2 ? "Set the group timer" : "Invite friends"}
          description={
            step === 1
              ? "A shared space to study alongside friends or classmates."
              : step === 2
                ? "Everyone in the room sees this timer. You can change it any time."
                : "Optional — they'll get an invitation in Roomora and can join with one click. You can also share a link from the room."
          }
        >
          <form onSubmit={submit}>
            {step === 1 ? (
              <RoomFields value={value} onChange={setValue} />
            ) : step === 2 ? (
              <TimerConfigEditor value={timer} onChange={setTimer} idPrefix="create" />
            ) : (
              created && <FriendPicker roomId={created.id} onSent={(n) => setSentCount((c) => c + n)} />
            )}
            <FieldError>{error}</FieldError>
            <div className="mt-6 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">Step {step} of 3</span>
              <div className="flex gap-2">
                {step === 2 && (
                  <Button variant="ghost" onClick={() => setStep(1)}>
                    Back
                  </Button>
                )}
                {step === 3 && sentCount === 0 ? (
                  <Button type="submit" variant="secondary">
                    Skip for now
                  </Button>
                ) : (
                  <Button type="submit" disabled={pending}>
                    {pending && <Spinner />} {step === 1 ? "Continue" : step === 2 ? "Create room" : "Open room"}
                  </Button>
                )}
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RoomSettingsDialog({
  open,
  onOpenChange,
  roomId,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  roomId: string;
  initial: RoomFormValue;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setValue(initial);
        setError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent wide title="Room settings" description="Changes apply to everyone in the room.">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPending(true);
            const res = await updateRoomAction(roomId, toInput(value));
            setPending(false);
            if (!res.ok) return setError(res.error);
            onOpenChange(false);
            onSaved();
          }}
        >
          <RoomFields value={value} onChange={setValue} />
          <FieldHint className="mt-3">Change the group timer schedule from the timer&apos;s own settings button.</FieldHint>
          <FieldError>{error}</FieldError>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner />} Save changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Accepts a pasted invite or room link (or a bare code) and navigates to it. */
export function JoinRoomDialog({ trigger }: { trigger: React.ReactElement }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function go(e: React.FormEvent) {
    e.preventDefault();
    const raw = value.trim();
    let path: string | null = null;
    try {
      const u = new URL(raw, window.location.origin);
      const invite = u.pathname.match(/^\/invite\/([A-Za-z0-9_-]{20,64})$/);
      const room = u.pathname.match(/^\/r\/([0-9a-f-]{36})$/i);
      if (invite) path = `/invite/${invite[1]}`;
      else if (room) path = `/r/${room[1]}`;
    } catch {}
    if (!path && /^[A-Za-z0-9_-]{20,64}$/.test(raw)) path = `/invite/${raw}`;
    if (!path) return setError("That doesn't look like a Roomora invite or room link.");
    setOpen(false);
    router.push(path);
  }

  return (
    <>
      <span onClick={() => setOpen(true)} className="contents">
        {trigger}
      </span>
      <Dialog open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
        <DialogContent title="Join a room" description="Paste an invitation link a friend shared with you.">
          <form onSubmit={go} className="space-y-4">
            <div>
              <Label htmlFor="join-link">Invitation link</Label>
              <Input id="join-link" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…/invite/…" />
            </div>
            <FieldError>{error}</FieldError>
            <div className="flex justify-end">
              <Button type="submit" disabled={!value.trim()}>
                Join room
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
