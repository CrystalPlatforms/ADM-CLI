const fs = require('fs');
const os = require('os');
const path = require('path');
const leftovers = require('../../../../src/doctor/checks/leftovers');

// Check 2 AC (issue #50): each of the 3 leftover types → its own ⚠ with a
// delete fixCommand naming the concrete path; clean fixture → ✓.
// Types frozen by the issue: tokens.enc, ai-knowledge.json, upgrade
// backup/temp dirs (app.bak-*, runtime.bak-*, adm-upgrade-*).

const check = { id: leftovers.ID, run: leftovers.run };

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-left-'));
  const paths = {
    configDir: path.join(root, 'config'),
    admHome: path.join(root, 'adm'),
    tmpDir: path.join(root, 'tmp'),
    home: path.join(root, 'home'),
  };
  for (const p of Object.values(paths)) fs.mkdirSync(p, { recursive: true });
  return { root, ...paths };
}

function ctx(paths, platform = 'linux') {
  return {
    fs,
    env: { PATH: '' },
    platform,
    home: paths.home,
    admHome: paths.admHome,
    configDir: paths.configDir,
    binDir: paths.home,
    tmpDir: paths.tmpDir,
    statSync: fs.statSync,
    accessSync: fs.accessSync,
    channel: 'bundle',
    appVersion: '0.5.0',
  };
}

const WARNS = findings => findings.filter(f => f.severity === 'warn');

describe('doctor check leftovers', () => {
  test('tokens.enc → one ⚠ with a delete fixCommand naming the path (AC 1/4)', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'tokens.enc'), 'x');
    const findings = await check.run(ctx(paths));
    const warns = WARNS(findings);
    expect(warns).toHaveLength(1);
    expect(warns[0].message).toContain('tokens.enc');
    expect(warns[0].fixCommand).toContain(path.join(paths.configDir, 'tokens.enc'));
    expect(warns[0].fixCommand).toMatch(/^rm /);
  });

  test('ai-knowledge.json → one ⚠ with a delete fixCommand (AC 2/4)', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'ai-knowledge.json'), '{}');
    const findings = await check.run(ctx(paths));
    const warns = WARNS(findings);
    expect(warns).toHaveLength(1);
    expect(warns[0].message).toContain('ai-knowledge.json');
    expect(warns[0].fixCommand).toContain('ai-knowledge.json');
  });

  test('upgrade backup + temp dirs → one ⚠ listing them, recursive delete fixCommand (AC 3/4)', async () => {
    const paths = makeFixture();
    fs.mkdirSync(path.join(paths.admHome, 'app.bak-1730000000000'));
    fs.mkdirSync(path.join(paths.admHome, 'runtime.bak-1730000000001'));
    fs.mkdirSync(path.join(paths.tmpDir, 'adm-upgrade-abc123'));
    const findings = await check.run(ctx(paths));
    const warns = WARNS(findings);
    expect(warns).toHaveLength(1);
    expect(warns[0].message).toContain('app.bak-1730000000000');
    expect(warns[0].message).toContain('runtime.bak-1730000000001');
    expect(warns[0].message).toContain('adm-upgrade-abc123');
    expect(warns[0].fixCommand).toMatch(/^(rm -rf |Remove-Item -Recurse)/);
  });

  test('Windows platform → PowerShell Remove-Item fixCommand', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'tokens.enc'), 'x');
    const findings = await check.run(ctx(paths, 'win32'));
    expect(WARNS(findings)[0].fixCommand).toContain('Remove-Item');
  });

  test('clean fixture → single ✓ (AC 4/4)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
    expect(WARNS(findings)).toHaveLength(0);
  });
});
