const fs = require('fs');
const path = require('path');

// The one PATH walk of the repo (untangle #54). It replaces three copies that
// had already drifted on Windows app-execution aliases and .ps1 handling:
//   - pkg/managers.binaryAvailable   (stat+access, WindowsApps readdir fallback)
//   - tools/inventory.findOnPath     (access authority, stat-failure tolerance)
//   - doctor/checks/shadowing probe  (access+stat only — blind to aliases/.ps1)
//
// Semantics:
//   - The PATH VALUE decides its own grammar — not the (possibly injected)
//     platform: tests may fake platform 'linux' on a Windows host while the
//     env keeps a Windows PATH ('C:\…;D:\…'). Splitting that on ':' would cut
//     drive letters off and every lookup would miss (windows-latest CI).
//   - ACCESS is the authority; statSync().isFile() filters directories that
//     merely share the binary's name.
//   - A stat failure with code EACCES is a Windows app-execution alias
//     (winget.exe is an APPEXECLINK reparse point): the reachable candidate
//     wins. Any other stat error means genuinely absent — except in
//     WindowsApps directories, where a readdir listing of the alias names
//     is the fallback (fs.stat and fs.access can both miss there).
//   - win32 candidates try '', '.exe', '.cmd', '.bat' and '.ps1'.

// The PATH VALUE's grammar decides its separators: a Windows-style value
// splits on ';' and joins dir+file with '\', a POSIX value splits on ':'
// and joins with '/'. Host path.join must not leak in.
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

const WIN32_EXTS = ['', '.exe', '.cmd', '.bat', '.ps1'];

function walkSetup(binName, opts = {}) {
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const walk = {
    env,
    platform,
    statSync: opts.statSync || fs.statSync,
    accessSync: opts.accessSync || fs.accessSync,
    readdirSync: opts.readdirSync || fs.readdirSync,
  };
  const rawPath = String(env.PATH || env.Path || '');
  const grammar = pathGrammar(rawPath, platform);
  const dirs = [...new Set(rawPath.split(grammar.entrySep).map(s => s.trim()).filter(Boolean))];
  const exts = platform === 'win32' ? WIN32_EXTS : [''];
  return { binName, walk, grammar, dirs, exts };
}

// Windows app-execution aliases live exclusively in dirs named WindowsApps.
function aliasesFor(dir, walk) {
  if (walk.platform === 'win32' && path.win32.basename(dir) === 'WindowsApps') {
    try {
      return new Set(walk.readdirSync(dir));
    } catch {
      return null; // unreadable dir — no alias fallback
    }
  }
  return null;
}

function candidateOk(setup, dir, dirAliases, ext) {
  const aliasListed = () => dirAliases !== null && dirAliases.has(`${setup.binName}${ext}`);
  const candidate = `${dir}${setup.grammar.fileSep}${setup.binName}${ext}`;
  try {
    setup.walk.accessSync(candidate);
  } catch {
    return aliasListed();
  }
  try {
    const st = setup.walk.statSync(candidate);
    if (st && typeof st.isFile === 'function' && !st.isFile()) return false;
  } catch (e) {
    if (e && e.code === 'EACCES') return true; // app-execution alias: access passed
    return aliasListed();
  }
  return true;
}

// First executable candidate for a binary name on PATH, or null.
function findExecutable(binName, opts = {}) {
  const setup = walkSetup(binName, opts);
  for (const dir of setup.dirs) {
    const dirAliases = aliasesFor(dir, setup.walk);
    for (const ext of setup.exts) {
      if (candidateOk(setup, dir, dirAliases, ext)) {
        return `${dir}${setup.grammar.fileSep}${binName}${ext}`;
      }
    }
  }
  return null;
}

// Every PATH directory (first hit per directory, PATH order) that resolves
// the binary name — the shadowing check's input.
function findAllExecutables(binName, opts = {}) {
  const setup = walkSetup(binName, opts);
  const hits = [];
  for (const dir of setup.dirs) {
    const dirAliases = aliasesFor(dir, setup.walk);
    for (const ext of setup.exts) {
      if (candidateOk(setup, dir, dirAliases, ext)) {
        hits.push(`${dir}${setup.grammar.fileSep}${binName}${ext}`);
        break;
      }
    }
  }
  return hits;
}

module.exports = { findExecutable, findAllExecutables, splitPathEntries, pathGrammar };
