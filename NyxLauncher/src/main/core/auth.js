'use strict';
// Accounts: offline (nick only) and Microsoft (via the msmc library, which opens the official sign-in window).
const crypto = require('crypto');
const store = require('./store');

/** Deterministic offline UUID (same algorithm as vanilla offline mode). */
function offlineUuid(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex');
}

function validName(name) {
  return /^[A-Za-z0-9_]{3,16}$/.test(name || '');
}

function addOffline(name) {
  if (!validName(name)) throw new Error('Nickname must be 3-16 characters: letters, digits or underscore.');
  const d = store.get();
  const acc = { id: 'off-' + name.toLowerCase(), type: 'offline', name, uuid: offlineUuid(name) };
  d.accounts = d.accounts.filter((a) => a.id !== acc.id).concat(acc);
  d.selectedAccount = acc.id;
  store.save();
  return acc;
}

async function addMicrosoft() {
  const { Auth } = require('msmc');
  const manager = new Auth('select_account');
  const xbox = await manager.launch('electron');
  const mc = await xbox.getMinecraft();
  const profile = mc.profile;
  const acc = {
    id: 'msa-' + profile.id,
    type: 'msa',
    name: profile.name,
    uuid: profile.id,
    refresh: store.protect(xbox.save()),
  };
  const d = store.get();
  d.accounts = d.accounts.filter((a) => a.id !== acc.id).concat(acc);
  d.selectedAccount = acc.id;
  store.save();
  return acc;
}

/** Returns { name, uuid, token, userType } ready for the game arguments. */
async function resolveSession(accountId) {
  const d = store.get();
  const acc = d.accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error('No account selected. Add one in Settings > Accounts.');
  if (acc.type === 'offline') return { name: acc.name, uuid: acc.uuid, token: '0', userType: 'legacy' };

  try {
    const { Auth } = require('msmc');
    const manager = new Auth('select_account');
    const xbox = await manager.refresh(store.unprotect(acc.refresh));
    const mc = await xbox.getMinecraft();
    acc.refresh = store.protect(xbox.save());
    acc.name = mc.profile.name;
    store.save();
    const m = typeof mc.mclc === 'function' ? mc.mclc() : null;
    return { name: mc.profile.name, uuid: mc.profile.id, token: (m && m.access_token) || mc.mcToken, userType: 'msa' };
  } catch (e) {
    throw new Error('Microsoft session expired - please sign in again in Settings. (' + e.message + ')');
  }
}

function select(id) {
  const d = store.get();
  if (d.accounts.some((a) => a.id === id)) {
    d.selectedAccount = id;
    store.save();
  }
}

function remove(id) {
  const d = store.get();
  d.accounts = d.accounts.filter((a) => a.id !== id);
  if (d.selectedAccount === id) d.selectedAccount = d.accounts[0] ? d.accounts[0].id : null;
  store.save();
}

module.exports = { offlineUuid, validName, addOffline, addMicrosoft, resolveSession, select, remove };
