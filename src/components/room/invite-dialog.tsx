"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, Trash2, UserPlus, Users } from "lucide-react";
import { createInviteAction, listInvitesAction, revokeInviteAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FieldHint, Label, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { FriendPicker } from "@/components/friends/friend-picker";
import { relativeTime } from "@/lib/utils";

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <input readOnly value={value} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 text-[13px] text-ink-soft" />
      <Button
        variant="soft"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

type InviteRow = { id: string; createdAt: number; expiresAt: number | null; maxUses: number | null; useCount: number };

export function InviteDialog({
  open,
  onOpenChange,
  roomId,
  visibility,
  canModerate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  roomId: string;
  visibility: "public" | "unlisted" | "private";
  canModerate: boolean;
}) {
  const [fresh, setFresh] = useState<string | null>(null);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [expiry, setExpiry] = useState("168");
  const [maxUses, setMaxUses] = useState("");
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const canInvite = visibility === "public" || canModerate;

  useEffect(() => {
    if (!open || !canModerate) return;
    void listInvitesAction(roomId).then((res) => res.ok && setInvites(res.data));
  }, [open, canModerate, roomId]);

  // A just-created room hands its first invite token over in the URL fragment (never sent to the server).
  useEffect(() => {
    const m = window.location.hash.match(/^#invite=([A-Za-z0-9_-]{20,64})$/);
    if (m) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL fragment after mount
      setFresh(`${window.location.origin}/invite/${m[1]}`);
      onOpenChange(true);
    } else if (window.location.hash === "#share") onOpenChange(true);
    if (m || window.location.hash === "#share") history.replaceState(null, "", window.location.pathname);
  }, [onOpenChange]);

  async function create() {
    setPending(true);
    const res = await createInviteAction(roomId, { expiresInHours: expiry === "never" ? null : Number(expiry), maxUses: maxUses ? Number(maxUses) : null });
    setPending(false);
    if (!res.ok) return toast(res.error, "error");
    setFresh(`${origin}/invite/${res.data.token}`);
    const list = await listInvitesAction(roomId);
    if (list.ok) setInvites(list.data);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Invite people"
        description={
          visibility === "public"
            ? "Invite friends directly, or share the link — anyone signed in to Roomora can join this public room."
            : "Invite friends directly, or share an invitation link. Only invited people can join, and invitations can be withdrawn."
        }
      >
        <div className="space-y-5">
          {canInvite && (
            <section aria-label="Invite friends" className="space-y-2">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <Users className="size-4 text-accent" /> Invite friends
              </p>
              <FriendPicker roomId={roomId} compact />
            </section>
          )}

          {visibility === "public" && (
            <div>
              <Label>Room link</Label>
              <CopyField value={`${origin}/r/${roomId}`} />
            </div>
          )}

          {fresh && (
            <div className="rounded-2xl bg-sage/60 p-3.5">
              <Label className="text-sage-strong">New invitation link</Label>
              <CopyField value={fresh} />
              <FieldHint>Copy it now — for security, the full link is only shown once.</FieldHint>
            </div>
          )}

          {canInvite && (
            <div className="space-y-3 rounded-2xl border border-line p-3.5">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <UserPlus className="size-4 text-accent" /> Create an invitation link
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="inv-exp">Expires</Label>
                  <Select id="inv-exp" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                    <option value="1">In 1 hour</option>
                    <option value="24">In 1 day</option>
                    <option value="168">In 7 days</option>
                    <option value="720">In 30 days</option>
                    {visibility === "public" && <option value="never">Never</option>}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="inv-max">Max uses</Label>
                  <Select id="inv-max" value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
                    <option value="">No limit</option>
                    <option value="1">1 person</option>
                    <option value="5">5 people</option>
                    <option value="25">25 people</option>
                  </Select>
                </div>
              </div>
              <Button onClick={create} disabled={pending} className="w-full">
                <Link2 /> Generate link
              </Button>
            </div>
          )}

          {!canInvite && <p className="text-sm text-muted">Ask the room host or a moderator for an invitation link.</p>}

          {canModerate && invites.length > 0 && (
            <div>
              <Label>Active links</Label>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {invites.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">Created {relativeTime(i.createdAt)}</p>
                      <p className="text-xs text-muted">
                        {i.useCount} used{i.maxUses ? ` of ${i.maxUses}` : ""} · {i.expiresAt ? `expires ${new Date(i.expiresAt).toLocaleDateString()}` : "no expiry"}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Revoke link"
                      onClick={async () => {
                        const res = await revokeInviteAction(i.id);
                        if (!res.ok) return toast(res.error, "error");
                        setInvites((xs) => xs.filter((x) => x.id !== i.id));
                        toast("Link revoked.", "success");
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
