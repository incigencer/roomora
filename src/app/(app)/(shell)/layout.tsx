import { TopNav } from "@/components/app-shell";
import { requireViewer } from "@/server/session";

export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  return (
    <>
      <TopNav viewer={{ id: v.id, displayName: v.displayName, username: v.username, avatarColor: v.avatarColor, image: v.image, email: v.email }} />
      <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">{children}</main>
    </>
  );
}
