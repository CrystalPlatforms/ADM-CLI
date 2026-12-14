const path = require('path');
const { splitPathEntries } = require('../../platform/path-lookup');
const {
  finding,
  runtimeNodePath,
  runtimeDirCandidates,
  expectedRuntimeMajor,
  normalizeDir,
} = require('../util');

// Check 5 (faza 2, #50): private Node runtime health —
//   runs and satisfies the app's engines requirement → ✓ (reports the version)
//   crash / not a node binary / too old → ✗ + `adm upgrade`
//   runtime dir leaked into the user PATH → ⚠ (it shadows the system node)
//
// Symptoms stay unduplicated: a MISSING runtime is layout — reported by the
// bundle check — so this check only notes it as info. Exec goes through the
// injected ctx.exec (mocked in tests; repo convention: no real children).

const ID = 'private-node';

async function run(ctx) {
  if (ctx.channel === 'npm') {
    return [finding(ID, 'install', 'info',
      'ADM was installed via npm — there is no private Node runtime, this check does not apply')];
  }

  const nodeBin = runtimeNodePath(ctx.admHome, ctx.platform);
  if (!exists(ctx.fs, nodeBin)) {
    return [finding(ID, 'install', 'info',
      `Private Node runtime not present (${nodeBin}) — absence is reported by the bundle check`)];
  }

  const findings = [];

  // ── runnability + version ──────────────────────────────────────────
  let crashed = null;
  let version = null;
  try {
    const { stdout } = await ctx.exec(nodeBin, ['--version'], { timeout: 5000 });
    const m = String(stdout || '').match(/v(\d+)\.\d+\.\d+/);
    version = m
      ? { major: Number(m[1]), raw: String(stdout).trim().replace(/^v/, '') }
      : null;
  } catch (e) {
    crashed = e;
  }

  if (crashed) {
    const reason = crashed.message ? crashed.message.split('\n')[0] : String(crashed);
    findings.push(finding(ID, 'install', 'error',
      `Private Node runtime crashes: ${nodeBin} (${reason})`,
      'adm upgrade'));
  } else if (!version) {
    findings.push(finding(ID, 'install', 'error',
      `Private runtime binary does not report a Node version: ${nodeBin}`,
      'adm upgrade'));
  } else {
    const expected = expectedRuntimeMajor(ctx.fs, ctx.admHome);
    if (version.major >= expected) {
      findings.push(finding(ID, 'install', 'ok',
        `Private Node runtime works (node v${version.raw})`));
    } else {
      findings.push(finding(ID, 'install', 'error',
        `Private Node runtime is too old: node v${version.raw}, the app requires node >= ${expected}`,
        'adm upgrade'));
    }
  }

  // ── leak into the user PATH ────────────────────────────────────────
  const runtimeDirs = runtimeDirCandidates(ctx.admHome, ctx.platform).map(d => normalizeDir(d, ctx.platform));
  const leaked = splitPathEntries(ctx.env, ctx.platform)
    .find(dir => runtimeDirs.includes(normalizeDir(dir, ctx.platform)));
  if (leaked) {
    findings.push(finding(ID, 'install', 'warn',
      `Private runtime directory leaks into PATH: ${leaked} — its node shadows the system one`));
  }

  return findings;
}

function exists(fsMod, p) {
  try {
    fsMod.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

module.exports = { ID, run };
