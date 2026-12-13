const path = require('path');
const { finding } = require('../util');
const { MANAGER_BIN, managerAvailable } = require('../../tools/inventory');

// Check 8 (faza 3, #51): registry drift — an installed.json entry declares a
// manager whose binary is not available on this machine → ⚠ per entry.
// Manager present → ✓ (aggregate, when there is anything to verify).
//
// Frozen /carve decision: every symptom is reported exactly once. The tool's
// own missing binary is the install-scope ✗ (config-validate, installed.json
// half) — this check never re-reports it; it only reports the MANAGER gap. A
// registry the install scope already flagged (missing/corrupt file) yields no
// findings here.

const ID = 'registry-drift';

async function run(ctx) {
  let entries;
  try {
    const data = JSON.parse(ctx.fs.readFileSync(path.join(ctx.configDir, 'installed.json'), 'utf8'));
    if (!Array.isArray(data)) return [];
    entries = data.filter(e => e && e.id);
  } catch {
    return []; // unreadable registry is the install scope's finding
  }

  const declared = entries.filter(e => e.method);
  const findings = [];
  let availableCount = 0;

  for (const entry of declared) {
    const bin = MANAGER_BIN[entry.method] || entry.method;
    const ok = managerAvailable(entry.method, {
      env: ctx.env,
      platform: ctx.platform,
      statSync: ctx.statSync,
      accessSync: ctx.accessSync,
    });
    if (ok) {
      availableCount += 1;
    } else {
      findings.push(finding(ID, 'env', 'warn',
        `Registry entry "${entry.id}" declares manager "${entry.method}", but its binary (${bin}) is not available on this machine`));
    }
  }

  if (declared.length === 0) {
    findings.push(finding(ID, 'env', 'ok', 'No declared managers to verify'));
  } else if (availableCount === declared.length) {
    findings.push(finding(ID, 'env', 'ok',
      `All ${availableCount} declared manager${availableCount === 1 ? '' : 's'} available`));
  }
  return findings;
}

module.exports = { ID, run };
