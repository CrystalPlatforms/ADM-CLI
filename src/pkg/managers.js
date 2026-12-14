const { findExecutable } = require('../platform/path-lookup');

// ── THE package-manager model (untangle #54) ─────────────────────────────
// One table for everything that must change together when a manager is added
// or renamed: platform membership, binaries (action vs scan), verbs, the TUI
// group, the ecosystem provider and the probe priority. It replaced six
// unlinked tables (probe orders, MANAGER_PROVIDERS, ALL_METHODS, MANAGER_BIN,
// SYSTEM_MANAGERS_BY_PLATFORM, the hints SEARCH map).
//
//   platforms — where the manager is probed as a SYSTEM candidate
//   ecosystem — toolchain manager (gated by consent through its provider)
//   bin       — the binary that INSTALLS/REMOVES (apt → apt-get)
//   scanKey   — the id this manager is listed under by the scan/read side
//               (apt is probed via dpkg-query, dnf via rpm -qa) and the
//               `method` a registry entry may carry
//   probeBins — every binary that proves the manager exists (pip: pip/pip3)
//   provider  — the catalog tool that provisions this manager (consent)
//   install / update / remove / search — verb templates
//
// All commands are POSIX `sh` compatible — no /bin/bash hardcoding
// (Alpine, NixOS…). Adding a manager = one entry here.
const MANAGERS = {
  // — system managers: install route = the detected platform manager
  brew:   {
    platforms: ['darwin', 'linux'], group: 'brew', bin: 'brew', scanKey: 'brew',
    provider: { tool: 'homebrew', name: 'Homebrew' },
    install: p => `brew install ${p}`,
    update: p => `brew upgrade ${p}`,
    remove: p => `brew uninstall ${p}`,
    search: 'brew search',
  },
  apt:    {
    platforms: ['linux'], group: 'system', bin: 'apt-get', scanKey: 'dpkg',
    install: p => `sudo apt-get install -y ${p}`,
    update: p => `sudo apt install --only-upgrade ${p}`,
    remove: p => `sudo apt remove -y ${p}`,
    search: 'apt-cache search',
  },
  dnf:    {
    platforms: ['linux'], group: 'system', bin: 'dnf', scanKey: 'rpm',
    install: p => `sudo dnf install -y ${p}`,
    update: p => `dnf upgrade ${p}`,
    remove: p => `dnf remove -y ${p}`,
    search: 'dnf search',
  },
  pacman: {
    platforms: ['linux'], group: 'system', bin: 'pacman', scanKey: 'pacman',
    install: p => `sudo pacman -S --noconfirm ${p}`,
    update: p => `pacman -S ${p}`,
    remove: p => `pacman -R ${p}`,
    search: 'pacman -Ss',
  },
  zypper: {
    platforms: ['linux'], group: 'system', bin: 'zypper', scanKey: 'zypper',
    install: p => `sudo zypper install -y ${p}`,
    update: p => `zypper update ${p}`,
    remove: p => `zypper remove -y ${p}`,
    search: 'zypper search',
  },
  apk:    {
    platforms: ['linux'], group: 'system', bin: 'apk', scanKey: 'apk',
    install: p => `sudo apk add ${p}`,
    update: p => `apk upgrade ${p}`,
    remove: p => `apk del ${p}`,
    search: 'apk search',
  },
  winget: {
    platforms: ['win32'], group: 'system', bin: 'winget', scanKey: 'winget',
    install: p => `winget install --id ${p} --exact --accept-source-agreements --accept-package-agreements`,
    update: p => `winget upgrade --id ${p} --exact --accept-source-agreements --accept-package-agreements --disable-interactivity`,
    remove: p => `winget uninstall --id ${p} --exact --accept-source-agreements --disable-interactivity`,
    search: 'winget search',
  },
  choco:  {
    platforms: ['win32'], group: 'system', bin: 'choco', scanKey: 'choco',
    install: p => `choco install ${p} --yes`,
    update: p => `choco upgrade ${p} --yes`,
    remove: p => `choco uninstall -y ${p}`,
    search: 'choco search',
  },
  scoop:  {
    platforms: ['win32'], group: 'system', bin: 'scoop', scanKey: 'scoop',
    install: p => `scoop install ${p}`,
    update: p => `scoop update ${p}`,
    remove: p => `scoop uninstall ${p}`,
    search: 'scoop search',
  },

  // — ecosystem managers: toolchains that own their packages (npm install -g,
  // cargo install…). The builders keep the per-method install templates with
  // their @latest/name-mapping logic; these entries carry provider + actions.
  npm:    {
    ecosystem: true, platforms: null, group: 'npm', bin: 'npm', scanKey: 'npm',
    provider: { tool: 'node', name: 'Node.js' },
    update: p => `npm update -g ${p}`,
    remove: p => `npm uninstall -g ${p}`,
  },
  pip:    {
    ecosystem: true, platforms: null, group: 'pip', bin: 'pip3', scanKey: 'pip',
    probeBins: ['pip', 'pip3', 'python3'],
    provider: { tool: 'python3', name: 'Python' },
    update: p => `pip3 install -U ${p}`,
    remove: p => `pip3 uninstall -y ${p}`,
  },
  cargo:  {
    ecosystem: true, platforms: null, group: 'cargo', bin: 'cargo', scanKey: 'cargo',
    provider: { tool: 'rustup', name: 'Rust (rustup)' },
    update: p => `cargo install --force ${p}`,
    remove: p => `cargo uninstall ${p}`,
  },
  go:     {
    ecosystem: true, platforms: null, group: 'go', bin: 'go', scanKey: 'go',
    provider: { tool: 'go', name: 'Go' },
    update: p => `go install ${p}@latest`,
    remove: null, // no uninstall verb — go has none; removal deletes the binary
  },
  gem:    {
    ecosystem: true, platforms: null, group: 'system', bin: 'gem', scanKey: 'gem',
    provider: { tool: 'ruby', name: 'Ruby' },
  },
  composer: {
    ecosystem: true, platforms: null, group: 'system', bin: 'composer', scanKey: 'composer',
    provider: { tool: 'composer', name: 'PHP (Composer)' },
  },
  dotnet: {
    ecosystem: true, platforms: null, group: 'system', bin: 'dotnet', scanKey: 'dotnet',
    provider: { tool: 'dotnet', name: '.NET SDK' },
  },
};

