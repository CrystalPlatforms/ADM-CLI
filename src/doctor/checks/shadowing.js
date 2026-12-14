const { finding } = require('../util');
const { findAllExecutables } = require('../../platform/path-lookup');
const { MANAGERS, ECOSYSTEM_BINS } = require('../../pkg/managers');

// Check 7 (faza 3, #51): command shadowing — the same command name resolved
// from multiple PATH directories (e.g. two different "node"s). PATH order
// decides the winner: the FIRST directory wins. One finding per shadowed
// command, listing every location; clean PATH → one ✓.
//
// The scan is bounded to commands that matter to ADM (managers, ecosystem
// tools, node, git) — never a full directory listing. Resolution goes through
// the one PATH walk (platform/path-lookup) — same answer `adm tools` and the
// install probes give on the same machine.

const ID = 'shadowing';

const MANAGER_BINS = [...new Set(Object.values(MANAGERS).map(m => m.bin))];
const ECOSYSTEM_BINS_FLAT = [...new Set(Object.values(ECOSYSTEM_BINS).flat())];
const CANDIDATE_BINS = [...new Set([...MANAGER_BINS, ...ECOSYSTEM_BINS_FLAT, 'node', 'git'])];

async function run(ctx) {
  const findings = [];

  for (const bin of CANDIDATE_BINS) {
    const hits = findAllExecutables(bin, {
      env: ctx.env,
      platform: ctx.platform,
      statSync: ctx.statSync,
      accessSync: ctx.accessSync,
      readdirSync: ctx.readdirSync,
    });
    if (hits.length > 1) {
      findings.push(finding(ID, 'env', 'warn',
        `'${bin}' resolves from multiple PATH directories — ${hits[0]} wins over ${hits.slice(1).join(', ')}`));
    }
  }

  if (findings.length === 0) {
    findings.push(finding(ID, 'env', 'ok', 'No command shadowing detected across PATH'));
  }
  return findings;
}

module.exports = { ID, run, CANDIDATE_BINS };
