// The platform bundle targets — the one list both sides validate against:
// scripts/build-bundle.js builds exactly these, and self-update
// (upgrade/index.js targetFor) refuses anything else. A target missing here
// ships in no bundle and `adm upgrade` says so — decided in ONE place
// (untangle #54: the list was copied into both files and could drift).
const BUNDLE_TARGETS = ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64'];

module.exports = { BUNDLE_TARGETS };
