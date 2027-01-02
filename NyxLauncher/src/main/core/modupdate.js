'use strict';
// "Update all mods": newest compatible build of everything installed from Modrinth, with one-click undo.
const fs = require('fs');
const path = require('path');
const instances = require('./instances');
const modrinth = require('./modrinth');
const { ensureDir, downloadFile, readJson, writeJson } = require('./util');

const backupDir = (id) => path.join(instances.gameDir(id), 'mods-before-update');

async function updateAll(id, { pick = modrinth.pickVersion, download = downloadFile } = {}) {
  const inst = instances.read(id);
  if (!inst) throw new Error('Instance not found.');
  const mods = instances.typeDir(id, 'mod');
  const records = [...(inst.installed || [])];
  const changed = [], failed = [];
  for (const r of records.filter((x) => x.type === 'mod' && x.source !== 'curseforge')) {
    if (!fs.existsSync(path.join(mods, r.file))) continue; // removed or switched off by the player
    try {
      const v = await pick(r.projectId, 'mod', inst.mcVersion, inst.loader);
      if (v.id === r.versionId) continue;
      const f = v.files.find((x) => x.primary) || v.files[0];
      const name = path.basename(f.filename);
      const tmp = path.join(mods, name + '.part');
      await download(f.url, tmp, { sha512: f.hashes && f.hashes.sha512 });
      changed.push({ old: { ...r }, file: name, tmp });
      r.versionId = v.id;
      r.file = name;
    } catch (e) { failed.push(`${r.title}: ${e.message}`); }
  }
  if (changed.length) {
    fs.rmSync(backupDir(id), { recursive: true, force: true });
    ensureDir(backupDir(id));
    for (const c of changed) fs.renameSync(path.join(mods, c.old.file), path.join(backupDir(id), c.old.file));
    for (const c of changed) fs.renameSync(c.tmp, path.join(mods, c.file));
    writeJson(path.join(backupDir(id), 'undo.json'), changed.map((c) => ({ old: c.old, file: c.file })));
    instances.update(id, { installed: records });
  }
  return { updated: changed.map((c) => c.old.title), failed };
}

const canUndo = (id) => fs.existsSync(path.join(backupDir(id), 'undo.json'));

function undo(id) {
  const list = readJson(path.join(backupDir(id), 'undo.json'));
  if (!list) throw new Error('There is no update to undo.');
  const mods = instances.typeDir(id, 'mod');
  const records = [...(instances.read(id).installed || [])];
  for (const c of list) {
    fs.rmSync(path.join(mods, c.file), { force: true });
    fs.renameSync(path.join(backupDir(id), c.old.file), path.join(mods, c.old.file));
    const i = records.findIndex((r) => r.projectId === c.old.projectId);
    if (i >= 0) records[i] = c.old;
  }
  instances.update(id, { installed: records });
  fs.rmSync(backupDir(id), { recursive: true, force: true });
  return { restored: list.length };
}

module.exports = { updateAll, undo, canUndo };
