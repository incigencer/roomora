"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { updatePreferencesAction } from "@/app/actions";

/** Stores the browser's time zone so "today" and streaks match the student's local day. */
export function TimezoneSync({ current }: { current: string }) {
  const router = useRouter();
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== current) {
      void updatePreferencesAction({ timezone: tz }).then((r) => r.ok && router.refresh());
    }
  }, [current, router]);
  return null;
}
