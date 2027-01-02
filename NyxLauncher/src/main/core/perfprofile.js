'use strict';
// Performance profiles: one choice sets which optimisation mods are on, the Java flags and (on request, or for a brand
// new instance without an options.txt) the video settings. Nothing here is a benchmark result - the numbers below are
// settings, and the real FPS depends on the PC. Mod keys are the ones in modrinth.PERF_MODS.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const instances = require('./instances');

const CORE = ['sodium', 'lithium', 'ferritecore', 'immediatelyfast'];
const EXTRA_ALL = ['entityculling', 'moreculling', 'modernfix', 'dynamicfps', 'badoptimizations', 'noisium'];

const JVM_FAST = `${store.DEFAULT_JVM} -XX:+DisableExplicitGC -XX:+PerfDisableSharedMem`;

const PROFILES = {
  max: {
    label: 'Max FPS',
    note: 'Every optimisation mod, short render distance, fast graphics, no VSync. Best for PvP.',
    mods: [...CORE, 'entityculling', 'moreculling', 'modernfix', 'dynamicfps', 'badoptimizations'],
    jvmArgs: JVM_FAST,
    options: { renderDistance: 10, simulationDistance: 6, maxFps: 260, enableVsync: 'false', graphicsMode: 0, cloudStatus: '"off"', entityShadows: 'false', biomeBlendRadius: 1, particles: 1, mipmapLevels: 2, entityDistanceScaling: 0.75 },
  },
  balanced: {
    label: 'Balanced',
    note: 'The four core mods, normal looks, no frame limit.',
    mods: [...CORE],
    jvmArgs: store.DEFAULT_JVM,
    options: { renderDistance: 12, simulationDistance: 8, maxFps: 260, enableVsync: 'false', biomeBlendRadius: 2 },
  },
  lowend: {
    label: 'Low-end PC',
    note: 'Everything on and the lightest video settings, for weak graphics cards and laptops.',
    mods: [...CORE, ...EXTRA_ALL],
    jvmArgs: JVM_FAST,
    options: { renderDistance: 6, simulationDistance: 5, maxFps: 260, enableVsync: 'false', graphicsMode: 0, cloudStatus: '"off"', entityShadows: 'false', biomeBlendRadius: 0, particles: 2, mipmapLevels: 0, entityDistanceScaling: 0.5 },
  },
};
const DEFAULT_PROFILE = 'max';

function modsFor(name) {
  const on = new Set(PROFILES[name].mods);
  const perf = {};
  for (const k of [...CORE, ...EXTRA_ALL]) perf[k] = on.has(k);
  return perf;
}

/** Fields a new instance gets for a profile (used by instances.create). */
function seed(name = DEFAULT_PROFILE) {
  const n = PROFILES[name] ? name : DEFAULT_PROFILE;
  return { perfProfile: n, perf: modsFor(n), jvmArgs: PROFILES[n].jvmArgs };
}

/** Merges keys into options.txt, keeping every other line. The first time, the old file is saved as options.txt.nyxbak. */
function writeOptions(gameDir, map) {
  const file = path.join(gameDir, 'options.txt');
  fs.mkdirSync(gameDir, { recursive: true });
  const existed = fs.existsSync(file);
  if (existed && !fs.existsSync(file + '.nyxbak')) fs.copyFileSync(file, file + '.nyxbak');
  const lines = existed ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const seen = new Set();
  const out = lines.map((line) => {
    const i = line.indexOf(':');
    const key = i > 0 ? line.slice(0, i) : '';
    if (key && Object.prototype.hasOwnProperty.call(map, key)) { seen.add(key); return `${key}:${map[key]}`; }
    return line;
  });
  while (out.length && out[out.length - 1] === '') out.pop();
  for (const [k, v] of Object.entries(map)) if (!seen.has(k)) out.push(`${k}:${v}`);
  fs.writeFileSync(file, out.join('\n') + '\n');
  return Object.keys(map).length;
}

/** Applies a profile to an instance. Video settings are only written when asked for (options = true). */
function apply(instanceId, name, { options = false } = {}) {
  const prof = PROFILES[name];
  if (!prof) throw new Error('Unknown profile.');
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  instances.update(instanceId, { perfProfile: name, perf: modsFor(name), perfMods: true, jvmArgs: prof.jvmArgs, perfTried: {} });
  let written = 0;
  if (options) {
    written = writeOptions(instances.gameDir(instanceId), prof.options);
    instances.update(instanceId, { optionsApplied: name });
  }
  return { profile: name, optionsWritten: written };
}

/** A brand-new instance with no options.txt yet starts with its profile's video settings (never overwrites a user's file). */
function firstLaunchOptions(instanceId) {
  const inst = instances.read(instanceId);
  if (!inst || !inst.perfProfile || inst.optionsApplied || !PROFILES[inst.perfProfile]) return false;
  const file = path.join(instances.gameDir(instanceId), 'options.txt');
  instances.update(instanceId, { optionsApplied: inst.perfProfile });
  if (fs.existsSync(file)) return false;
  writeOptions(instances.gameDir(instanceId), PROFILES[inst.perfProfile].options);
  return true;
}

const list = () => Object.entries(PROFILES).map(([id, p]) => ({ id, label: p.label, note: p.note }));

module.exports = { PROFILES, DEFAULT_PROFILE, seed, apply, writeOptions, firstLaunchOptions, list };
