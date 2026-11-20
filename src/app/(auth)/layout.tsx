import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { getViewer } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getViewer()) redirect("/dashboard");
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <Link href="/" className="mb-8 rounded-lg" aria-label="Roomora home">
        <Logo />
      </Link>
      <div className="w-full max-w-[400px] animate-fade-in rounded-3xl border border-line bg-surface p-7 shadow-soft">{children}</div>
      <p className="mt-6 text-center text-xs text-muted">A little more focused, together.</p>
    </div>
  );
}
