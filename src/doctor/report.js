// Both report adapters (frozen architecture): the terminal renderer and the
// JSON serializer consume the SAME report object.
//
// The JSON schema is FROZEN from faza 1 (contract test): schema
// "adm.doctor-report@1", meta (admVersion, platform, scope, scanStartedAt
// ISO-8601, durationMs), summary { ok, info, warn, error }, findings[]
// { id, scope, severity ok|info|warn|error, message, fixCommand? }.
//
// Exit codes are a deliberate repo-contract exception, for scan results only:
//   0 = no ⚠/✗ · 1 = ⚠ found · 2 = ✗ found (✗ wins over ⚠).
// Usage errors stay with the router convention (stderr + exit 1) and — with
// --json — a one-line usage envelope on stdout. Discriminator for parsers:
// reports carry `schema`, envelopes carry `error`.

const SCHEMA = 'adm.doctor-report@1';

const GLYPHS = { ok: '✓', info: '–', warn: '⚠', error: '✗' };
const SEVERITIES = ['ok', 'info', 'warn', 'error'];

function buildReport({ admVersion, platform, scope, scanStartedAt, durationMs, findings }) {
  const summary = { ok: 0, info: 0, warn: 0, error: 0 };
  for (const f of findings) {
    if (SEVERITIES.includes(f.severity)) summary[f.severity] += 1;
    else summary.error += 1; // defensive: schema only knows the four
  }
  return {
    schema: SCHEMA,
    meta: { admVersion, platform, scope, scanStartedAt, durationMs },
    summary,
    findings: findings.map(f => {
      const out = { id: f.id, scope: f.scope, severity: f.severity, message: f.message };
      if (f.fixCommand !== undefined) out.fixCommand = f.fixCommand;
      return out;
    }),
  };
}

function exitCodeFor(summary) {
  if (summary.error > 0) return 2;
  if (summary.warn > 0) return 1;
  return 0;
}

// The exact text stored in doctor-last.json (JSON + one trailing newline).
// Callers that print to stdout pass the JSON WITHOUT the trailing newline to
// log() (which appends one) — that keeps stdout byte-identical to the file.
function serializeJson(report) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

// Single-line usage envelope for parsers (--json + unknown flag). No trailing
// newline — log() adds it.
function usageEnvelope(message, validFlags) {
  return JSON.stringify({ error: 'usage', message, validFlags });
}

// Terminal report: sections per scope (the registry's partition — untangle
// #54), glyphs ✓/⚠/✗/– (characters, not colors), a copyable fix command
// under every problem, summary with counters and the scan time.
function renderTerminal(report) {
  const { SCOPES } = require('./registry');
  const lines = [`adm doctor — scope: ${report.meta.scope}`, ''];

  for (const { id: scope, label } of SCOPES) {
    const section = report.findings.filter(f => f.scope === scope);
    if (section.length === 0) continue;
    lines.push(label);
    for (const f of section) {
      lines.push(`  ${GLYPHS[f.severity] || '·'} ${f.message}`);
      if (f.fixCommand !== undefined) lines.push(`      fix: ${f.fixCommand}`);
    }
    lines.push('');
  }

  const { ok, info, warn, error } = report.summary;
  lines.push(`Summary: ${ok} ok · ${info} info · ${warn} warn · ${error} error — scanned in ${report.meta.durationMs} ms`);
  return lines.join('\n');
}

module.exports = {
  buildReport,
  exitCodeFor,
  serializeJson,
  usageEnvelope,
  renderTerminal,
};
