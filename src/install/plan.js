const { catalogIndex } = require('../setup/catalog');
const { detectEnvironment, formatEnvironment, probeManagers } = require('../platform');
const { buildToolPlan } = require('../pkg/builders');
const { closestMatches } = require('../utils/closest-match');
const { HOMEBREW_INSTALL } = require('./hints');
const { resolveNonInteractiveConsent, orderByDependencies } = require('./consent');

// Parses the ADM_TOOLS spec ("id,id id") into tool ids.
function parseToolIds(spec) {
  return String(spec)
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

// The usage-error text for unknown ids — one wording for every entry path.
function unknownToolIdsMessage(unknown, allIds) {
  const suggestions = [...new Set(unknown.flatMap(id => closestMatches(id, allIds)))].slice(0, 5);
  const lines = [`Unknown tool id in ADM_TOOLS: ${unknown.join(', ')}`];
  if (suggestions.length > 0) lines.push(`Did you mean: ${suggestions.join(', ')}?`);
  lines.push('');
  lines.push('Valid tool ids:');
  lines.push(allIds.join(', '));
  return lines.join('\n');
}

// THE install-plan entry for one catalog tool in one environment (untangle
// #54: four hand-built projections, one of them carrying the tool id as the
// category — a wrong-data copy). `method` rides along: the consent engine
// keys ecosystem dependencies off the install method (npm/pip/cargo/…).
function planEntry(tool, env, { force } = {}) {
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    method: tool.installMethod,
    ...(force !== undefined ? { force } : {}),
    ...buildToolPlan(tool, env),
  };
}

// The shared ADM_TOOLS pipeline (untangle #54: plan.js and run.js carried two
// full hand-copies that had already drifted in wording and behavior). Both
// entry paths — the dry-run plan and the real install — go through:
//   ids → catalog index → unknown check → ONE availability probe (#43) →
//   environment → plan entries → non-interactive consent pass (#44)
// Returns:
//   { usageError }   — unknown ids; message ready for stderr (exit 1)
//   { catalogError } — catalog unreadable (exit 2)
//   { requested, entries, environment, availability, consent }
function buildInstallPlan(toolsSpec, { platform, env, probeManagers: probe } = {}) {
  const requested = parseToolIds(toolsSpec);
  let byId;
  try {
    byId = catalogIndex();
  } catch (e) {
    return { catalogError: e };
  }
  const unknown = requested.filter(id => !byId.has(id));
  if (unknown.length > 0) {
    return { usageError: unknownToolIdsMessage(unknown, [...byId.keys()]) };
  }
  const availability = (probe || probeManagers)({ platform, env });
  const environment = detectEnvironment({ platform, env, managerAvailability: availability });
  const entries = requested.map(id => planEntry(byId.get(id), environment));
  const consent = resolveNonInteractiveConsent(entries, { requested, availability });
  return { requested, entries, environment, availability, consent };
}

// Non-interactive install planning: ADM_TOOLS=<ids> adm with ADM_DRY_RUN=1.
// Prints the plan for the current environment, changes nothing, exits 0.
// Unknown ids → usage error (1) enumerating the valid ids with closest
// matches. Execution errors → 2. Injectable for deterministic tests.
function runPlan(toolsSpec, { log, err, platform, env: envPath, probeManagers: probe } = {}) {
  log = log || (s => process.stdout.write(s + '\n'));
  err = err || (s => process.stderr.write(s + '\n'));

  const plan = buildInstallPlan(toolsSpec, { platform, env: envPath, probeManagers: probe });
  if (plan.catalogError) {
    err(`ADM failed: cannot load the tool catalog: ${plan.catalogError.message}`);
    return 2;
  }
  if (plan.usageError) {
    err(plan.usageError);
    return 1;
  }
  const { entries, environment: env, availability, consent } = plan;

  // Missing system manager → ONE clean block at the top (never a per-tool
  // error avalanche, PRD #42 story 9).
  if (consent.managerMissing.some(e => e.requiresManager === 'brew')) {
    log(`⚠ Homebrew is not installed — the system tools below require it.`);
    log(`  Install it with ADM (ADM_TOOLS=homebrew adm) or:`);
    log(`  ${HOMEBREW_INSTALL}`);
    log('');
  } else if (consent.managerMissing.some(e => e.managerMissing)) {
    const where = env.distro ? `${env.os} (${env.distro})` : env.os;
    log(`⚠ No supported package manager was detected on ${where}.`);
    log(`  System tools need one of: apt, dnf, pacman, zypper, apk (Linux) · brew (macOS) · winget, choco, scoop (Windows).`);
    log('');
  }

  // The plan shows everything that is not consent-blocked — manual entries
  // stay visible with their "why" (guidance, not failure), in pick order.
  const blockedEntries = new Set(consent.blocked.filter(b => b.kind === 'consent').map(b => b.entry));
  const kept = entries.filter(e => !blockedEntries.has(e));
  const blocked = consent.blocked.filter(b => b.kind === 'consent')
    .map(b => ({ ...b.entry, blockedReason: b.decision.reason, hint: b.decision.hint }));
  // Plan order (#44): a manager install precedes the tools that require it —
  // Node before yarn/typescript. Stable: pick order preserved within a depth.
  orderByDependencies(kept);

  log(`ADM install plan — ${kept.length} tool${kept.length === 1 ? '' : 's'}${blocked.length ? ` (+${blocked.length} blocked)` : ''} (dry run, nothing was installed)`);
  log('');
  log(`Environment:\n${formatEnvironment(env)}`);
  log('');
  for (const e of kept) {
    const head = `${e.id} (${e.category}) — ${e.status}`;
    log(head);
    if (e.status === 'planned') {
      log(`  command:  ${e.command}`);
      if (e.manager) log(`  manager:  ${e.manager} · package: ${e.package}`);
      log(`  check:    ${e.statusSource}`);
    } else if (e.status === 'manual') {
      log(`  why:      ${e.reason}`);
    } else if (e.status === 'link') {
      log(`  url:      ${e.url}`);
    }
    log('');
  }
  for (const e of blocked) {
    log(`${e.id} (${e.category}) — ✗ ${e.blockedReason}`);
    log(`  hint:     ${e.hint}`);
    log('');
  }

  return 0;
}

module.exports = { runPlan, parseToolIds, planEntry, buildInstallPlan };
