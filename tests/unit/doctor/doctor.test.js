const fs = require('fs');
const os = require('os');
const path = require('path');
const { runDoctor } = require('../../../src/doctor');
const { finding } = require('../../../src/doctor/util');
const { route } = require('../../../src/router');

// Pipeline ACs (issues #49/#50/#51/#52), run against fixture dirs only.
//
// Assumptions frozen here:
//   - Tests call runDoctor DIRECTLY: the doctor module's only disk write is
//     doctor-last.json (the legacy-cleanup of a full `adm` start is a router
//     concern and writes config.json — deliberately out of this suite).
//   - Exit codes: 0 = no ⚠/✗, 1 = ⚠, 2 = ✗ (✗ wins) — scan-result mapping.
//   - doctor-last.json content is byte-identical to the `--json` stdout
//     (log() adds the trailing newline both places).
//   - Pre-v3 (npm-channel) installs produce info findings ("nie dotyczy")
//     that are neutral for the exit code.

function makeFixture({ bundle = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-pipe-'));
  const paths = {
    root,
    configDir: path.join(root, 'config'),
    admHome: path.join(root, 'adm'),
    binDir: path.join(root, 'bin'),
    tmpDir: path.join(root, 'tmp'),
    home: path.join(root, 'home'),
  };
  for (const p of Object.values(paths)) fs.mkdirSync(p, { recursive: true });
  if (bundle) {
    fs.mkdirSync(path.join(paths.admHome, 'app', 'bin'), { recursive: true });
    fs.mkdirSync(path.join(paths.admHome, 'runtime', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(paths.admHome, 'app', 'package.json'),
      JSON.stringify({ version: '0.5.0', engines: { node: '>=20' } }));
    fs.writeFileSync(path.join(paths.admHome, 'app', 'bin', 'adm'), '#!/bin/sh\n');
    fs.writeFileSync(path.join(paths.admHome, 'runtime', 'bin', 'node'), 'ELF');
    fs.writeFileSync(path.join(paths.binDir, 'adm'), '#!/bin/sh\n');
  }
  return paths;
}

function deps(paths, opts = {}) {
  const out = [];
  const errs = [];
  return {
    out,
    errs,
    log: s => out.push(s),
    err: s => errs.push(s),
    env: opts.env || { PATH: paths.binDir },
    platform: opts.platform || 'linux',
    home: paths.home,
    admHome: opts.admHome || paths.admHome,
    configDir: paths.configDir,
    binDir: opts.binDir || paths.binDir,
    tmpDir: paths.tmpDir,
    exec: opts.exec || (async () => ({ stdout: 'v20.18.1\n' })),
    // The faza-4 checks hit the network and the volume — stubbed per repo
    // convention (zero real network / real volumes in tests):
    fetch: opts.fetch || (async () => ({ ok: true, status: 200 })),
    statfs: opts.statfs || (async () => ({ bsize: 4096, bavail: 10_000_000 })),
    version: '0.5.0-test',
    channel: opts.channel,
    checks: opts.checks,
  };
}

const reportOf = out => JSON.parse(out.join('\n')); // only for --json runs

describe('runDoctor — full scan on a healthy fixture (AC: all ✓, exit 0)', () => {
  test('every finding is ✓, the report is sectioned and the summary is rendered', async () => {
    const paths = makeFixture();
    const d = deps(paths);
    const code = await runDoctor([], d);
    expect(code).toBe(0);
    expect(d.out.some(l => l.includes('Install'))).toBe(true);
    expect(d.out.some(l => l.includes('Env'))).toBe(true);
    expect(d.out.join('\n')).toContain('Summary:');
    expect(d.out.join('\n')).toContain('scanned in');
    expect(d.out.join('\n')).not.toContain('⚠');
    expect(d.out.join('\n')).not.toContain('✗');
  });
});

describe('runDoctor — --json contract (AC)', () => {
  test('stdout is exactly one JSON document with the frozen schema, no ANSI', async () => {
    const paths = makeFixture();
    const d = deps(paths);
    const code = await runDoctor(['--json'], d);
    expect(code).toBe(0);

    const text = d.out.join('\n');
    expect(text).not.toContain('\x1b'); // zero ANSI in a pipe
    const report = JSON.parse(text); // parses as ONE document
    expect(report.schema).toBe('adm.doctor-report@1');
    expect(Object.keys(report).sort()).toEqual(['findings', 'meta', 'schema', 'summary']);
    expect(Object.keys(report.meta).sort())
      .toEqual(['admVersion', 'durationMs', 'platform', 'scanStartedAt', 'scope']);
    expect(report.meta).toMatchObject({ admVersion: '0.5.0-test', platform: 'linux', scope: 'full' });
    expect(report.summary).toEqual({ ok: 10, info: 0, warn: 0, error: 0 }); // drift emits no finding on an absent registry (install scope owns it)
    expect(report.findings.every(f => f.severity === 'ok')).toBe(true);
  });
});

describe('runDoctor — doctor-last.json (AC)', () => {
  test('always written to the config dir, byte-identical to the --json stdout', async () => {
    const paths = makeFixture();
    const file = path.join(paths.configDir, 'doctor-last.json');

    await runDoctor([], deps(paths));
    expect(fs.existsSync(file)).toBe(true);

    const d = deps(paths);
    await runDoctor(['--json'], d);
    const fileText = fs.readFileSync(file, 'utf8');
    const stdoutText = `${d.out.join('\n')}\n`;
    expect(fileText).toBe(stdoutText);
    expect(JSON.parse(fileText).schema).toBe('adm.doctor-report@1');
  });

  test('respects ADM_CONFIG_DIR passed through the env (module contract)', async () => {
    const paths = makeFixture();
    const env = { ADM_CONFIG_DIR: paths.configDir, PATH: paths.binDir };
    await runDoctor([], deps(paths, { env }));
    expect(fs.existsSync(path.join(paths.configDir, 'doctor-last.json'))).toBe(true);
  });

  test('atomic write: no temp files left in the config dir after the scan', async () => {
    const paths = makeFixture();
    await runDoctor([], deps(paths));
    expect(fs.readdirSync(paths.configDir)).toEqual(['doctor-last.json']);
  });
});

describe('runDoctor — exit codes on 3 fixture classes (AC)', () => {
  test('clean fixture → 0', async () => {
    const paths = makeFixture();
    expect(await runDoctor([], deps(paths))).toBe(0);
  });

  test('fixture with a ⚠ (leftover tokens.enc) → 1', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'tokens.enc'), 'x');
    expect(await runDoctor([], deps(paths))).toBe(1);
  });

  test('fixture with a ✗ (broken config.json) → 2 — ✗ wins over ⚠', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'config.json'), '{broken');
    fs.writeFileSync(path.join(paths.configDir, 'tokens.enc'), 'x');
    const d = deps(paths);
    const code = await runDoctor(['--json'], d);
    expect(code).toBe(2);
    expect(reportOf(d.out).summary).toMatchObject({ error: 1, warn: 1 });
  });
});

