const crypto = require('crypto');

// Streamed sha256 (untangle #54: was implemented twice — upgrade and
// scripts/build-bundle.js, the comment in one admitting the copy). No
// sha256sum CLI dependency: Windows has none.
function sha256File(file, fsMod) {
  const fsStream = fsMod && fsMod.createReadStream ? fsMod : require('fs');
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fsStream.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

module.exports = { sha256File };
