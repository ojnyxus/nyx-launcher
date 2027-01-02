'use strict';
// Mojang metadata: version JSON, libraries, assets, logging config and the bundled Java runtime.
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const { fetchJson, downloadFile, pool, readJson, writeJson, mavenPath, ensureDir } = require('./util');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RUNTIME_ALL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const ASSET_HOST = 'https://resources.download.minecraft.net';
const LIB_HOST = 'https://libraries.minecraft.net/';

function osName() {
  return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
}

function archName() {
  return process.arch === 'ia32' ? 'x86' : process.arch;
}

/** Mojang rule semantics: last matching rule wins; features (demo, custom resolution...) are all off. */
function ruleAllows(rules, env = { os: osName(), arch: archName() }) {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const r of rules) {
    let match = true;
    if (r.os) {
      if (r.os.name && r.os.name !== env.os) match = false;
      if (r.os.arch && r.os.arch !== env.arch) match = false;
    }
    if (r.features) match = false;
    if (match) allowed = r.action === 'allow';
  }
  return allowed;
}

/** Library "key" = group:artifact[:classifier] (version excluded), used to let Fabric override vanilla. */
function libKey(name) {
  const [g, a, , c] = name.split(':');
  return `${g}:${a}${c ? ':' + c : ''}`;
}

/** Flattens a version JSON library list into downloadable entries for the current OS. */
function collectLibraries(versionJson, env) {
  const out = [];
  for (const lib of versionJson.libraries || []) {
    if (!ruleAllows(lib.rules, env)) continue;
    const art = lib.downloads && lib.downloads.artifact;
    // versions before 1.19 keep their native files in "classifiers"; they are unpacked before the start
    const os = (env && env.os) || osName();
    const tag = lib.natives && lib.natives[os] && lib.natives[os].replace('${arch}', '64');
    const nat = tag && lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[tag];
    if (nat) out.push({ name: lib.name, key: libKey(lib.name) + ':' + tag, path: nat.path, url: nat.url, sha1: nat.sha1, size: nat.size, native: true });
    if (!art && (lib.natives || (lib.downloads && lib.downloads.classifiers))) continue;
    const rel = art ? art.path : mavenPath(lib.name);
    const url = art ? art.url : (lib.url || LIB_HOST) + rel; // an empty url = made locally by the Forge installer
    out.push({ name: lib.name, key: libKey(lib.name), path: rel, url, sha1: art && art.sha1, size: art && art.size });
  }
  return out;
}

