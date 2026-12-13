const fsPromises = require('fs').promises;
const path = require('path');

// doctor-last.json (faza 1, #49): the doctor's ONLY disk write (read-only
// scan otherwise). Content is byte-identical to the `--json` output. The
// write is ATOMIC — temp file + rename inside the same directory (the
// upgrade-module pattern; rename replaces the target on all three platforms).
async function writeDoctorLast(dir, text, { fs = fsPromises } = {}) {
  const file = path.join(dir, 'doctor-last.json');
  const tmp = path.join(dir, `.doctor-last-${process.pid}-${Date.now()}.tmp`);
  await fs.mkdir(dir, { recursive: true });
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
