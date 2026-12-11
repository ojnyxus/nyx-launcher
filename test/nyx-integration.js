'use strict';
// Integration test: the launcher's NYX client against the real edge-function handler + a fake Supabase (../../NyxCloud).
// Skipped when the NyxCloud project is not next to the launcher folder (or Node cannot import TypeScript).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const stackFile = path.join(__dirname, '..', '..', 'NyxCloud', 'test', 'stack.mjs');
if (!fs.existsSync(stackFile)) { console.log('NyxCloud project not found - skipping NYX integration test'); process.exit(0); }

const MC = '069a79f444e94726a5befca90e38aaf5';
const joined = [];

function skinPng() {
  const crc = (b) => { const o = Buffer.alloc(4); o.writeUInt32BE(zlib.crc32(b) >>> 0); return o; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const tb = Buffer.from(t); return Buffer.concat([l, tb, d, crc(Buffer.concat([tb, d]))]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(64, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc((64 * 4 + 1) * 64, 7))), chunk('IEND', Buffer.alloc(0))]);
}

let passed = 0;
const test = async (n, fn) => { try { await fn(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };

(async () => {
  let startStack;
  try { ({ startStack } = await import(require('url').pathToFileURL(stackFile).href)); } catch (e) { console.log('Cannot import the NyxCloud test stack (' + e.message.split('\n')[0] + ') - skipping'); return; }
  const stack = await startStack({ verifyJoin: async (u, serverId) => (joined.includes(serverId) && u === 'Notch' ? { id: MC, name: 'Notch' } : null) });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-int-'));
  const paths = require('../src/main/core/paths');
  paths.init(tmp);
  const store = require('../src/main/core/store');
  const auth = require('../src/main/core/auth');
  const nyx = require('../src/main/core/nyxapi');

  await test('not configured -> clear error; then configure', async () => {
    assert.strictEqual(nyx.status().configured, false);
    await assert.rejects(() => nyx.login('a@b.co', 'x'), /not configured/);
    store.get().settings.supabaseUrl = stack.url;
    store.get().settings.supabaseKey = stack.anonKey;
    assert.strictEqual(nyx.status().configured, true);
    assert.strictEqual(nyx.apiBase(), stack.url + '/functions/v1/api');
  });

  await test('register creates account + profile and signs in; username taken is refused', async () => {
    const me = await nyx.register('launcher@nyx.test', 'Launcher_1', 'long password 1');
    assert.strictEqual(me.username, 'Launcher_1');
    assert.deepStrictEqual({ s: nyx.status().signedIn, u: nyx.status().username }, { s: true, u: 'Launcher_1' });
    await nyx.logout();
    assert.strictEqual(nyx.status().signedIn, false);
    await assert.rejects(() => nyx.register('other@nyx.test', 'launcher_1', 'long password 2'), (e) => e.code === 'username_taken');
  });

  await test('login: wrong password refused, right password returns the profile', async () => {
    await assert.rejects(() => nyx.login('launcher@nyx.test', 'wrong password'), /Invalid login/);
    const r = await nyx.login('launcher@nyx.test', 'long password 1');
    assert.strictEqual(r.user.username, 'Launcher_1');
  });

  await test('expired access token is refreshed automatically', async () => {
    const d = store.get();
    const sess = JSON.parse(store.unprotect(d.nyx.session));
    const oldAccess = sess.access_token;
    sess.expires_at = 1;
    d.nyx.session = store.protect(JSON.stringify(sess));
    assert.strictEqual((await nyx.me()).username, 'Launcher_1');
    assert.notStrictEqual(JSON.parse(store.unprotect(store.get().nyx.session)).access_token, oldAccess);
  });

  await test('skin upload, catalog flags, equip/unequip, locked cosmetic refused', async () => {
    const me = await nyx.uploadSkin('data:image/png;base64,' + skinPng().toString('base64'), 'slim');
    assert.strictEqual(me.skin.model, 'slim');
    const cat = await nyx.catalog();
    assert.ok(cat.items.find((i) => i.id === 'nyx_blue').owned);
    assert.ok(!cat.items.find((i) => i.id === 'crimson_blade').owned);
    assert.strictEqual((await nyx.equip('nyx_blue')).equipped.cape, 'nyx_blue');
    await assert.rejects(() => nyx.equip('crimson_blade'), /do not own/);
    assert.strictEqual((await nyx.unequip('cape')).equipped.cape, undefined);
    await assert.rejects(() => nyx.uploadSkin('data:image/png;base64,AAAA', 'classic'), /PNG/);
  });

  await test('e-mail confirmation flow: register asks to confirm, later login creates the profile', async () => {
    await nyx.logout();
    stack.fake.setConfirmEmail(true);
    await assert.rejects(() => nyx.register('late@nyx.test', 'Late_User', 'long password 3'), (e) => e.code === 'confirm_email');
    stack.fake.setConfirmEmail(false);
    assert.strictEqual(nyx.status().signedIn, false);
    const r = await nyx.login('late@nyx.test', 'long password 3');
    assert.strictEqual(r.user.username, 'Late_User');
  });

  await test('missing profile after sign-in is reported as no_profile / needsUsername', async () => {
    await nyx.logout();
    const su = await (await fetch(stack.url + '/auth/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'k' }, body: JSON.stringify({ email: 'noprofile@nyx.test', password: 'long password 4' }) })).json();
    assert.ok(su.access_token);
    const r = await nyx.login('noprofile@nyx.test', 'long password 4');
    assert.strictEqual(r.needsUsername, true);
    await assert.rejects(() => nyx.me(), (e) => e.code === 'no_profile');
    assert.strictEqual((await nyx.initProfile('Chosen_1')).username, 'Chosen_1');
  });

  await test('link: needs a Microsoft account, then verifies through the (mocked) Mojang join', async () => {
    await assert.rejects(() => nyx.link(), (e) => e.code === 'no_msa');
    const d = store.get();
    d.accounts = [{ id: 'msa-x', type: 'msa', name: 'Notch', uuid: MC }];
    d.selectedAccount = 'msa-x';
    auth.resolveSession = async () => ({ name: 'Notch', uuid: MC, token: 'mc-access-token', userType: 'msa' });
    nyx._setJoin(async (accessToken, uuid, serverId) => { assert.strictEqual(accessToken, 'mc-access-token'); assert.strictEqual(uuid, MC); joined.push(serverId); });
    const linked = await nyx.link();
    assert.strictEqual(linked.minecraft.uuid, MC);
    assert.strictEqual((await nyx.unlink()).minecraft, null);
  });

  await test('password reset request, logout, and an unreachable server gives a readable error', async () => {
    await nyx.resetPassword('launcher@nyx.test');
    assert.ok(stack.fake.log.some((l) => l.startsWith('RECOVER launcher@nyx.test')));
    await nyx.logout();
    store.get().settings.supabaseUrl = 'http://127.0.0.1:1';
    await assert.rejects(() => nyx.login('a@b.co', 'x'), /Cannot reach the NYX server/);
  });

  stack.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} integration tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
