const { executeInstall } = require('./executor');
const { renderResults } = require('./report');
const { saveReport, reportBody } = require('../reports');
const { getVersion } = require('../commands/version');
const { HOMEBREW_INSTALL } = require('./hints');
const { buildInstallPlan } = require('./plan');

// Real install run: ADM_TOOLS=<ids> adm  (no ADM_DRY_RUN).
// Shares the whole planning pipeline with the dry-run (install/plan.js —
// untangle #54); this file adds execution, the report and its persistence.
// Exit codes: 0 = all installed/skipped · 1 = unknown tool id (usage) ·
//             2 = at least one install failed (execution failure).
async function runInstall(toolsSpec, opts = {}) {
  const log = opts.log || (s => process.stdout.write(s + '\n'));
  const err = opts.err || (s => process.stderr.write(s + '\n'));

  const plan = buildInstallPlan(toolsSpec, {
    platform: opts.platform,
    env: opts.env,
    probeManagers: opts.probeManagers,
  });
  if (plan.catalogError) {
    err(`ADM failed: cannot load the tool catalog: ${plan.catalogError.message}`);
    return 2;
  }
  if (plan.usageError) {
    err(plan.usageError);
    return 1;
  }
  const { requested, environment, consent } = plan;

  // Non-interactive consent results (#44) in pick order: consent-blocked
  // tools → ✗ with reason + hint; manual entries whose manager is missing →
  // ✗ with the manager guidance. The REST installs normally (the run never
  // collapses). Consents are per-run only — nothing is persisted.
  const consentResults = consent.blocked.map(({ entry, decision, kind }) => ({
    id: entry.id, name: entry.name, category: entry.category, method: entry.method,
    status: 'failed',
    error: kind === 'manager' ? entry.reason : decision.reason,
    hint: kind === 'manager' && entry.requiresManager === 'brew'
      ? `run: ADM_TOOLS=homebrew adm\nOfficial installer: ${HOMEBREW_INSTALL}`
      : (kind === 'manager' ? entry.reason : decision.hint),
  }));

  const outcome = await executeInstall(consent.approved, {
    ...opts,
    rcFile: environment.rcFile,
  });

  const allResults = [...outcome.results, ...consentResults];
  const counts = {
    installed: allResults.filter(r => r.status === 'installed').length,
    skipped: allResults.filter(r => r.status === 'skipped').length,
    failed: allResults.filter(r => r.status === 'failed').length,
  };

  const reportText = renderResults(allResults, { summary: false });
  log(reportText);
  log('');
  log(`Done: ${counts.installed} installed, ${counts.skipped} skipped, ${counts.failed} failed.`);

  // Persist the report to the global cache (owner decision) — a missing
  // config dir yields a loud ⚠ on stderr, never a silent skip.
  const body = reportBody('install', [
    `ADM ${getVersion()} · ADM_TOOLS=${toolsSpec}`,
    '',
    reportText,
    `Done: ${counts.installed} installed, ${counts.skipped} skipped, ${counts.failed} failed.`,
  ]);
  const saved = saveReport('install', body, { configDir: opts.configDir });
  if (saved.error) err(`⚠ ${saved.error}`);

  return counts.failed > 0 ? 2 : 0;
}

module.exports = { runInstall };
