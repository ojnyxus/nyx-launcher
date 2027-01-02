'use strict';
// Import / export of Modrinth modpacks (.mrpack). Only Fabric packs for this launcher's Minecraft version.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zip = require('./zip');

const HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com'];
const FABRIC_LOADER = '0.18.4';
const EXPORT_DIRS = ['mods', 'resourcepacks', 'shaderpacks', 'config'];

/** A pack path may only stay inside the game folder. */
function safeJoin(root, rel) {
  if (typeof rel !== 'string' || !rel || /[\\:\u0000]/.test(rel) || rel.startsWith('/') || rel.split('/').some((s) => s === '..' || s === '')) throw new Error('Unsafe file path in the pack: ' + rel);
  return path.join(root, ...rel.split('/'));
}

async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Download failed (' + r.status + '): ' + url);
  return Buffer.from(await r.arrayBuffer());
}

/** deps: { instances, mcVersion, fetchFile(url) -> Buffer } */
async function importPack(file, { instances, mcVersion, fetchFile = download }) {
  const entries = zip.read(fs.readFileSync(file));
  const idx = entries.find((e) => e.name === 'modrinth.index.json');
  if (!idx) throw new Error('This is not a .mrpack file (no modrinth.index.json).');
  const m = JSON.parse(idx.data().toString('utf8'));
  if (m.formatVersion !== 1 || m.game !== 'minecraft') throw new Error('Unsupported pack format.');
  const d = m.dependencies || {};
  if (d.forge || d.neoforge || d['quilt-loader'] || !d['fabric-loader']) throw new Error('Only Fabric packs are supported.');
  if (d.minecraft !== mcVersion) throw new Error(`This pack is for Minecraft ${d.minecraft}; NYX Launcher runs ${mcVersion}.`);
  const files = (m.files || []).filter((f) => !(f.env && f.env.client === 'unsupported'));
  for (const f of files) {
    safeJoin('x', f.path);
    const u = new URL((f.downloads || [])[0] || 'invalid:');
    if (u.protocol !== 'https:' || !HOSTS.includes(u.hostname)) throw new Error('The pack downloads from a site that is not allowed: ' + u.hostname);
    if (!f.hashes || !(f.hashes.sha512 || f.hashes.sha1)) throw new Error('A pack file has no checksum: ' + f.path);
  }
  const inst = instances.create({ name: String(m.name || 'Imported pack').slice(0, 40), perfMods: false });
  try {
    const root = instances.gameDir(inst.id);
    const put = (rel, data) => { const to = safeJoin(root, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); };
    for (const f of files) {
      const data = await fetchFile(f.downloads[0]);
      const algo = f.hashes.sha512 ? 'sha512' : 'sha1';
      if (crypto.createHash(algo).update(data).digest('hex') !== f.hashes[algo]) throw new Error('Checksum mismatch: ' + f.path);
      put(f.path, data);
    }
    for (const prefix of ['overrides/', 'client-overrides/']) {
      for (const e of entries) if (e.name.startsWith(prefix) && !e.name.endsWith('/')) put(e.name.slice(prefix.length), e.data());
    }
    return { id: inst.id, name: inst.name, files: files.length };
  } catch (e) {
    instances.remove(inst.id);
    throw e;
  }
}

/** Everything goes into overrides/ (the files themselves), so the pack works without any lookups. Saves are not included. */
function exportPack(id, file, { instances, mcVersion }) {
  const inst = instances.read(id);
  if (!inst) throw new Error('Instance not found.');
  const root = instances.gameDir(id);
  const out = [{ name: 'modrinth.index.json', data: Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '1.0.0', name: inst.name, files: [],
    dependencies: { minecraft: mcVersion, 'fabric-loader': FABRIC_LOADER } }, null, 2)) }];
  const walk = (rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) return;
    const st = fs.lstatSync(full);
    if (st.isDirectory()) for (const n of fs.readdirSync(full)) walk(rel + '/' + n);
    else if (st.isFile()) out.push({ name: 'overrides/' + rel, data: fs.readFileSync(full) });
  };
  [...EXPORT_DIRS, 'options.txt'].forEach(walk);
  fs.writeFileSync(file, zip.write(out));
  return { files: out.length - 1 };
}

module.exports = { importPack, exportPack, safeJoin };
