import Link from "next/link";
import { redirect } from "next/navigation";
import { Coffee, ListTodo, MessageCircle, Timer, Users } from "lucide-react";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui/button";
import { getViewer } from "@/server/session";

export const dynamic = "force-dynamic";

/** A deliberately small front door — the product is the room, not the marketing page. */
export default async function Home() {
  if (await getViewer()) redirect("/dashboard");

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2">
          <Link href="/sign-in" className={buttonClass("ghost", "sm")}>
            Sign in
          </Link>
          <Link href="/sign-up" className={buttonClass("primary", "sm")}>
            Get started
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <section className="grid items-center gap-10 pt-10 sm:pt-16 lg:grid-cols-[1.05fr_1fr]">
          <div className="animate-fade-in">
            <p className="inline-flex items-center gap-2 rounded-full bg-sage px-3 py-1 text-xs font-semibold text-sage-strong">
              <span className="size-1.5 rounded-full bg-sage-strong" /> Virtual study rooms
            </p>
            <h1 className="mt-5 font-display text-[44px] leading-[1.05] font-semibold tracking-tight text-ink sm:text-6xl">A little more focused, together.</h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-ink-soft">
              Roomora is a cozy virtual library. Study quietly at your own desk, or join friends in a shared room with one timer for everyone — and one just for you.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-up" className={buttonClass("primary", "lg")}>
                Open your room — it&apos;s free
              </Link>
              <Link href="/sign-in" className={buttonClass("secondary", "lg")}>
                I have an account
              </Link>
            </div>
          </div>

          {/* A static sketch of the room UI, not live data. */}
          <div aria-hidden className="relative animate-fade-in rounded-[28px] border border-line bg-surface p-5 shadow-soft-lg">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-ink">Evening Library</p>
                <p className="text-xs text-muted">General Study</p>
              </div>
              <div className="flex -space-x-2">
                {["bg-lavender", "bg-sage", "bg-peach", "bg-pink"].map((c, i) => (
                  <span key={c} className={`size-7 rounded-full ring-2 ring-surface ${c}`} style={{ zIndex: 4 - i }} />
                ))}
              </div>
            </div>
            <div className="mt-5 grid grid-cols-[1.3fr_1fr] gap-3">
              <div className="rounded-2xl bg-lavender/60 p-4 text-center">
                <p className="text-xs font-semibold text-purple-strong">Group Focus</p>
                <p className="mt-1 text-5xl font-semibold tracking-tight text-ink tabular">43:20</p>
                <p className="mt-1 text-[11px] text-muted">Shared with everyone</p>
              </div>
              <div className="rounded-2xl bg-sage/70 p-4 text-center">
                <p className="text-xs font-semibold text-sage-strong">My Focus</p>
                <p className="mt-1 text-3xl font-semibold tracking-tight text-ink tabular">18:45</p>
                <p className="mt-1 text-[11px] text-muted">Your own timer</p>
              </div>
            </div>
            <div className="mt-3 space-y-1.5 rounded-2xl bg-surface-2 p-3">
              {["Read chapter 4", "Problem set 2", "Flashcards"].map((t, i) => (
                <div key={t} className="flex items-center gap-2 text-[13px]">
                  <span className={`size-4 rounded-md border-[1.5px] ${i === 0 ? "border-sage-strong bg-sage-strong" : "border-line-strong"}`} />
                  <span className={i === 0 ? "text-muted line-through" : "text-ink-soft"}>{t}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-20 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Timer, title: "Two timers, no drift", body: "A shared group timer everyone sees in sync, plus your own personal timer that runs on your schedule.", tone: "bg-lavender text-purple-strong" },
            { icon: ListTodo, title: "Tasks that follow you", body: "One list across every room. Share your progress for gentle accountability — or keep it private.", tone: "bg-sage text-sage-strong" },
            { icon: MessageCircle, title: "Quiet company", body: "See who's focusing, chat during breaks, and invite friends with a link.", tone: "bg-peach text-peach-strong" },
            { icon: Coffee, title: "Your kind of ambience", body: "Rain, waves, a fireplace or café murmur — or bring your own Spotify playlist.", tone: "bg-pink text-pink-strong" },
          ].map((f) => (
            <div key={f.title} className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-soft-sm">
              <span className={`grid size-10 place-items-center rounded-2xl ${f.tone}`}>
                <f.icon className="size-5" />
              </span>
              <h2 className="mt-4 text-[15px] font-bold text-ink">{f.title}</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </section>

        <section className="mt-16 flex flex-col items-center rounded-[28px] bg-surface-2 px-6 py-12 text-center">
          <Users className="size-6 text-accent" />
          <h2 className="mt-3 font-display text-2xl font-semibold text-ink">Studying alone should feel peaceful. Studying together should feel motivating.</h2>
          <Link href="/sign-up" className={buttonClass("primary", "lg", "mt-6")}>
            Find your desk
          </Link>
        </section>
      </main>

      <footer className="border-t border-line py-8 text-center text-xs text-muted">Roomora · Your space to focus.</footer>
    </div>
  );
}
