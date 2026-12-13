const fs = require('fs');
const githubReleases = require('../../../../src/doctor/checks/github-releases');

// Check 9 AC (issue #52): GitHub Releases reachability —
//   HTTP 200 → ✓; timeout / offline / non-200 → ⚠ (never ✗: "no internet"
//   is a warning by the frozen PRD classification, doctor works offline).
//
// Assumptions frozen here:
//   - fetch is injected via ctx.fetch (repo convention: zero real network).
//   - The check pings the SAME release-API baseline as the upgrade module
//     (API_BASE from src/upgrade), endpoint /releases/latest.
//   - Timeout ≤ 3 s, applied as an AbortSignal on the fetch call.
//   - No fixCommand: there is no pasteable repair for an unreachable host —
//     the message names the URL so the user can check connectivity.

const check = { id: githubReleases.ID, run: githubReleases.run };

function ctx(fetchImpl) {
  return {
    fs, env: { PATH: '' }, platform: 'linux',
    home: '/h', admHome: '/h/adm', configDir: '/h/config', binDir: '/h/bin', tmpDir: '/h/tmp',
    statSync: fs.statSync, accessSync: fs.accessSync,
    fetch: fetchImpl,
    channel: 'bundle', appVersion: '0.5.0',
  };
}

const ok200 = { ok: true, status: 200 };

describe('doctor check github-releases', () => {
  test('HTTP 200 → ✓ reachable (tracer, issue #52)', async () => {
    const findings = await check.run(ctx(async () => ok200));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'github-releases', scope: 'env', severity: 'ok' });
    expect(findings[0].message).toContain('GitHub Releases');
  });

  test('applies the ≤ 3 s timeout as an AbortSignal on the fetch call', async () => {
    const calls = [];
    await check.run(ctx(async (url, opts) => { calls.push({ url, opts }); return ok200; }));
    expect(calls).toHaveLength(1);
    expect(calls[0].opts.signal).toBeInstanceOf(AbortSignal);
  });

  test('HTTP 403 and 500 → ⚠ with the status code, never ✗ (AC: test × 4)', async () => {
    for (const status of [403, 500]) {
      const findings = await check.run(ctx(async () => ({ ok: false, status })));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ id: 'github-releases', scope: 'env', severity: 'warn' });
      expect(findings[0].message).toContain(String(status));
      expect(findings[0].severity).not.toBe('error');
      expect(findings[0].fixCommand).toBeUndefined();
    }
  });

  test('timeout (fetch rejects with AbortError) → ⚠, never ✗', async () => {
    const abort = new Error('The operation was aborted due to timeout');
    abort.name = 'AbortError';
    const findings = await check.run(ctx(async () => { throw abort; }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'github-releases', scope: 'env', severity: 'warn' });
    expect(findings[0].severity).not.toBe('error');
    expect(findings[0].fixCommand).toBeUndefined();
  });

  test('offline (network error, no DNS) → ⚠ with the reason, never ✗', async () => {
    const dnsFail = new Error('getaddrinfo api.github.com ENOTFOUND');
    dnsFail.code = 'ENOTFOUND';
    const findings = await check.run(ctx(async () => { throw dnsFail; }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'github-releases', scope: 'env', severity: 'warn' });
    expect(findings[0].message).toContain('ENOTFOUND');
    expect(findings[0].fixCommand).toBeUndefined();
  });
});
