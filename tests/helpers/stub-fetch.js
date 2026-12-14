// Test-only preload, loaded via NODE_OPTIONS="--require <this file>" in
// SPAWNED processes (untangle #54: the doctor e2e used to hit the real
// api.github.com on every `npm test` — the repo convention is no network).
// GitHub answers 503 → the doctor's github-releases check degrades to its
// ⚠ line deterministically, offline or not.
global.fetch = async () => ({
  ok: false,
  status: 503,
  headers: { get: () => null },
  json: async () => ({}),
});
