'use strict';
// Client for the NYX platform on Supabase: Auth (e-mail + password), the "api" edge function (profile, skin, cosmetics)
// and Minecraft-account linking through Mojang's session server.
const store = require('./store');
const auth = require('./auth');
const defaults = require('./nyxconfig');
const { UA } = require('./util');

const JOIN_URL = 'https://sessionserver.mojang.com/session/minecraft/join';

class NyxError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code || null;
    this.status = status || 0;
  }
}

// The server address and the public anon key are build-time constants (src/main/core/nyxconfig.js, filled in by the
// developer before building). Users cannot change them: there is no setting, no environment variable and no config file.
let testCfg = null; // tests only
function cfg() {
  const c = testCfg || { supabaseUrl: defaults.supabaseUrl, anonKey: defaults.anonKey };
  return { url: String(c.supabaseUrl || '').replace(/\/+$/, ''), key: String(c.anonKey || '') };
}
const configured = () => { const c = cfg(); return !!(c.url && c.key); };
const apiBase = () => (cfg().url ? cfg().url + '/functions/v1/api' : '');
const anonKey = () => cfg().key;
/**
 * JVM arguments that tell the mod where the NYX API is. Needs only the URL: the function is public (no JWT check).
 * -Dnyx.user is the NYX account that is signed in here: the mod gives that player their own skin, cape and cosmetics
 * even on an offline (cracked) account, whose UUID is not linked to anything.
 */
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
let bridgeInfo = null;
const setBridge = (b) => { bridgeInfo = b; };
const gameArgs = () => {
  if (!apiBase()) return [];
  const acc = store.get().nyx;
  const user = acc && acc.username && NAME_RE.test(acc.username) ? acc.username : '';
  const bridge = bridgeInfo && user ? [`-Dnyx.bridge=${bridgeInfo.url}`, `-Dnyx.bridgeSecret=${bridgeInfo.secret}`] : []; // only when a NYX account is signed in
  return [`-Dnyx.api=${apiBase()}`, ...(anonKey() ? [`-Dnyx.key=${anonKey()}`] : []), ...(user ? [`-Dnyx.user=${user}`] : []), ...bridge];
};

function needConfig() {
  if (!configured()) throw new NyxError('NYX server is not configured in this build.', 'not_configured');
}

async function parse(res) {
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return json;
}
// Supabase Auth puts the human text in error_description / msg; our API uses error. Prefer readable text over codes like "invalid_grant".
const message = (json, res) => (json && (json.error_description || json.msg || json.message || json.error)) || `NYX server error (${res.status})`;

async function fetchJson(url, init) {
  try {
    return await fetch(url, init);
  } catch (e) {
    throw new NyxError(`Cannot reach the NYX server (${cfg().url}). ${e.message}`, 'network');
  }
}

