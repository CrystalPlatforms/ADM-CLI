const fs = require('fs');
const os = require('os');
const path = require('path');
const diskCache = require('../../../../src/doctor/checks/disk-cache');

// Check 10 AC (issue #52): disk space + package-manager caches —
//   free space above thresholds and small caches → ✓
//   free < 2 GB → ⚠; caches total > 5 GB → ⚠ (thresholds frozen in code)
//   measurement budget 2 s exceeded → remaining caches reported as "≥"
//
// Assumptions frozen here:
//   - Free space = statfs(configDir).bavail * bsize — MOCKED in tests
//     (real volumes differ per machine, CI runners included).
//   - Caches measured: npm ~/.npm | %LOCALAPPDATA%\npm-cache,
//     pip ~/.cache/pip | %LOCALAPPDATA%\pip\cache, cargo ~/.cargo/registry
//     (cargo lives in the user home on every platform).
//   - The size walk goes through ctx.statSync so tests can fake file sizes.
//   - statfs unavailable → info line, never a failure (doctor stays useful).
//   - Low free space has no pasteable repair → no fixCommand; the big-cache
//     warning carries "npm cache clean --force" (the one actionable cache).

const check = { id: diskCache.ID, run: diskCache.run };

function makeFixture({ npmFiles = 1 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-disk-'));
  const configDir = path.join(root, 'config');
  const home = path.join(root, 'home');
  fs.mkdirSync(configDir, { recursive: true });
  for (const d of [
    path.join(home, '.npm'),
    path.join(home, '.cache', 'pip'),
    path.join(home, '.cargo', 'registry'),
  ]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'blob.bin'), 'x'.repeat(1024)); // 1 KB each
  }
  for (let i = 0; i < npmFiles; i += 1) {
    fs.writeFileSync(path.join(home, '.npm', `f${i}.tmp`), 'x'.repeat(1024));
  }
  return { root, configDir, home };
}

function ctx(paths, overrides = {}) {
  return {
    fs, env: { PATH: '' }, platform: 'linux',
    home: paths.home, admHome: paths.root, configDir: paths.configDir,
    binDir: paths.root, tmpDir: paths.root,
    statSync: fs.statSync, accessSync: fs.accessSync,
    statfs: async () => ({ bsize: 4096, bavail: 10_000_000 }), // ≈ 40 GB free
    now: Date.now,
    channel: 'bundle', appVersion: '0.5.0',
    ...overrides,
  };
}

describe('doctor check disk-cache', () => {
  test('free space < 2 GB → ⚠ (AC 2/4)', async () => {
    const paths = makeFixture();
    const lowDisk = async () => ({ bsize: 4096, bavail: 300_000 }); // 1,228,800,000 B ≈ 1.1 GB free
    const findings = await check.run(ctx(paths, { statfs: lowDisk }));
    const disk = findings.find(f => f.message.includes('free'));
    expect(disk).toMatchObject({ id: 'disk-cache', scope: 'env', severity: 'warn' });
    expect(disk.message).toContain('1.1 GB');
    expect(disk.fixCommand).toBeUndefined(); // no pasteable repair for a full disk
    expect(findings.some(f => f.severity === 'error')).toBe(false);
  });

  test('caches total > 5 GB → ⚠ with the per-cache breakdown and a cleanup fixCommand (AC 3/4)', async () => {
    const paths = makeFixture();
    const bigBlobs = p => {
      if (p.includes('blob.bin')) {
        return { isDirectory: () => false, isFile: () => true, size: 2 * 1024 ** 3 }; // 2 GB each → 6 GB total
      }
      return fs.statSync(p);
    };
    const findings = await check.run(ctx(paths, { statSync: bigBlobs }));
    const caches = findings.find(f => f.message.includes('caches'));
    expect(caches).toMatchObject({ id: 'disk-cache', scope: 'env', severity: 'warn' });
    expect(caches.message).toContain('6.0 GB');
    expect(caches.message).toContain('.npm');
    expect(caches.message).toContain('.cargo');
    expect(caches.fixCommand).toBe('npm cache clean --force');
  });

  test('measurement budget exceeded → remaining caches marked "≥" as a partial result (AC 4/4)', async () => {
    const paths = makeFixture();
    let calls = 0;
    // The budget is checked per walked file: the start, npm's 2 files and
    // pip's (absent) readdir stay under it; cargo trips it.
    const slowClock = () => (calls++ < 5 ? 0 : 3000);
    const findings = await check.run(ctx(paths, { now: slowClock }));
    const caches = findings.find(f => f.message.includes('caches'));
    expect(caches.severity).toBe('ok'); // partial sum is still below the threshold
    expect(caches.message).toContain('≥');
    expect(caches.message).toContain('budget exceeded');
    expect(caches.message).toContain('.npm'); // the measured part stays listed
    expect(caches.message).toContain('pip'); // the unmeasured part is marked, not dropped
  });

  test('statfs unavailable → info line, the cache part still runs (never a failure)', async () => {
    const paths = makeFixture();
    const brokenStatfs = async () => { throw new Error('statfs not supported here'); };
    const findings = await check.run(ctx(paths, { statfs: brokenStatfs }));
    const info = findings.find(f => f.severity === 'info');
    expect(info).toBeTruthy();
    expect(info.message).toContain('statfs');
    expect(findings.some(f => f.severity === 'error')).toBe(false);
    expect(findings.some(f => f.message.includes('caches'))).toBe(true);
  });

  test('win32: npm/pip caches resolve under LOCALAPPDATA, cargo stays in the home', async () => {
    const paths = makeFixture();
    const env = { PATH: '', LOCALAPPDATA: paths.home };
    const findings = await check.run(ctx(paths, { env, platform: 'win32' }));
    const caches = findings.find(f => f.message.includes('caches'));
    expect(caches.message).toContain(path.join(paths.home, 'npm-cache'));
    expect(caches.message).toContain(path.join(paths.home, 'pip', 'cache'));
    expect(caches.message).toContain(path.join(paths.home, '.cargo', 'registry'));
  });

  test('budget is TOTAL: one huge cache is abandoned mid-walk, marked "≥" (real-machine smoke finding)', async () => {
    const paths = makeFixture({ npmFiles: 50 });
    let calls = 0;
    const now = () => (calls++ === 0 ? 0 : calls * 200); // every walked file advances the fake clock by 200 ms
    const findings = await check.run(ctx(paths, { now }));
    const caches = findings.find(f => f.message.includes('caches'));
    expect(caches.severity).toBe('ok'); // partial lower bound stays under the threshold
    expect(caches.message).toMatch(/npm: ≥ /); // the walk stopped INSIDE npm, not only between caches
    expect(caches.message).toContain('budget exceeded');
    expect(findings.some(f => f.severity === 'error')).toBe(false);
  });

  test('healthy: free space above the threshold, small caches → ✓ (tracer, issue #52)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths));
    expect(findings.length).toBeGreaterThanOrEqual(1);
    expect(findings.every(f => f.id === 'disk-cache' && f.scope === 'env')).toBe(true);
    expect(findings.every(f => f.severity === 'ok')).toBe(true);
    expect(findings.some(f => f.message.toLowerCase().includes('free'))).toBe(true);
    expect(findings.some(f => f.message.toLowerCase().includes('cache'))).toBe(true);
  });
});
