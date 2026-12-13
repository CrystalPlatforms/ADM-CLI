const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeDoctorLast } = require('../../../src/doctor/persist');

// doctor-last.json persistence (AC): atomic write (temp + rename) — after the
// write the dir holds exactly the target file, no temp leftovers, and an
// existing file is replaced.

describe('writeDoctorLast — atomic temp+rename write', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-doctor-persist-'));
  });

  test('writes the exact text and leaves no temp files behind', async () => {
    await writeDoctorLast(dir, '{"schema":"adm.doctor-report@1"}\n');
    const file = path.join(dir, 'doctor-last.json');
    expect(fs.readFileSync(file, 'utf8')).toBe('{"schema":"adm.doctor-report@1"}\n');
    expect(fs.readdirSync(dir)).toEqual(['doctor-last.json']);
  });

  test('creates a missing config dir instead of failing', async () => {
    const nested = path.join(dir, 'new-config-dir');
    await writeDoctorLast(nested, '{}\n');
    expect(fs.readFileSync(path.join(nested, 'doctor-last.json'), 'utf8')).toBe('{}\n');
  });

  test('replaces an existing doctor-last.json (rename overwrites)', async () => {
    await writeDoctorLast(dir, '{"old":true}\n');
    await writeDoctorLast(dir, '{"new":true}\n');
    expect(fs.readFileSync(path.join(dir, 'doctor-last.json'), 'utf8')).toBe('{"new":true}\n');
    expect(fs.readdirSync(dir)).toEqual(['doctor-last.json']);
  });

  test('cleans the temp file up when the write fails', async () => {
    const broken = { // fs mock whose writeFile always throws
      mkdir: async () => {},
      writeFile: async () => { throw new Error('disk full'); },
      rename: async () => {},
      unlink: async () => {},
    };
    await expect(writeDoctorLast(dir, '{}\n', { fs: broken })).rejects.toThrow('disk full');
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