describe('runDoctor — usage errors (AC)', () => {
  test('unknown flag → stderr enumerates the valid flags, exit 1, stdout empty', async () => {
    const paths = makeFixture();
    const d = deps(paths);
    const code = await runDoctor(['--instal'], d);
    expect(code).toBe(1);
    expect(d.out).toEqual([]);
    expect(d.errs.join('\n')).toContain('Unknown flag for "doctor": --instal');
    expect(d.errs.join('\n')).toContain('--install');
    expect(d.errs.join('\n')).toContain('--env');
    expect(d.errs.join('\n')).toContain('--json');
  });

  test('unknown flag + --json → one-line usage envelope on stdout (AC)', async () => {
    const paths = makeFixture();
    const d = deps(paths);
    const code = await runDoctor(['--instal', '--json'], d);
    expect(code).toBe(1);
    expect(d.out).toHaveLength(1);
    const envelope = JSON.parse(d.out[0]);
    expect(envelope).toMatchObject({ error: 'usage' });
    expect(envelope.validFlags).toEqual(['--install', '--env', '--json']);
    expect(d.out[0]).not.toContain('\n');
    expect(d.errs.join('\n')).toContain('Unknown flag');
  });

  test('a usage error never scans: no doctor-last.json is written', async () => {
    const paths = makeFixture();
    await runDoctor(['--instal'], deps(paths));
    expect(fs.existsSync(path.join(paths.configDir, 'doctor-last.json'))).toBe(false);
  });
});

