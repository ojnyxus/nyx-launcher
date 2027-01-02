'use strict';
// launcher.json: settings, accounts, servers. Microsoft tokens are encrypted with Electron safeStorage when available.
const paths = require('./paths');
const { readJson, writeJson } = require('./util');

const DEFAULT_JVM = '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20 -XX:G1ReservePercent=20 -XX:MaxGCPauseMillis=50 -XX:G1HeapRegionSize=32M';

const DEFAULTS = {
  settings: { ramMax: 4096, javaPath: '', jvmArgs: DEFAULT_JVM, closeOnLaunch: false, accent: 0, festive: 'off', autoUpdate: true, discordRpc: true },
  accounts: [],
  selectedAccount: null,
  selectedInstance: 'nyx-combat',
  servers: [],
  nyx: null, // { session: protected JSON, username, email, pending }
};

let data = null;
let crypt = null; // { encrypt(str)->str, decrypt(str)->str }

function setCrypto(c) {
  crypt = c;
}

function load() {
  const saved = readJson(paths.dir('launcher.json'), {});
  data = { ...DEFAULTS, ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings || {}) } };
  delete data.settings.supabaseUrl; // the server address is fixed at build time now; ignore values saved by older versions
  delete data.settings.supabaseKey;
  return data;
}

function get() {
  if (!data) load();
  return data;
}

function save() {
  writeJson(paths.dir('launcher.json'), get());
}

function protect(secret) {
  return crypt ? { enc: true, v: crypt.encrypt(secret) } : { enc: false, v: secret };
}

function unprotect(box) {
  if (!box) return null;
  return box.enc && crypt ? crypt.decrypt(box.v) : box.v;
}

/** Account list for the UI: never includes tokens. */
function publicAccounts() {
  const d = get();
  return d.accounts.map((a) => ({ id: a.id, type: a.type, name: a.name, uuid: a.uuid, selected: a.id === d.selectedAccount }));
}

module.exports = { get, save, load, setCrypto, protect, unprotect, publicAccounts, DEFAULT_JVM };
