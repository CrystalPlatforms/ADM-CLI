const path = require('path');
const {
  finding,
  reinstallCommand,
  runtimeNodePath,
  findLauncher,
  expectedRuntimeMajor,
} = require('../util');

// Check 1 (faza 1, #49): completeness of the portable bundle —
// launcher + app + private runtime present, runtime version consistent with
// the app's engines requirement. Any missing part / version mismatch → ✗
// with a ready fixCommand (`adm upgrade` / reinstall hint).
//
// Pre-v3 installs (npm channel) have no bundle by design → info ("nie
// dotyczy"), neutral for the exit code (frozen classification).

const ID = 'bundle-integrity';

async function run(ctx) {
  if (ctx.channel === 'npm') {
    return [finding(ID, 'install', 'info',
      'ADM was installed via npm — the portable bundle is not used, bundle checks do not apply',
      reinstallCommand(ctx.platform))];
  }

  const findings = [];

  // ── app ────────────────────────────────────────────────────────────
  const appPkgPath = path.join(ctx.admHome, 'app', 'package.json');
  let appVersion = null;
  try {
    const pkg = JSON.parse(ctx.fs.readFileSync(appPkgPath, 'utf8'));
    if (pkg && typeof pkg.version === 'string') appVersion = pkg.version;
  } catch { /* reported below */ }
  if (!appVersion) {
    findings.push(finding(ID, 'install', 'error',
      `ADM app missing or unreadable: ${appPkgPath}`,
      reinstallCommand(ctx.platform)));
  }
  const appBin = path.join(ctx.admHome, 'app', 'bin', 'adm');
  if (!exists(ctx.fs, appBin)) {
    findings.push(finding(ID, 'install', 'error',
      `ADM app entry point missing: ${appBin}`,
      reinstallCommand(ctx.platform)));
  }

  // ── private runtime ────────────────────────────────────────────────
  const nodeBin = runtimeNodePath(ctx.admHome, ctx.platform);
  const runtimePresent = exists(ctx.fs, nodeBin);
  if (!runtimePresent) {
    findings.push(finding(ID, 'install', 'error',
      `Private Node runtime missing: ${nodeBin}`,
      'adm upgrade'));
  }

  // ── launcher ───────────────────────────────────────────────────────
  const launcher = findLauncher(ctx.fs, ctx.binDir, ctx.platform);
  if (!launcher) {
    findings.push(finding(ID, 'install', 'error',
      `Launcher missing in ${ctx.binDir} (expected adm.exe / adm.cmd on Windows, adm elsewhere)`,
      'adm upgrade'));
  }

  // ── version consistency: runtime satisfies the app's engines ───────
  if (runtimePresent && appVersion) {
    const expected = expectedRuntimeMajor(ctx.fs, ctx.admHome);
    const got = await runtimeVersion(nodeBin, ctx);
    if (!got) {
      findings.push(finding(ID, 'install', 'error',
        `Cannot determine the private runtime version (${nodeBin})`,
        'adm upgrade'));
    } else if (got.major < expected) {
      findings.push(finding(ID, 'install', 'error',
        `Private runtime version mismatch: node v${got.raw} does not satisfy the app requirement (node >= ${expected})`,
        'adm upgrade'));
    }
  }

  if (findings.length === 0) {
    findings.push(finding(ID, 'install', 'ok',
      `Bundle complete: launcher, app and private runtime present (ADM v${appVersion})`));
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

// `node --version` through the injected exec (mocked in tests — repo
// convention: no real child processes unless the caller provides one).
async function runtimeVersion(nodeBin, ctx) {
  try {
    const { stdout } = await ctx.exec(nodeBin, ['--version'], { timeout: 5000 });
    const m = String(stdout || '').match(/v?(\d+)\.\d+\.\d+/);
    if (!m) return null;
    return { major: Number(m[1]), raw: String(stdout).trim().replace(/^v/, '') };
  } catch {
    return null;
  }
}

module.exports = { ID, run };
