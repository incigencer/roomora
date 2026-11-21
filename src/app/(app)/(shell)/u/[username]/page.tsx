import type { Metadata } from "next";
import Link from "next/link";
import { UserX } from "lucide-react";
import { FriendButton } from "@/components/friends/friends-view";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { UserAvatar } from "@/components/user-avatar";
import { getDb } from "@/server/db";
import { requireViewer } from "@/server/session";
import { getProfileByUsername } from "@/server/social";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

/** A minimal public profile: name, handle, avatar and join date. Never the email. */
export default async function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const v = await requireViewer(`/u/${username}`);
  const profile = await getProfileByUsername(await getDb(), v.id, decodeURIComponent(username));

  if (!profile)
    return (
      <Card className="mx-auto max-w-md">
        <EmptyState
          icon={UserX}
          title="Profile not found"
          action={
            <Link href="/friends?tab=add" className={buttonClass("soft")}>
              Find friends
            </Link>
          }
        >
          There&apos;s no one with that username.
        </EmptyState>
      </Card>
    );

  const joined = new Date(profile.joinedAt).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return (
    <Card className="mx-auto flex max-w-md flex-col items-center px-6 py-8 text-center">
      <UserAvatar name={profile.displayName} color={profile.avatarColor} image={profile.image} size="lg" />
      <h1 className="mt-3 text-xl font-bold text-ink">{profile.displayName}</h1>
      <p className="text-sm text-muted">@{profile.username}</p>
      <p className="mt-1 text-xs text-muted">Studying on Roomora since {joined}</p>
      <div className="mt-5 flex gap-2">
        {profile.relation === "self" ? (
          <Link href="/settings" className={buttonClass("secondary", "sm")}>
            Edit profile
          </Link>
        ) : (
          <FriendButton person={profile} />
        )}
      </div>
    </Card>
  );
}
