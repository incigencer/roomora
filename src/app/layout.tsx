import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { getViewer } from "@/server/session";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-jakarta", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap", axes: ["SOFT"] });

export const metadata: Metadata = {
  title: { default: "Roomora — A little more focused, together", template: "%s · Roomora" },
  description: "Cozy virtual study rooms. Study on your own or alongside friends with shared timers, tasks and quiet company.",
  applicationName: "Roomora",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f5" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1b22" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const viewer = await getViewer();
  const theme = viewer?.prefs.theme ?? "light";
  return (
    <html lang="en" data-theme={theme === "system" ? undefined : theme} data-theme-pref={theme} className={`${jakarta.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        {theme === "system" && (
          // Resolve the "system" theme before paint to avoid a flash.
          <script
            dangerouslySetInnerHTML={{
              __html: `document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'`,
            }}
          />
        )}
      </head>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
