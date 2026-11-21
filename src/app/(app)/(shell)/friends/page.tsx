import type { Metadata } from "next";
import { FriendsView, type FriendsTab } from "@/components/friends/friends-view";
import { getDb } from "@/server/db";
import { requireViewer } from "@/server/session";
import { listFriendsAndRequests } from "@/server/social";

export const metadata: Metadata = { title: "Friends" };

export default async function FriendsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const v = await requireViewer("/friends");
  const { tab } = await searchParams;
  const lists = await listFriendsAndRequests(await getDb(), v.id);
  const initialTab: FriendsTab = tab === "requests" || tab === "add" ? tab : lists.friends.length === 0 && lists.incoming.length === 0 ? "add" : "friends";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Friends</h1>
        <p className="mt-1 text-[15px] text-ink-soft">
          Study with people you know. Your username is <span className="font-semibold text-ink">@{v.username}</span> — share it so friends can find you.
        </p>
      </div>
      {/* Remount only when the URL asks for a tab, not when a refresh changes the default. */}
      <FriendsView key={tab ?? ""} initial={lists} initialTab={initialTab} />
    </div>
  );
}
