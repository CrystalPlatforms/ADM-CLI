const fs = require('fs');
const os = require('os');
const path = require('path');
const { runUninstall } = require('../../../src/commands/uninstall');

function makeHomeFixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-home-'));
  return { home, logs: [], errs: [] };
}

describe('runUninstall — idempotency contract', () => {
  test('first run removes ~/.adm, second run says already removed; both exit 0', async () => {
    const f = makeHomeFixture();
    const configDir = path.join(f.home, '.adm');
    fs.mkdirSync(configDir);
    fs.writeFileSync(path.join(configDir, 'config.json'), '{}');

    const code1 = await runUninstall({
      configDir, home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code1).toBe(0);
    expect(fs.existsSync(configDir)).toBe(false);
    expect(f.logs.join('\n')).toContain(`Removed ${configDir}`);

    const code2 = await runUninstall({
      configDir, home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code2).toBe(0);
    expect(f.logs.join('\n')).toContain('already removed');
  });

  test('removes ADM PATH marker lines from rc files only', async () => {
    const f = makeHomeFixture();
    const bashrc = path.join(f.home, '.bashrc');
    fs.writeFileSync(bashrc, [
      'export EDITOR=vim',
      'export PATH="/x:$PATH"  # adm-cli npm path',
      'alias ll="ls -la"',
    ].join('\n'));

    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code).toBe(0);

    const content = fs.readFileSync(bashrc, 'utf8');
    expect(content).toContain('export EDITOR=vim');
    expect(content).toContain('alias ll');
    expect(content).not.toContain('adm-cli');
    expect(f.logs.join('\n')).toContain('.bashrc');
  });

  test('rc files with no ADM lines are left untouched', async () => {
    const f = makeHomeFixture();
    const zshrc = path.join(f.home, '.zshrc');
    const original = 'export PATH="/usr/local/bin:$PATH"\n';
    fs.writeFileSync(zshrc, original);

    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code).toBe(0);
    expect(fs.readFileSync(zshrc, 'utf8')).toBe(original);
  });

  test('AC: completion entries (marker + source line) are removed from rc files', async () => {
    const f = makeHomeFixture();
    const zshrc = path.join(f.home, '.zshrc');
    fs.writeFileSync(zshrc, [
      'export EDITOR=vim',
      '',
      '# adm-cli completion',
      'source "/home/x/.adm/app/scripts/completion/adm.zsh"',
    ].join('\n'));

    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code).toBe(0);

    const content = fs.readFileSync(zshrc, 'utf8');
    expect(content).toContain('export EDITOR=vim');
    expect(content).not.toContain('adm-cli completion');
    expect(content).not.toContain('scripts/completion/adm.zsh');
  });

  test('win32: PowerShell profiles wired by install.ps1 are cleaned with the marker', async () => {
    const f = makeHomeFixture();
    const profile = path.join(f.home, 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShellProfile.ps1');
    fs.mkdirSync(path.dirname(profile), { recursive: true });
    fs.writeFileSync(profile, [
      'Set-Alias ll Get-ChildItem',
      '',
      '# adm-cli completion',
      '. "C:\\Users\\x\\AppData\\Local\\adm\\app\\scripts\\completion\\adm.ps1"',
    ].join('\n'));

    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
      platform: 'win32',
    });
    expect(code).toBe(0);

    const content = fs.readFileSync(profile, 'utf8');
    expect(content).toContain('Set-Alias ll Get-ChildItem');
    expect(content).not.toContain('adm-cli completion');
    expect(content).not.toContain('completion\\adm.ps1');
    expect(f.logs.join('\n')).toContain('WindowsPowerShell');
  });

  test('fish rc: the fish_add_path PATH line is removed with its marker', async () => {
    const f = makeHomeFixture();
    const config = path.join(f.home, '.config', 'fish', 'config.fish');
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.writeFileSync(config, [
      'set -gx EDITOR vim',
      '',
      '# adm-cli',
      'fish_add_path "$HOME/.local/bin"',
      '',
      '# adm-cli completion',
      'source "/home/x/.adm/app/scripts/completion/adm.fish"',
    ].join('\n'));

    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code).toBe(0);

    const content = fs.readFileSync(config, 'utf8');
    expect(content).toContain('set -gx EDITOR vim');
    expect(content).not.toContain('adm-cli');
    expect(content).not.toContain('fish_add_path');
  });

  test('AC: output never suggests npm (the npm channel is retired)', async () => {
    const f = makeHomeFixture();
    const code = await runUninstall({
      configDir: path.join(f.home, '.adm'), home: f.home,
      log: s => f.logs.push(s), err: s => f.errs.push(s),
    });
    expect(code).toBe(0);
    expect(f.logs.join('\n')).not.toMatch(/npm/i);
  });
});
