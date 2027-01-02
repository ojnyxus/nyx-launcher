'use strict';
// World backups per instance: a zip per backup in <instance>/nyx-backups, newest 5 per world are kept.
const fs = require('fs');
const path = require('path');
const zip = require('./zip');
const { safeJoin } = require('./mrpack');

const KEEP = 5;
const MAX_BYTES = 600 * 1024 * 1024;

const savesDir = (root) => path.join(root, 'saves');
const backupDir = (root) => path.join(root, 'nyx-backups');

function worlds(root) {
  const d = savesDir(root);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(d, e.name, 'level.dat'))).map((e) => e.name);
}

function list(root, world) {
  const d = backupDir(root);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.startsWith(world + '__') && /__\d{13}\.zip$/.test(f) && f.slice(0, -'__0000000000000.zip'.length) === world)
    .sort().reverse().map((file) => ({ file, at: Number(file.slice(-17, -4)), size: fs.statSync(path.join(d, file)).size }));
}

function create(root, world, now = Date.now()) {
  if (!worlds(root).includes(world)) throw new Error('World not found.');
  const base = path.join(savesDir(root), world);
  const files = [];
  let total = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && e.name !== 'session.lock') {
        const data = fs.readFileSync(path.join(base, r));
        total += data.length;
        if (total > MAX_BYTES) throw new Error(`"${world}" is too large to back up here (over 600 MB).`);
        files.push({ name: r, data });
      }
    }
  };
  walk('');
  fs.mkdirSync(backupDir(root), { recursive: true });
  const file = `${world}__${now}.zip`;
  const tmp = path.join(backupDir(root), file + '.part');
  fs.writeFileSync(tmp, zip.write(files));
  fs.renameSync(tmp, path.join(backupDir(root), file));
  for (const old of list(root, world).slice(KEEP)) fs.rmSync(path.join(backupDir(root), old.file), { force: true });
  return { file, files: files.length };
}

/** Puts a backup back. The world as it is now is moved aside (nyx-backups/replaced-...), never deleted. */
function restore(root, world, file, now = Date.now()) {
  if (!list(root, world).some((b) => b.file === file)) throw new Error('Backup not found.');
  const entries = zip.read(fs.readFileSync(path.join(backupDir(root), file)));
  const fresh = path.join(backupDir(root), 'restoring-' + now);
  try {
    for (const e of entries) { const to = safeJoin(fresh, e.name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, e.data()); }
    const target = path.join(savesDir(root), world);
    if (fs.existsSync(target)) fs.renameSync(target, path.join(backupDir(root), `replaced-${now}-${world}`));
    fs.mkdirSync(savesDir(root), { recursive: true });
    fs.renameSync(fresh, target);
  } finally { fs.rmSync(fresh, { recursive: true, force: true }); }
  return true;
}

/** Before a game start: back up every world; one failure never stops the game. */
function backupAll(root, log = () => {}) {
  let n = 0;
  for (const w of worlds(root)) {
    const newest = list(root, w)[0];
    const level = fs.statSync(path.join(savesDir(root), w, 'level.dat')).mtimeMs;
    if (newest && newest.at >= level) continue; // unchanged since the last backup
    try { create(root, w); n++; } catch (e) { log(e.message); }
  }
  return n;
}

module.exports = { worlds, list, create, restore, backupAll };
