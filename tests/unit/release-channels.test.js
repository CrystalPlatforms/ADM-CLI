const fs = require('fs');
const path = require('path');

// v0.4.1 (#45 + #47): the release surface speaks only about the two bundle
// channels (curl | sh, irm | iex). The Homebrew formula and the npm channel
// are retired — nothing in the repo or the CI may resurrect them.
const ROOT = path.join(__dirname, '..', '..');

function read(...p) {
  return fs.readFileSync(path.join(ROOT, ...p), 'utf8');
}

describe('release surface — bundle channels only (v0.4.1)', () => {
  test('README install section documents only curl/irm — no brew tap, no npm install', () => {
    const readme = read('README.md');
    expect(readme).not.toMatch(/brew\s+tap/i);
    expect(readme).not.toMatch(/brew\s+install/i);
    expect(readme).not.toMatch(/npm install -g @crystalplatforms\/adm/i);
  });

  test('README release steps are tag → 5 bundles → GitHub Release (no npm publish, no tap)', () => {
    const section = read('README.md').split('### Releasing')[1] || '';
    expect(section).toContain('vX.Y.Z');
    expect(section).toContain('GitHub Release');
    expect(section).not.toMatch(/npm publish/i);
    expect(section).not.toMatch(/homebrew/i);
  });

  test('CI workflow has no Homebrew/formula step', () => {
    const ci = read('.github', 'workflows', 'ci.yml');
    expect(ci).not.toMatch(/homebrew|adm\.rb/i);
  });

  test('dead npm-era files are gone from the repo', () => {
    expect(fs.existsSync(path.join(ROOT, 'scripts', 'homebrew'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'scripts', 'install.js'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'scripts', 'run-installers.js'))).toBe(false);
  });

  test('package manifest no longer ships the removed npm banner', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.files).not.toContain('scripts/install.js');
    expect(pkg.files).toContain('scripts/completion/');
  });

  test('upgrades of old npm installs no longer suggest npm update', async () => {
    // Behavior, not source bytes: run the npm-channel flow and read what the
    // user is told (untangle #54 — the literals moved to src/identity).
    const { runUpgrade } = require(path.join(ROOT, 'src', 'upgrade'));
    const lines = [];
    const code = await runUpgrade([], {
      env: { ADM_CHANNEL: 'npm' },
      log: s => lines.push(s),
      err: () => {},
    });
    const out = lines.join('\n');
    expect(code).toBe(0);
    expect(out).toContain('no longer distributed via npm');
    expect(out).toContain('installer.sh | sh');
    expect(out).not.toMatch(/npm update/i);
  });
});
