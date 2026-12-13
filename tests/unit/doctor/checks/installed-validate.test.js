const installedValidate = require('../../../../src/doctor/checks/installed-validate');

// Check 4 AC (issue #50): a registry entry whose binary is missing → ✗ with
// `adm tools install <id>`; an entry whose binary exists → ✓.
// Synthetic paths + virtual fs (the findOnPath injection points) —
// host-agnostic.

const check = { id: installedValidate.ID, run: installedValidate.run };

const norm = p => String(p).replace(/\\/g, '/');

function makeVfs({ registry, pathFiles = [] } = {}) {
  const fileMap = registry === undefined ? new Map() : new Map([['/fixture/config/installed.json', registry]]);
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

describe('doctor check installed-validate', () => {
  test('entry with a missing binary → ✗ + `adm tools install <id>` (AC 1/2)', async () => {
    const fs = makeVfs({ registry: JSON.stringify([{ id: 'ghost-tool', name: 'ghost', method: 'npm', installedAt: 'x' }]) });
    const findings = await check.run(ctx(fs));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'installed-validate', scope: 'install', severity: 'error' });
    expect(findings[0].message).toContain('ghost-tool');
    expect(findings[0].fixCommand).toBe('adm tools install ghost-tool');
  });

  test('entry with an existing binary → ✓ (AC 2/2)', async () => {
    const fs = makeVfs({ registry: JSON.stringify([{ id: 'realtool', name: 'real', method: 'npm', installedAt: 'x' }]), pathFiles: ['/fixture/bin/realtool'] });
    const findings = await check.run(ctx(fs));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
    expect(findings[0].message).toContain('1 ADM-managed tool');
  });

  test('mixed registry: only the missing tools get ✗ findings', async () => {
    const fs = makeVfs({
      registry: JSON.stringify([{ id: 'realtool' }, { id: 'ghost-a' }, { id: 'ghost-b' }]),
      pathFiles: ['/fixture/bin/realtool'],
    });
    const findings = await check.run(ctx(fs));
    expect(findings.filter(f => f.severity === 'error')).toHaveLength(2);
    expect(findings.every(f => f.severity !== 'ok')).toBe(true);
  });

  test('absent registry → ✓ (nothing registered)', async () => {
    const findings = await check.run(ctx(makeVfs({})));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('empty registry → ✓', async () => {
    const findings = await check.run(ctx(makeVfs({ registry: '[]' })));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('corrupt registry JSON → ✗ (data-integrity failure)', async () => {
    const findings = await check.run(ctx(makeVfs({ registry: '[{broken' })));
    expect(findings[0].severity).toBe('error');
    expect(findings[0].message).toContain('not valid JSON');
  });

  test('unexpected registry shape (object, not array) → ✗', async () => {
    const findings = await check.run(ctx(makeVfs({ registry: '{"not":"an array"}' })));
    expect(findings[0].severity).toBe('error');
    expect(findings[0].message).toContain('unexpected shape');
  });
});