describe('runDoctor — pre-v3 installs: info pattern ("nie dotyczy") (AC)', () => {
  test('npm-channel fixture → info findings rendered as –, exit stays 0', async () => {
    const paths = makeFixture({ bundle: false });
    const env = { ADM_CHANNEL: 'npm', PATH: paths.binDir };
    const plain = deps(paths, { env, channel: 'npm' });
    const code = await runDoctor([], plain);
    expect(code).toBe(0);
    expect(plain.out.join('\n')).toContain('–');

    const json = deps(paths, { env, channel: 'npm' });
    await runDoctor(['--json'], json);
    const report = reportOf(json.out);
    expect(report.findings.filter(f => f.severity === 'info').length).toBeGreaterThanOrEqual(2);
    expect(report.summary.error).toBe(0);
    expect(report.summary.warn).toBe(0);
  });
});

describe('runDoctor — read-only scan (AC: config dir unchanged apart from doctor-last.json)', () => {
  test('the config-dir tree keeps every pre-existing file with its content', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'config.json'), JSON.stringify({ cleanedAt: '2026-01-01T00:00:00.000Z' }));
    fs.writeFileSync(path.join(paths.configDir, 'installed.json'), '[]');
    fs.writeFileSync(path.join(paths.configDir, 'notes.txt'), 'keep me');

    const before = snapshot(paths.configDir);
    await runDoctor([], deps(paths));
    const after = snapshot(paths.configDir);

    expect(Object.keys(after).sort())
      .toEqual([...Object.keys(before), 'doctor-last.json'].sort());
    for (const [rel, content] of Object.entries(before)) {
      expect(after[rel]).toBe(content);
    }
  });
});

describe('runDoctor — scope flags', () => {
  function spyChecks() {
    const calls = [];
    const mk = (id, scope) => ({
      id,
      scope,
      run: async () => { calls.push(id); return [finding(id, scope, 'ok', id)]; },
    });
    return { calls, checks: [mk('install-spy', 'install'), mk('env-spy', 'env')] };
  }

  test('--install runs ONLY install checks (AC: no env check calls)', async () => {
    const paths = makeFixture({ bundle: false });
    const { calls, checks } = spyChecks();
    const d = deps(paths, { checks });
    await runDoctor(['--install', '--json'], d);
    expect(calls).toEqual(['install-spy']);
    expect(reportOf(d.out).meta.scope).toBe('install');
    expect(reportOf(d.out).findings.every(f => f.scope === 'install')).toBe(true);
  });

  test('--env runs ONLY env checks (AC)', async () => {
    const paths = makeFixture({ bundle: false });
    const { calls, checks } = spyChecks();
    const d = deps(paths, { checks });
    await runDoctor(['--env', '--json'], d);
    expect(calls).toEqual(['env-spy']);
    expect(reportOf(d.out).meta.scope).toBe('env');
    expect(reportOf(d.out).findings.every(f => f.scope === 'env')).toBe(true);
  });

  test('both flags together = full scan (union)', async () => {
    const paths = makeFixture({ bundle: false });
    const { calls, checks } = spyChecks();
    const d = deps(paths, { checks });
    await runDoctor(['--install', '--env', '--json'], d);
    expect(calls).toEqual(['install-spy', 'env-spy']);
    expect(reportOf(d.out).meta.scope).toBe('full');
  });

  test('no flags = full scan (AC: bez flag runie się pełny zakres)', async () => {
    const paths = makeFixture({ bundle: false });
    const { calls, checks } = spyChecks();
    const d = deps(paths, { checks });
    await runDoctor(['--json'], d);
    expect(calls).toEqual(['install-spy', 'env-spy']);
    expect(reportOf(d.out).meta.scope).toBe('full');
  });
});

