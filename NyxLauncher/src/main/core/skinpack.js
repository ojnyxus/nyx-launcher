'use strict';
// Without the NYX mod (other versions / loaders) an OFFLINE player can still see their own skin: a tiny resource pack that
// replaces the default skins. It changes only what this PC draws - other players cannot see it.
const fs = require('fs');
const path = require('path');
const { writeJson, ensureDir } = require('./util');

const NAME = 'nyx-skin';
const DEFAULTS = ['alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'steve', 'sunny', 'zuri'];

const minor = (mc) => (mc.startsWith('1.') ? Number(mc.split('.')[1]) || 0 : 99);

/** png = the skin file, or null to remove the pack. */
function apply(gameDir, mc, png) {
  const dir = path.join(gameDir, 'resourcepacks', NAME);
  const options = path.join(gameDir, 'options.txt');
  fs.rmSync(dir, { recursive: true, force: true });
  const on = !!png && minor(mc) >= 8;
  if (on) {
    const base = path.join(dir, 'assets', 'minecraft', 'textures', 'entity');
    const files = ['steve.png', 'alex.png', ...DEFAULTS.flatMap((n) => [`player/wide/${n}.png`, `player/slim/${n}.png`])];
    for (const f of files) { ensureDir(path.dirname(path.join(base, f))); fs.writeFileSync(path.join(base, f), png); }
    writeJson(path.join(dir, 'pack.mcmeta'), { pack: { pack_format: 1, description: 'Your NYX skin (only you see it)' } });
  }
  setEnabled(options, mc, on);
  return on;
}

/** Adds or removes the pack in options.txt, leaving every other line alone. */
function setEnabled(file, mc, on) {
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); } catch { if (!on) return; }
  const entry = minor(mc) >= 13 ? 'file/' + NAME : NAME;
  for (const key of ['resourcePacks', 'incompatibleResourcePacks']) {
    const i = lines.findIndex((l) => l.startsWith(key + ':'));
    let list = [];
    if (i >= 0) { try { list = JSON.parse(lines[i].slice(key.length + 1)); } catch { continue; } }
    else if (!on) continue;
    else if (key === 'resourcePacks' && minor(mc) >= 13) list = ['vanilla'];
    list = list.filter((x) => x !== 'file/' + NAME && x !== NAME);
    if (on) list.push(entry); // last = highest priority
    const line = key + ':' + JSON.stringify(list);
    if (i >= 0) lines[i] = line; else lines.push(line);
  }
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

module.exports = { apply, setEnabled, NAME };
