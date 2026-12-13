// The doctor check registry (plans/adm-doctor.md, architectural decisions).
//
//   { id, scope: 'install' | 'env', run(ctx) → findings[] }
//
// PRD promise: a new test is a new function here — the runner and both
// report adapters stay untouched. Checks are independent: each one derives
// its findings from ctx alone (no cross-check reads).

const bundleIntegrity = require('./checks/bundle-integrity');
const leftovers = require('./checks/leftovers');
const configValidate = require('./checks/config-validate');
const installedValidate = require('./checks/installed-validate');
const privateNode = require('./checks/private-node');
const pathAudit = require('./checks/path-audit');
const shadowing = require('./checks/shadowing');
const registryDrift = require('./checks/registry-drift');

// Frozen order: install scope first, env second (also the report order).
const CHECKS = [
  { id: bundleIntegrity.ID, scope: 'install', run: bundleIntegrity.run },
  { id: leftovers.ID, scope: 'install', run: leftovers.run },
  { id: configValidate.ID, scope: 'install', run: configValidate.run },
  { id: installedValidate.ID, scope: 'install', run: installedValidate.run },
  { id: privateNode.ID, scope: 'install', run: privateNode.run },
  { id: pathAudit.ID, scope: 'env', run: pathAudit.run },
  { id: shadowing.ID, scope: 'env', run: shadowing.run },
  { id: registryDrift.ID, scope: 'env', run: registryDrift.run },
];

module.exports = { CHECKS };
