const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { COMMANDS } = require('../../../src/commands');
const { showHelp } = require('../../../src/commands/help');

// Registration ACs (issue #49): the command is visible in `adm help`, in all
// four completion scripts, and the real CLI answers on `adm doctor --json`.

const COMPLETION_DIR = path.join(__dirname, '..', '..', '..', 'scripts', 'completion');
const BASH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.bash'), 'utf8');
const ZSH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.zsh'), 'utf8');
const FISH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.fish'), 'utf8');
const PS1 = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.ps1'), 'utf8');

describe('doctor in the frozen CLI surface', () => {
  test('src/commands.js registers the command with its three flags', () => {
    const doctor = COMMANDS.find(c => c.name === 'doctor');
    expect(doctor).toBeTruthy();
    expect(doctor.flags).toEqual(['--install', '--env', '--json']);
    expect(doctor.summary).toContain('Health check');
  });

  test('adm help shows the doctor line', () => {
    const help = showHelp();
    expect(help).toContain('doctor');
    expect(help).toContain('--install|--env|--json');
  });
});

describe('doctor in the 4 completion scripts (observable AC)', () => {
  test('bash offers doctor and its flags', () => {
    expect(BASH).toMatch(/local commands="[^"]*\bdoctor\b[^"]*"/);
    expect(BASH).toContain('"--install --env --json"');
  });

  test('zsh offers doctor and its flags', () => {
    expect(ZSH).toContain("'doctor:");
    expect(ZSH).toContain('--install');
    expect(ZSH).toContain('--env');
    expect(ZSH).toContain('--json');
  });

  test('fish offers doctor and its flags', () => {
    expect(FISH).toMatch(/-a '[^']*\bdoctor\b[^']*'/);
    expect(FISH).toContain("__fish_seen_subcommand_from doctor' -l install");
    expect(FISH).toContain("__fish_seen_subcommand_from doctor' -l env");
    expect(FISH).toContain("__fish_seen_subcommand_from doctor' -l json");
  });

  test('PowerShell offers doctor and its flags', () => {
    expect(PS1).toMatch(/'doctor'/);
    expect(PS1).toContain("@('--install', '--env', '--json')");
  });
});

describe('the real binary answers on `adm doctor --json`', () => {
  test('spawning bin/adm doctor --json prints one report document (exit in 0/1/2)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-e2e-'));
    // Stub fetch INSIDE the spawned process (tests/helpers/stub-fetch.js) —
    // the e2e must not touch api.github.com (no-network convention).
    const stub = path.join(__dirname, '..', '..', 'helpers', 'stub-fetch.js');
    const result = spawnSync(process.execPath,
      [path.join(__dirname, '..', '..', '..', 'bin', 'adm'), 'doctor', '--json'], {
        encoding: 'utf8',
        timeout: 30000,
        cwd: path.join(__dirname, '..', '..', '..', '..'),
        env: { ...process.env, ADM_CONFIG_DIR: tmp, NODE_OPTIONS: `--require ${stub}` },
      });
    expect([0, 1, 2]).toContain(result.status);
    const report = JSON.parse(result.stdout); // single JSON doc on stdout
    expect(report.schema).toBe('adm.doctor-report@1');
    expect(typeof report.summary.ok).toBe('number');
    expect(Array.isArray(report.findings)).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'doctor-last.json'))).toBe(true);
  });
});
