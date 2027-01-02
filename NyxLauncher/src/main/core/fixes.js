'use strict';
// One-click repairs offered by the problem sheet (see diagnose.js). Every fix is on a whitelist, works on launcher
// data only (never on worlds, screenshots or saves) and returns a short sentence for the user.
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('./paths');
const store = require('./store');
const instances = require('./instances');
const modrinth = require('./modrinth');
const { readCrash } = require('./diagnose');

const MB = 1024 * 1024;
const roundDown = (n, step) => Math.floor(n / step) * step;

function inst(id) {
  const i = instances.read(id);
  if (!i) throw new Error('Instance not found.');
  return i;
}
const currentRam = (i) => i.ramMax || store.get().settings.ramMax || 4096;

/** Deletes a folder's content but keeps the folder itself. */
function emptyDir(dir) {
  let n = 0;
  try {
    for (const name of fs.readdirSync(dir)) { fs.rmSync(path.join(dir, name), { recursive: true, force: true }); n++; }
  } catch { /* folder missing: nothing to do */ }
  return n;
}

const FIXES = {
  /** Cached game files only: version jars/JSONs, libraries and native folders. Assets, Java, instances stay. */
  'repair-files'() {
    const n = ['versions', 'libraries', 'natives'].reduce((sum, d) => sum + emptyDir(paths.dir(d)), 0);
    return n ? 'Game files were removed. They are downloaded again the next time you press PLAY.' : 'Nothing to repair - the files will be checked on the next launch.';
  },

  'raise-ram'({ instanceId }) {
    const i = inst(instanceId);
    const total = roundDown(os.totalmem() / MB, 512);
    const cap = roundDown(total * 0.6, 512);
    const cur = currentRam(i);
    const next = Math.min(cur + 2048, cap, 16384);
    if (next <= cur) throw new Error(`Your PC has ${Math.round(total / 1024)} GB of memory, so the game cannot get more. Close other programs and try again.`);
    instances.update(instanceId, { ramMax: next });
    return `Memory for "${i.name}" raised from ${cur} MB to ${next} MB.`;
  },

  'lower-ram'({ instanceId }) {
    const i = inst(instanceId);
    const total = roundDown(os.totalmem() / MB, 512);
    const cur = currentRam(i);
    const next = Math.max(1024, Math.min(cur, roundDown(total * 0.5, 512), 4096));
    instances.update(instanceId, { ramMax: next });
    return `Memory for "${i.name}" set to ${next} MB.`;
  },

  'reset-jvm-args'() {
    store.get().settings.jvmArgs = store.DEFAULT_JVM;
    store.save();
    return 'Java arguments were reset to the recommended ones.';
  },

  'clear-java-path'() {
    store.get().settings.javaPath = '';
    store.save();
    return 'The launcher will use its own Java 21 from now on.';
  },

  'disable-perf-mods'({ instanceId }) {
    inst(instanceId);
    let n = 0;
    for (const m of modrinth.PERF_MODS) {
      for (const f of instances.content(instanceId, 'mod')) {
        if (m.match.test(f.file) && f.enabled) { instances.toggle(instanceId, 'mod', f.file); n++; }
      }
    }
    instances.update(instanceId, { perfMods: false });
    return n ? `Turned off ${n} optimisation mod${n > 1 ? 's' : ''}. Switch them back on in Mods > Performance.` : 'Optimisation mods will no longer be installed for this instance.';
  },

  'disable-mod'({ instanceId, args }) {
    inst(instanceId);
    const file = path.basename(String((args && args.file) || ''));
    const found = instances.content(instanceId, 'mod').find((m) => m.file === file && m.enabled);
    if (!found) throw new Error('That mod is not installed (or already off).');
    instances.toggle(instanceId, 'mod', file);
    return `${file.replace(/\.jar$/, '')} is off now. You can turn it on again in Mods > Installed.`;
  },

  /** Safe mode: only NYX COMBAT and Fabric API stay on. */
  'disable-extra-mods'({ instanceId }) {
    inst(instanceId);
    let n = 0;
    for (const m of instances.content(instanceId, 'mod')) {
      if (m.enabled && !/nyx|fabric-api/i.test(m.file)) { instances.toggle(instanceId, 'mod', m.file); n++; }
    }
    return n ? `Turned off ${n} mod${n > 1 ? 's' : ''}. If the game works now, switch them back on one by one in Mods > Installed.` : 'There are no extra mods to turn off.';
  },

  async 'install-fabric-api'({ instanceId }) {
    inst(instanceId);
    instances.update(instanceId, { autoFabricApi: true });
    await modrinth.ensureFabricApi(instanceId);
    return 'Fabric API is installed.';
  },

  /** A broken mod config is a common crash cause: keep a backup and let the mod write defaults. */
  'reset-mod-config'({ instanceId }) {
    inst(instanceId);
    const file = path.join(instances.gameDir(instanceId), 'config', 'nyxcombat.json');
    if (!fs.existsSync(file)) return 'There is no saved NYX COMBAT config - nothing to reset.';
    fs.copyFileSync(file, file + '.bak');
    fs.rmSync(file, { force: true });
    return 'NYX COMBAT settings were reset (your old file is kept as nyxcombat.json.bak).';
  },

  async 'open-folder'({ instanceId }, deps) {
    inst(instanceId);
    await deps.openPath(instances.gameDir(instanceId));
    return 'Opened the game folder.';
  },

  async 'open-data'(_ctx, deps) {
    await deps.openPath(paths.root);
    return 'Opened the launcher data folder.';
  },

  async 'open-crash'({ instanceId, sinceMs }, deps) {
    inst(instanceId);
    const crash = readCrash(instances.gameDir(instanceId), sinceMs);
    if (!crash) throw new Error('No recent crash report was found.');
    const root = path.join(instances.gameDir(instanceId), 'crash-reports') + path.sep;
    if (!path.resolve(crash.file).startsWith(root)) throw new Error('Unexpected crash report path.');
    await deps.openPath(crash.file);
    return 'Opened the crash report.';
  },
};

/** Runs one whitelisted fix. deps = { openPath(path) } comes from Electron (shell.openPath); tests pass a fake. */
async function run(id, ctx = {}, deps = {}) {
  if (!Object.prototype.hasOwnProperty.call(FIXES, id)) throw new Error('Unknown fix.');
  return String(await FIXES[id](ctx, { openPath: async () => '', ...deps }));
}

module.exports = { run, FIXES };
