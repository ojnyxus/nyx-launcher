'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-lobby-'));
require('../src/main/core/paths').init(tmp);
const nyxapi = require('../src/main/core/nyxapi');
const compat = require('../src/main/core/compat');
const social = require('../src/main/core/social');

let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } };

function png(w, h) {
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const tb = Buffer.from(type); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([tb, data]))); return Buffer.concat([len, tb, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  await test('compat: version, loader, missing mods and live ping decide whether joining is possible', () => {
    const srv = { name: 'Arena', address: 'a.example.net', version: '1.21.11', loader: 'fabric', mods: ['nyxcombat', 'fabric-api'] };
    const inst = { name: 'NYX COMBAT', mcVersion: '1.21.11' };
    const mods = [{ file: 'nyxcombat-2.3.0.jar', enabled: true }, { file: 'fabric-api-0.141.3+1.21.11.jar', enabled: true }, { file: 'sodium-fabric.jar', enabled: true }];
    assert.deepStrictEqual(compat.check(srv, inst, mods, { online: true, version: 'Paper 1.21.11' }), { ok: true, problems: [] });
    assert.deepStrictEqual(compat.check(srv, inst, mods, null).ok, true, 'no ping yet: only static checks');
    let r = compat.check(srv, { ...inst, mcVersion: '1.20.4' }, mods, null);
    assert.ok(!r.ok && r.problems[0].code === 'version');
    r = compat.check(srv, inst, mods.slice(0, 1), null);
    assert.ok(!r.ok && r.problems[0].code === 'mods' && r.problems[0].missing.join() === 'fabric-api');
    r = compat.check(srv, inst, [{ file: 'nyxcombat.jar', enabled: true }, { file: 'fabric-api.jar', enabled: false }], null);
    assert.deepStrictEqual(r.problems[0].missing, ['fabric-api'], 'a disabled mod does not count');
    r = compat.check(srv, inst, mods, { online: false, error: 'Connection closed' });
    assert.ok(!r.ok && r.problems[0].code === 'offline');
    r = compat.check(srv, inst, mods, { online: true, version: 'Spigot 1.21.10' });
    assert.ok(!r.ok && r.problems[0].code === 'server_version');
    assert.ok(compat.check(srv, inst, mods, { online: true, version: 'Velocity 1.8.x-1.21.x' }).ok, 'a proxy range is not guessed');
    assert.ok(compat.check(srv, inst, mods, { online: true, version: 'BungeeCord 1.8-1.21' }).ok);
    assert.ok(!compat.check({ ...srv, loader: 'forge' }, inst, mods, null).ok);
    assert.ok(compat.check({ ...srv, mods: [], loader: 'vanilla' }, inst, [], null).ok, 'vanilla server with no required mods');
    assert.ok(!compat.check(null, inst, mods).ok);
  });

  await test('the social gateway only forwards known API calls', () => {
    for (const [m, p] of [['GET', '/social'], ['POST', '/party/create'], ['POST', '/friends/request'], ['GET', '/modes'], ['POST', '/voice/poll'], ['GET', '/users/5e99126c-ca12-4dfe-954b-f54219258f67']]) assert.ok(social.allowed(m, p), m + ' ' + p);
    for (const [m, p] of [['POST', '/servers'], ['DELETE', '/servers/x'], ['POST', '/news'], ['POST', '/me'], ['GET', '/social/../me'], ['POST', '/party/create/extra'], ['GET', '/event/claim'], ['PUT', '/social'], ['POST', '/users/search/../../servers']]) assert.ok(!social.allowed(m, p), m + ' ' + p);
  });

  await test('pings: real function is called once per address within the cache window, bad addresses never leave the PC, capped at 12', async () => {
    social._cache.clear();
    const calls = [];
    const fakePing = async (a) => { calls.push(a); return { online: true, latency: 21, players: 3, max: 50, version: '1.21.11' }; };
    const r = await social.pingMany(['a.example.net', 'a.example.net', 'b.example.net:25566', 'bad host!', 'x;rm -rf'], fakePing);
    assert.deepStrictEqual(calls.sort(), ['a.example.net', 'b.example.net:25566']);
    assert.strictEqual(r['a.example.net'].latency, 21);
    assert.strictEqual(r['bad host!'].online, false);
    await social.pingMany(['a.example.net'], fakePing);
    assert.strictEqual(calls.length, 2, 'cached');
    social._cache.clear(); calls.length = 0;
    const many = Array.from({ length: 30 }, (_, i) => `h${i}.example.net`);
    await social.pingMany(many, fakePing);
    assert.strictEqual(calls.length, 12);
    social._cache.clear();
    let live = 0, maxLive = 0;
    await social.pingMany(many.slice(0, 12), async () => { maxLive = Math.max(maxLive, ++live); await new Promise((r2) => setTimeout(r2, 10)); live--; return { online: false }; });
    assert.ok(maxLive <= 4, 'at most 4 at a time');
  });

  await test('skin images are validated: PNG, 64x64 or 64x32, small', () => {
    assert.deepStrictEqual(social.pngInfo(png(64, 64)), { w: 64, h: 64 });
    assert.deepStrictEqual(social.pngInfo(png(64, 32)), { w: 64, h: 32 });
    assert.throws(() => social.pngInfo(png(128, 128)), /64x64/);
    assert.throws(() => social.pngInfo(Buffer.from('<html>not a png</html>'.repeat(5))), /PNG|skin/);
    assert.throws(() => social.pngInfo(Buffer.alloc(70 * 1024)), /Not a skin/);
  });

  await test('Mojang profile parsing: only textures.minecraft.net skins, slim model detected', () => {
    const mk = (tex) => ({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures: tex })).toString('base64') }] });
    assert.deepStrictEqual(social.mojangSkin(mk({ SKIN: { url: 'https://textures.minecraft.net/texture/abc' } })), { url: 'https://textures.minecraft.net/texture/abc', model: 'classic' });
    assert.strictEqual(social.mojangSkin(mk({ SKIN: { url: 'https://textures.minecraft.net/texture/abc', metadata: { model: 'slim' } } })).model, 'slim');
    assert.strictEqual(social.mojangSkin(mk({ SKIN: { url: 'https://evil.example/x.png' } })), null);
    assert.strictEqual(social.mojangSkin(mk({})), null);
    assert.strictEqual(social.mojangSkin({ properties: [] }), null);
  });

  await test('getSkin: NYX skin from its own server, Mojang skin by UUID, cached on disk, never from foreign hosts, null when none', async () => {
    nyxapi._setTestConfig({ url: 'https://proj.supabase.co', key: 'k' });
    const calls = [];
    const skinPng = png(64, 64);
    const fakeFetch = async (url) => {
      calls.push(url);
      if (url.startsWith('https://sessionserver.mojang.com/session/minecraft/profile/aaaaaaaaaaaa4aaa8aaaaaaaaaaaaaaa')) {
        return { status: 200, ok: true, json: async () => ({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures: { SKIN: { url: 'https://textures.minecraft.net/texture/zzz', metadata: { model: 'slim' } } } })).toString('base64') }] }) };
      }
      if (url.startsWith('https://sessionserver.mojang.com/')) return { status: 204, ok: true, json: async () => ({}) };
      return { status: 200, ok: true, arrayBuffer: async () => skinPng.buffer.slice(skinPng.byteOffset, skinPng.byteOffset + skinPng.length) };
    };
    let s = await social.getSkin({ url: 'https://proj.supabase.co/storage/v1/object/public/skins/abc.png', model: 'slim' }, fakeFetch);
    assert.ok(s.dataUrl.startsWith('data:image/png;base64,') && s.model === 'slim' && s.legacy === false);
    await social.getSkin({ url: 'https://proj.supabase.co/storage/v1/object/public/skins/abc.png' }, fakeFetch);
    assert.strictEqual(calls.length, 1, 'second call comes from the disk cache');
    s = await social.getSkin({ uuid: 'aaaaaaaaaaaa4aaa8aaaaaaaaaaaaaaa' }, fakeFetch);
    assert.strictEqual(s.model, 'slim');
    assert.ok(calls.some((c) => c.includes('textures.minecraft.net/texture/zzz')));
    await assert.rejects(social.getSkin({ url: 'https://evil.example/skin.png' }, fakeFetch), /not allowed/);
    await assert.rejects(social.getSkin({ url: 'http://proj.supabase.co/x.png' }, fakeFetch), /not allowed/);
    assert.strictEqual(await social.getSkin({ uuid: 'bbbbbbbbbbbb4bbb8bbbbbbbbbbbbbbb' }, fakeFetch), null, 'no skin -> null, never a placeholder texture');
    assert.strictEqual(await social.getSkin({}, fakeFetch), null);
    await assert.rejects(social.getSkin({ uuid: '../../etc/passwd' }, fakeFetch).then((v) => { if (v === null) throw new Error('rejected'); }), /rejected/);
    nyxapi._setTestConfig(null);
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
