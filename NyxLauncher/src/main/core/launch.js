'use strict';
// Builds the Java command line from the vanilla + Fabric version JSONs and runs the game.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const paths = require('./paths');
const store = require('./store');
const mojang = require('./mojang');
const fabric = require('./fabric');
const instances = require('./instances');
const modrinth = require('./modrinth');
const auth = require('./auth');
const nyxapi = require('./nyxapi');
const { ensureDir } = require('./util');

const LAUNCHER_VERSION = '2.3.0';
const running = new Map(); // instanceId -> ChildProcess

function substitute(str, vars) {
  return str.replace(/\$\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

/** Expands a Mojang "arguments" array (strings and rule objects) into plain strings. */
function flattenArgs(list, vars) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') {
      out.push(substitute(a, vars));
    } else if (mojang.ruleAllows(a.rules)) {
      for (const v of Array.isArray(a.value) ? a.value : [a.value]) out.push(substitute(v, vars));
    }
  }
  return out;
}

/** Merges vanilla and Fabric version data; Fabric libraries override vanilla ones with the same key. */
function mergeVersions(vanilla, fab) {
  const libs = new Map();
  for (const l of mojang.collectLibraries(vanilla)) libs.set(l.key, l);
  for (const l of mojang.collectLibraries(fab)) libs.set(l.key, l);
  return {
    mainClass: fab.mainClass || vanilla.mainClass,
    libs: [...libs.values()],
    jvm: [...((vanilla.arguments && vanilla.arguments.jvm) || []), ...((fab.arguments && fab.arguments.jvm) || [])],
    game: [...((vanilla.arguments && vanilla.arguments.game) || []), ...((fab.arguments && fab.arguments.game) || [])],
  };
}

/** Pure function: returns the full argument list for `java`. */
function buildArguments({ merged, vars, ramMax, customJvm, logging, joinAddress, extraJvm }) {
  const jvm = [`-Xmx${ramMax}M`, `-Xms${Math.min(1024, ramMax)}M`];
  if (extraJvm) jvm.push(...extraJvm);
  if (customJvm) jvm.push(...customJvm.split(/\s+/).filter(Boolean));
  if (logging) jvm.push(logging.argument.replace('${path}', logging.path));
  jvm.push(...flattenArgs(merged.jvm, vars));
  const game = flattenArgs(merged.game, vars);
  if (joinAddress) game.push('--quickPlayMultiplayer', joinAddress);
  return [...jvm, merged.mainClass, ...game];
}

function bundledModsDir(isPackaged, resourcesPath, appPath) {
  return isPackaged ? path.join(resourcesPath, 'bundled-mods') : path.join(appPath, 'bundled-mods');
}

