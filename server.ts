/**
 * Roomora server: Next.js + the Socket.IO realtime hub on one HTTP server.
 * Run with `npm run dev` (development) or `npm start` (after `npm run build`).
 */
import "dotenv/config";
import { createServer } from "node:http";
import next from "next";
import { runMigrations } from "./src/server/db";
import { attachRealtime } from "./src/server/realtime";

const port = Number(process.env.PORT ?? 3000);
const dev = process.env.NODE_ENV !== "production";

async function main() {
  await runMigrations();
  const app = next({ dev, port, turbopack: dev });
  const handle = app.getRequestHandler();
  await app.prepare();

  const server = createServer((req, res) => {
    // Socket.IO handles its own path; everything else is Next.js.
    if (req.url?.startsWith("/realtime")) return;
    void handle(req, res);
  });
  await attachRealtime(server);

  server.listen(port, () => {
    console.log(`> Roomora ready on http://localhost:${port} (${dev ? "development" : "production"})`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
