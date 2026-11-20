"use client";

import { createAuthClient } from "better-auth/react";

/** Generic OIDC providers (e.g. NewPrep) are exposed as social providers: signIn.social({ provider }). */
export const authClient = createAuthClient();
