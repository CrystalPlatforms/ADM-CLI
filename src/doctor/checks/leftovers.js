const path = require('path');
const { finding, rmCommand } = require('../util');

// Check 2 (faza 2, #50): leftovers from older ADM versions —
//   1. tokens.enc (v0.1/v0.2 AI-era file)         → ⚠ + delete command
//   2. ai-knowledge.json (same era)               → ⚠ + delete command
//   3. upgrade backup/temp dirs (app.bak-*, runtime.bak-*, adm-upgrade-*)
//      → ⚠ (one finding listing all) + recursive delete command
// A clean fixture gets a single ✓.

const ID = 'leftovers';

const LEGACY_FILES = ['tokens.enc', 'ai-knowledge.json'];
const BACKUP_DIR = /^(app|runtime)\.bak-\d+$/;
const TMP_DIR = /^adm-upgrade-/;

async function run(ctx) {
  const findings = [];
  let found = false;

  // ── legacy files in the config dir ─────────────────────────────────
  const legacyPaths = [];
  for (const name of LEGACY_FILES) {
    const p = path.join(ctx.configDir, name);
    if (exists(ctx.fs, p)) legacyPaths.push(p);
  }
  for (const p of legacyPaths) {
    found = true;
    findings.push(finding(ID, 'install', 'warn',
      `Leftover from an older ADM version: ${p}`,
      rmCommand(ctx.platform, [p])));
  }

  // ── upgrade backups (admHome) + temp dirs (tmp) ────────────────────
  const upgradeDirs = [
    ...listMatching(ctx.fs, ctx.admHome, BACKUP_DIR),
    ...listMatching(ctx.fs, ctx.tmpDir, TMP_DIR),
  ];
  if (upgradeDirs.length > 0) {
    found = true;
    findings.push(finding(ID, 'install', 'warn',
      `Upgrade leftovers (backup/temp dirs): ${upgradeDirs.join(', ')}`,
      rmCommand(ctx.platform, upgradeDirs, { recursive: true })));
  }

  if (!found) {
    findings.push(finding(ID, 'install', 'ok', 'No leftovers from older ADM versions'));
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

// Full paths of dir entries matching re; unreadable/missing dir → [].
function listMatching(fsMod, dir, re) {
  let names = [];
  try {
    names = fsMod.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter(n => re.test(n)).map(n => path.join(dir, n));
}

module.exports = { ID, run, LEGACY_FILES, BACKUP_DIR, TMP_DIR };
