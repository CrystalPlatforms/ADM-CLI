const fs = require('fs');
const path = require('path');
const os = require('os');

// Where the portable bundle lives and how this ADM was installed (untangle
// #54: moved from src/upgrade — stable platform facts must not live inside
// the most volatile module (network + atomic swap), and doctor needs them
// without importing the updater).
//
// Bundle layout (the same knowledge scripts/installer.sh and install.ps1
// write — those keep their own copies in sh/ps1, they run before any JS):
//   <admHome>/app/package.json            — the bundle marker
//   <admHome>/app/bin/adm                 — the entry point
//   <admHome>/runtime/{bin/node,node.exe} — the private Node runtime

// The bundle lives in ~/.adm (unix) or %LOCALAPPDATA%\adm (win32).
// ADM_HOME overrides both (same var the installers honor).
function admHomeDir({ env = process.env, home = os.homedir(), platform = process.platform } = {}) {
  if (env.ADM_HOME) return env.ADM_HOME;
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'adm');
  return path.join(home, '.adm');
}

// Detects how this ADM was installed. Explicit ADM_CHANNEL wins (tests /
// edge cases), then the on-disk layout: the bundle marker is
// <admHome>/app/package.json — npm installs never create that.
function detectChannel(opts = {}) {
  const env = opts.env || process.env;
  const admHome = opts.admHome || admHomeDir(opts);
  const fsMod = opts.fs || fs;

  if (env.ADM_CHANNEL === 'npm') return { channel: 'npm', admHome };
  if (env.ADM_CHANNEL === 'bundle') return { channel: 'bundle', admHome };

  const appPkg = path.join(admHome, 'app', 'package.json');
  try {
    fsMod.accessSync(appPkg);
    return { channel: 'bundle', admHome };
  } catch {
    return { channel: 'npm', admHome };
  }
}

module.exports = { admHomeDir, detectChannel };
