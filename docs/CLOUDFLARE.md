# Deploy Roomora on Cloudflare

The Worker forwards HTTP and Socket.IO traffic to one Cloudflare Container. The container runs the existing Next.js and realtime server on port 3000 and stores Roomora data in external PostgreSQL. A single named instance keeps timer commands, presence, and broadcasts in one process.

## Set up Workers Builds

1. Grant the Cloudflare Workers and Pages GitHub app access to the private Roomora repository.
2. In Workers & Pages, create a Worker named `roomora` from that repository. Select the branch that includes `wrangler.jsonc`, use the repository root, and set the deploy command to `npm run deploy:cloudflare`. Wrangler builds the existing Dockerfile. To deploy from a machine with Docker and authenticated Wrangler, run `npm ci` and `npm run deploy:cloudflare` from the repo root.
3. In the Worker's **Settings → Variables and Secrets**, set `ROOMORA_URL` to its HTTPS address. Set `BETTER_AUTH_SECRET` and `DATABASE_URL` as secrets. For Supabase, use the existing Session pooler URI on port 5432. The Worker returns 503 until all three values are set.
4. Carry over any optional settings in [the environment template](../.env.example) that are used for PostgreSQL TLS, email, or OAuth. If the public hostname changes, update OAuth callback URLs. Existing browser sessions may require signing in again on the new hostname. NewPrep framing also requires the matching `NEWPREP_FRAME_ANCESTORS` value when building the Next.js image. The default Dockerfile build blocks embedding.

## Move an existing Render installation

Build and deploy the Worker and container image first, with `DATABASE_URL` unset. Keep the current `BETTER_AUTH_SECRET` for the existing database. When ready to switch traffic, suspend the Render service, then add `DATABASE_URL` to the Worker. A request can now start the Cloudflare container. Only one server should run against the live database because each process owns its own timer scheduling and presence.

Check `/api/health`, sign in, and open the same room in two browsers. Start a group timer, send a message, and verify they sync across clients. A first request may take longer while the container starts. If the cutover fails, remove the Cloudflare route or database binding, stop any running Cloudflare container, then resume Render.

The `basic` instance provides 1 GiB of RAM and sleeps after ten minutes of inactivity. The Workers Paid plan includes a monthly container allowance. Runtime beyond that allowance is metered. See [Cloudflare Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/).
