'use strict';
// Modrinth API v2: search, project details and installation (with required dependencies).
const fs = require('fs');
const path = require('path');
const { fetchJson, downloadFile, ensureDir } = require('./util');
const instances = require('./instances');

const API = 'https://api.modrinth.com/v2';
const TYPES = ['mod', 'resourcepack', 'shader'];

function qs(params) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, v);
  return u.toString();
}

/** Builds the Modrinth facets array for Minecraft 1.21.11 (+ Fabric for mods). */
/** Quilt also runs Fabric mods; vanilla has no mod loader. */
const loadersFor = (loader) => (loader === 'quilt' ? ['quilt', 'fabric'] : [loader === 'vanilla' ? 'fabric' : loader]);

function facets(type, mc, loader = 'fabric') {
  const f = [[`project_type:${type}`], [`versions:${mc}`]];
  if (type === 'mod') f.push(loadersFor(loader).map((l) => `categories:${l}`));
  return f;
}

async function search({ query = '', type = 'mod', sort = 'relevance', offset = 0, limit = 20, mc = instances.MC_VERSION, loader = 'fabric' }) {
  if (!TYPES.includes(type)) throw new Error('Invalid project type.');
  const params = { query, facets: JSON.stringify(facets(type, mc, loader)), index: sort, offset, limit };
  const res = await fetchJson(`${API}/search?${qs(params)}`);
  return {
    total: res.total_hits,
    hits: res.hits.map((h) => ({
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      icon: h.icon_url,
      image: h.featured_gallery || (h.gallery || [])[0] || null,
      downloads: h.downloads,
      follows: h.follows,
      categories: h.display_categories || h.categories || [],
    })),
  };
}

/** Best version for the instance: newest "release" first, otherwise newest of anything. */
async function pickVersion(projectId, type, mc, loader = 'fabric') {
  const params = { game_versions: JSON.stringify([mc]) };
  if (type === 'mod') params.loaders = JSON.stringify(loadersFor(loader));
  const versions = await fetchJson(`${API}/project/${encodeURIComponent(projectId)}/version?${qs(params)}`);
  if (!versions.length) throw new Error('No compatible version for Minecraft ' + mc + '.');
  return versions.find((v) => v.version_type === 'release') || versions[0];
}

/**
 * Installs a project into an instance and (for mods) all required dependencies.
 * Returns the list of installed entries.
 */
async function install(instanceId, projectId, type, _seen = new Set()) {
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  if (_seen.has(projectId)) return [];
  _seen.add(projectId);

  const project = await fetchJson(`${API}/project/${encodeURIComponent(projectId)}`);
  if (type === 'mod' && inst.loader === 'vanilla') throw new Error('A Vanilla instance cannot load mods. Create a Fabric, Quilt, Forge or NeoForge instance.');
  const version = await pickVersion(projectId, type, inst.mcVersion, inst.loader);
  const file = version.files.find((f) => f.primary) || version.files[0];
  const dir = instances.typeDir(instanceId, type);
  ensureDir(dir);
  const dest = path.join(dir, path.basename(file.filename));
  await downloadFile(file.url, dest, { sha512: file.hashes && file.hashes.sha512 });

  const entry = { projectId: project.id, versionId: version.id, file: path.basename(file.filename), title: project.title, type };
  const fresh = instances.read(instanceId);
  fresh.installed = (fresh.installed || []).filter((r) => r.projectId !== project.id).concat(entry);
  instances.update(instanceId, { installed: fresh.installed });

  const done = [entry];
  if (type === 'mod') {
    for (const dep of version.dependencies || []) {
      if (dep.dependency_type !== 'required' || !dep.project_id) continue;
      const already = (instances.read(instanceId).installed || []).some((r) => r.projectId === dep.project_id);
      if (already) continue;
      try {
        done.push(...(await install(instanceId, dep.project_id, 'mod', _seen)));
      } catch (e) {
        // A missing dependency version should not abort the main install; report it to the caller.
        done.push({ projectId: dep.project_id, title: dep.project_id, error: e.message });
      }
    }
  }
  return done;
}

/** Makes sure Fabric API is present (required by almost every Fabric mod, including NYX COMBAT). */
async function ensureFabricApi(instanceId) {
  const inst = instances.read(instanceId);
  if (!inst || !inst.autoFabricApi) return;
  const present = instances.content(instanceId, 'mod').some((m) => /fabric-api/i.test(m.file) && m.enabled);
  if (present) return;
  await install(instanceId, 'P7dR8mSH', 'mod');
}

