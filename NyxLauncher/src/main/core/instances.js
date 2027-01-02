'use strict';
// Instances = separate game folders (mods, saves, options) sharing libraries/assets/runtime.
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const { readJson, writeJson, ensureDir } = require('./util');

const MC_VERSION = '1.21.11';
const TYPE_DIRS = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

function instDir(id) {
  return paths.dir('instances', id);
}
function gameDir(id) {
  return path.join(instDir(id), 'minecraft');
}
function typeDir(id, type) {
  return path.join(gameDir(id), TYPE_DIRS[type] || 'mods');
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'instance';
}

function read(id) {
  return readJson(path.join(instDir(id), 'instance.json'));
}

function write(inst) {
  writeJson(path.join(instDir(inst.id), 'instance.json'), inst);
}

function list() {
  const root = paths.dir('instances');
  const out = [];
  for (const id of fs.readdirSync(root)) {
    const inst = read(id);
    if (inst) out.push({ ...inst, modCount: countFiles(typeDir(id, 'mod')) });
  }
  return out.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name));
}

function countFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.jar') || f.endsWith('.jar.disabled')).length;
  } catch {
    return 0;
  }
}

function create({ name, ramMax = 0, bundled = false, id, perfMods = true, perfProfile, mcVersion = MC_VERSION, loader = 'fabric' }) {
  if (!/^[\w.\- ]{1,32}$/.test(mcVersion)) throw new Error('Invalid Minecraft version.');
  if (!['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].includes(loader)) throw new Error('Unknown mod loader.');
  const client = isClient({ mcVersion, loader }); // the NYX client and the optimisation mods exist only here
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) throw new Error('Instance name is required.');
  let finalId = id || slug(clean);
  for (let n = 2; fs.existsSync(instDir(finalId)); n++) finalId = `${slug(clean)}-${n}`;
  for (const t of Object.values(TYPE_DIRS)) ensureDir(path.join(gameDir(finalId), t));
  const inst = {
    id: finalId,
    name: clean,
    mcVersion,
    loader,
    loaderVersion: null,
    ramMax: Number(ramMax) || 0, // 0 = use the global setting
    bundled: client && !!bundled, // copy mods from bundled-mods/ (NYX COMBAT) on launch
    autoFabricApi: loader === 'fabric',
    perfMods: client && perfMods !== false, // master switch for the optimisation mods from Modrinth
    ...require('./perfprofile').seed(perfProfile), // perfProfile, perf (per-mod switches), jvmArgs - see perfprofile.js
    installed: [],
    createdAt: Date.now(),
    lastPlayed: 0,
  };
  write(inst);
  return inst;
}

/** NYX COMBAT (the client) runs on exactly one combination. */
function isClient(inst) {
  return inst.loader === 'fabric' && inst.mcVersion === MC_VERSION;
}

function ensureDefault() {
  if (!read('nyx-combat')) create({ id: 'nyx-combat', name: 'NYX COMBAT', bundled: true });
}

function update(id, patch) {
  const inst = read(id);
  if (!inst) throw new Error('Instance not found.');
  const allowed = ['name', 'ramMax', 'loaderVersion', 'lastPlayed', 'installed', 'autoFabricApi', 'perfMods', 'perf', 'perfTried', 'perfProfile', 'jvmArgs', 'optionsApplied'];
  for (const k of allowed) if (k in patch) inst[k] = patch[k];
  if (typeof inst.name === 'string') inst.name = inst.name.trim().slice(0, 40) || inst.name;
  write(inst);
  return inst;
}

function remove(id) {
  if (!read(id)) return;
  fs.rmSync(instDir(id), { recursive: true, force: true });
}

/** Lists files of one content type, with enabled/disabled state (.disabled suffix). */
function content(id, type) {
  const dir = typeDir(id, type);
  const inst = read(id);
  const records = (inst && inst.installed) || [];
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
  } catch {}
  return files.map((f) => {
    const enabled = !f.endsWith('.disabled');
    const base = enabled ? f : f.slice(0, -'.disabled'.length);
    const rec = records.find((r) => r.file === base);
    return { file: f, enabled, title: rec ? rec.title : base, projectId: rec ? rec.projectId : null };
  });
}

function toggle(id, type, file) {
  const dir = typeDir(id, type);
  const from = path.join(dir, path.basename(file));
  const to = file.endsWith('.disabled') ? from.slice(0, -'.disabled'.length) : from + '.disabled';
  fs.renameSync(from, to);
}

function removeContent(id, type, file) {
  const base = path.basename(file);
  fs.rmSync(path.join(typeDir(id, type), base), { force: true });
  const inst = read(id);
  if (inst) {
    const clean = base.endsWith('.disabled') ? base.slice(0, -'.disabled'.length) : base;
    inst.installed = (inst.installed || []).filter((r) => r.file !== clean);
    write(inst);
  }
}

/** Copies *.jar from bundled-mods/ into the instance (e.g. the NYX COMBAT mod). */
function syncBundled(id, bundledDir) {
  const inst = read(id);
  if (!inst || !inst.bundled || !fs.existsSync(bundledDir)) return [];
  const copied = [];
  const mods = typeDir(id, 'mod');
  ensureDir(mods);
  // a newer launcher ships a newer mod file name: remove the older NYX jar, two copies would crash Fabric
  const shipped = fs.readdirSync(bundledDir).filter((f) => f.endsWith('.jar'));
  if (shipped.some((f) => /^nyxcombat-/i.test(f))) {
    for (const old of fs.readdirSync(mods)) if (/^nyxcombat-.*\.jar$/i.test(old) && !shipped.includes(old)) fs.rmSync(path.join(mods, old), { force: true });
  }
  for (const f of fs.readdirSync(bundledDir)) {
    if (!f.endsWith('.jar')) continue;
    const src = path.join(bundledDir, f);
    const dst = path.join(mods, f);
    const disabled = dst + '.disabled';
    if (fs.existsSync(disabled)) continue; // user turned it off
    if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) {
      fs.copyFileSync(src, dst);
      copied.push(f);
    }
  }
  return copied;
}

module.exports = { isClient, MC_VERSION, TYPE_DIRS, instDir, gameDir, typeDir, read, list, create, ensureDefault, update, remove, content, toggle, removeContent, syncBundled };
