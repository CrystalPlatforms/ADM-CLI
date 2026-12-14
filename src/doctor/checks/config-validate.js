const path = require('path');
const { finding, editCommand } = require('../util');
const { findExecutable } = require('../../platform/path-lookup');
const { readRegistryFile } = require('../../config/registry');

// Check 3 (faza 2, #50 — scalony w fazie 4, #52): config + registry data
// integrity. PRD test #3 (US7) as ONE registry entry:
//   config.json — missing → ✓ (defaults in use); unreadable / invalid JSON
//                 → ✗ + fixCommand pointing at the file; unknown keys → info
//                 (frozen classification: unknown keys never raise severity)
//   installed.json — missing / empty → ✓; corrupt → ✗ (same data-integrity
//                 class); an entry whose binary is missing from PATH → ✗ per
//                 tool with `adm tools install <id>` as the fixCommand
//
// All findings share this check's id (one registry entry per PRD test).
//
// Known config keys = what ADM itself writes: cleanedAt (legacy cleanup
// marker), git (wizard git step), dotfiles (dotfiles sync).

const ID = 'config-validate';

const KNOWN_KEYS = ['cleanedAt', 'git', 'dotfiles'];

async function run(ctx) {
  const config = await validateConfig(ctx);
  const installed = await validateInstalled(ctx);
  return [...config, ...installed];
}

async function validateConfig(ctx) {
  const file = path.join(ctx.configDir, 'config.json');
  let raw;
  try {
    raw = ctx.fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      return [finding(ID, 'install', 'ok', 'config.json absent — defaults in use')];
    }
    return [finding(ID, 'install', 'error',
      `config.json is not readable (${file}): ${e && e.message ? e.message : e}`,
      editCommand(ctx.platform, file))];
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return [finding(ID, 'install', 'error',
      `config.json is not valid JSON (${file}): ${e && e.message ? e.message : e}`,
      editCommand(ctx.platform, file))];
  }

  const findings = [finding(ID, 'install', 'ok', 'config.json is valid')];
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const unknown = Object.keys(parsed).filter(k => !KNOWN_KEYS.includes(k));
    if (unknown.length > 0) {
      findings.push(finding(ID, 'install', 'info',
        `config.json uses keys ADM does not know (ignored): ${unknown.join(', ')}`));
    }
  }
  return findings;
}

async function validateInstalled(ctx) {
  const file = path.join(ctx.configDir, 'installed.json');
  const res = readRegistryFile({ fs: ctx.fs, configDir: ctx.configDir });
  if (!res.ok) {
    if (res.reason === 'missing') {
      return [finding(ID, 'install', 'ok', 'No ADM-managed tools registered (installed.json absent)')];
    }
    if (res.reason === 'invalid-json') {
      const e = res.error;
      return [finding(ID, 'install', 'error',
        `installed.json is not valid JSON (${file}): ${e && e.message ? e.message : e}`,
        editCommand(ctx.platform, file))];
    }
    return [finding(ID, 'install', 'error',
      `installed.json has an unexpected shape (expected an array of entries): ${file}`,
      editCommand(ctx.platform, file))];
  }

  const entries = res.entries.filter(e => e && e.id);

  if (entries.length === 0) {
    return [finding(ID, 'install', 'ok', 'No ADM-managed tools registered (installed.json is empty)')];
  }

  const findings = [];
  const missing = [];
  for (const entry of entries) {
    const binPath = findExecutable(entry.id, {
      env: ctx.env,
      platform: ctx.platform,
      statSync: ctx.statSync,
      accessSync: ctx.accessSync,
      readdirSync: ctx.readdirSync,
    });
    if (!binPath) missing.push(entry.id);
  }
  for (const id of missing) {
    findings.push(finding(ID, 'install', 'error',
      `Registered tool has no binary on PATH: ${id}`,
      `adm tools install ${id}`));
  }
  if (missing.length === 0) {
    findings.push(finding(ID, 'install', 'ok',
      `${entries.length} ADM-managed tool${entries.length === 1 ? '' : 's'}: all binaries found on PATH`));
  }
  return findings;
}

module.exports = { ID, run, KNOWN_KEYS };
