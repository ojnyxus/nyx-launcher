'use strict';
// authlib-injector (open source, AGPL-3.0, https://github.com/yushijinhun/authlib-injector): a Java agent that makes Minecraft
// ask OUR skin server instead of Mojang. Used for OFFLINE accounts only; Microsoft accounts are never touched.
const crypto = require('crypto');
const fs = require('fs');
const paths = require('./paths');
const { fetchJson, downloadFile } = require('./util');

const LATEST = 'https://authlib-injector.yushi.moe/artifact/latest.json';

async function ensureJar({ fetchInfo = fetchJson, download = downloadFile } = {}) {
  const jar = paths.dir('authlib', 'authlib-injector.jar');
  let info;
  try { info = await fetchInfo(LATEST); } catch (e) { if (fs.existsSync(jar)) return jar; throw e; }
  const sha = info.checksums && info.checksums.sha256;
  if (!sha || !/^https:\/\//.test(info.download_url || '')) throw new Error('Unexpected authlib-injector release information.');
  const same = () => fs.existsSync(jar) && crypto.createHash('sha256').update(fs.readFileSync(jar)).digest('hex') === sha;
  if (!same()) {
    fs.rmSync(jar, { force: true });
    await download(info.download_url, jar);
    if (!same()) { fs.rmSync(jar, { force: true }); throw new Error('authlib-injector failed its checksum.'); }
  }
  return jar;
}

/** JVM arguments for an offline game, or [] when the skin server is not ready (the game then starts as usual). */
async function jvmArgs({ session, apiUrl, enabled = true, log = () => {}, fetchInfo = fetchJson, download }) {
  if (!enabled || !apiUrl || session.userType === 'msa') return [];
  const root = apiUrl.replace(/\/+$/, '') + '/yggdrasil';
  try {
    const meta = await fetchInfo(root);
    if (!meta || !meta.signaturePublickey) return [];
    const jar = await ensureJar({ fetchInfo, ...(download ? { download } : {}) });
    return [`-javaagent:${jar}=${root}`];
  } catch (e) {
    log('[launcher] NYX skins are not available this time: ' + e.message);
    return [];
  }
}

module.exports = { jvmArgs, ensureJar, LATEST };