/** Supabase Auth REST. */
async function authCall(method, path, body, token) {
  needConfig();
  const headers = { 'Content-Type': 'application/json', apikey: cfg().key, 'User-Agent': UA };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetchJson(`${cfg().url}/auth/v1${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await parse(res);
  if (!res.ok) throw new NyxError(message(json, res), 'auth', res.status);
  return json;
}

// ---------- session storage ----------
function readSession() {
  const acc = store.get().nyx;
  if (!acc || !acc.session) return null;
  try { return JSON.parse(store.unprotect(acc.session)); } catch { return null; }
}
function writeSession(s, extra = {}) {
  const d = store.get();
  const stored = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) };
  d.nyx = { ...(d.nyx || {}), session: store.protect(JSON.stringify(stored)), ...extra };
  store.save();
  return stored;
}
function clearSession() {
  const d = store.get();
  d.nyx = d.nyx && d.nyx.pending ? { pending: d.nyx.pending } : null;
  store.save();
}

async function accessToken() {
  const s = readSession();
  if (!s) return null;
  if (s.expires_at - 60 > Math.floor(Date.now() / 1000)) return s.access_token;
  try {
    return writeSession(await authCall('POST', '/token?grant_type=refresh_token', { refresh_token: s.refresh_token })).access_token;
  } catch (e) {
    if (e.code === 'network') throw e; // keep the session when the network is just down
    clearSession();
    return null;
  }
}

/** NYX API call. needAuth = false for public routes. */
async function request(method, path, body, needAuth = true) {
  needConfig();
  const token = await accessToken();
  if (needAuth && !token) throw new NyxError('Sign in to your NYX account first.', 'signed_out');
  const headers = { 'Content-Type': 'application/json', apikey: cfg().key, 'User-Agent': UA };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetchJson(apiBase() + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await parse(res);
  if (res.status === 401 && needAuth) clearSession();
  if (!res.ok) throw new NyxError(message(json, res), json && json.code, res.status);
  return json;
}

const remember = (me) => {
  const d = store.get();
  d.nyx = { ...(d.nyx || {}), username: me.username, email: me.email };
  store.save();
  return me;
};

async function mojangJoin(accessTokenMc, uuid, serverId) {
  const res = await fetch(JOIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ accessToken: accessTokenMc, selectedProfile: uuid, serverId }),
  });
  if (res.status !== 204) throw new NyxError('Mojang refused the verification. Sign in to Minecraft again and retry.', 'mojang');
}
let joinFn = mojangJoin;

module.exports = {
  NyxError,
  _setJoin(fn) { joinFn = fn || mojangJoin; }, // test hook
  apiBase,
  anonKey,
  gameArgs,
  setBridge,
  /** Fresh access token for the bridge: { accessToken, expiresAt(ms), username } or null when signed out. */
  async bridgeToken() {
    const t = await accessToken();
    const s = readSession();
    if (!t || !s) return null;
    const acc = store.get().nyx;
    return { accessToken: t, expiresAt: (s.expires_at || 0) * 1000, username: acc && acc.username || null };
  },
  _setTestConfig(c) { testCfg = c ? { supabaseUrl: c.url, anonKey: c.key } : null; }, // test hook
  configured,

  status() {
    const acc = store.get().nyx;
    return { configured: configured(), signedIn: !!readSession(), username: acc ? acc.username || null : null, email: acc ? acc.email || null : null, api: apiBase() };
  },

  /** Finishes a "sign in with browser": stores the session the website handed over and loads the profile. */
  async loginWithSession(session) {
    writeSession(session);
    try {
      return { user: remember(await request('GET', '/me')) };
    } catch (e) {
      if (e.code !== 'no_profile') throw e;
      return { needsUsername: true };
    }
  },
  saveSettings: (data) => request('POST', '/settings/launcher', { data }),
  loadSettings: () => request('GET', '/settings/launcher'),
  playtimePing: () => request('POST', '/playtime', {}),
  async initProfile(username) {
    const me = remember(await request('POST', '/profile/init', { username }));
    const d = store.get();
    if (d.nyx) delete d.nyx.pending;
    store.save();
    return me;
  },
  async logout() {
    const s = readSession();
    clearSession();
    if (s) { try { await authCall('POST', '/logout', null, s.access_token); } catch { /* already invalid */ } }
  },

  me: async () => remember(await request('GET', '/me')),
  catalog: () => request('GET', '/cosmetics', null, false),
  /** Public news feed (newest first). */
  /** The running (or next / last) limited event, with server time so the countdown cannot be cheated by the PC clock. */
  event: () => request('GET', '/event', null, false),
  /** Claims every item of the running event for the signed-in account. */
  claimEvent: (id) => request('POST', '/event/claim', id ? { id } : {}, true),
  news: (limit) => request('GET', '/news?limit=' + Math.max(1, Math.min(20, Number(limit) || 5)), null, false),
  uploadSkin: (png, model) => request('POST', '/skin', { png, model }),
  removeSkin: () => request('DELETE', '/skin'),
  equip: (id) => request('POST', '/cosmetics/equip', { id }),
  unequip: (slot) => request('POST', '/cosmetics/unequip', { slot }),
  redeem: (code) => request('POST', '/redeem', { code }),
  unlink: () => request('POST', '/link/unlink'),

  /** Links the currently selected Microsoft account to the signed-in NYX account. */
  async link() {
    const d = store.get();
    const acc = d.accounts.find((a) => a.id === d.selectedAccount);
    if (!acc || acc.type !== 'msa') throw new NyxError('Select a Microsoft account first (Settings > Accounts). Offline accounts cannot be linked.', 'no_msa');
    const { serverId } = await request('POST', '/link/start');
    const session = await auth.resolveSession(acc.id);
    await joinFn(session.token, session.uuid, serverId);
    return request('POST', '/link/finish', { serverId, username: session.name });
  },
};
