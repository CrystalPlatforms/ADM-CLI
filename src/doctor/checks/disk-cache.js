const path = require('path');
const { finding } = require('../util');

// Check 10 (faza 4, #52): disk space + package-manager caches, scope env.
// statfs and the size walk are injectable (ctx.statfs / ctx.statSync /
// ctx.now) — tests mock them; repo convention: fixtures only, no real
// volumes, no real network.

const ID = 'disk-cache';

const FREE_MIN_BYTES = 2 * 1024 ** 3;
const CACHE_MAX_BYTES = 5 * 1024 ** 3;
const BUDGET_MS = 2 * 1000;

// Human-readable byte size (the report is plain text, no ANSI).
function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  const rounded = u === 0 ? String(Math.round(v)) : v.toFixed(1);
  return `${rounded} ${units[u]}`;
}

// Cache locations per platform (cargo lives in the user home everywhere).
function cacheDirs(ctx) {
  if (ctx.platform === 'win32') {
    const lad = ctx.env.LOCALAPPDATA || path.join(ctx.home, 'AppData', 'Local');
    return [
      ['npm', path.join(lad, 'npm-cache')],
      ['pip', path.join(lad, 'pip', 'cache')],
      ['cargo', path.join(ctx.home, '.cargo', 'registry')],
    ];
  }
  return [
    ['npm', path.join(ctx.home, '.npm')],
    ['pip', path.join(ctx.home, '.cache', 'pip')],
    ['cargo', path.join(ctx.home, '.cargo', 'registry')],
  ];
}

// Recursive directory size in bytes; absent dirs count as 0. `budget` is
// shared state across the whole measurement: once ctx.now() says the total
// budget is gone, the walk stops where it stands — the caller reports the
// number as a partial, lower-bound result ("≥").
function dirSize(ctx, dir, budget) {
  let entries;
  try {
    entries = ctx.fs.readdirSync(dir);
  } catch {
    return 0;
  }
  if (!budget.over && ctx.now() - budget.startedAt > BUDGET_MS) budget.over = true;
  if (budget.over) return 0;
  let total = 0;
  for (const entry of entries) {
    const p = path.join(dir, entry);
    if (!budget.over && ctx.now() - budget.startedAt > BUDGET_MS) budget.over = true;
    if (budget.over) break; // the count so far is a lower bound
    let st;
    try {
      st = ctx.statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) total += dirSize(ctx, p, budget);
    else if (st.isFile()) total += Number(st.size) || 0;
  }
  return total;
}

async function run(ctx) {
  const findings = [];

  // ── free space on the config-dir volume ─────────────────────────────
  let st = null;
  try {
    st = await ctx.statfs(ctx.configDir);
  } catch { /* reported as info below — a missing statfs is not a failure */ }
  if (!st || st.bavail === undefined || st.bsize === undefined) {
    findings.push(finding(ID, 'env', 'info',
      'Free disk space could not be determined (statfs unavailable for the config dir)'));
  } else if (Number(st.bavail) * Number(st.bsize) < FREE_MIN_BYTES) {
    findings.push(finding(ID, 'env', 'warn',
      `Low disk space: ${formatBytes(Number(st.bavail) * Number(st.bsize))} free on the volume of ${ctx.configDir} (below ${formatBytes(FREE_MIN_BYTES)})`));
  } else {
    findings.push(finding(ID, 'env', 'ok',
      `${formatBytes(Number(st.bavail) * Number(st.bsize))} free on the volume of the config dir (${ctx.configDir})`));
  }

  // ── npm / pip / cargo caches ────────────────────────────────────────
  // The size walk runs under ONE total budget, checked per walked file: a
  // single huge cache is abandoned mid-walk, everything after it (and the
  // rest of the current cache) is reported as "≥" — a partial, lower-bound
  // result — instead of blocking the scan on a huge cache.
  const budget = { startedAt: ctx.now(), over: false };
  const parts = [];
  let total = 0;
  let partial = false;
  for (const [name, dir] of cacheDirs(ctx)) {
    const size = dirSize(ctx, dir, budget);
    total += size;
    parts.push(budget.over
      ? `${name}: ≥ ${formatBytes(size)} (measurement budget exceeded)`
      : `${name} ${formatBytes(size)} (${dir})`);
    partial = partial || budget.over;
  }
  const cacheLine = `Package-manager caches: ${partial ? '≥ ' : ''}${formatBytes(total)} total — ${parts.join(', ')}`;
  if (total > CACHE_MAX_BYTES) {
    findings.push(finding(ID, 'env', 'warn', `${cacheLine} (above ${formatBytes(CACHE_MAX_BYTES)})`,
      'npm cache clean --force'));
  } else {
    findings.push(finding(ID, 'env', 'ok', cacheLine));
  }

  return findings;
}

module.exports = { ID, run };
