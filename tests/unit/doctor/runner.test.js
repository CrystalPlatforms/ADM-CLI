const { runChecks } = require('../../../src/doctor/runner');
const { CHECKS } = require('../../../src/doctor/registry');

// Runner contract (frozen architecture): sequential, scope-filtered, and a
// crashing check becomes an ✗ finding of its own id instead of taking the
// scan down.

const okFinding = id => ({ id, scope: 'install', severity: 'ok', message: id });

describe('runChecks — sequential scope selection', () => {
  const checks = [
    { id: 'i1', scope: 'install', run: async () => [okFinding('i1')] },
    { id: 'e1', scope: 'env', run: async () => [okFinding('e1')] },
    { id: 'i2', scope: 'install', run: async () => [okFinding('i2')] },
  ];

  test('full scope runs every check in registry order', async () => {
    const { findings } = await runChecks(checks, 'full', {});
    expect(findings.map(f => f.id)).toEqual(['i1', 'e1', 'i2']);
  });

  test('install scope runs only install checks', async () => {
    const { findings } = await runChecks(checks, 'install', {});
    expect(findings.map(f => f.id)).toEqual(['i1', 'i2']);
  });

  test('env scope runs only env checks', async () => {
    const { findings } = await runChecks(checks, 'env', {});
    expect(findings.map(f => f.id)).toEqual(['e1']);
  });
});

describe('runChecks — resilience', () => {
  test('a throwing check becomes an error finding with its id, scan continues', async () => {
    const checks = [
      { id: 'boom', scope: 'install', run: async () => { throw new Error('kaboom'); } },
      { id: 'fine', scope: 'install', run: async () => [okFinding('fine')] },
    ];
    const { findings } = await runChecks(checks, 'install', {});
    expect(findings[0]).toMatchObject({ id: 'boom', scope: 'install', severity: 'error' });
    expect(findings[0].message).toContain('kaboom');
    expect(findings[1].id).toBe('fine');
  });
});

describe('runChecks — timing metadata', () => {
  test('returns an ISO-8601 start time and a non-negative duration', async () => {
    // The real registry includes the faza-4 network/disk checks — they get
    // stubs here (repo convention: no real network / volumes in tests).
    const ctx = {
      fetch: async () => ({ ok: true, status: 200 }),
      statfs: async () => ({ bsize: 4096, bavail: 10_000_000 }),
    };
    const { scanStartedAt, durationMs } = await runChecks(CHECKS, 'full', ctx);
    expect(Number.isNaN(Date.parse(scanStartedAt))).toBe(false);
    expect(durationMs).toBeGreaterThanOrEqual(0);
  });

  test('honors the injected clock (deterministic duration)', async () => {
    let t = 1000;
    const { durationMs } = await runChecks([{ id: 'x', scope: 'install', run: async () => [] }], 'install', {}, { now: () => (t += 5) });
    expect(durationMs).toBe(5);
  });
});
