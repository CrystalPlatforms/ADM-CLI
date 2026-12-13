const fs = require('fs');
const os = require('os');
const path = require('path');
const configValidate = require('../../../../src/doctor/checks/config-validate');

// Check 3 AC (issue #50; merged into ONE check in faza 4, issue #52): broken
// config.json → ✗ with a fixCommand pointing at the file; valid config → ✓.
// Unknown keys never raise severity (frozen classification) — info line.
// Missing file → ✓ (defaults).
//
// The merged check ALSO validates installed.json (PRD US7: one PRD test, one
// check). Scenarios for that half live in the second describe below; they
// filter the installed part out of the combined findings.

const check = { id: configValidate.ID, run: configValidate.run };

const configPart = findings => findings.filter(f => f.message.includes('config.json'));
const installedPart = findings =>
  findings.filter(f => /installed\.json|ADM-managed|Registered tool/.test(f.message));

function makeFixture(configJson) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-cfg-'));
  const configDir = path.join(root, 'config');
  fs.mkdirSync(configDir, { recursive: true });
  if (configJson !== undefined) {
    fs.writeFileSync(path.join(configDir, 'config.json'), configJson);
  }
  return { root, configDir };
}

function ctx(paths, platform = 'linux') {
  return {
    fs, env: { PATH: '' }, platform,
    home: paths.root, admHome: paths.root, configDir: paths.configDir,
    binDir: paths.root, tmpDir: paths.root,
    statSync: fs.statSync, accessSync: fs.accessSync,
    channel: 'bundle', appVersion: '0.5.0',
  };
}

describe('doctor check config-validate', () => {
  test('broken JSON → ✗ with a fixCommand pointing at the exact file (AC 1/2)', async () => {
    const paths = makeFixture('{broken');
    const findings = await check.run(ctx(paths));
    expect(configPart(findings)).toHaveLength(1);
    expect(configPart(findings)[0].severity).toBe('error');
    expect(findings[0].message).toContain('not valid JSON');
    expect(findings[0].message).toContain(path.join(paths.configDir, 'config.json'));
    expect(findings[0].fixCommand).toContain(path.join(paths.configDir, 'config.json'));
  });

  test('valid config → ✓ (AC 2/2)', async () => {
    const paths = makeFixture(JSON.stringify({ cleanedAt: '2026-01-01T00:00:00Z' }));
    const findings = await check.run(ctx(paths));
    expect(findings[0].severity).toBe('ok');
    expect(findings[0].message).toContain('valid');
  });

  test('unknown keys → info line, never a warning (frozen classification)', async () => {
    const paths = makeFixture(JSON.stringify({ cleanedAt: 'x', myCustomKey: 1, another: 2 }));
    const findings = await check.run(ctx(paths));
    expect(findings.filter(f => f.severity === 'warn' || f.severity === 'error')).toHaveLength(0);
    const info = findings.find(f => f.severity === 'info');
    expect(info).toBeTruthy();
    expect(info.message).toContain('myCustomKey');
    expect(info.message).toContain('another');
  });

  test('missing config.json → ✓ (defaults in use)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths));
    expect(configPart(findings)).toHaveLength(1);
    expect(configPart(findings)[0].severity).toBe('ok');
  });

  test('Windows platform → notepad as the edit fixCommand', async () => {
    const paths = makeFixture('{broken');
    const findings = await check.run(ctx(paths, 'win32'));
    expect(configPart(findings)[0].fixCommand).toContain('notepad');
  });
});

// ── installed.json half (PRD US7, merged from the phase-2 installed-validate)
// A registry entry whose binary is missing → ✗ with `adm tools install <id>`;
// an entry whose binary exists → ✓. Synthetic paths + virtual fs (the
// findOnPath injection points) — host-agnostic.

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

function vfsCtx(fs) {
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

describe('doctor check config-validate — installed.json half (issue #52 merge)', () => {
  test('entry with a missing binary → ✗ + `adm tools install <id>`', async () => {
    const fs = makeVfs({ registry: JSON.stringify([{ id: 'ghost-tool', name: 'ghost', method: 'npm', installedAt: 'x' }]) });
    const findings = await check.run(vfsCtx(fs));
    expect(installedPart(findings)).toHaveLength(1);
    expect(installedPart(findings)[0]).toMatchObject({ id: 'config-validate', scope: 'install', severity: 'error' });
    expect(installedPart(findings)[0].message).toContain('ghost-tool');
    expect(installedPart(findings)[0].fixCommand).toBe('adm tools install ghost-tool');
  });

  test('entry with an existing binary → ✓', async () => {
    const fs = makeVfs({ registry: JSON.stringify([{ id: 'realtool', name: 'real', method: 'npm', installedAt: 'x' }]), pathFiles: ['/fixture/bin/realtool'] });
    const findings = await check.run(vfsCtx(fs));
    expect(installedPart(findings)).toHaveLength(1);
    expect(installedPart(findings)[0].severity).toBe('ok');
    expect(installedPart(findings)[0].message).toContain('1 ADM-managed tool');
  });

  test('mixed registry: only the missing tools get ✗ findings', async () => {
    const fs = makeVfs({
      registry: JSON.stringify([{ id: 'realtool' }, { id: 'ghost-a' }, { id: 'ghost-b' }]),
      pathFiles: ['/fixture/bin/realtool'],
    });
    const findings = await check.run(vfsCtx(fs));
    const part = installedPart(findings);
    expect(part.filter(f => f.severity === 'error')).toHaveLength(2);
    expect(part.every(f => f.severity !== 'ok')).toBe(true);
  });

  test('absent registry → ✓ (nothing registered)', async () => {
    const findings = await check.run(vfsCtx(makeVfs({})));
    expect(installedPart(findings)).toHaveLength(1);
    expect(installedPart(findings)[0].severity).toBe('ok');
  });

  test('empty registry → ✓', async () => {
    const findings = await check.run(vfsCtx(makeVfs({ registry: '[]' })));
    expect(installedPart(findings)).toHaveLength(1);
    expect(installedPart(findings)[0].severity).toBe('ok');
  });

  test('corrupt registry JSON → ✗ (data-integrity failure)', async () => {
    const findings = await check.run(vfsCtx(makeVfs({ registry: '[{broken' })));
    expect(installedPart(findings)[0].severity).toBe('error');
    expect(installedPart(findings)[0].message).toContain('not valid JSON');
  });

  test('unexpected registry shape (object, not array) → ✗', async () => {
    const findings = await check.run(vfsCtx(makeVfs({ registry: '{"not":"an array"}' })));
    expect(installedPart(findings)[0].severity).toBe('error');
    expect(installedPart(findings)[0].message).toContain('unexpected shape');
  });
});
