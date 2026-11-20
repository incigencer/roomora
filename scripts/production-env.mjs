// Preloaded by `npm start` (node --import) before anything else runs, so Next.js, React and
// Roomora all see production mode. Replaces cross-env: one process instead of two, which
// matters on a 512 MB instance. An explicit NODE_ENV from the environment still wins.
process.env.NODE_ENV ||= "production";
