const fs = require('fs');
const path = require('path');
const { CURL_INSTALL, IRM_INSTALL } = require('../upgrade');

// Shared helpers for the doctor checks (plans/adm-doctor.md, v0.5.0).
// Checks stay independent: each one builds its own findings from ctx.

// Finding factory for the frozen report schema: fixCommand is included only
// when provided (it is an optional schema field).
function finding(id, scope, severity, message, fixCommand) {
  const f = { id, scope, severity, message };
  if (fixCommand !== undefined) f.fixCommand = fixCommand;
  return f;
}

// Delete command for leftover files/dirs, ready to paste into a terminal.
function rmCommand(platform, paths, { recursive = false } = {}) {
  const quoted = paths.map(p => `"${p}"`);
  if (platform === 'win32') {
    return `Remove-Item${recursive ? ' -Recurse' : ''} -Force ${quoted.join(', ')}`;
  }
  return `rm${recursive ? ' -rf' : ''} ${quoted.join(' ')}`;
}

// Open-a-file command for a broken config the user must fix by hand.
function editCommand(platform, file) {
  return platform === 'win32' ? `notepad "${file}"` : `nano "${file}"`;
}

// Reinstall hint (npm-era installs / missing app): the portable-bundle
// one-liner for the platform.
function reinstallCommand(platform) {
  return platform === 'win32' ? IRM_INSTALL : CURL_INSTALL;
}

// The private Node binary of the portable bundle.
function runtimeNodePath(admHome, platform) {
  return platform === 'win32'
    ? path.join(admHome, 'runtime', 'node.exe')
    : path.join(admHome, 'runtime', 'bin', 'node');
}

// The runtime directories that must NEVER appear in the user PATH (leak).
function runtimeDirCandidates(admHome, platform) {
  const dirs = [path.join(admHome, 'runtime')];
  if (platform !== 'win32') dirs.push(path.join(admHome, 'runtime', 'bin'));
  return dirs;
}

// Launcher candidates in install order (install.ps1 prefers the committed
// exe and only older bundles carry the generated adm.cmd).
function launcherCandidates(binDir, platform) {
  if (platform === 'win32') {
    return [path.join(binDir, 'adm.exe'), path.join(binDir, 'adm.cmd')];
  }
  return [path.join(binDir, 'adm')];
}

// First existing launcher or null (fs: sync fs module).
function findLauncher(fsMod, binDir, platform) {
  for (const candidate of launcherCandidates(binDir, platform)) {
    try {
      fsMod.accessSync(candidate);
      return candidate;
    } catch { /* next */ }
  }
  return null;
}

// Expected private-runtime major version: the app's engines requirement
// ("freezes" the >= 20 contract of package.json). Defaults to 20 when the
// app dir is unreadable (the bundle check reports that separately).
function expectedRuntimeMajor(fsMod, admHome) {
  try {
    const pkg = JSON.parse(fsMod.readFileSync(path.join(admHome, 'app', 'package.json'), 'utf8'));
    const m = String((pkg.engines && pkg.engines.node) || '').match(/(\d+)/);
    if (m) return Number(m[1]);
  } catch { /* fall through */ }
  return 20;
}

// The PATH VALUE's grammar decides its separators (same contract as
// inventory.findOnPath): a Windows-style value splits on ';' and joins
// dir+file with '\', a POSIX value splits on ':' and joins with '/'. Tests
// fake platform 'linux' on a Windows host — host path.join must not leak in.
function pathGrammar(rawPath, platform) {
  const windowsStyle = rawPath.includes(';') || /^[A-Za-z]:/.test(rawPath);
  return {
    entrySep: windowsStyle ? ';' : ':',
    fileSep: windowsStyle ? '\\' : (platform === 'win32' ? path.sep : '/'),
    windowsStyle,
  };
}

// PATH split by the value's own grammar; empty segments dropped.
function splitPathEntries(env, platform) {
  const raw = String(env.PATH || env.Path || '');
  return raw.split(pathGrammar(raw, platform).entrySep).map(s => s.trim()).filter(Boolean);
}

// Case + separator normalization for PATH/dir comparison (Windows is
// case-insensitive and mixes separators).
function normalizeDir(dir, platform) {
  const p = String(dir || '').replace(/[\\/]+$/, '').replace(/\\/g, '/');
  return platform === 'win32' ? p.toLowerCase() : p;
}

module.exports = {
  finding,
  rmCommand,
  editCommand,
  reinstallCommand,
  runtimeNodePath,
  runtimeDirCandidates,
  launcherCandidates,
  findLauncher,
  expectedRuntimeMajor,
  splitPathEntries,
  pathGrammar,
  normalizeDir,
};
