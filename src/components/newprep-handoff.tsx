"use client";

import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Logo } from "@/components/logo";
import { Spinner } from "@/components/ui/states";

export function NewPrepHandoff({ next }: { next: string }) {
  const [error, setError] = useState(false);
  useEffect(() => {
    authClient.signIn
      .social({ provider: "newprep", callbackURL: next, errorCallbackURL: "/sign-in?error=provider" })
      .then((r) => r.error && setError(true))
      .catch(() => setError(true));
  }, [next]);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 text-center">
      <Logo />
      {error ? (
        <p className="text-sm text-muted">
          We couldn&apos;t reach NewPrep sign-in.{" "}
          <a href="/sign-in" className="font-semibold text-accent-strong hover:underline">
            Sign in to Roomora instead
          </a>
        </p>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner /> Opening Study Rooms with your NewPrep account…
        </p>
      )}
      <p className="text-xs text-muted">Study Rooms — powered by Roomora</p>
    </div>
  );
}
