import { Container } from "@cloudflare/containers";

const requiredSettings = ["ROOMORA_URL", "DATABASE_URL", "BETTER_AUTH_SECRET"];
const optionalSettings = [
  "DATABASE_SSL_CA",
  "DATABASE_POOL_MAX",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "ROOMORA_REQUIRE_EMAIL_VERIFICATION",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "NEWPREP_OIDC_DISCOVERY_URL",
  "NEWPREP_OIDC_CLIENT_ID",
  "NEWPREP_OIDC_CLIENT_SECRET",
  "NEWPREP_OIDC_SCOPES",
  "NEWPREP_FRAME_ANCESTORS",
];

export class RoomoraContainer extends Container {
  defaultPort = 3000;
  pingEndpoint = "localhost/api/health";
  sleepAfter = "10m";
  enableInternet = true;

  constructor(ctx, env) {
    super(ctx, env);
    this.envVars = Object.fromEntries(
      [...requiredSettings, ...optionalSettings]
        .filter((name) => typeof env[name] === "string")
        .map((name) => [name, env[name]]),
    );
  }
}

const worker = {
  fetch(request, env) {
    if (requiredSettings.some((name) => !env[name]?.trim())) {
      return new Response("Roomora configuration is incomplete.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete("cf-container-target-port");
    headers.set("X-Forwarded-Host", url.host);
    headers.set("X-Forwarded-Proto", url.protocol.slice(0, -1));
    headers.set("X-Forwarded-Port", url.port || (url.protocol === "https:" ? "443" : "80"));
    const clientIp = headers.get("CF-Connecting-IP");
    if (clientIp) headers.set("X-Forwarded-For", clientIp);
    else headers.delete("X-Forwarded-For");

    // Timers, chat and presence share a single process across all requests.
    return env.ROOMORA_CONTAINER.getByName("roomora").fetch(new Request(request, { headers }));
  },
};

export default worker;
