const fs = require('fs');
const os = require('os');
const path = require('path');
const { appendInstalled, readRegistry, readRegistryFile, registryFile } = require('../../../src/config/registry');

// AC (#30): a real install appends { id, name, method, installedAt } to
// ~/.adm/installed.json — no duplicate ids (replaced, timestamp updated).
describe('registry (installed.json)', () => {
  let configDir;
  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-reg-'));
  });

  test('append creates the file with the frozen entry shape', () => {
    appendInstalled({ id: 'typescript', name: 'TypeScript', method: 'npm' }, { configDir });
    const items = readRegistry({ configDir });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'typescript', name: 'TypeScript', method: 'npm' });
    expect(new Date(items[0].installedAt).toISOString()).toBe(items[0].installedAt);
  });

  test('same id → replaced, not duplicated', () => {
    appendInstalled({ id: 'fzf', name: 'fzf', method: 'go' }, { configDir, now: '2026-01-01T00:00:00.000Z' });
    appendInstalled({ id: 'fzf', name: 'fzf', method: 'go' }, { configDir, now: '2026-06-01T00:00:00.000Z' });
    const items = readRegistry({ configDir });
    expect(items).toHaveLength(1);
    expect(items[0].installedAt).toBe('2026-06-01T00:00:00.000Z');
  });

  test('missing file reads as empty array', () => {
    expect(readRegistry({ configDir })).toEqual([]);
  });

  test('corrupt file reads as empty array (install never breaks on it)', () => {
    fs.writeFileSync(registryFile({ configDir }), 'not json at all', 'utf8');
    expect(readRegistry({ configDir })).toEqual([]);
  });

  test('default location honors ADM_CONFIG_DIR', () => {
    const old = process.env.ADM_CONFIG_DIR;
    process.env.ADM_CONFIG_DIR = configDir;
    try {
      expect(registryFile()).toBe(path.join(configDir, 'installed.json'));
    } finally {
      if (old === undefined) delete process.env.ADM_CONFIG_DIR; else process.env.ADM_CONFIG_DIR = old;
    }
  });
});

// The status reader: callers that must distinguish absent / corrupt / shape.
describe('readRegistryFile — status read', () => {
  let configDir;
  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-reg-status-'));
  });

  test('absent file → not ok, reason "missing"', () => {
    expect(readRegistryFile({ configDir })).toMatchObject({ ok: false, reason: 'missing' });
  });

  test('corrupt JSON → not ok, reason "invalid-json" with the parse error', () => {
    fs.writeFileSync(registryFile({ configDir }), 'not json at all', 'utf8');
    const res = readRegistryFile({ configDir });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('invalid-json');
    expect(res.error).toBeInstanceOf(Error);
  });

  test('valid JSON that is not an array → reason "bad-shape"', () => {
    fs.writeFileSync(registryFile({ configDir }), '{"a":1}', 'utf8');
    expect(readRegistryFile({ configDir })).toMatchObject({ ok: false, reason: 'bad-shape' });
  });

  test('a real array → ok with entries', () => {
    fs.writeFileSync(registryFile({ configDir }), '[{"id":"jq"}]', 'utf8');
    const res = readRegistryFile({ configDir });
    expect(res.ok).toBe(true);
    expect(res.entries).toEqual([{ id: 'jq' }]);
  });
});
