const { finding } = require('./util');

// Sequential runner (frozen architecture): picks the scope, runs every check
// of that scope in registry order, collects the findings and the scan timing.
//
//   scope 'full'            → every check in the registry
//   scope 'install' | 'env' → only the checks of that scope
//
// A check that throws becomes an ✗ finding of its own id — one broken check
// never takes the whole scan down (a doctor bug is thereby VISIBLE in the
// report instead of silently skipped).
async function runChecks(checks, scope, ctx, { now = Date.now } = {}) {
  const t0 = now(); // ONE read of the instant (startedAt and duration share it)
  const findings = [];

  for (const check of checks) {
    if (scope !== 'full' && check.scope !== scope) continue;
    try {
      const out = await check.run(ctx);
      if (Array.isArray(out)) findings.push(...out);
    } catch (e) {
      findings.push(finding(check.id, check.scope, 'error',
        `check failed: ${e && e.message ? e.message : e}`));
    }
  }

  return {
    findings,
    scanStartedAt: new Date(t0).toISOString(),
    durationMs: Math.max(0, now() - t0),
  };
}

module.exports = { runChecks };
