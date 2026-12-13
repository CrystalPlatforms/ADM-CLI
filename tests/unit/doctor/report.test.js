const {
  buildReport,
  exitCodeFor,
  serializeJson,
  usageEnvelope,
  renderTerminal,
} = require('../../../src/doctor/report');

// Contract tests for the FROZEN report schema (plans/adm-doctor.md):
// schema "adm.doctor-report@1", meta (admVersion, platform, scope,
// scanStartedAt ISO-8601, durationMs), summary { ok, info, warn, error },
// findings[] { id, scope, severity ok|info|warn|error, message, fixCommand? }.
// Assumptions frozen here: summary is computed for the agent (no counting on
// the consumer side); fixCommand appears in the finding object only when set.

const f = (id, scope, severity, message, fixCommand) => {
  const out = { id, scope, severity, message };
  if (fixCommand !== undefined) out.fixCommand = fixCommand;
  return out;
};

const meta = {
  admVersion: '0.5.0',
  platform: 'linux',
  scope: 'full',
  scanStartedAt: '2026-12-13T00:00:00.000Z',
  durationMs: 12,
};

describe('buildReport — frozen schema adm.doctor-report@1', () => {
  const report = buildReport({
    ...meta,
    findings: [
      f('a', 'install', 'ok', 'all good'),
      f('b', 'install', 'info', 'not applicable'),
      f('c', 'env', 'warn', 'careful', 'rm /tmp/x'),
      f('d', 'env', 'error', 'broken'),
      f('e', 'env', 'warn', 'careful too'),
    ],
  });

  test('carries the frozen schema marker and exactly the frozen top-level keys', () => {
    expect(report.schema).toBe('adm.doctor-report@1');
    expect(Object.keys(report).sort()).toEqual(['findings', 'meta', 'schema', 'summary']);
  });

  test('meta carries exactly the frozen meta keys; scanStartedAt is ISO-8601', () => {
    expect(Object.keys(report.meta).sort())
      .toEqual(['admVersion', 'durationMs', 'platform', 'scanStartedAt', 'scope']);
    expect(report.meta).toMatchObject(meta);
    expect(Number.isNaN(Date.parse(report.meta.scanStartedAt))).toBe(false);
  });

  test('summary counts severities (agents never count findings themselves)', () => {
    expect(report.summary).toEqual({ ok: 1, info: 1, warn: 2, error: 1 });
  });

  test('findings keep exactly the frozen keys; fixCommand only when present', () => {
    expect(Object.keys(report.findings[0])).toEqual(['id', 'scope', 'severity', 'message']);
    expect(Object.keys(report.findings[2])).toEqual(['id', 'scope', 'severity', 'message', 'fixCommand']);
    expect(report.findings[2].fixCommand).toBe('rm /tmp/x');
  });
});

describe('exitCodeFor — 0 clean · 1 ⚠ · 2 ✗ (✗ wins over ⚠)', () => {
  test.each([
    ['clean (ok + info only)', { ok: 2, info: 1, warn: 0, error: 0 }, 0],
    ['warnings only', { ok: 1, info: 0, warn: 2, error: 0 }, 1],
    ['errors win over warnings', { ok: 1, info: 0, warn: 3, error: 1 }, 2],
    ['errors only', { ok: 0, info: 0, warn: 0, error: 2 }, 2],
  ])('%s → exit %i', (_name, summary, code) => {
    expect(exitCodeFor(summary)).toBe(code);
  });
});

describe('serializeJson / usageEnvelope', () => {
  test('the JSON document ends with exactly one newline and parses', () => {
    const text = serializeJson(buildReport({ ...meta, findings: [] }));
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    expect(() => JSON.parse(text)).not.toThrow();
  });

  test('the usage envelope is a single-line object: error, message, validFlags', () => {
    const line = usageEnvelope('Unknown flag for "doctor": --instal', ['--install', '--env', '--json']);
    expect(line).not.toContain('\n');
    const parsed = JSON.parse(line);
    expect(parsed.error).toBe('usage');
    expect(parsed.message).toContain('--instal');
    expect(parsed.validFlags).toEqual(['--install', '--env', '--json']);
  });
});

describe('renderTerminal — sections, glyphs, fix blocks, summary', () => {
  const report = buildReport({
    ...meta,
    findings: [
      f('bundle', 'install', 'ok', 'bundle complete'),
      f('na', 'install', 'info', 'does not apply'),
      f('dup', 'env', 'warn', 'PATH has a duplicate', 'rm /tmp/x'),
      f('bin', 'env', 'error', 'binary missing', 'adm tools install git'),
    ],
  });
  const text = renderTerminal(report);

  test('renders one section per scope present', () => {
    expect(text).toContain('Install');
    expect(text).toContain('Env');
  });

  test('renders the frozen glyphs per severity (✓ – ⚠ ✗)', () => {
    expect(text).toContain('✓ bundle complete');
    expect(text).toContain('– does not apply');
    expect(text).toContain('⚠ PATH has a duplicate');
    expect(text).toContain('✗ binary missing');
  });

  test('renders a copyable fix command under every problem that has one', () => {
    expect(text).toContain('fix: rm /tmp/x');
    expect(text).toContain('fix: adm tools install git');
  });

  test('renders the summary with counters and the scan time', () => {
    expect(text).toContain('1 ok · 1 info · 1 warn · 1 error');
    expect(text).toContain('scanned in 12 ms');
  });

  test('emits no ANSI escapes (chalk.level = 0 convention)', () => {
    expect(text).not.toContain('\x1b');
  });
});
