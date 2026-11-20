import type { NextConfig } from "next";

const frameAncestors = process.env.NEWPREP_FRAME_ANCESTORS?.trim() || "'none'";
/**
 * Small build machines (Render Free has 512 MB): use a single build worker and skip the
 * in-build type check (run `npm run typecheck` / CI before pushing instead).
 */
const lowMemoryBuild = process.env.ROOMORA_LOW_MEMORY_BUILD === "1";

const nextConfig: NextConfig = {
  // Every Roomora page is personal and request-time; we don't use Cache Components.
  cacheComponents: false,
  // Loaded once per process by the custom server and shared via globalThis.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "socket.io"],
  poweredByHeader: false,
  typescript: { ignoreBuildErrors: lowMemoryBuild },
  experimental: lowMemoryBuild ? { cpus: 1, memoryBasedWorkersCount: true } : {},
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: `frame-ancestors ${frameAncestors}` },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
