const path = require('path');
const pathAudit = require('../../../../src/doctor/checks/path-audit');

// Check 6 AC (issue #51): duplicate PATH entry + dead directory + adm markers
// in two rc files → THREE separate ⚠ findings, each with its location.
// Clean PATH → single ✓. Read-only: rc files are read, never modified.
//
// All fixtures are SYNTHETIC paths on a virtual fs (injected statSync /
// readFileSync — the manager-probe convention) so the test behaves the same
// on every CI host.

const check = { id: pathAudit.ID, run: pathAudit.run };

const norm = p => String(p).replace(/\\/g, '/');

const MARKER_LINE = '# adm-cli\nexport PATH="$HOME/.local/bin:$PATH"\n';

// virtual fs: dirs map (path → true), files map (path → content)
function makeVfs(dirs = [], files = {}) {
  const dirSet = new Set(dirs.map(norm));
  const fileMap = new Map(Object.entries(files).map(([k, v]) => [norm(k), v]));
  return {
    statSync: p => {
      if (dirSet.has(norm(p))) return { isFile: () => false, isDirectory: () => true };
      if (fileMap.has(p)) return { isFile: () => true, isDirectory: () => false };
      const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
    },
    accessSync: p => {
      if (!dirSet.has(norm(p)) && !fileMap.has(norm(p))) { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; }
    },
    readFileSync: p => {
      if (fileMap.has(norm(p))) return fileMap.get(norm(p));
      const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
    },
    readdirSync: () => [],
  };
}

function ctx(opts) {
  return {
    fs: opts.fs,
    env: { PATH: opts.envPath },
    platform: opts.platform || 'linux',
    home: opts.home,
    admHome: '/fixture/adm',
    configDir: '/fixture/config',
    binDir: opts.home,
    tmpDir: '/fixture',
    statSync: opts.fs.statSync,
    accessSync: opts.fs.accessSync,
    channel: 'bundle',
    appVersion: '0.5.0',
  };
}

describe('doctor check path-audit', () => {
  test('duplicate + dead dir + double adm rc entry → three separate ⚠ with locations (AC)', async () => {
    const fs = makeVfs(['/fixture/a'],
      { '/fixture/home/.bashrc': MARKER_LINE, '/fixture/home/.zshrc': MARKER_LINE });
    const findings = await check.run(ctx({
      fs,
      envPath: '/fixture/a:/fixture/a:/fixture/ghost',
      home: '/fixture/home',
    }));

    const warns = findings.filter(f => f.severity === 'warn');
    expect(warns).toHaveLength(3);
    const dup = warns.find(f => f.message.includes('duplicate'));
    expect(dup.message).toContain('/fixture/a');
    const dead = warns.find(f => f.message.includes('does not exist'));
    expect(dead.message).toContain('/fixture/ghost');
    const rc = warns.find(f => f.message.includes('multiple rc files'));
    expect(rc.message).toContain('.bashrc');
    expect(rc.message).toContain('.zshrc');
  });

  test('clean PATH → single ✓ (AC 4/4)', async () => {
    const fs = makeVfs(['/fixture/a']);
    const findings = await check.run(ctx({ fs, envPath: '/fixture/a', home: '/fixture/home' }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
    expect(findings[0].message).toContain('clean');
  });

  test('a single adm rc entry is fine (no ⚠)', async () => {
    const fs = makeVfs(['/fixture/a'], { '/fixture/home/.bashrc': MARKER_LINE });
    const findings = await check.run(ctx({ fs, envPath: '/fixture/a', home: '/fixture/home' }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('Windows: PowerShell profiles count as rc files; entries split on ";"', async () => {
    const psProfile = path.join('/fixture/home', 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1');
    const psLegacy = path.join('/fixture/home', 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1');
    const fs = makeVfs(['/fixture/a', '/fixture/b'], { [psProfile]: MARKER_LINE, [psLegacy]: MARKER_LINE });
    const findings = await check.run(ctx({
      fs,
      envPath: '/fixture/a;/fixture/b',
      home: '/fixture/home',
      platform: 'win32',
    }));
    const rc = findings.find(f => f.severity === 'warn' && f.message.includes('multiple rc files'));
    expect(rc).toBeTruthy();
    expect(rc.message).toContain('Microsoft.PowerShell_profile.ps1');
  });

  test('rc files without adm markers never trigger the rc finding', async () => {
    const fs = makeVfs(['/fixture/a'],
      { '/fixture/home/.bashrc': 'export EDITOR=vim\n', '/fixture/home/.zshrc': 'export EDITOR=nano\n' });
    const findings = await check.run(ctx({ fs, envPath: '/fixture/a', home: '/fixture/home' }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('PATH with a Windows-style value splits on ";" even under a faked platform', async () => {
    const fs = makeVfs(['C:\\f\\a']);
    const findings = await check.run(ctx({
      fs,
      envPath: 'C:\\f\\a;C:\\f\\a;C:\\f\\ghost',
      home: 'C:\\f\\home',
      platform: 'linux', // faked platform, real Windows PATH value (repo convention)
    }));
    const warns = findings.filter(f => f.severity === 'warn');
    expect(warns).toHaveLength(2); // duplicate + dead dir, no rc markers
    expect(warns[0].message).toContain('C:\\f\\a');
  });
});