async function launch({ instanceId, joinAddress, bundledDir }, emit) {
  if (running.has(instanceId)) throw new Error('This instance is already running.');
  const inst = instances.read(instanceId);
  if (!inst) throw new Error('Instance not found.');
  const data = store.get();
  const settings = data.settings;
  const mc = inst.mcVersion;

  emit.state({ id: instanceId, state: 'preparing' });
  try {
    emit.progress({ stage: 'meta', label: 'Minecraft ' + mc, pct: 0 });
    const vanilla = await mojang.getVersionJson(mc);
    let loaderVersion = inst.loaderVersion;
    if (!loaderVersion) {
      loaderVersion = await fabric.latestStableLoader(mc);
      instances.update(instanceId, { loaderVersion });
    }
    const fab = await fabric.ensureProfile(mc, loaderVersion);
    const versionId = fabric.profileId(mc, loaderVersion);
    const merged = mergeVersions(vanilla, fab);

    const clientJar = await mojang.ensureClient(vanilla, mc);
    await mojang.ensureLibraries(merged.libs, emit.progress);
    const assetsId = await mojang.ensureAssets(vanilla, emit.progress);
    const logging = await mojang.ensureLogging(vanilla);

    let javaExe = settings.javaPath && settings.javaPath.trim();
    if (!javaExe) {
      const component = (vanilla.javaVersion && vanilla.javaVersion.component) || 'java-runtime-delta';
      javaExe = await mojang.ensureRuntime(component, emit.progress);
    }

    emit.progress({ stage: 'mods', label: 'Mods', pct: 0 });
    instances.syncBundled(instanceId, bundledDir);
    // If no NYX COMBAT jar was bundled, try the Modrinth project of the same name (works once it is published).
    if (inst.bundled && !instances.content(instanceId, 'mod').some((m) => /nyx/i.test(m.file))) {
      try {
        await modrinth.install(instanceId, 'nyxcombat', 'mod');
      } catch (e) {
        emit.log('[launcher] NYX COMBAT jar is not in bundled-mods and could not be installed from Modrinth: ' + e.message);
      }
    }
    await modrinth.ensureFabricApi(instanceId);
    await modrinth.ensurePerfMods(instanceId, emit.log);

    emit.progress({ stage: 'auth', label: 'Signing in', pct: 0 });
    const session = await auth.resolveSession(data.selectedAccount);

    const gameDir = instances.gameDir(instanceId);
    const nativesDir = ensureDir(paths.dir('natives', versionId));
    const classpath = [...merged.libs.map((l) => paths.dir('libraries', l.path)), clientJar].join(path.delimiter);
    const vars = {
      auth_player_name: session.name,
      version_name: versionId,
      game_directory: gameDir,
      assets_root: paths.dir('assets'),
      assets_index_name: assetsId,
      auth_uuid: session.uuid,
      auth_access_token: session.token,
      clientid: '',
      auth_xuid: '',
      user_type: session.userType,
      version_type: 'release',
      natives_directory: nativesDir,
      launcher_name: 'NyxLauncher',
      launcher_version: LAUNCHER_VERSION,
      classpath,
      library_directory: paths.dir('libraries'),
      classpath_separator: path.delimiter,
    };
    const ramMax = inst.ramMax || settings.ramMax;
    // The mod reads -Dnyx.api to find the NYX platform (skins and cosmetics of other players).
    const args = buildArguments({ merged, vars, ramMax, customJvm: settings.jvmArgs, logging, joinAddress, extraJvm: nyxapi.configured() ? [`-Dnyx.api=${nyxapi.apiBase()}`, `-Dnyx.key=${nyxapi.anonKey()}`] : [] });

    const child = spawn(javaExe, args, { cwd: gameDir, windowsHide: true });
    running.set(instanceId, child);
    instances.update(instanceId, { lastPlayed: Date.now() });
    emit.state({ id: instanceId, state: 'running', pid: child.pid });
    emit.log(`[launcher] ${javaExe} (${ramMax} MB) - ${versionId}`);

    const pipe = (stream) => {
      let tail = '';
      stream.on('data', (d) => {
        const lines = (tail + d.toString('utf8')).split(/\r?\n/);
        tail = lines.pop();
        lines.forEach((l) => emit.log(l));
      });
    };
    pipe(child.stdout);
    pipe(child.stderr);
    child.on('error', (e) => {
      running.delete(instanceId);
      emit.log('[launcher] failed to start Java: ' + e.message);
      emit.state({ id: instanceId, state: 'stopped', error: e.message });
    });
    child.on('exit', (code) => {
      running.delete(instanceId);
      emit.state({ id: instanceId, state: 'stopped', code });
    });
    return { pid: child.pid };
  } catch (e) {
    emit.state({ id: instanceId, state: 'stopped', error: e.message });
    throw e;
  }
}

function stop(instanceId) {
  const child = running.get(instanceId);
  if (child) child.kill();
}

function isRunning(instanceId) {
  return running.has(instanceId);
}

function stopAll() {
  for (const c of running.values()) c.kill();
}

module.exports = { launch, stop, stopAll, isRunning, buildArguments, mergeVersions, flattenArgs, substitute, bundledModsDir };
