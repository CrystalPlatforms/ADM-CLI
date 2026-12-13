const registryDrift = require('../../../../src/doctor/checks/registry-drift');

// Check 8 AC (issue #51): a registry entry declaring a manager that is not
// available → ⚠; the manager available → ✓. Frozen /carve decision: this
// check NEVER reports a missing tool binary (that is the install-scope ✗ of
// installed.json half of config-validate) — every symptom is reported exactly once.
// Synthetic paths + virtual fs — host-agnostic.

const check = { id: registryDrift.ID, run: registryDrift.run };

const norm = p => String(p).replace(/\\/g, '/');

function makeVfs({ files = {}, pathFiles = [] } = {}) {
  const fileMap = new Map(Object.entries(files).map(([k, v]) => [norm(k), v]));
  const exeSet = new Set(pathFiles.map(norm));
  return {
    statSync: p => {
      if (exeSet.has(norm(p))) return { isFile: () => true, isDirectory: () => false };
      const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
    },
    accessSync: p => {
      if (fileMap.has(norm(p)) || exeSet.has(norm(p))) return;
      const e = new Error('EACCES'); e.code = 'EACCES'; throw e;
    },
    readFileSync: p => {
      if (fileMap.has(norm(p))) return fileMap.get(norm(p));
      const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
    },
    readdirSync: () => [],
  };
}

function ctx(fs) {
  return {
    fs,
    env: { PATH: '/fixture/bin' },
    platform: 'linux',
    home: '/fixture/home',
    admHome: '/fixture/adm',
    configDir: '/fixture/config',
    binDir: '/fixture/bin',
    tmpDir: '/fixture',
    statSync: fs.statSync,
    accessSync: fs.accessSync,
    channel: 'bundle',
    appVersion: '0.5.0',
  };
}

const registry = entries => makeVfs({
  files: { '/fixture/config/installed.json': JSON.stringify(entries) },
});

describe('doctor check registry-drift', () => {
  test('entry declares a missing manager → ⚠ naming tool, manager and binary (AC 1/2)', async () => {
    const findings = await check.run(ctx(registry([{ id: 'some-tool', method: 'brew' }])));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'registry-drift', scope: 'env', severity: 'warn' });
    expect(findings[0].message).toContain('some-tool');
    expect(findings[0].message).toContain('brew');
  });

  test('entry declares an available manager → ✓ (AC 2/2)', async () => {
    const vfs = makeVfs({
      files: { '/fixture/config/installed.json': JSON.stringify([{ id: 'some-tool', method: 'npm' }]) },
      pathFiles: ['/fixture/bin/npm'],
    });
    const findings = await check.run(ctx(vfs));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
    expect(findings[0].message).toContain('All 1 declared manager');
  });

  test('entries without a method are ignored; nothing declared → ✓', async () => {
    const findings = await check.run(ctx(registry([{ id: 'plain-tool' }])));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
    expect(findings[0].message).toContain('No declared managers');
  });

  test('never reports the TOOL binary — a missing tool binary belongs to install scope', async () => {
    const vfs = makeVfs({
      files: { '/fixture/config/installed.json': JSON.stringify([{ id: 'ghost-tool', method: 'npm' }]) },
      pathFiles: ['/fixture/bin/npm'], // manager fine, tool binary absent
    });
    const findings = await check.run(ctx(vfs));
    expect(findings.some(f => f.severity === 'warn')).toBe(false);
    expect(findings.some(f => f.message.includes('ghost-tool') && f.severity === 'error')).toBe(false);
  });

  test('unreadable registry → no findings at all (install scope owns that symptom)', async () => {
    const vfs = makeVfs({});
    const findings = await check.run(ctx(vfs));
    expect(findings).toEqual([]);
  });

  test('mixed: only the missing managers warn, the present one aggregates into ✓', async () => {
    const vfs = makeVfs({
      files: { '/fixture/config/installed.json': JSON.stringify([
        { id: 'a-tool', method: 'npm' },
        { id: 'b-tool', method: 'brew' },
      ]) },
      pathFiles: ['/fixture/bin/npm'],
    });
    const findings = await check.run(ctx(vfs));
    expect(findings.filter(f => f.severity === 'warn')).toHaveLength(1);
    expect(findings.some(f => f.severity === 'ok')).toBe(false); // not all present → no aggregate ✓
  });
});
