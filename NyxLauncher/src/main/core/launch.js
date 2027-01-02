'use strict';
// Builds the Java command line from the vanilla + Fabric version JSONs and runs the game.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const paths = require('./paths');
const store = require('./store');
const mojang = require('./mojang');
const loaders = require('./loaders');
const skinpack = require('./skinpack');
const authlib = require('./authlib');
const library = require('./library');
const zip = require('./zip');
const instances = require('./instances');
const modrinth = require('./modrinth');
const auth = require('./auth');
const nyxapi = require('./nyxapi');
const { ensureDir } = require('./util');

const LAUNCHER_VERSION = '2.5.0';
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

/** Merges the vanilla JSON with a loader profile (or none); the loader's libraries override vanilla ones. */
function mergeVersions(vanilla, fab) {
  const p = fab || {};
  const libs = new Map();
  for (const l of mojang.collectLibraries(vanilla)) libs.set(l.key, l);
  for (const l of mojang.collectLibraries(p)) libs.set(l.key, l);
  const args = (v, k) => (v.arguments && v.arguments[k]) || [];
  const old = p.minecraftArguments || vanilla.minecraftArguments; // before 1.13 the game arguments are one string
  return {
    mainClass: p.mainClass || vanilla.mainClass,
    libs: [...libs.values()],
    jvm: vanilla.arguments ? [...args(vanilla, 'jvm'), ...args(p, 'jvm')] : ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}', ...args(p, 'jvm')],
    game: vanilla.arguments ? [...args(vanilla, 'game'), ...args(p, 'game')] : [...String(old || '').split(' ').filter(Boolean), ...args(p, 'game')],
    quickPlay: !(vanilla.releaseTime && vanilla.releaseTime < '2023-04-01'), // --quickPlayMultiplayer arrived with 1.20
  };
}

/** Pure function: returns the full argument list for `java`. */
function buildArguments({ merged, vars, ramMax, customJvm, logging, joinAddress, extraJvm, world }) {
  const jvm = [`-Xmx${ramMax}M`, `-Xms${Math.min(1024, ramMax)}M`];
  if (extraJvm) jvm.push(...extraJvm);
  if (customJvm) jvm.push(...customJvm.split(/\s+/).filter(Boolean));
  if (logging) jvm.push(logging.argument.replace('${path}', logging.path));
  jvm.push(...flattenArgs(merged.jvm, vars));
  const game = flattenArgs(merged.game, vars);
  if (world && merged.quickPlay !== false) game.push('--quickPlaySingleplayer', world);
  if (joinAddress) {
    if (merged.quickPlay === false) { // Minecraft older than 1.20
      const [host, port] = joinAddress.split(':');
      game.push('--server', host, '--port', port || '25565');
    } else game.push('--quickPlayMultiplayer', joinAddress);
  }
  return [...jvm, merged.mainClass, ...game];
}

/** Unpacks the native files of old versions next to each other. */
function extractNatives(libs, dir) {
  for (const l of libs.filter((x) => x.native)) {
    for (const e of zip.read(fs.readFileSync(paths.dir('libraries', l.path)))) {
      if (e.name.endsWith('/') || e.name.startsWith('META-INF/') || e.name.includes('..')) continue;
      const to = path.join(dir, path.basename(e.name));
      if (!fs.existsSync(to)) fs.writeFileSync(to, e.data());
    }
  }
}

function bundledModsDir(isPackaged, resourcesPath, appPath) {
  return isPackaged ? path.join(resourcesPath, 'bundled-mods') : path.join(appPath, 'bundled-mods');
}

async function launch({ instanceId, joinAddress, world, bundledDir }, emit) {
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
    const loader = inst.loader || 'fabric';
    const client = instances.isClient(inst);

    let javaExe = settings.javaPath && settings.javaPath.trim();
    if (!javaExe) {
      const component = (vanilla.javaVersion && vanilla.javaVersion.component) || 'jre-legacy';
      javaExe = await mojang.ensureRuntime(component, emit.progress);
    }

    const clientJar = await mojang.ensureClient(vanilla, mc);
    let loaderVersion = inst.loaderVersion;
    if (loader !== 'vanilla' && !loaderVersion) {
      loaderVersion = await loaders.latestVersion(loader, mc);
      instances.update(instanceId, { loaderVersion });
    }
    const { id: versionId, profile } = await loaders.ensureProfile(loader, mc, loaderVersion, { javaExe, log: emit.log, progress: emit.progress });
    const merged = mergeVersions(vanilla, profile);
    // Forge/NeoForge expect the game jar under their own profile name
    let gameJar = clientJar;
    if (loader === 'forge' || loader === 'neoforge') {
      gameJar = paths.dir('versions', versionId, `${versionId}.jar`);
      if (!fs.existsSync(gameJar)) fs.copyFileSync(clientJar, gameJar);
    }

    await mojang.ensureLibraries(merged.libs, emit.progress);
    const assets = await mojang.ensureAssets(vanilla, emit.progress, instances.gameDir(instanceId));
    const logging = await mojang.ensureLogging(vanilla);

    emit.progress({ stage: 'mods', label: 'Mods', pct: 0 });
    instances.syncBundled(instanceId, bundledDir);
    // the mod ships inside the launcher (bundled-mods) or comes from "My mod files"; it is not on Modrinth
    if (client && inst.bundled && !instances.content(instanceId, 'mod').some((m) => /nyx/i.test(m.file))) {
      emit.log('[launcher] NYX COMBAT is not included in this launcher build. Add its jar in Instances > My mod files.');
    }
    if (loader === 'fabric') await modrinth.ensureFabricApi(instanceId);
    if (require('./perfprofile').firstLaunchOptions(instanceId)) emit.log('[launcher] applied the performance profile\'s video settings to the new instance');
    if (client) await modrinth.ensurePerfMods(instanceId, emit.log);

    emit.progress({ stage: 'auth', label: 'Signing in', pct: 0 });
    const session = await auth.resolveSession(data.selectedAccount);

    const gameDir = instances.gameDir(instanceId);
    const nativesDir = ensureDir(paths.dir('natives', versionId));
    extractNatives(merged.libs, nativesDir);
    try { for (const m of library.sync(gameDir, mc, loader, emit.log)) emit.log(`[library] added ${m.name} ${m.version}`); }
    catch (e) { emit.log('[library] ' + e.message); }
    const classpath = [...merged.libs.filter((l) => !l.native).map((l) => paths.dir('libraries', l.path)), gameJar].join(path.delimiter);

    try { skinpack.apply(gameDir, mc, null); } catch { /* removes the old skin resource pack, if an earlier version added one */ }
    // offline accounts: authlib-injector makes the game ask the NYX skin server, so NYX players see each other's skin and cape
    const agent = await authlib.jvmArgs({ session, apiUrl: nyxapi.status().api, enabled: settings.offlineSkin !== false, log: emit.log });
    const vars = {
      auth_player_name: session.name,
      version_name: versionId,
      game_directory: gameDir,
      assets_root: paths.dir('assets'),
      assets_index_name: assets.id,
      game_assets: assets.legacy || paths.dir('assets'),
      auth_session: `token:${session.token}:${session.uuid}`,
      user_properties: '{}',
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
    // The mod reads -Dnyx.api to find the NYX platform (skins and capes). Only the URL is needed: the function is public.
    const args = buildArguments({ merged, vars, world, ramMax, customJvm: inst.jvmArgs || settings.jvmArgs, logging, joinAddress, extraJvm: [...agent, ...(client ? nyxapi.gameArgs() : [])] });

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