async function getVersionJson(id) {
  const file = paths.dir('versions', id, `${id}.json`);
  const cached = readJson(file);
  if (cached) return cached;
  const manifest = await fetchJson(MANIFEST);
  const entry = manifest.versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Minecraft version ${id} not found in the Mojang manifest`);
  const json = await fetchJson(entry.url);
  writeJson(file, json);
  return json;
}

async function ensureClient(versionJson, id) {
  const dl = versionJson.downloads.client;
  const dest = paths.dir('versions', id, `${id}.jar`);
  await downloadFile(dl.url, dest, { sha1: dl.sha1, size: dl.size });
  return dest;
}

async function ensureLibraries(libs, progress) {
  let done = 0;
  await pool(libs, 8, async (lib) => {
    const dest = paths.dir('libraries', lib.path);
    if (lib.url) await downloadFile(lib.url, dest, { sha1: lib.sha1, size: lib.size });
    else if (!fs.existsSync(dest)) throw new Error('A loader file is missing: ' + lib.name + '. Delete the instance\'s loader version and try again.');
    done++;
    progress({ stage: 'libraries', label: 'Libraries', pct: done / libs.length });
  });
}

async function ensureAssets(versionJson, progress, gameDir) {
  const idx = versionJson.assetIndex;
  const indexFile = paths.dir('assets', 'indexes', `${idx.id}.json`);
  await downloadFile(idx.url, indexFile, { sha1: idx.sha1, size: idx.size });
  const index = readJson(indexFile);
  const objects = Object.values(index.objects);
  // Many objects share a hash; download each unique one once.
  const unique = [...new Map(objects.map((o) => [o.hash, o])).values()];
  let done = 0;
  await pool(unique, 24, async (o) => {
    const sub = o.hash.slice(0, 2);
    await downloadFile(`${ASSET_HOST}/${sub}/${o.hash}`, paths.dir('assets', 'objects', sub, o.hash), { sha1: o.hash, size: o.size });
    done++;
    if (done % 25 === 0 || done === unique.length) progress({ stage: 'assets', label: 'Assets', pct: done / unique.length });
  });
  // very old versions read assets by file name instead of by hash
  let legacy = null;
  if (index.virtual || index.map_to_resources) {
    legacy = index.map_to_resources && gameDir ? path.join(gameDir, 'resources') : paths.dir('assets', 'virtual', idx.id);
    for (const [name, o] of Object.entries(index.objects)) {
      if (name.split('/').includes('..')) continue;
      const to = path.join(legacy, name);
      if (!fs.existsSync(to)) { ensureDir(path.dirname(to)); fs.copyFileSync(paths.dir('assets', 'objects', o.hash.slice(0, 2), o.hash), to); }
    }
  }
  return { id: idx.id, legacy };
}

async function ensureLogging(versionJson) {
  const f = versionJson.logging && versionJson.logging.client;
  if (!f) return null;
  const dest = paths.dir('assets', 'log_configs', f.file.id);
  await downloadFile(f.file.url, dest, { sha1: f.file.sha1, size: f.file.size });
  return { path: dest, argument: f.argument };
}

function runtimePlatform() {
  const a = process.arch;
  if (process.platform === 'win32') return a === 'arm64' ? 'windows-arm64' : a === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (process.platform === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return a === 'ia32' ? 'linux-i386' : 'linux';
}

/** Where `java` sits inside a downloaded runtime. On macOS Mojang ships it as an app bundle. */
function javaExecutable(dir, platform = process.platform) {
  if (platform === 'darwin') return path.join(dir, 'jre.bundle', 'Contents', 'Home', 'bin', 'java');
  return path.join(dir, 'bin', platform === 'win32' ? 'java.exe' : 'java');
}

/** Downloads Mojang's bundled Java runtime (e.g. java-runtime-delta = Java 21) and returns the java executable. */
async function ensureRuntime(component, progress) {
  const dir = paths.dir('runtime', component);
  const exe = javaExecutable(dir);
  const marker = path.join(dir, '.installed');
  if (fs.existsSync(marker) && fs.existsSync(exe)) return exe;

  progress({ stage: 'java', label: 'Java runtime', pct: 0 });
  const all = await fetchJson(RUNTIME_ALL);
  const pick = (pl) => all[pl] && all[pl][component] && all[pl][component][0];
  // Apple Silicon has no old Java 8 runtime from Mojang: use the Intel one (Rosetta)
  const entry = pick(runtimePlatform()) || (runtimePlatform() === 'mac-os-arm64' ? pick('mac-os') : null);
  if (!entry) throw new Error(`No Mojang Java runtime "${component}" for ${runtimePlatform()}. Set a custom Java path in Settings.`);
  const manifest = await fetchJson(entry.manifest.url);
  const files = Object.entries(manifest.files).filter(([, f]) => f.type === 'file');
  for (const [p, f] of Object.entries(manifest.files)) {
    if (f.type === 'directory') ensureDir(path.join(dir, p));
  }
  let done = 0;
  const links = Object.entries(manifest.files).filter(([, f]) => f.type === 'link');
  await pool(files, 12, async ([p, f]) => {
    const dest = path.join(dir, p);
    await downloadFile(f.downloads.raw.url, dest, { sha1: f.downloads.raw.sha1, size: f.downloads.raw.size });
    if (f.executable && process.platform !== 'win32') fs.chmodSync(dest, 0o755);
    done++;
    if (done % 20 === 0 || done === files.length) progress({ stage: 'java', label: 'Java runtime', pct: done / files.length });
  });
  // the macOS/Linux runtimes also contain symbolic links
  if (process.platform !== 'win32') {
    for (const [p, f] of links) {
      const dest = path.join(dir, p);
      ensureDir(path.dirname(dest));
      fs.rmSync(dest, { force: true });
      fs.symlinkSync(f.target, dest);
    }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return exe;
}

module.exports = { ruleAllows, libKey, collectLibraries, getVersionJson, ensureClient, ensureLibraries, ensureAssets, ensureLogging, ensureRuntime, javaExecutable, osName, archName };
