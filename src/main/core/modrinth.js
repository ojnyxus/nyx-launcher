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
function facets(type, mc) {
  const f = [[`project_type:${type}`], [`versions:${mc}`]];
  if (type === 'mod') f.push(['categories:fabric']);
  return f;
}

async function search({ query = '', type = 'mod', sort = 'relevance', offset = 0, limit = 20, mc = instances.MC_VERSION }) {
  if (!TYPES.includes(type)) throw new Error('Invalid project type.');
  const params = { query, facets: JSON.stringify(facets(type, mc)), index: sort, offset, limit };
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
      downloads: h.downloads,
      follows: h.follows,
      categories: h.display_categories || h.categories || [],
    })),
  };
}

/** Best version for the instance: newest "release" first, otherwise newest of anything. */
async function pickVersion(projectId, type, mc) {
  const params = { game_versions: JSON.stringify([mc]) };
  if (type === 'mod') params.loaders = JSON.stringify(['fabric']);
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
  const version = await pickVersion(projectId, type, inst.mcVersion);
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

/**
 * Performance mods that every NYX instance gets automatically from Modrinth on first launch:
 * Sodium (rendering) and Lithium (game logic). Skipped when the instance opted out (perfMods === false), when a jar
 * with that name is already there (enabled OR disabled - a disabled one is the user's choice), or when Modrinth has no
 * compatible version. A failure never blocks the game from starting.
 */
const PERF_MODS = [
  { id: 'AANobbMI', name: 'Sodium', match: /sodium/i },
  { id: 'gvQqBUqZ', name: 'Lithium', match: /lithium/i },
];

async function ensurePerfMods(instanceId, log = () => {}) {
  const inst = instances.read(instanceId);
  if (!inst || inst.perfMods === false) return [];
  const installed = [];
  for (const mod of PERF_MODS) {
    if (instances.content(instanceId, 'mod').some((m) => mod.match.test(m.file))) continue;
    try {
      log(`[launcher] installing ${mod.name} from Modrinth...`);
      await install(instanceId, mod.id, 'mod');
      installed.push(mod.name);
    } catch (e) {
      log(`[launcher] could not install ${mod.name}: ${e.message}`);
    }
  }
  return installed;
}

module.exports = { search, install, ensureFabricApi, ensurePerfMods, PERF_MODS, TYPES };