const PERF_MODS = [
  // core: on by default for every instance
  { key: 'sodium', id: 'AANobbMI', name: 'Sodium', match: /sodium/i, tier: 'core', defaultOn: true, note: 'Much faster rendering. The biggest FPS gain.' },
  { key: 'lithium', id: 'gvQqBUqZ', name: 'Lithium', match: /lithium/i, tier: 'core', defaultOn: true, note: 'Faster game logic, physics and mob AI.' },
  { key: 'ferritecore', id: 'uXXizFIs', name: 'FerriteCore', match: /ferrite-?core/i, tier: 'core', defaultOn: true, note: 'Uses noticeably less RAM.' },
  { key: 'immediatelyfast', id: '5ZwdcRci', name: 'ImmediatelyFast', match: /immediatelyfast/i, tier: 'core', defaultOn: true, note: 'Faster HUD, menus and text drawing.' },
  // extras: off by default, one click to turn on
  { key: 'entityculling', id: 'entityculling', name: 'Entity Culling', match: /entity-?culling/i, tier: 'extra', defaultOn: false, note: 'Skips drawing entities hidden behind walls. Some servers dislike it in PvP.' },
  { key: 'moreculling', id: 'moreculling', name: 'More Culling', match: /more-?culling/i, tier: 'extra', defaultOn: false, note: 'Skips drawing hidden leaves, vines and other blocks.' },
  { key: 'modernfix', id: 'modernfix', name: 'ModernFix', match: /modernfix/i, tier: 'extra', defaultOn: false, note: 'Faster loading and lower memory use.' },
  { key: 'badoptimizations', id: 'badoptimizations', name: 'BadOptimizations', match: /bad-?optimizations/i, tier: 'extra', defaultOn: false, note: 'Removes wasted work in rendering and chunk handling.' },
  { key: 'noisium', id: 'noisium', name: 'Noisium', match: /noisium/i, tier: 'extra', defaultOn: false, note: 'Faster world generation (singleplayer).' },
  { key: 'dynamicfps', id: 'dynamic-fps', name: 'Dynamic FPS', match: /dynamic-?fps/i, tier: 'extra', defaultOn: false, note: 'Lowers FPS while the window is in the background.' },
];

/** Is this optimisation mod wanted for this instance? A per-mod choice wins; "perfMods: false" switches everything off. */
function perfWanted(inst, mod) {
  if (!inst || inst.perfMods === false) return false;
  const own = inst.perf && typeof inst.perf[mod.key] === 'boolean' ? inst.perf[mod.key] : null;
  return own === null ? mod.defaultOn : own;
}

const modFiles = (instanceId, mod) => instances.content(instanceId, 'mod').filter((m) => mod.match.test(m.file));

/** What the Performance tab shows: one row per mod with its switch and what is on disk. */
function perfStatus(instanceId) {
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  return PERF_MODS.map((mod) => {
    const files = modFiles(instanceId, mod);
    const state = files.some((f) => f.enabled) ? 'installed' : files.length ? 'disabled' : 'missing';
    return { key: mod.key, name: mod.name, note: mod.note, tier: mod.tier, on: perfWanted(inst, mod), state };
  });
}

/** Turns one optimisation mod on or off for an instance. Off renames the jar to .disabled (nothing is deleted). */
function setPerf(instanceId, key, on) {
  const mod = PERF_MODS.find((m) => m.key === key);
  if (!mod) throw new Error('Unknown optimisation mod.');
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  const perf = Object.assign({}, inst.perf || {}, { [key]: !!on });
  instances.update(instanceId, { perf, perfProfile: 'custom', perfMods: inst.perfMods === false && on ? true : inst.perfMods });
  for (const f of modFiles(instanceId, mod)) {
    if (!on && f.enabled) instances.toggle(instanceId, 'mod', f.file);
    if (on && !f.enabled) instances.toggle(instanceId, 'mod', f.file);
  }
  return perfStatus(instanceId);
}

/**
 * Optimisation mods from Modrinth, installed automatically on the first launch of an instance (see PERF_MODS).
 * Skipped per mod when the instance turned it off, when a jar with that name is already there (enabled OR disabled -
 * a disabled one is the user's choice), or when Modrinth has no compatible version. A failure never blocks the game.
 */
async function ensurePerfMods(instanceId, log = () => {}) {
  const inst = instances.read(instanceId);
  if (!inst || inst.perfMods === false) return [];
  const installed = [];
  const RETRY_AFTER_MS = 12 * 60 * 60 * 1000; // a mod without a 1.21.11 build is not asked for again on every launch
  const tried = Object.assign({}, inst.perfTried || {});
  let triedChanged = false;
  for (const mod of PERF_MODS) {
    if (!perfWanted(inst, mod)) continue;
    if (modFiles(instanceId, mod).length) continue;
    if (tried[mod.key] && Date.now() - tried[mod.key] < RETRY_AFTER_MS) continue;
    try {
      log(`[launcher] installing ${mod.name} from Modrinth...`);
      await install(instanceId, mod.id, 'mod');
      installed.push(mod.name);
      if (tried[mod.key]) { delete tried[mod.key]; triedChanged = true; }
    } catch (e) {
      log(`[launcher] could not install ${mod.name}: ${e.message}`);
      tried[mod.key] = Date.now();
      triedChanged = true;
    }
  }
  if (triedChanged) instances.update(instanceId, { perfTried: tried });
  return installed;
}

module.exports = { pickVersion, search, install, ensureFabricApi, ensurePerfMods, perfStatus, setPerf, perfWanted, PERF_MODS, TYPES };
