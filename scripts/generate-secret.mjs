// Prints a strong random value for BETTER_AUTH_SECRET. Paste it into your host's
// environment settings only — never into .env files you commit or into chat.
import { randomBytes } from "node:crypto";

console.log(randomBytes(32).toString("base64"));
