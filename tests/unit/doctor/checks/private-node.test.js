const fs = require('fs');
const os = require('os');
const path = require('path');
const privateNode = require('../../../../src/doctor/checks/private-node');

// Check 5 AC (issue #50, mock exec): runs + expected version → ✓; crash → ✗;
// private runtime dir present in the system PATH → ⚠ (the leak).
//
// Assumptions frozen here: "expected version" = the app's engines major
// (>= 20). A MISSING runtime is layout (bundle check owns that symptom) →
// this check notes it as info. npm installs → info (nothing applies).

const check = { id: privateNode.ID, run: privateNode.run };

function makeFixture({ withRuntime = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-node-'));
  const admHome = path.join(root, 'adm');
  fs.mkdirSync(path.join(admHome, 'app'), { recursive: true });
  fs.writeFileSync(path.join(admHome, 'app', 'package.json'),
    JSON.stringify({ version: '0.5.0', engines: { node: '>=20' } }));
  if (withRuntime) {
    fs.mkdirSync(path.join(admHome, 'runtime', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(admHome, 'runtime', 'bin', 'node'), 'ELF');
  }
  const binDir = path.join(root, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  return { root, admHome, binDir };
}

function ctx(paths, opts = {}) {
  return {
    fs: opts.fs || fs,
    env: opts.env || { PATH: paths.binDir },
    platform: opts.platform || 'linux',
    home: paths.root,
    admHome: paths.admHome,
    configDir: path.join(paths.root, 'config'),
    binDir: paths.binDir,
    tmpDir: paths.root,
    statSync: (opts.fs || fs).statSync,
    accessSync: (opts.fs || fs).accessSync,
    exec: opts.exec || (async () => ({ stdout: 'v20.18.1\n' })),
    channel: opts.channel || 'bundle',
    appVersion: '0.5.0',
  };
}

describe('doctor check private-node', () => {
  test('runs and satisfies the engines requirement → ✓ with the version (AC 1/3)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths));
    const ok = findings.find(f => f.severity === 'ok');
    expect(ok).toBeTruthy();
    expect(ok.message).toContain('v20.18.1');
    expect(findings.filter(f => f.severity === 'error' || f.severity === 'warn')).toHaveLength(0);
  });

  test('crashing runtime (mock exec) → ✗ with `adm upgrade` (AC 2/3)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths, {
      exec: async () => { throw new Error('spawn failed: segment'); },
    }));
    const err = findings.find(f => f.severity === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('crashes');
    expect(err.fixCommand).toBe('adm upgrade');
  });

  test('too-old runtime → ✗ (mock exec reports an old major)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths, { exec: async () => ({ stdout: 'v14.21.1\n' }) }));
    const err = findings.find(f => f.severity === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('too old');
    expect(err.fixCommand).toBe('adm upgrade');
  });

  test('private runtime dir leaked into PATH → ⚠ naming the dir (AC 3/3, synthetic POSIX)', async () => {
    // virtual fs over synthetic paths — the leak test must not depend on the
    // host OS (the fixture is POSIX on every CI machine)
    const nodeBin = '/fixture/adm/runtime/bin/node';
    const files = new Map([[nodeBin, 'ELF'], ['/fixture/adm/app/package.json', JSON.stringify({ version: '0.5.0', engines: { node: '>=20' } })]]);
    const norm = p => String(p).replace(/\\/g, '/');
    const vfs = {
      accessSync: p => { if (!files.has(norm(p))) { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; } },
      statSync: p => {
        if (!files.has(norm(p))) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
        return { isFile: () => true, isDirectory: () => false };
      },
      readFileSync: p => {
        if (!files.has(norm(p))) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
        return files.get(norm(p));
      },
      readdirSync: () => [],
    };
    const findings = await check.run(ctx({
      root: '/fixture',
      admHome: '/fixture/adm',
      binDir: '/fixture/bin',
    }, { fs: vfs, env: { PATH: '/fixture/bin:/fixture/adm/runtime/bin' } }));
    const warn = findings.find(f => f.severity === 'warn');
    expect(warn).toBeTruthy();
    expect(warn.message).toContain('leaks into PATH');
    expect(warn.message).toContain('/fixture/adm/runtime/bin');
  });

  test('private runtime dir leaked into PATH → ⚠ on Windows-style PATH (real paths, string-only)', async () => {
    const paths = makeFixture();
    fs.mkdirSync(path.join(paths.admHome, 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(paths.admHome, 'runtime', 'node.exe'), 'MZ'); // win32 layout needs this binary
    const leakedDir = path.join(paths.admHome, 'runtime'); // the win32 runtime layout
    const findings = await check.run(ctx(paths, { platform: 'win32', env: { PATH: `${paths.binDir};${leakedDir}` } }));
    const warn = findings.find(f => f.severity === 'warn');
    expect(warn).toBeTruthy();
    expect(warn.message).toContain(leakedDir);
  });

  test('missing runtime → info only (absence is the bundle check\'s symptom)', async () => {
    const paths = makeFixture({ withRuntime: false });
    const findings = await check.run(ctx(paths));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('info');
  });

  test('npm-channel install → info (nothing applies)', async () => {
    const paths = makeFixture();
    const findings = await check.run(ctx(paths, { channel: 'npm' }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('info');
    expect(findings[0].message).toContain('npm');
  });

  test('Windows layout: runtime\\node.exe is the probed binary', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-node-win-'));
    const admHome = path.join(root, 'adm');
    fs.mkdirSync(path.join(admHome, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(admHome, 'app'), { recursive: true });
    fs.writeFileSync(path.join(admHome, 'app', 'package.json'),
      JSON.stringify({ version: '0.5.0', engines: { node: '>=20' } }));
    fs.writeFileSync(path.join(admHome, 'runtime', 'node.exe'), 'MZ');
    const probeArgs = [];
    await check.run({
      fs, env: { PATH: '' }, platform: 'win32', home: root, admHome,
      configDir: path.join(root, 'config'), binDir: path.join(root, 'bin'),
      tmpDir: root, statSync: fs.statSync, accessSync: fs.accessSync,
      exec: async file => { probeArgs.push(file); return { stdout: 'v20.18.1\n' }; },
      channel: 'bundle', appVersion: '0.5.0',
    });
    expect(probeArgs[0]).toBe(path.join(admHome, 'runtime', 'node.exe'));
  });
});
