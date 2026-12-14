const { ISSUES_URL } = require('../identity');

function runFeedback({ log } = {}) {
  log = log || (s => process.stdout.write(s + '\n'));
  log('Found a bug or an idea? Open an issue:');
  log(`  ${ISSUES_URL}`);
  log('');
  log('Include: OS + distro, shell, the command you ran, and the full output.');
  return 0;
}

module.exports = { runFeedback };
