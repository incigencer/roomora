import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-soft", className)} {...props} />;
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center justify-between gap-3 px-5 pt-4 pb-2", className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-[13px] font-bold tracking-wide text-ink-soft", className)} {...props} />;
}

type Tone = "neutral" | "accent" | "sage" | "peach" | "pink" | "sky" | "butter";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-soft",
  accent: "bg-accent-soft text-accent-strong",
  sage: "bg-sage text-sage-strong",
  peach: "bg-peach text-peach-strong",
  pink: "bg-pink text-pink-strong",
  sky: "bg-sky text-sky-strong",
  butter: "bg-butter text-butter-strong",
};

export function Badge({ className, tone = "neutral", ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold [&_svg]:size-3", tones[tone], className)}
      {...props}
    />
  );
}
