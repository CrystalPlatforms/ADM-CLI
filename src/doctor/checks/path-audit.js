const fs = require('fs');
const path = require('path');
const { finding, normalizeDir } = require('../util');
const { splitPathEntries } = require('../../platform/path-lookup');
const { ADM_RC_MARKERS } = require('../../install/shell-paths');
const { RC_FILES, PS_PROFILE_FILES } = require('../../platform/shell');

// Check 6 (faza 3, #51): PATH audit — three independent symptoms, three
// separate findings, each with its location:
//   1. duplicate PATH entries → ⚠ (per duplicated dir, with the count)
//   2. directories that do not exist → ⚠ (per dead dir)
//   3. adm PATH markers in multiple rc files → ⚠ (all file locations)
// Clean PATH → one ✓. Read-only: rc files are only read, never modified.

const ID = 'path-audit';

// rc files that may legitimately carry adm entries — the shell module's map
// (Unix) and the installer-wired PowerShell profiles (Windows first-class).
const UNIX_RC_FILES = Object.values(RC_FILES);
const WIN_RC_FILES = PS_PROFILE_FILES.map(segs => path.join(...segs));

async function run(ctx) {
  const fsMod = ctx.fs;
  const entries = splitPathEntries(ctx.env, ctx.platform);
  const findings = [];

  // ── duplicates ─────────────────────────────────────────────────────
  const counts = new Map(); // normalized → { dir, count }
  for (const dir of entries) {
    const key = normalizeDir(dir, ctx.platform);
    const hit = counts.get(key);
    if (hit) hit.count += 1;
    else counts.set(key, { dir, count: 1 });
  }
  for (const { dir, count } of counts.values()) {
    if (count > 1) {
      findings.push(finding(ID, 'env', 'warn',
        `PATH contains a duplicate entry (${count}×): ${dir}`));
    }
  }

  // ── dead directories ───────────────────────────────────────────────
  const unique = [...counts.values()].map(v => v.dir);
  for (const dir of unique) {
    try {
      fsMod.statSync(dir);
    } catch {
      findings.push(finding(ID, 'env', 'warn',
        `PATH contains a directory that does not exist: ${dir}`));
    }
  }

  // ── adm entries declared in multiple rc files ──────────────────────
  const rcPaths = rcCandidates(ctx.home, ctx.platform)
    .filter(p => fileHasAdmMarker(fsMod, p));
  if (rcPaths.length > 1) {
    findings.push(finding(ID, 'env', 'warn',
      `adm PATH entries declared in multiple rc files: ${rcPaths.join(', ')}`));
  }

  if (findings.length === 0) {
    findings.push(finding(ID, 'env', 'ok',
      'PATH audit clean: no duplicates, no dead directories, adm entries in one rc file'));
  }
  return findings;
}

function rcCandidates(home, platform) {
  const list = platform === 'win32' ? WIN_RC_FILES : UNIX_RC_FILES;
  return list.map(rel => path.join(home, rel));
}

function fileHasAdmMarker(fsMod, file) {
  let content;
  try {
    content = fsMod.readFileSync(file, 'utf8');
  } catch {
    return false;
  }
  return ADM_RC_MARKERS.some(marker => content.includes(marker));
}

module.exports = { ID, run };
