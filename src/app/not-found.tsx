import Link from "next/link";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo />
      <h1 className="mt-4 text-2xl font-bold text-ink">This page wandered off</h1>
      <p className="text-sm text-muted">The link may be old, or the room may have closed.</p>
      <Link href="/" className={buttonClass("primary", "md", "mt-2")}>
        Take me home
      </Link>
    </div>
  );
}
