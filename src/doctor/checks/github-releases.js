const { finding } = require('../util');
const { API_BASE, USER_AGENT } = require('../../identity');

// Check 9 (faza 4, #52): GitHub Releases reachability — the same release-API
// baseline the upgrade module uses, pinged through the INJECTED ctx.fetch
// (tests mock it; repo convention: no real network).
//
//   HTTP 200        → ✓ reachable
//   timeout ≤ 3 s   → ⚠ (never ✗ — offline is a warning, doctor stays useful)
//   offline / non-200 → ⚠
//
// The User-Agent + Accept headers are MANDATORY on the GitHub API (untangle
// #54 bug fix: without them GitHub answers 403 and the check warned on
// perfectly healthy machines where `adm upgrade` works fine).
//
// No fixCommand: there is no pasteable repair for an unreachable host.

const ID = 'github-releases';

const TIMEOUT_MS = 3 * 1000;

async function run(ctx) {
  const url = `${API_BASE}/releases/latest`;
  try {
    const res = await ctx.fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
    });
    if (res.ok) {
      return [finding(ID, 'env', 'ok', `GitHub Releases reachable (${url})`)];
    }
    return [finding(ID, 'env', 'warn',
      `GitHub Releases answered HTTP ${res.status} — "adm upgrade" may fail until it answers 200: ${url}`)];
  } catch (e) {
    const reason = e && e.message ? e.message.split('\n')[0] : String(e);
    const timedOut = e && (e.name === 'AbortError' || e.name === 'TimeoutError');
    const label = timedOut ? `not reachable within ${TIMEOUT_MS / 1000} s (timeout)` : `not reachable (${reason})`;
    return [finding(ID, 'env', 'warn', `GitHub Releases ${label} — "adm upgrade" will not work until it is: ${url}`)];
  }
}

module.exports = { ID, run };
