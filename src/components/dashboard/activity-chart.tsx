"use client";

import { useState } from "react";
import { formatDuration } from "@/lib/utils";

/** Seven-day focus time. Single series → no legend; the card title names it. */
export function ActivityChart({ days }: { days: { day: string; ms: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...days.map((d) => d.ms), 30 * 60_000);
  const top = Math.ceil(max / 3_600_000) * 3_600_000 || 3_600_000;
  const H = 120;
  const label = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
  const full = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

  return (
    <figure>
      <div className="relative" style={{ height: H + 24 }}>
        {/* recessive gridlines: 0, half, top */}
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="absolute right-0 left-8 border-t border-dashed border-line" style={{ top: H - H * f }}>
            <span className="absolute -top-2 -left-8 w-7 text-right text-[10px] text-muted tabular">{f === 0 ? "0" : formatDuration(top * f)}</span>
          </div>
        ))}
        <div className="absolute inset-y-0 right-0 left-8 flex items-end gap-[2px]" style={{ height: H }}>
          {days.map((d, i) => {
            const h = d.ms > 0 ? Math.max(4, (d.ms / top) * H) : 0;
            return (
              <div
                key={d.day}
                className="relative flex h-full flex-1 items-end justify-center"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${full(d.day)}: ${formatDuration(d.ms)} focused`}
              >
                <div
                  className="w-full max-w-7 rounded-t-[4px] bg-chart-bar transition-opacity"
                  style={{ height: h, opacity: hover === null || hover === i ? 1 : 0.45 }}
                />
                {hover === i && (
                  <div className="pointer-events-none absolute bottom-full z-10 mb-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-center whitespace-nowrap shadow-soft">
                    <p className="text-[11px] text-muted">{full(d.day)}</p>
                    <p className="text-[13px] font-semibold text-ink tabular">{formatDuration(d.ms)}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="absolute right-0 bottom-0 left-8 flex gap-[2px]">
          {days.map((d, i) => (
            <span key={d.day} className={`flex-1 text-center text-[11px] ${i === days.length - 1 ? "font-semibold text-ink" : "text-muted"}`}>
              {i === days.length - 1 ? "Today" : label(d.day)}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Focus time per day, last seven days</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{full(d.day)}</th>
              <td>{formatDuration(d.ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
