const fs = require('fs');
const os = require('os');
const path = require('path');
const { findExecutable, findAllExecutables } = require('../../../src/platform/path-lookup');

// The one PATH walk (untangle #54): access is the authority, stat isFile()
// filters name-sharing directories, EACCES on stat = Windows app-execution
// alias (winget.exe APPEXECLINK reparse point), win32 tries .ps1 too.
describe('findExecutable', () => {
  test('a stat EACCES alias (winget.exe reparse point) still resolves — ACCESS is the authority', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-alias-'));
    const alias = path.join(dir, 'winget.exe');
    fs.writeFileSync(alias, '');
    const eacces = () => { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; };
    const aliasFs = {
      accessSync: p => { if (!String(p).endsWith('winget.exe')) throw new Error('ENOENT'); },
      statSync: p => { if (String(p).endsWith('winget.exe')) eacces(); return { isFile: () => true }; },
    };
    expect(findExecutable('winget', { env: { PATH: dir }, platform: 'win32', statSync: aliasFs.statSync, accessSync: aliasFs.accessSync })).toBe(alias);
  });

  test('a DIRECTORY sharing the tool name is rejected (stat works, isFile false)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-alias2-'));
    fs.mkdirSync(path.join(dir, 'git'));
    const allDirsFs = { accessSync: () => {}, statSync: () => ({ isFile: () => false }) };
    expect(findExecutable('git', { env: { PATH: dir }, platform: 'linux', statSync: allDirsFs.statSync, accessSync: allDirsFs.accessSync })).toBeNull();
  });

  test('win32 resolves a .ps1 candidate (shadowing audit sees what the shell runs)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-ps1-'));
    fs.writeFileSync(path.join(dir, 'tool.ps1'), '');
    const realFs = { statSync: fs.statSync, accessSync: fs.accessSync, readdirSync: fs.readdirSync };
    expect(findExecutable('tool', { env: { PATH: dir }, platform: 'win32', ...realFs })).toBe(path.join(dir, 'tool.ps1'));
  });
});

describe('findAllExecutables', () => {
  test('returns one hit per directory in PATH order; duplicate dirs collapse', () => {
    const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-d1-'));
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-d2-'));
    fs.writeFileSync(path.join(d1, 'node'), '');
    fs.writeFileSync(path.join(d2, 'node'), '');
    // No platform injection: host tmpdir paths + host delimiter keep the
    // value grammar and the real fs in the same style on every CI OS.
    const env = { PATH: [d1, d2, d1].join(path.delimiter) };
    expect(findAllExecutables('node', { env }))
      .toEqual([path.join(d1, 'node'), path.join(d2, 'node')]);
  });

  test('a single directory yields exactly one hit', () => {
    const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-d3-'));
    fs.writeFileSync(path.join(d1, 'node'), '');
    const env = { PATH: d1 };
    expect(findAllExecutables('node', { env })).toHaveLength(1);
  });
});
