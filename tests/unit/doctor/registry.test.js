const { CHECKS } = require('../../../src/doctor/registry');

// Observable AC (issue #52): the registry exports EXACTLY the 9 PRD checks
// as independent functions — one entry per PRD test (US5–US13). The
// config.json + installed.json validation is PRD test #3 → ONE entry
// (owner decision, 2026-12-13: the phase-2 split is merged).
//
// Frozen order: install scope first, env second (also the report order).

const PRD_ORDER = [
  ['bundle-integrity', 'install'],
  ['leftovers', 'install'],
  ['config-validate', 'install'], // covers config.json AND installed.json (PRD US7)
  ['private-node', 'install'],
  ['path-audit', 'env'],
  ['shadowing', 'env'],
  ['registry-drift', 'env'],
  ['github-releases', 'env'],
  ['disk-cache', 'env'],
];

describe('doctor check registry (issue #52: exactly the 9 PRD checks)', () => {
  test('exports exactly 9 checks in the frozen PRD order, each an independent run()', () => {
    expect(CHECKS).toHaveLength(9);
    expect(CHECKS.map(c => [c.id, c.scope])).toEqual(PRD_ORDER);
    for (const c of CHECKS) expect(typeof c.run).toBe('function');
  });
});
