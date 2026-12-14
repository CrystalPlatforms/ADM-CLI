const fsPromises = require('fs').promises;
const path = require('path');

// doctor-last.json (faza 1, #49): the doctor's ONLY disk write (read-only
// scan otherwise). Content is byte-identical to the `--json` output. The
// write is ATOMIC — temp file + rename inside the same directory (the
// upgrade-module pattern; rename replaces the target on all three platforms).
//
// Owner policy (same as reports): NEVER resurrect a missing config dir just
// to store a report — a missing dir surfaces as the caller's ⚠ line instead.
async function writeDoctorLast(dir, text, { fs = fsPromises } = {}) {
  const file = path.join(dir, 'doctor-last.json');
  try {
    await fs.stat(dir);
  } catch {
    throw new Error(`config dir does not exist, not creating it: ${dir}`);
  }
  const tmp = path.join(dir, `.doctor-last-${process.pid}-${Date.now()}.tmp`);
  try {
    await fs.writeFile(tmp, text, 'utf8');
    await fs.rename(tmp, file);
  } catch (e) {
    try { await fs.unlink(tmp); } catch { /* best effort */ }
    throw e;
  }
  return file;
}

module.exports = { writeDoctorLast };
