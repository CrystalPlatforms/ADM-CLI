const { finding, splitPathEntries, pathGrammar } = require('../util');
const { MANAGERS } = require('../../pkg/managers');
const { ECOSYSTEM_BINS } = require('../../platform/manager-probe');

// Check 7 (faza 3, #51): command shadowing — the same command name resolved
// from multiple PATH directories (e.g. two different "node"s). PATH order
// decides the winner: the FIRST directory wins. One finding per shadowed
// command, listing every location; clean PATH → one ✓.
//
// The scan is bounded to commands that matter to ADM (managers, ecosystem
// tools, node, git) — never a full directory listing.

const ID = 'shadowing';

const MANAGER_BINS = [...new Set(Object.values(MANAGERS).map(m => m.bin))];
const ECOSYSTEM_BINS_FLAT = [...new Set(Object.values(ECOSYSTEM_BINS).flat())];
const CANDIDATE_BINS = [...new Set([...MANAGER_BINS, ...ECOSYSTEM_BINS_FLAT, 'node', 'git'])];

const EXTS = {
  win32: ['', '.exe', '.cmd', '.bat'],
  other: [''],
};

async function run(ctx) {
  const rawPath = String(ctx.env.PATH || ctx.env.Path || '');
  const grammar = pathGrammar(rawPath, ctx.platform);
  const dirs = [...new Set(splitPathEntries(ctx.env, ctx.platform))];
  const exts = ctx.platform === 'win32' ? EXTS.win32 : EXTS.other;
  const findings = [];

  for (const bin of CANDIDATE_BINS) {
    const hits = [];
    for (const dir of dirs) {
      for (const ext of exts) {
        // Grammar separator, not path.join: the PATH value's own style wins
        // (a faked linux platform on a Windows host must join with '/').
        const candidate = `${dir}${grammar.fileSep}${bin}${ext}`;
        if (isExecutable(ctx, candidate)) {
          hits.push(candidate);
          break; // one hit per directory
        }
      }
    }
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

function isExecutable(ctx, candidate) {
  try {
    ctx.accessSync(candidate);
    return ctx.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

module.exports = { ID, run, CANDIDATE_BINS };
