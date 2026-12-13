const fs = require('fs');
const os = require('os');
const path = require('path');
const bundleIntegrity = require('../../../../src/doctor/checks/bundle-integrity');

// Check 1 AC (issue #49): healthy bundle fixture → ✓. Missing launcher → ✗
// with a fixCommand. Runtime in a wrong version → ✗ with a fixCommand.
// npm-channel installs → info lines ("nie dotyczy"), exit-neutral.
//
// Frozen interpretation of "wersje zgodne": the private runtime's version
// satisfies the app's engines requirement (node >= 20, parsed from the app
// package.json). The version probe goes through ctx.exec — mocked here
// (repo convention: no real child processes in tests).

const check = { id: bundleIntegrity.ID, run: bundleIntegrity.run };

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-bundle-'));
  const paths = {
    root,
    admHome: path.join(root, 'adm'),
    binDir: path.join(root, 'bin'),
    configDir: path.join(root, 'config'),
    home: path.join(root, 'home'),
  };
  for (const p of Object.values(paths)) fs.mkdirSync(p, { recursive: true });
  return paths;
}

function writeHealthyBundle(paths, { version = '0.5.0', engines = '>=20' } = {}) {
  fs.mkdirSync(path.join(paths.admHome, 'app', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(paths.admHome, 'runtime', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(paths.admHome, 'app', 'package.json'),
    JSON.stringify({ version, engines: { node: engines } }));
  fs.writeFileSync(path.join(paths.admHome, 'app', 'bin', 'adm'), '#!/bin/sh\n');
  fs.writeFileSync(path.join(paths.admHome, 'runtime', 'bin', 'node'), 'ELF');
  fs.writeFileSync(path.join(paths.binDir, 'adm'), '#!/bin/sh\n');
}

function ctx(paths, opts = {}) {
  return {
    fs,
    env: opts.env || { PATH: paths.binDir },
    platform: opts.platform || 'linux',
    home: paths.home,
    admHome: paths.admHome,
    configDir: paths.configDir,
    binDir: opts.binDir || paths.binDir,
    tmpDir: paths.root,
    statSync: fs.statSync,
    accessSync: fs.accessSync,
    exec: opts.exec || (async () => ({ stdout: 'v20.18.1\n' })),
    channel: opts.channel || 'bundle',
    appVersion: '0.5.0',
  };
}

const ERRORS = findings => findings.filter(f => f.severity === 'error');

describe('doctor check bundle-integrity', () => {
  test('healthy fixture → single ✓ (AC: healthy fixture, all ok)', async () => {
    const paths = makeFixture();
    writeHealthyBundle(paths);
    const findings = await check.run(ctx(paths));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'bundle-integrity', scope: 'install', severity: 'ok' });
    expect(findings[0].message).toContain('Bundle complete');
  });

  test('missing launcher → ✗ with `adm upgrade` as the ready fixCommand (AC)', async () => {
    const paths = makeFixture();
    writeHealthyBundle(paths);
    fs.unlinkSync(path.join(paths.binDir, 'adm'));
    const findings = await check.run(ctx(paths));
    const errs = ERRORS(findings);
    expect(errs).toHaveLength(1);
    expect(errs[0].message).toContain('Launcher missing');
    expect(errs[0].fixCommand).toBe('adm upgrade');
  });

  test('runtime in a wrong version → ✗ with `adm upgrade` as the ready fixCommand (AC)', async () => {
    const paths = makeFixture();
    writeHealthyBundle(paths);
    const findings = await check.run(ctx(paths, { exec: async () => ({ stdout: 'v18.19.0\n' }) }));
    const errs = ERRORS(findings);
    expect(errs).toHaveLength(1);
    expect(errs[0].severity).toBe('error');
    expect(errs[0].message).toContain('version mismatch');
    expect(errs[0].fixCommand).toBe('adm upgrade');
  });

  test('missing runtime → ✗ with `adm upgrade` (AC: brak elementu)', async () => {
    const paths = makeFixture();
    writeHealthyBundle(paths);
    fs.unlinkSync(path.join(paths.admHome, 'runtime', 'bin', 'node'));
    const findings = await check.run(ctx(paths));
    const errs = ERRORS(findings);
    expect(errs.some(f => f.message.includes('Private Node runtime missing'))).toBe(true);
    expect(errs.find(f => f.message.includes('runtime missing')).fixCommand).toBe('adm upgrade');
  });

  test('missing app → ✗ with the platform reinstall hint (AC: hint reinstalu)', async () => {
    const paths = makeFixture();
    writeHealthyBundle(paths);
    fs.rmSync(path.join(paths.admHome, 'app'), { recursive: true });
    const findings = await check.run(ctx(paths, { platform: 'linux' }));
    const errs = ERRORS(findings);
    expect(errs.some(f => f.message.includes('app missing or unreadable'))).toBe(true);
    expect(errs.find(f => f.message.includes('app missing')).fixCommand)
      .toContain('installer.sh');
  });

  test('npm-channel install → info ("nie dotyczy"), no error findings (AC)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths, { channel: 'npm' }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('info');
    expect(findings[0].message).toContain('npm');
    expect(ERRORS(findings)).toHaveLength(0);
  });
});
