'use strict';
// "My mod files": the player adds jars once (also unpublished ones); the launcher reads what each jar is made for and puts the
// right one into every instance before the game starts.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zip = require('./zip');
const paths = require('./paths');
const { readJson, writeJson, ensureDir } = require('./util');

const PREFIX = 'nyxlib-';
const indexFile = () => paths.dir('library', 'index.json');
const all = () => readJson(indexFile()) || [];

/** What a jar says about itself. */
function inspect(file) {
  const entries = zip.read(fs.readFileSync(file));
  const text = (name) => { const e = entries.find((x) => x.name === name); return e ? e.data().toString('utf8') : null; };
  let raw = text('fabric.mod.json');
  if (raw) {
    const m = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' '));
    return { loader: 'fabric', modId: m.id, name: m.name || m.id, version: String(m.version), mc: (m.depends && m.depends.minecraft) || '*' };
  }
  raw = text('quilt.mod.json');
  if (raw) {
    const q = JSON.parse(raw).quilt_loader;
    const dep = (q.depends || []).find((d) => d.id === 'minecraft');
    return { loader: 'quilt', modId: q.id, name: (q.metadata && q.metadata.name) || q.id, version: String(q.version), mc: (dep && (dep.versions || dep.version)) || '*' };
  }
  for (const [name, loader] of [['META-INF/neoforge.mods.toml', 'neoforge'], ['META-INF/mods.toml', 'forge']]) {
    raw = text(name);
    if (!raw) continue;
    const modId = (/modId\s*=\s*"([^"]+)"/.exec(raw) || [])[1];
    const version = (/\bversion\s*=\s*"([^"]+)"/.exec(raw) || [])[1] || '?';
    const block = raw.split('[[').find((b) => /modId\s*=\s*"minecraft"/.test(b)) || '';
    const range = (/versionRange\s*=\s*"([^"]*)"/.exec(block) || [])[1];
    return { loader, modId, name: (/displayName\s*=\s*"([^"]+)"/.exec(raw) || [])[1] || modId, version, mc: range || '*' };
  }
  throw new Error('No mod information inside this jar.');
}

const parts = (v) => String(v).split('-')[0].split('.').map((n) => (/^\d+$/.test(n) ? Number(n) : 0));
function compare(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

function term(t, mc) {
  if (t === '*' || t === '') return true;
  const m = /^(>=|<=|>|<|=|~|\^)?\s*(.+)$/.exec(t);
  const op = m[1] || '=', v = m[2];
  if (/\.[x*]$/i.test(v)) { const base = v.replace(/\.[x*]$/i, ''); return mc === base || mc.startsWith(base + '.'); }
  const c = compare(mc, v);
  if (op === '>=') return c >= 0;
  if (op === '<=') return c <= 0;
  if (op === '>') return c > 0;
  if (op === '<') return c < 0;
  if (op === '~') return c >= 0 && parts(mc)[0] === parts(v)[0] && (parts(mc)[1] || 0) === (parts(v)[1] || 0);
  if (op === '^') return c >= 0 && parts(mc)[0] === parts(v)[0];
  return c === 0;
}

/** Fabric predicates (">=1.21 <1.22", "~1.21.11", lists = "any of") and Forge ranges ("[1.21,1.22)"). */
function matches(spec, mc) {
  if (Array.isArray(spec)) return spec.some((s) => matches(s, mc));
  const s = String(spec).trim();
  const range = /^([[(])\s*([^,\])]*)\s*(,)?\s*([^\])]*)\s*([\])])$/.exec(s);
  if (range) {
    const [, open, lo, comma, hi, close] = range;
    if (!comma) return compare(mc, lo) === 0;
    return (!lo || (open === '[' ? compare(mc, lo) >= 0 : compare(mc, lo) > 0)) && (!hi || (close === ']' ? compare(mc, hi) <= 0 : compare(mc, hi) < 0));
  }
  return s.split(/\s+/).every((t) => term(t, mc));
}

function add(files) {
  const list = all();
  const added = [], failed = [];
  for (const f of files) {
    try {
      const info = inspect(f);
      if (!info.modId) throw new Error('No mod id.');
      const sha = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
      ensureDir(paths.dir('library'));
      fs.copyFileSync(f, paths.dir('library', sha + '.jar'));
      const entry = { sha, file: path.basename(f), ...info };
      const i = list.findIndex((e) => e.sha === sha);
      if (i >= 0) list[i] = entry; else list.push(entry);
      added.push(entry);
    } catch (e) { failed.push(`${path.basename(f)}: ${e.message}`); }
  }
  writeJson(indexFile(), list);
  return { added, failed };
}

function remove(sha) {
  writeJson(indexFile(), all().filter((e) => e.sha !== sha));
  if (/^[a-f0-9]{40}$/.test(sha)) fs.rmSync(paths.dir('library', sha + '.jar'), { force: true });
  return all();
}

/** One jar per mod: the newest version made for this Minecraft version and loader. */
function pick(list, mc, loader) {
  const ok = loader === 'quilt' ? ['quilt', 'fabric'] : [loader];
  const best = new Map();
  for (const e of list) {
    if (!ok.includes(e.loader) || !matches(e.mc, mc)) continue;
    const cur = best.get(e.modId);
    if (!cur || compare(e.version, cur.version) > 0) best.set(e.modId, e);
  }
  return [...best.values()];
}

/** Puts the matching jars into <instance>/mods; earlier library jars are replaced, the player's own files stay. */
function sync(gameDir, mc, loader, log = () => {}) {
  const mods = path.join(gameDir, 'mods');
  ensureDir(mods);
  for (const f of fs.readdirSync(mods)) if (f.startsWith(PREFIX)) fs.rmSync(path.join(mods, f), { force: true });
  if (loader === 'vanilla') return [];
  const chosen = pick(all(), mc, loader);
  if (!chosen.length) return [];
  const present = new Map();
  for (const f of fs.readdirSync(mods).filter((n) => n.endsWith('.jar'))) {
    try { present.set(inspect(path.join(mods, f)).modId, f); } catch { /* not a mod we can read */ }
  }
  const done = [];
  for (const e of chosen) {
    const existing = present.get(e.modId);
    if (existing && e.modId !== 'nyxcombat') { log(`[library] ${e.name} is already in this instance, keeping that one`); continue; }
    if (existing) fs.rmSync(path.join(mods, existing), { force: true }); // your own NYX build beats the bundled one
    fs.copyFileSync(paths.dir('library', e.sha + '.jar'), path.join(mods, `${PREFIX}${String(e.modId).replace(/[^\w.-]/g, '_')}.jar`));
    done.push(e);
  }
  return done;
}

module.exports = { inspect, matches, add, remove, list: all, pick, sync };
