'use strict';
// Main-process side of the NYX lobby: a locked-down gateway to the social API, real server pings (cached), and skin
// downloads for the 3D lobby. The renderer never sees the access token and cannot call arbitrary URLs.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const nyxapi = require('./nyxapi');
const servers = require('./servers');
const paths = require('./paths');

const ALLOWED = [
  ['GET', /^\/social$/], ['POST', /^\/presence$/],
  ['POST', /^\/friends\/(request|respond|remove)$/], ['POST', /^\/(block|unblock)$/],
  ['POST', /^\/users\/search$/], ['GET', /^\/users\/[0-9a-f-]{36}$/],
  ['POST', /^\/party\/(create|leave|invite|respond-invite|join|request|respond-request|kick|transfer|ready|settings|start|cancel-start|launch-state|session-end|invite-previous)$/],
  ['GET', /^\/modes$/], ['POST', /^\/modes\/favorite$/],
  ['GET', /^\/voice\/config$/], ['POST', /^\/voice\/(signal|poll)$/],
];

function allowed(method, p) { return ALLOWED.some(([m, re]) => m === method && re.test(p)); }

async function call(method, p, body) {
  if (!allowed(method, p)) throw new Error('That call is not allowed.');
  return nyxapi.request(method, p, body && Object.keys(body).length ? body : undefined, p !== '/modes');
}

// ---------- real pings, cached for a few seconds so the screen can refresh without hammering servers ----------
const ADDRESS_RE = /^(?:[A-Za-z0-9-]+\.)*[A-Za-z0-9-]+(?::\d{1,5})?$/;
const cache = new Map();
const TTL_MS = 15 * 1000;

async function pingOne(address, pingFn = servers.ping) {
  if (!ADDRESS_RE.test(address) || address.length > 80) return { online: false, error: 'Invalid address' };
  const hit = cache.get(address);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.result;
  const result = await pingFn(address, 3500);
  cache.set(address, { at: Date.now(), result });
  return result;
}

/** Pings up to 12 addresses, four at a time. Results are measurements: latency is the real round trip of the status ping. */
async function pingMany(addresses, pingFn) {
  const list = [...new Set((addresses || []).map(String))].slice(0, 12);
  const out = {};
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => {
    while (i < list.length) { const a = list[i++]; out[a] = await pingOne(a, pingFn); }
  }));
  return out;
}

// ---------- skins ----------
function pngInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || buf.length > 64 * 1024) throw new Error('Not a skin image.');
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Not a PNG.');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) throw new Error('A skin must be 64x64 or 64x32.');
  return { w, h };
}

/** Mojang session-server profile -> { url, model } of the SKIN texture (textures property is base64 JSON). */
function mojangSkin(profile) {
  const prop = (profile && profile.properties || []).find((p) => p.name === 'textures');
  if (!prop) return null;
  const tex = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures || {};
  if (!tex.SKIN || !/^https:\/\/textures\.minecraft\.net\//.test(tex.SKIN.url)) return null;
  return { url: tex.SKIN.url, model: tex.SKIN.metadata && tex.SKIN.metadata.model === 'slim' ? 'slim' : 'classic' };
}

function hostOk(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return false;
    if (u.hostname === 'textures.minecraft.net') return true;
    const api = nyxapi.apiBase();
    return !!api && u.origin === new URL(api).origin; // NYX Storage lives on the same Supabase origin as the API
  } catch { return false; }
}

async function download(url, fetchFn = fetch) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetchFn(url, { signal: ctl.signal, redirect: 'error', headers: { 'User-Agent': 'NyxLauncher' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return Buffer.from(await res.arrayBuffer());
  } finally { clearTimeout(t); }
}

/**
 * Real skin of a player as a data URL. Order: the skin uploaded to NYX (opts.url) -> the Minecraft skin of the linked
 * account (opts.uuid, via Mojang's session server). Cached on disk; never a made-up texture - null when nothing real exists.
 */
async function getSkin({ url, uuid, model } = {}, fetchFn = fetch) {
  const dir = paths.dir('skincache');
  fs.mkdirSync(dir, { recursive: true });
  const read = (file, ttl) => {
    try { if (Date.now() - fs.statSync(file).mtimeMs > ttl) return null; return fs.readFileSync(file); } catch { return null; }
  };
  let src = null;
  if (url) {
    if (!hostOk(url)) throw new Error('Skin host not allowed.');
    src = { url, model: model === 'slim' ? 'slim' : 'classic', ttl: 30 * 24 * 3600 * 1000 };
  } else if (uuid && /^[0-9a-f]{32}$/i.test(uuid)) {
    const meta = path.join(dir, `mc-${uuid.toLowerCase()}.json`);
    let info = null;
    const cached = read(meta, 3600 * 1000);
    if (cached) info = JSON.parse(cached.toString());
    else {
      const res = await fetchFn(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`, { headers: { 'User-Agent': 'NyxLauncher' } });
      if (res.status === 200) { info = mojangSkin(await res.json()); if (info) fs.writeFileSync(meta, JSON.stringify(info)); }
    }
    if (info) src = { ...info, ttl: 3600 * 1000 };
  }
  if (!src) return null;
  const file = path.join(dir, crypto.createHash('sha1').update(src.url).digest('hex') + '.png');
  let png = read(file, src.ttl);
  if (!png) { png = await download(src.url, fetchFn); pngInfo(png); fs.writeFileSync(file, png); }
  const { h } = pngInfo(png);
  return { dataUrl: 'data:image/png;base64,' + png.toString('base64'), model: src.model, legacy: h === 32 };
}

module.exports = { call, allowed, pingOne, pingMany, pngInfo, mojangSkin, getSkin, hostOk, ADDRESS_RE, _cache: cache };