const SUPPORTED_MANAGERS = Object.keys(MANAGERS);
const SYSTEM_MANAGERS = SUPPORTED_MANAGERS.filter(id => !MANAGERS[id].ecosystem);
const ECOSYSTEM_MANAGERS = SUPPORTED_MANAGERS.filter(id => MANAGERS[id].ecosystem);

// Probe priority per platform — most native first (PRD #42, C1).
const PLATFORM_MANAGER_ORDER = {
  linux: ['apt', 'dnf', 'pacman', 'zypper', 'apk'],
  darwin: ['brew'],
  win32: ['winget', 'choco', 'scoop'],
};

// Ecosystem probe: the binaries that prove each manager exists. pip counts
// when ANY of pip/pip3/python3 is on PATH (`python3 -m pip` is the builders'
// fallback; on Windows python3 is often a Store alias stub — builders use
// `python -m pip` there).
const ECOSYSTEM_BINS = Object.fromEntries(
  ECOSYSTEM_MANAGERS.map(id => [id, MANAGERS[id].probeBins || [MANAGERS[id].bin]])
);

// Resolves an id that may be a manager id OR a scan key (dpkg→apt, rpm→dnf).
// Registry entries and inventory rows use both vocabularies.
function managerFor(id) {
  if (MANAGERS[id]) return id;
  return SUPPORTED_MANAGERS.find(m => MANAGERS[m].scanKey === id) || null;
}

// The binary a manager's actions run (apt → apt-get). Null for unknown ids.
function managerBin(id) {
  const m = MANAGERS[managerFor(id)];
  return m ? m.bin : null;
}

// PATH walk for a single binary name. Pure fs — no exec, fast enough for
// dry-run planning, deterministic and testable via env override. Delegates to
// the one PATH walk (platform/path-lookup), which handles Windows
// app-execution aliases (winget.exe APPEXECLINK reparse points) and .ps1.
function binaryAvailable(binName, opts = {}) {
  return findExecutable(binName, opts) !== null;
}

// Is the manager actually reachable? Accepts a manager id or a scan key.
// Ecosystem managers are proven by ANY of their probe binaries (pip via
// python3 counts — #44). Unknown id → false.
function isManagerAvailable(name, opts = {}) {
  const id = managerFor(name);
  if (!id) return false;
  return (MANAGERS[id].probeBins || [MANAGERS[id].bin]).some(bin => binaryAvailable(bin, opts));
}

// Install command for a manager + package name, or null for unknown/verbless.
function installCommand(manager, pkgName) {
  const def = MANAGERS[manager];
  if (!def || !def.install) return null;
  return def.install(pkgName);
}

module.exports = {
  MANAGERS,
  SUPPORTED_MANAGERS,
  SYSTEM_MANAGERS,
  ECOSYSTEM_MANAGERS,
  PLATFORM_MANAGER_ORDER,
  ECOSYSTEM_BINS,
  managerFor,
  managerBin,
  binaryAvailable,
  isManagerAvailable,
  installCommand,
};
