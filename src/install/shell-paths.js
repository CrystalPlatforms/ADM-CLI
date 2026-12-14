const fs = require('fs');
const path = require('path');
const os = require('os');

// Idempotent writer of PATH entries into shell rc files (#29, #31).
//
// Contract:
//   - writes to the rc of the CURRENT shell (bash → .bashrc, zsh → .zshrc …)
//   - double run = zero duplicates (marker is replaced, not appended)
//   - cleans old ADM markers from any previous version (v0.2 included)

// Every marker string ADM has ever written into rc files. Cleaning removes
// every line containing any of them; `upsertRcEntry` re-adds only the current
// marker + entry pair.
const ADM_RC_MARKERS = ['# adm-cli', 'adm completion', 'adm-cli npm path'];

// Canonical managed entries: marker line + the PATH line appended after it.
// Keys are purposes; both entries are cleaned from any rc we touch.
const RC_ENTRIES = {
  'npm-global': {
    marker: '# adm-cli npm path',
    line: 'export PATH="$HOME/.npm-global/bin:$PATH"',
  },
  launcher: {
    marker: '# adm-cli',
    line: 'export PATH="$HOME/.local/bin:$PATH"',
  },
};

function entryFor(entry) {
  if (typeof entry === 'string') {
    const def = RC_ENTRIES[entry];
    if (!def) throw new Error(`unknown rc entry "${entry}" — valid: ${Object.keys(RC_ENTRIES).join(', ')}`);
    return def;
  }
  return entry; // { marker, line } custom pair
}

// Builds the managed block ("marker\nline") for an entry.
function entryBlock(entry) {
  const def = entryFor(entry);
  return `${def.marker}\n${def.line}`;
}

// Lines this module considers "managed by ADM" for any entry: the marker
// lines of ANY ADM version plus every canonical PATH line. Removing them
// before appending is what makes old markers disappear on the way.
function managedLines(entry) {
  const def = entryFor(entry);
  const lines = [...ADM_RC_MARKERS];
  for (const key of Object.keys(RC_ENTRIES)) {
    lines.push(RC_ENTRIES[key].line);
  }
  lines.push(def.line);
  return lines;
}

// Reads an rc file; returns '' when missing (fresh machine).
function readRc(rcPath, readFile) {
  try {
    return readFile(rcPath, 'utf8');
  } catch {
    return '';
  }
}

// Upserts the entry block into the rc file.
//   rcFile — basename in home (".bashrc") or an absolute path; null → no rc
//            known for this shell → { changed: false, reason: 'no-rc-file' }.
// Returns { changed, rcFile, removed } (removed = ADM-managed lines cleaned).
function upsertRcEntry(opts = {}) {
  const {
    rcFile,
    entry,
    home = os.homedir(),
    readFile = fs.readFileSync,
    writeFile = fs.writeFileSync,
    existsSync = fs.existsSync,
  } = opts;

  if (!rcFile) return { changed: false, rcFile: null, removed: 0, reason: 'no-rc-file' };

  const rcPath = path.isAbsolute(rcFile) ? rcFile : path.join(home, rcFile);
  const def = entryFor(entry);
  const original = readRc(rcPath, readFile);
  const lines = original.split('\n');

  const strip = managedLines(entry);
  const kept = lines.filter(line => !strip.some(s => line.trim() === s.trim() || line.includes(s)));
  const removed = lines.length - kept.length;

  // Drop leading/trailing blank lines left over by removals, keep body intact.
  const body = kept.join('\n').replace(/\n{3,}$/, '\n\n').replace(/^\n+/, '');
  const block = entryBlock(entry);
  const content = body ? `${body.replace(/\n+$/, '')}\n\n${block}\n` : `${block}\n`;

  const unchanged = original === content;
  if (!unchanged) {
    if (!existsSync(path.dirname(rcPath))) {
      return { changed: false, rcFile: rcPath, removed, reason: 'no-home-dir' };
    }
    writeFile(rcPath, content, 'utf8');
  }
  return { changed: !unchanged, rcFile: rcPath, removed };
}

// The launcher install dir per platform: where the installers put `adm` and
// the rc entries point at (~/.local/bin on Unix, WindowsApps on Windows).
// scripts/installer.sh and scripts/install.ps1 carry the same knowledge in
// their own language (they run before any JS exists) — keep the three in step.
function defaultBinDir(env = process.env, home = os.homedir(), platform = process.platform) {
  if (env.ADM_BIN_DIR) return env.ADM_BIN_DIR;
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'Microsoft', 'WindowsApps');
  }
  return path.join(home, '.local', 'bin');
}

module.exports = { upsertRcEntry, RC_ENTRIES, ADM_RC_MARKERS, entryBlock, defaultBinDir };
