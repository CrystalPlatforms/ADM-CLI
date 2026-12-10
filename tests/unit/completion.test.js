const fs = require('fs');
const path = require('path');
const { COMMANDS } = require('../../src/commands');

// #46 AC: the completion scripts reference EXACTLY the current CLI surface —
// every command is offered, nothing stale is suggested. src/commands.js is
// the source of truth (same contract the router enforces).
const COMPLETION_DIR = path.join(__dirname, '..', '..', 'scripts', 'completion');
const BASH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.bash'), 'utf8');
const ZSH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.zsh'), 'utf8');
const FISH = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.fish'), 'utf8');
const PS1 = fs.readFileSync(path.join(COMPLETION_DIR, 'adm.ps1'), 'utf8');

// Top-level tokens of the CLI surface: command names + aliases ('dotfiles
// sync' contributes the top-level 'dotfiles'; 'sync' is a subcommand).
const topLevel = new Set();
for (const cmd of COMMANDS) {
  topLevel.add(cmd.name.split(' ')[0]);
  for (const alias of cmd.aliases || []) topLevel.add(alias);
}

// Tokens the completion scripts may legitimately mention beyond top-level
// commands: documented flags + the dotfiles subcommand.
const KNOWN_EXTRA = new Set(['--json', '--check', '--dry-run', '--repo', '--copy', '--only', 'sync']);

// The bash script declares its suggestions in one `local commands="…"` line.
const bashTokens = (BASH.match(/local commands="([^"]+)"/) || [])[1].split(/\s+/).filter(Boolean);

// The zsh script lists them as 'name:description' entries inside the
// commands=( … ) block only (not the _arguments specs below it).
const commandsBlock = (ZSH.match(/commands=\(([\s\S]*?)\n  \)/) || [])[1] || '';
const zshNames = [...commandsBlock.matchAll(/'([^':]+):/g)].map(m => m[1]);

describe('completion scripts vs src/commands.js (single source of truth)', () => {
  test('bash offers every command and alias of the CLI surface', () => {
    for (const token of topLevel) {
      expect(bashTokens).toContain(token);
    }
  });

  test('bash offers nothing stale (every token exists in the CLI surface)', () => {
    for (const token of bashTokens) {
      expect(topLevel.has(token) || KNOWN_EXTRA.has(token)).toBe(true);
    }
  });

  test('zsh offers every command of the CLI surface', () => {
    for (const cmd of COMMANDS) {
      const name = cmd.name.split(' ')[0];
      expect(zshNames).toContain(name);
    }
  });

  test('zsh offers nothing stale (every listed name exists in the CLI surface)', () => {
    for (const name of zshNames) {
      expect(topLevel.has(name)).toBe(true);
    }
  });

  test('bash registers the completion function for `adm`', () => {
    expect(BASH).toContain('complete -F _adm_completion adm');
  });

  test('zsh registers the completion via compdef (sourcing works without a user compinit)', () => {
    expect(ZSH).toContain('compdef _adm adm');
  });

  test('documented flags are offered: config --json, upgrade --check/--dry-run, dotfiles sync --repo/--copy/--only', () => {
    expect(BASH).toContain('--json');
    expect(BASH).toContain('--check');
    expect(BASH).toContain('--dry-run');
    expect(BASH).toContain('--repo');
    expect(BASH).toContain('--copy');
    expect(BASH).toContain('--only');
    expect(BASH).toContain('"sync"');
    expect(ZSH).toContain('--json');
    expect(ZSH).toContain('--check');
    expect(ZSH).toContain('--dry-run');
    expect(ZSH).toContain('--repo');
    expect(ZSH).toContain('--copy');
    expect(ZSH).toContain('--only');
    expect(ZSH).toContain('sync:');
  });
});

describe('fish + PowerShell completion vs src/commands.js', () => {
  // fish: the top-level suggestions live in the -a '…' of the nth-token-1 line
  const fishTop = (FISH.match(/__fish_is_nth_token 1' -a '([^']+)'/) || [])[1].split(/\s+/).filter(Boolean);
  // PowerShell: the static command array
  const psTop = (PS1.match(/\$commands = @\(([^)]+)\)/) || [])[1]
    .split(',')
    .map(s => s.trim().replace(/^'|'$/g, ''))
    .filter(Boolean);

  test('fish offers every command and alias of the CLI surface', () => {
    for (const token of topLevel) expect(fishTop).toContain(token);
  });

  test('fish offers nothing stale', () => {
    for (const token of fishTop) {
      expect(topLevel.has(token) || KNOWN_EXTRA.has(token)).toBe(true);
    }
  });

  test('fish offers the tools install subcommand', () => {
    expect(FISH).toContain("'install'");
  });

  test('PowerShell offers every command and alias of the CLI surface', () => {
    for (const token of topLevel) expect(psTop).toContain(token);
  });

  test('PowerShell offers nothing stale', () => {
    for (const token of psTop) {
      expect(topLevel.has(token) || KNOWN_EXTRA.has(token)).toBe(true);
    }
  });

  test('PowerShell registers a native argument completer for adm', () => {
    expect(PS1).toContain('Register-ArgumentCompleter -CommandName adm -Native');
  });
});
