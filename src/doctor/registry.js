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
const privateNode = require('./checks/private-node');
const pathAudit = require('./checks/path-audit');
const shadowing = require('./checks/shadowing');
const registryDrift = require('./checks/registry-drift');
const githubReleases = require('./checks/github-releases');
const diskCache = require('./checks/disk-cache');

// Frozen order: install scope first, env second (also the report order).
// Exactly the 9 PRD checks (issue #52): config-validate covers BOTH halves
// of PRD US7 (config.json + installed.json) in one entry.
const CHECKS = [
  { id: bundleIntegrity.ID, scope: 'install', run: bundleIntegrity.run },
  { id: leftovers.ID, scope: 'install', run: leftovers.run },
  { id: configValidate.ID, scope: 'install', run: configValidate.run },
  { id: privateNode.ID, scope: 'install', run: privateNode.run },
  { id: pathAudit.ID, scope: 'env', run: pathAudit.run },
  { id: shadowing.ID, scope: 'env', run: shadowing.run },
  { id: registryDrift.ID, scope: 'env', run: registryDrift.run },
  { id: githubReleases.ID, scope: 'env', run: githubReleases.run },
  { id: diskCache.ID, scope: 'env', run: diskCache.run },
];

// The scope partition — the one place it lives (untangle #54: the report
// re-encoded it as [["install","Install"],["env","Env"]] and the flags
// carried their own copy). Check order above must stay grouped per scope.
const SCOPES = [
  { id: 'install', label: 'Install' },
  { id: 'env', label: 'Env' },
];

module.exports = { CHECKS, SCOPES };
