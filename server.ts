/**
 * Roomora server: Next.js + the Socket.IO realtime hub on one HTTP server.
 * Run with `npm run dev` (development) or `npm start` (after `npm run build`).
 */
import "dotenv/config";
import { createServer } from "node:http";
import next from "next";
import { getDbHandle, runMigrations } from "./src/server/db";
import { attachRealtime } from "./src/server/realtime";
import { validateProductionEnv } from "./src/server/env";

const port = Number(process.env.PORT ?? 3000);
// Listen on all IPv4 interfaces so platform routers (Render, Docker) can reach the server.
const host = process.env.ROOMORA_HOST || "0.0.0.0";
const dev = process.env.NODE_ENV !== "production";

async function main() {
  if (!dev) {
    const { appUrl } = validateProductionEnv();
    const dbHost = new URL(process.env.DATABASE_URL!).host; // host only — never the password
    console.log(`> Public URL: ${appUrl} · Database: ${dbHost}`);
  }
  await runMigrations();
  console.log("> Database migrations are up to date");
  const app = next({ dev, port, hostname: host, turbopack: dev });
  const handle = app.getRequestHandler();
  await app.prepare();

  const server = createServer((req, res) => {
    // Socket.IO handles its own path; everything else is Next.js.
    if (req.url?.startsWith("/realtime")) return;
    void handle(req, res);
  });
  const { hub } = await attachRealtime(server);

  server.listen(port, host, () => {
    console.log(`> Roomora ready on http://${host}:${port} (${dev ? "development" : "production"})`);
  });

  // Render sends SIGTERM on deploys and when a free instance spins down.
  const shutdown = () => {
    hub.stop();
    server.close(() => void getDbHandle().then((h) => h.close()).finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
