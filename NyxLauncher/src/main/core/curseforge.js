'use strict';
// CurseForge through its official API, relayed by the NYX backend (which holds the key).
// Some authors do not allow third-party downloads; for those the launcher says so instead of working around it.
const path = require('path');
const instances = require('./instances');
const { ensureDir, downloadFile } = require('./util');

const GAME = 432;
const CLASS = { mod: 6, resourcepack: 12, shader: 6552 };
const LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };

/** `base` is the NYX backend's CurseForge proxy; the API key lives there, never in the launcher. */
async function call(base, route, fetchFn = fetch) {
  if (!base) throw new Error('CurseForge needs the NYX server, which is not configured.');
  const r = await fetchFn(base + route, { headers: { Accept: 'application/json' } });
  if (!r.ok) {
    let message = 'CurseForge error ' + r.status;
    try { message = (await r.json()).error || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return r.json();
}

const card = (m) => ({
  source: 'curseforge', id: String(m.id), slug: m.slug, title: m.name, description: m.summary, downloads: m.downloadCount,
  author: (m.authors && m.authors[0] && m.authors[0].name) || '?', icon: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || '',
  image: (m.screenshots && m.screenshots[0] && m.screenshots[0].thumbnailUrl) || null,
  page: (m.links && m.links.websiteUrl) || '',
});

async function search(base, { query = '', type = 'mod', offset = 0, mc, loader }, fetchFn) {
  const q = new URLSearchParams({ gameId: GAME, classId: CLASS[type] || 6, searchFilter: query, index: offset, pageSize: 24, sortField: 2, sortOrder: 'desc' });
  if (mc) q.set('gameVersion', mc);
  if (type === 'mod' && LOADER[loader]) q.set('modLoaderType', LOADER[loader]);
  const res = await call(base, '/mods/search?' + q, fetchFn);
  return { hits: res.data.map(card), total: Math.min(res.pagination.totalCount, 10000) };
}

const strip = (html) => String(html || '').replace(/<(br|\/p|\/h\d|\/li)[^>]*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

async function project(base, id, fetchFn) {
  const [m, d] = await Promise.all([call(base, '/mods/' + Number(id), fetchFn), call(base, `/mods/${Number(id)}/description`, fetchFn)]);
  return { ...card(m.data), body: strip(d.data).slice(0, 6000) };
}

/** Installs the newest matching file and its required dependencies. */
async function install(base, instanceId, modId, type, { fetchFn, download = downloadFile } = {}, seen = new Set()) {
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  if (seen.has(String(modId))) return [];
  seen.add(String(modId));
  if (type === 'mod' && inst.loader === 'vanilla') throw new Error('A Vanilla instance cannot load mods.');
  const info = (await call(base, '/mods/' + Number(modId), fetchFn)).data;
  const q = new URLSearchParams({ gameVersion: inst.mcVersion, pageSize: 20 });
  if (type === 'mod') q.set('modLoaderType', LOADER[inst.loader]);
  const files = (await call(base, `/mods/${Number(modId)}/files?${q}`, fetchFn)).data
    .sort((a, b) => a.releaseType - b.releaseType || new Date(b.fileDate) - new Date(a.fileDate));
  const file = files[0];
  if (!file) throw new Error(`${info.name} has no file for Minecraft ${inst.mcVersion} (${inst.loader}).`);
  if (!file.downloadUrl) throw new Error(`The author of ${info.name} does not allow downloads from other launchers. Download it on the CurseForge website and use "Add files".`);
  const dir = instances.typeDir(instanceId, type);
  ensureDir(dir);
  const name = path.basename(file.fileName);
  const sha1 = (file.hashes || []).find((h) => h.algo === 1);
  await download(file.downloadUrl, path.join(dir, name), sha1 ? { sha1: sha1.value } : {});
  const entry = { projectId: 'cf:' + modId, versionId: String(file.id), file: name, title: info.name, type, source: 'curseforge' };
  const fresh = instances.read(instanceId);
  instances.update(instanceId, { installed: (fresh.installed || []).filter((r) => r.projectId !== entry.projectId).concat(entry) });
  const done = [entry];
  for (const dep of (file.dependencies || []).filter((x) => x.relationType === 3)) {
    try { done.push(...await install(base, instanceId, dep.modId, 'mod', { fetchFn, download }, seen)); }
    catch (e) { done.push({ title: 'dependency ' + dep.modId, error: e.message }); }
  }
  return done;
}

module.exports = { search, project, install };
