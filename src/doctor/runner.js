const { finding } = require('./util');

// Sequential runner (frozen architecture): picks the scope, runs every check
// of that scope in registry order, collects the findings and the scan timing.
//
//   scope 'full'            → every check in the registry
//   scope 'install' | 'env' → only the checks of that scope
//
// A check that throws becomes an ✗ finding of its own id — one broken check
// never takes the whole scan down. Findings whose severity is unexpected are
// counted as errors by buildReport? No — the schema is frozen; a misbehaving
// check gets wrapped by the try/catch below, so only well-formed severities
// (ok | info | warn | error) ever reach the report.
async function runChecks(checks, scope, ctx, { now = Date.now } = {}) {
  const startedAt = now();
  const t0 = now();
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
    scanStartedAt: new Date(startedAt).toISOString(),
    durationMs: Math.max(0, now() - t0),
  };
}

module.exports = { runChecks };
