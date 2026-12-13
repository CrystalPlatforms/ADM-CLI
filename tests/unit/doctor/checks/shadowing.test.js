const shadowing = require('../../../../src/doctor/checks/shadowing');

// Check 7 AC (issue #51): the same command in multiple PATH dirs → ⚠ listing
// every location with the winner decided by PATH ORDER (first dir wins).
// Synthetic paths + virtual fs (injected statSync/accessSync) — host-agnostic.

const check = { id: shadowing.ID, run: shadowing.run };

const norm = p => String(p).replace(/\\/g, '/');

function makeVfs(files = []) {
  const fileSet = new Set(files.map(norm));
  return {
    statSync: p => {
      if (fileSet.has(norm(p))) return { isFile: () => true, isDirectory: () => false };
      const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
    },
    accessSync: p => {
      if (!fileSet.has(norm(p))) { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; }
    },
    readdirSync: () => [],
  };
}

function ctx(fs, envPath, platform = 'linux') {
  return {
    fs,
    env: { PATH: envPath },
    platform,
    home: '/fixture/home',
    admHome: '/fixture/adm',
    configDir: '/fixture/config',
    binDir: '/fixture/first',
    tmpDir: '/fixture',
    statSync: fs.statSync,
    accessSync: fs.accessSync,
    channel: 'bundle',
    appVersion: '0.5.0',
  };
}

describe('doctor check shadowing', () => {
  test('two "node" on PATH → one ⚠ listing both paths, winner = first in PATH order (AC)', async () => {
    const fs = makeVfs(['/fixture/second/node', '/fixture/first/node']);
    const findings = await check.run(ctx(fs, '/fixture/second:/fixture/first'));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'shadowing', scope: 'env', severity: 'warn' });
    expect(findings[0].message).toContain("'node'");
    expect(findings[0].message.indexOf('/fixture/second/node'))
      .toBeLessThan(findings[0].message.indexOf('/fixture/first/node'));
    expect(findings[0].message).toContain('wins');
  });

  test('a single node on PATH → ✓ (no shadowing)', async () => {
    const fs = makeVfs(['/fixture/first/node']);
    const findings = await check.run(ctx(fs, '/fixture/first:/fixture/second'));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('clean PATH with no candidates → ✓', async () => {
    const fs = makeVfs([]);
    const findings = await check.run(ctx(fs, '/fixture/first:/fixture/second'));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('ok');
  });

  test('each shadowed command gets its own finding', async () => {
    const fs = makeVfs([
      '/fixture/first/node', '/fixture/second/node',
      '/fixture/first/git', '/fixture/second/git',
    ]);
    const findings = await check.run(ctx(fs, '/fixture/first:/fixture/second'));
    const warns = findings.filter(f => f.severity === 'warn');
    expect(warns).toHaveLength(2);
    expect(warns.map(f => f.message.match(/'([a-z]+)'/)[1]).sort()).toEqual(['git', 'node']);
  });

  test('Windows: candidate resolution honors the platform extensions', async () => {
    const fs = makeVfs(['C:\\f\\a\\node.exe', 'C:\\f\\b\\node.exe']);
    const findings = await check.run(ctx(fs, 'C:\\f\\a;C:\\f\\b', 'win32'));
    expect(findings.filter(f => f.severity === 'warn')).toHaveLength(1);
    expect(findings[0].message).toContain("'node'");
    expect(findings[0].message).toContain('node.exe');
  });

  test('a directory sharing the command name does not count (statSync isFile gate)', async () => {
    const fs = {
      statSync: p => {
        if (p === '/fixture/first/node') return { isFile: () => false, isDirectory: () => true };
        const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e;
      },
      accessSync: p => {
        if (p !== '/fixture/first/node') { const e = new Error('EACCES'); throw e; }
      },
      readdirSync: () => [],
    };
    const findings = await check.run(ctx(fs, '/fixture/first:/fixture/second'));
    expect(findings[0].severity).toBe('ok');
  });
});
