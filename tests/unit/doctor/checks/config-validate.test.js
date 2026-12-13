const fs = require('fs');
const os = require('os');
const path = require('path');
const configValidate = require('../../../../src/doctor/checks/config-validate');

// Check 3 AC (issue #50): broken config.json → ✗ with a fixCommand pointing
// at the file; valid config → ✓. Unknown keys never raise severity (frozen
// classification) — they become an info line. Missing file → ✓ (defaults).

const check = { id: configValidate.ID, run: configValidate.run };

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
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('error');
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
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('Windows platform → notepad as the edit fixCommand', async () => {
    const paths = makeFixture('{broken');
    const findings = await check.run(ctx(paths, 'win32'));
    expect(findings[0].fixCommand).toContain('notepad');
  });
});
