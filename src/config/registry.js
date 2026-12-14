const fs = require('fs');
const path = require('path');
const { configDir } = require('./index');

// Installed-tools registry: every real install appends
// { id, name, method, installedAt } to <configDir>/installed.json.
// Same id → the entry is replaced (updated timestamp), never duplicated.
// (v0.4.0 groundwork, #30; untangle #54: moved from setup/ — registry data
// lives in the config dir, so its IO belongs to the config module.)

function registryFile(opts = {}) {
  return path.join(opts.configDir || configDir(), 'installed.json');
}

// Reads the registry file and REPORTS STATUS: callers that must distinguish
// "absent" from "corrupt" (doctor config-validate) or surface a warning
// (inventory ADM group) use this. { ok, entries, reason?, error? }.
//   reason: 'missing' (ENOENT) · 'invalid-json' (unreadable or bad JSON)
//           · 'bad-shape' (valid JSON, not an array)
function readRegistryFile(opts = {}) {
  const fsMod = opts.fs || fs;
  const file = registryFile(opts);
  let raw;
  try {
    raw = fsMod.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: false, reason: 'missing', error: e, entries: [] };
    return { ok: false, reason: 'invalid-json', error: e, entries: [] };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { ok: false, reason: 'invalid-json', error: e, entries: [] };
  }
  if (!Array.isArray(data)) return { ok: false, reason: 'bad-shape', entries: [] };
  return { ok: true, entries: data };
}

// Swallowing read for callers that treat a missing/corrupt registry as
// "nothing registered" (an unreadable file is the integrity check's finding).
function readRegistry(opts = {}) {
  const r = readRegistryFile(opts);
  return r.ok ? r.entries : [];
}

function writeRegistry(entries, opts = {}) {
  const fsMod = opts.fs || fs;
  const file = registryFile(opts);
  fsMod.mkdirSync(path.dirname(file), { recursive: true });
  fsMod.writeFileSync(file, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
  return file;
}

// Appends/updates an entry. Returns the registry file path.
function appendInstalled(entry, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const items = readRegistry(opts);
  const record = {
    id: entry.id,
    name: entry.name || entry.id,
    method: entry.method || null,
    installedAt: now,
  };
  const existing = items.findIndex(e => e.id === record.id);
  if (existing >= 0) items[existing] = record;
  else items.push(record);
  return writeRegistry(items, opts);
}

module.exports = { appendInstalled, readRegistry, readRegistryFile, registryFile };
