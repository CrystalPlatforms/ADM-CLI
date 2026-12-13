const path = require('path');
const { finding, editCommand } = require('../util');
const { findOnPath } = require('../../tools/inventory');

// Check 4 (faza 2, #50): installed.json validation — every registered tool
// must have its binary reachable on PATH. Missing binary → ✗ per tool with
// `adm tools install <id>` as the fixCommand. Missing/empty registry → ✓.
// A corrupt file → ✗ (same data-integrity class as a broken config.json).

const ID = 'installed-validate';

async function run(ctx) {
  const file = path.join(ctx.configDir, 'installed.json');
  let entries;
  try {
    const data = JSON.parse(ctx.fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data)) {
      return [finding(ID, 'install', 'error',
        `installed.json has an unexpected shape (expected an array of entries): ${file}`,
        editCommand(ctx.platform, file))];
    }
    entries = data.filter(e => e && e.id);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      return [finding(ID, 'install', 'ok', 'No ADM-managed tools registered (installed.json absent)')];
    }
    return [finding(ID, 'install', 'error',
      `installed.json is not valid JSON (${file}): ${e && e.message ? e.message : e}`,
      editCommand(ctx.platform, file))];
  }

  if (entries.length === 0) {
    return [finding(ID, 'install', 'ok', 'No ADM-managed tools registered (installed.json is empty)')];
  }

  const findings = [];
  const missing = [];
  for (const entry of entries) {
    const binPath = findOnPath(entry.id, {
      env: ctx.env,
      platform: ctx.platform,
      statSync: ctx.statSync,
      accessSync: ctx.accessSync,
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

module.exports = { ID, run };