describe('runDoctor — full scan adds findings without touching old ones (faza 2 regression AC)', () => {
  test('install finding and env finding coexist in one full report', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'tokens.enc'), 'x'); // install ⚠
    fs.writeFileSync(path.join(paths.home, '.bashrc'), '# adm-cli\nexport PATH="$HOME/.local/bin:$PATH"\n');
    fs.writeFileSync(path.join(paths.home, '.zshrc'), '# adm-cli\nexport PATH="$HOME/.local/bin:$PATH"\n'); // env ⚠

    const d = deps(paths);
    const code = await runDoctor(['--json'], d);
    const report = reportOf(d.out);
    expect(code).toBe(1);
    expect(report.findings.some(f => f.id === 'leftovers' && f.scope === 'install')).toBe(true);
    expect(report.findings.some(f => f.id === 'path-audit' && f.scope === 'env')).toBe(true);
  });
});

describe('runDoctor — every symptom exactly once (faza 3 no-dup AC)', () => {
  test('a missing tool binary is reported ONCE (install scope), the manager gap separately in env', async () => {
    const paths = makeFixture();
    fs.writeFileSync(path.join(paths.configDir, 'installed.json'),
      JSON.stringify([{ id: 'ghost-tool', name: 'ghost', method: 'brew' }]));

    const d = deps(paths);
    await runDoctor(['--json'], d);
    const report = reportOf(d.out);

    const binaryFindings = report.findings.filter(f => f.message.includes('ghost-tool') && f.severity === 'error');
    expect(binaryFindings).toHaveLength(1);
    expect(binaryFindings[0].scope).toBe('install');
    expect(binaryFindings[0].id).toBe('config-validate'); // merged config+installed check (issue #52)

    const managerFindings = report.findings.filter(f => f.id === 'registry-drift');
    expect(managerFindings).toHaveLength(1);
    expect(managerFindings[0].scope).toBe('env');
    expect(managerFindings[0].severity).toBe('warn');
  });
});

describe('runDoctor — full-scan performance (issue #52 AC)', () => {
  test('all 9 checks with a 200 ms network mock scan in < 5 s', async () => {
    const paths = makeFixture();
    const slowFetch = async () =>
      new Promise(resolve => setTimeout(() => resolve({ ok: true, status: 200 }), 200));
    const d = deps(paths, { fetch: slowFetch });
    const wallStart = Date.now();
    const code = await runDoctor(['--json'], d);
    const wallMs = Date.now() - wallStart;

    expect(code).toBe(0);
    const report = reportOf(d.out);
    expect(report.meta.durationMs).toBeLessThan(5000);
    expect(wallMs).toBeLessThan(5000); // the run itself never hangs either
  });
});

describe('route — starting `adm` (menu) never runs the doctor (AC)', () => {
  test('a wizard start writes no doctor-last.json in the config dir', async () => {
    const paths = makeFixture({ bundle: false });
    const previousConfig = process.env.ADM_CONFIG_DIR;
    const previousTools = process.env.ADM_TOOLS;
    process.env.ADM_CONFIG_DIR = paths.configDir;
    delete process.env.ADM_TOOLS;
    try {
      const code = await route([], {
        tty: true,
        wizard: async () => 0, // the menu opens; nothing else runs
        log: () => {},
        err: () => {},
      });
      expect(code).toBe(0);
    } finally {
      if (previousConfig === undefined) delete process.env.ADM_CONFIG_DIR;
      else process.env.ADM_CONFIG_DIR = previousConfig;
      if (previousTools !== undefined) process.env.ADM_TOOLS = previousTools;
    }
    expect(fs.existsSync(path.join(paths.configDir, 'doctor-last.json'))).toBe(false);
    expect(fs.readdirSync(paths.configDir)).toEqual([]);
  });
});

function snapshot(dir) {
  const out = {};
  const walk = (cur, rel) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const child = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(child, childRel);
      else out[childRel] = fs.readFileSync(child, 'utf8');
    }
  };
  walk(dir, '');
  return out;
}
