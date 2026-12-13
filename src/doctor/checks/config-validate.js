const path = require('path');
const { finding, editCommand } = require('../util');

// Check 3 (faza 2, #50): config.json validation —
//   missing           → ✓ (defaults in use, nothing to validate)
//   unreadable        → ✗ (a broken config can break wizard flows)
//   invalid JSON      → ✗ + fixCommand pointing at the file
//   valid JSON        → ✓ + info line when unknown keys exist (frozen
//                        classification: unknown keys never raise severity)
//
// Known keys = what ADM itself writes: cleanedAt (legacy cleanup marker),
// git (wizard git step), dotfiles (dotfiles sync).

const ID = 'config-validate';

const KNOWN_KEYS = ['cleanedAt', 'git', 'dotfiles'];

async function run(ctx) {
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

module.exports = { ID, run, KNOWN_KEYS };
