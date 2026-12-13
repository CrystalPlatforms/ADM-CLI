const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', '..', '..', 'scripts', 'winget', 'gen-manifest.js');
const NODE = process.execPath;
const ID = 'CrystalPlatforms.ADM';

const BASE_ARGS = [
  '--version', '0.5.0',
  '--url', 'https://github.com/CrystalPlatforms/ADM-CLI/releases/download/v0.5.0/adm-v0.5.0-win32-x64.zip',
  '--sha256', 'a'.repeat(64),
];

// Założenia (issue #55): winget-pkgs wymaga układu 3-plikowego —
// <ID>.yaml (version) + <ID>.installer.yaml + <ID>.locale.en-US.yaml
// (wzorzec: Git.Git 2.56.1 z mastera winget-pkgs). Version manifest
// to minimalny nagłówek bez sekcji Installers; ManifestVersion 1.28.0
// spójne w całym zestawie. Poza tą iteracją: pełna treść installer/locale
// (poza tracerem i spójnością), walidacja --sha256, mechanika PR-a.
function runGenerator(outDir) {
  return spawnSync(NODE, [SCRIPT, ...BASE_ARGS, '--out', outDir], {
    encoding: 'utf8',
    timeout: 15000,
  });
}

describe('gen-manifest', () => {
  test('writes exactly the 3-file winget-pkgs set: version, installer, locale', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-winget-'));
    try {
      const r = runGenerator(out);
      expect(r.status).toBe(0);
      expect(fs.readdirSync(out).sort()).toEqual([
        `${ID}.installer.yaml`,
        `${ID}.locale.en-US.yaml`,
        `${ID}.yaml`,
      ]);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  test('version manifest carries DefaultLocale: en-US and no Installers section', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-winget-'));
    try {
      const r = runGenerator(out);
      expect(r.status).toBe(0);
      const body = fs.readFileSync(path.join(out, `${ID}.yaml`), 'utf8');
      expect(body).toContain('PackageIdentifier: CrystalPlatforms.ADM');
      expect(body).toContain('PackageVersion: 0.5.0');
      expect(body).toContain('DefaultLocale: en-US');
      expect(body).toContain('ManifestType: version');
      expect(body).toContain('ManifestVersion: 1.28.0');
      expect(body).not.toContain('Installers');
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  test('defaultLocale manifest carries no Installers section (schema: installers live only in installer manifest)', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-winget-'));
    try {
      const r = runGenerator(out);
      expect(r.status).toBe(0);
      const body = fs.readFileSync(path.join(out, `${ID}.locale.en-US.yaml`), 'utf8');
      expect(body).toContain('ManifestType: defaultLocale');
      expect(body).not.toContain('Installers');
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  test('the triplet shares one PackageIdentifier, PackageVersion and ManifestVersion', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-winget-'));
    try {
      const r = runGenerator(out);
      expect(r.status).toBe(0);
      const field = (body, name) => {
        const m = body.match(new RegExp(`^${name}: (.*)$`, 'm'));
        return m && m[1];
      };
      const files = [`${ID}.yaml`, `${ID}.installer.yaml`, `${ID}.locale.en-US.yaml`];
      const headers = files.map((f) => {
        const body = fs.readFileSync(path.join(out, f), 'utf8');
        return [
          field(body, 'PackageIdentifier'),
          field(body, 'PackageVersion'),
          field(body, 'ManifestVersion'),
        ];
      });
      expect(headers[0]).toEqual(['CrystalPlatforms.ADM', '0.5.0', '1.28.0']);
      for (const h of headers.slice(1)) expect(h).toEqual(headers[0]);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
