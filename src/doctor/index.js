const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { getVersion } = require('../commands/version');
const { configDir: defaultConfigDir } = require('../config');
const { detectChannel, admHomeDir } = require('../upgrade');
const { CHECKS } = require('./registry');
const { runChecks } = require('./runner');
const { buildReport, exitCodeFor, serializeJson, usageEnvelope, renderTerminal } = require('./report');
const { writeDoctorLast } = require('./persist');

// `adm doctor` (v0.5.0, plans/adm-doctor.md): read-only health scan of the
// ADM bundle, the installed-tool registry and the shell environment.
//
//   adm doctor             full scan (all registry checks)
//   adm doctor --install   install-scope checks only
//   adm doctor --env       env-scope checks only
//   adm doctor --json      single JSON document on stdout (frozen schema)
//
// Both scope flags together = full scan (union). `--json` prints NOTHING but
// the report; doctor-last.json (config dir) always stores the same text.
// Exit codes: 0 clean · 1 ⚠ found · 2 ✗ found (usage errors: exit 1 + flag
// enumeration on stderr, plus a usage envelope on stdout when --json is set).

const VALID_FLAGS = ['--install', '--env', '--json'];

async function runDoctor(argv = [], deps = {}) {
  const log = deps.log || (s => process.stdout.write(s + '\n'));
  const err = deps.err || (s => process.stderr.write(s + '\n'));

  // ── flags ───────────────────────────────────────────────────────────
  const wantsJson = argv.includes('--json');
  const unknown = argv.filter(f => !VALID_FLAGS.includes(f));
  if (unknown.length > 0) {
    const message = `Unknown flag for "doctor": ${unknown.join(', ')}`;
    err([
      message,
      '',
      'Valid flags:',
      '  --install   run only the install-scope checks',
      '  --env       run only the env-scope checks',
      '  --json      print the report as a single JSON document on stdout',
    ].join('\n'));
    // Parsers: the envelope (field `error`) only when --json was requested.
    if (wantsJson) log(usageEnvelope(message, VALID_FLAGS));
    return 1;
  }

  const wantsInstall = argv.includes('--install');
  const wantsEnv = argv.includes('--env');
  const scope = wantsInstall && wantsEnv ? 'full' : wantsInstall ? 'install' : wantsEnv ? 'env' : 'full';

  // ── scan ────────────────────────────────────────────────────────────
  const ctx = buildContext(deps);
  const { findings, scanStartedAt, durationMs } =
    await runChecks(deps.checks || CHECKS, scope, ctx, { now: deps.now });

  const report = buildReport({
    admVersion: ctx.appVersion,
    platform: ctx.platform,
    scope,
    scanStartedAt,
    durationMs,
    findings,
  });

  // ── persist (always; the only disk write of the scan) ───────────────
  try {
    await writeDoctorLast(ctx.configDir, serializeJson(report));
  } catch (e) {
    err(`⚠ could not save doctor-last.json in ${ctx.configDir}: ${e && e.message ? e.message : e}`);
  }

  // ── output ──────────────────────────────────────────────────────────
  // log() appends the newline; serializeJson keeps it for doctor-last.json —
  // stdout and the file end up byte-identical (AC).
  if (wantsJson) log(JSON.stringify(report, null, 2));
  else log(renderTerminal(report));

  return exitCodeFor(report.summary);
}

// The dependency bundle handed to every check. Everything injectable —
// tests run against fixture dirs and mocked exec only (repo convention).
function buildContext(deps = {}) {
  const env = deps.env || process.env;
  const home = deps.home || os.homedir();
  const platform = deps.platform || process.platform;
  const fsMod = deps.fs || fs;
  const admHome = deps.admHome || admHomeDir({ env, home, platform });
  // The config module contract: ADM_CONFIG_DIR wins, then the override env
  // passed by the caller, then ~/.adm.
  const configDir = deps.configDir || env.ADM_CONFIG_DIR || defaultConfigDir();
  const binDir = deps.binDir || defaultBinDir(env, home, platform);
  return {
    fs: fsMod,
    env,
    home,
    platform,
    admHome,
    configDir,
    binDir,
    tmpDir: deps.tmpDir || os.tmpdir(),
    statSync: deps.statSync || fsMod.statSync,
    accessSync: deps.accessSync || fsMod.accessSync,
    readdirSync: fsMod.readdirSync,
    exec: deps.exec || defaultExec,
    fetch: deps.fetch || global.fetch,
    statfs: deps.statfs || defaultStatfs(fsMod),
    now: deps.now || Date.now,
    channel: deps.channel || detectChannel({ env, home, platform, fs: fsMod, admHome }).channel,
    appVersion: deps.version || getVersion(),
  };
}

function defaultBinDir(env, home, platform) {
  if (env.ADM_BIN_DIR) return env.ADM_BIN_DIR;
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'Microsoft', 'WindowsApps');
  }
  return path.join(home, '.local', 'bin');
}

function defaultExec(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { ...opts, encoding: 'utf8' }, (e, stdout, stderr) => {
      if (e) {
        e.stdout = stdout;
        e.stderr = stderr;
        reject(e);
      } else {
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    });
  });
}

// fs.promises.statfs (Node >= 20). A missing implementation surfaces as the
// disk-cache check's info line, never as a scan failure.
function defaultStatfs(fsMod) {
  return p => fsMod.promises.statfs(p);
}

module.exports = { runDoctor, buildContext, VALID_FLAGS };
