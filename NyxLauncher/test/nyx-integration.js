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

  // The launcher no longer has any password form: accounts are created and signed in on the website, which hands a session to the
  // launcher (loginWithSession). These helpers play the website's part against the fake Supabase.
  const website = async (route, body) => (await fetch(stack.url + '/auth/v1' + route, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'k' }, body: JSON.stringify(body) })).json();
  const websiteSignUp = (email, password) => website('/signup', { email, password });
  const websiteSignIn = (email, password) => website('/token?grant_type=password', { email, password });

  await test('not configured -> clear error; then configure', async () => {
    nyx._setTestConfig({ url: '', key: '' });
    assert.strictEqual(nyx.status().configured, false);
    await assert.rejects(() => nyx.loginWithSession({ access_token: 'a'.repeat(30), refresh_token: 'r' }), /not configured/);
    await nyx.logout();
    nyx._setTestConfig({ url: stack.url, key: stack.anonKey });
    assert.strictEqual(nyx.status().configured, true);
    assert.strictEqual(nyx.apiBase(), stack.url + '/functions/v1/api');
  });

  await test('browser sign-in with a NEW account asks for a username, then creates the profile; a taken username is refused', async () => {
    const su = await websiteSignUp('launcher@nyx.test', 'long password 1');
    assert.deepStrictEqual(await nyx.loginWithSession(su), { needsUsername: true });
    const me = await nyx.initProfile('Launcher_1');
    assert.strictEqual(me.username, 'Launcher_1');
    assert.deepStrictEqual({ s: nyx.status().signedIn, u: nyx.status().username }, { s: true, u: 'Launcher_1' });
    await nyx.logout();
    assert.strictEqual(nyx.status().signedIn, false);
    const other = await websiteSignUp('other@nyx.test', 'long password 2');
    assert.deepStrictEqual(await nyx.loginWithSession(other), { needsUsername: true });
    await assert.rejects(() => nyx.initProfile('launcher_1'));
    await nyx.logout();
  });

  await test('browser sign-in with an existing account returns the profile', async () => {
    const r = await nyx.loginWithSession(await websiteSignIn('launcher@nyx.test', 'long password 1'));
    assert.strictEqual(r.user.username, 'Launcher_1');
  });

  await test('an invalid session handed over by the browser is refused and not kept', async () => {
    await nyx.logout();
    await assert.rejects(() => nyx.loginWithSession({ access_token: 'x'.repeat(40), refresh_token: 'nope' }));
    assert.strictEqual(nyx.status().signedIn, false);
    await nyx.loginWithSession(await websiteSignIn('launcher@nyx.test', 'long password 1'));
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

  await test('server address is a build constant: settings/env cannot change it; game args need only the URL', async () => {
    const store = require('../src/main/core/store');
    store.get().settings.supabaseUrl = 'https://evil.example'; // an old settings file or a user edit must have no effect
    process.env.NYX_SUPABASE_URL = 'https://evil.example';
    nyx._setTestConfig(null);
    const defaults = require('../src/main/core/nyxconfig');
    assert.strictEqual(nyx.apiBase(), defaults.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/api');
    nyx._setTestConfig({ url: 'https://abc.supabase.co', key: '' });
    const user = nyx.status().username; // signed in at this point: the game also learns who plays (offline accounts)
    assert.ok(user, 'a NYX account is signed in here');
    assert.deepStrictEqual(nyx.gameArgs(), ['-Dnyx.api=https://abc.supabase.co/functions/v1/api', `-Dnyx.user=${user}`]);
    nyx._setTestConfig({ url: 'https://abc.supabase.co', key: 'anon-xyz' });
    assert.deepStrictEqual(nyx.gameArgs(), ['-Dnyx.api=https://abc.supabase.co/functions/v1/api', '-Dnyx.key=anon-xyz', `-Dnyx.user=${user}`]);
    const saved = store.get().nyx; store.get().nyx = null;
    assert.deepStrictEqual(nyx.gameArgs(), ['-Dnyx.api=https://abc.supabase.co/functions/v1/api', '-Dnyx.key=anon-xyz'], 'signed out: no user argument');
    store.get().nyx = saved;
    delete process.env.NYX_SUPABASE_URL; delete store.get().settings.supabaseUrl;
    nyx._setTestConfig({ url: stack.url, key: stack.anonKey });
  });

  await test('news: public feed works without signing in, limit is clamped', async () => {
    stack.fake.tables.news.push({ id: 1, title: 'Hello', body: 'First post', tag: 'launch', published: true, created_at: '2025-12-01T10:00:00Z' });
    stack.fake.tables.news.push({ id: 2, title: 'Second', body: 'More', tag: 'update', published: true, created_at: '2025-12-02T10:00:00Z' });
    const r = await nyx.news(5);
    assert.deepStrictEqual(r.items.map((n) => n.title), ['Second', 'Hello']);
    assert.strictEqual((await nyx.news(1)).items.length, 1);
    assert.strictEqual((await nyx.news(999)).items.length, 2);
  });

  await test('missing profile after sign-in is reported as no_profile / needsUsername', async () => {
    await nyx.logout();
    const su = await (await fetch(stack.url + '/auth/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'k' }, body: JSON.stringify({ email: 'noprofile@nyx.test', password: 'long password 4' }) })).json();
    assert.ok(su.access_token);
    const r = await nyx.loginWithSession(su);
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

  await test('logout, and an unreachable server gives a readable error', async () => {
    await nyx.logout();
    nyx._setTestConfig({ url: 'http://127.0.0.1:1', key: stack.anonKey });
    await assert.rejects(() => nyx.loginWithSession({ access_token: 'a'.repeat(30), refresh_token: 'r' }), /Cannot reach the NYX server/);
  });

  stack.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} integration tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
