'use strict';
// Mod loaders: Fabric and Quilt publish ready launch profiles; Forge and NeoForge ship an installer that we run headless.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const paths = require('./paths');
const zip = require('./zip');
const fabric = require('./fabric');
const { fetchJson, readJson, writeJson, downloadFile, ensureDir } = require('./util');

const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];
const QUILT = 'https://meta.quiltmc.org/v3/versions/loader';
const FORGE_PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const NEO_LIST = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge';
const NEO_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

/** "1.21.11" -> "21.11.", "1.21" -> "21.0.", "26.1" -> "26.1.0." : the NeoForge version prefix for a Minecraft version. */
function neoPrefix(mc) {
  const p = mc.split('.');
  if (p[0] === '1') return `${p[1]}.${p[2] || 0}.`;
  return `${p[0]}.${p[1]}.${p[2] || 0}.`;
}

async function latestVersion(loader, mc) {
  if (loader === 'fabric') return fabric.latestStableLoader(mc);
  if (loader === 'quilt') {
    const list = await fetchJson(`${QUILT}/${mc}`);
    const e = list.find((x) => !/beta|pre|rc/i.test(x.loader.version)) || list[0];
    if (e) return e.loader.version;
  }
  if (loader === 'forge') {
    const { promos } = await fetchJson(FORGE_PROMOS);
    const v = promos[`${mc}-recommended`] || promos[`${mc}-latest`];
    if (v) return v;
  }
  if (loader === 'neoforge') {
    const mine = ((await fetchJson(NEO_LIST)).versions || []).filter((v) => v.startsWith(neoPrefix(mc)));
    const stable = mine.filter((v) => !/beta|alpha/i.test(v));
    const v = (stable.length ? stable : mine).pop();
    if (v) return v;
  }
  throw new Error(`There is no ${loader} build for Minecraft ${mc}.`);
}

function installerUrl(loader, mc, version) {
  if (loader === 'forge') return `${FORGE_MAVEN}/${mc}-${version}/forge-${mc}-${version}-installer.jar`;
  return `${NEO_MAVEN}/${version}/neoforge-${version}-installer.jar`;
}

/** The id of the profile an installer jar will create. */
function installerProfileId(jar) {
  const entries = zip.read(fs.readFileSync(jar));
  const v = entries.find((e) => e.name === 'version.json');
  if (v) return JSON.parse(v.data().toString('utf8')).id;
  const p = entries.find((e) => e.name === 'install_profile.json');
  if (!p) throw new Error('Unknown installer format.');
  const json = JSON.parse(p.data().toString('utf8'));
  return (json.versionInfo && json.versionInfo.id) || json.version;
}

function runInstaller(javaExe, jar, root, log) {
  // the installers expect a folder that looks like a .minecraft directory
  const profiles = path.join(root, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) writeJson(profiles, { profiles: {} });
  return new Promise((resolve, reject) => {
    const child = spawn(javaExe, ['-jar', jar, '--installClient', root], { cwd: path.dirname(jar), windowsHide: true });
    const out = (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => log('[installer] ' + l));
    child.stdout.on('data', out);
    child.stderr.on('data', out);
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('The loader installer failed (see the game console).'))));
  });
}

/** Returns { id, profile } - profile is null for vanilla. */
async function ensureProfile(loader, mc, version, { javaExe, log = () => {}, progress = () => {} } = {}) {
  if (loader === 'vanilla') return { id: mc, profile: null };
  if (loader === 'fabric') return { id: fabric.profileId(mc, version), profile: await fabric.ensureProfile(mc, version) };
  if (loader === 'quilt') {
    const id = `quilt-loader-${version}-${mc}`;
    const file = paths.dir('versions', id, `${id}.json`);
    let profile = readJson(file);
    if (!profile) { profile = await fetchJson(`${QUILT}/${mc}/${version}/profile/json`); writeJson(file, profile); }
    return { id, profile };
  }
  if (loader !== 'forge' && loader !== 'neoforge') throw new Error('Unknown mod loader: ' + loader);
  const root = path.dirname(paths.dir('versions'));
  const jar = paths.dir('installers', `${loader}-${mc}-${version}.jar`);
  progress({ stage: 'meta', label: `${loader} ${version}`, pct: 0 });
  await downloadFile(installerUrl(loader, mc, version), jar);
  const id = installerProfileId(jar);
  if (!/^[\w.+-]+$/.test(id)) throw new Error('Unexpected profile name from the installer.');
  const done = paths.dir('versions', id, '.nyx-installed');
  const file = paths.dir('versions', id, `${id}.json`);
  if (!fs.existsSync(done) || !fs.existsSync(file)) {
    progress({ stage: 'meta', label: `Installing ${loader} (first time only)`, pct: 0.3 });
    await runInstaller(javaExe, jar, root, log);
    ensureDir(path.dirname(done));
    fs.writeFileSync(done, '1');
  }
  const profile = readJson(file);
  if (!profile) throw new Error(`The ${loader} installer did not create its profile. This version may be too old to install automatically.`);
  return { id, profile };
}

module.exports = { LOADERS, neoPrefix, latestVersion, installerUrl, installerProfileId, ensureProfile };
