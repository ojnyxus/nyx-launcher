'use strict';
// Discord Rich Presence: a fake Discord (real unix socket, same framing as the real IPC) + the real client and status builder.
const assert = require('assert');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const discord = require('../src/main/core/discord');
const presence = require('../src/main/core/presence');
let passed = 0;
const test = async (n, f) => { try { await f(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return; await wait(15); } throw new Error('timeout waiting for condition'); }

function fakeDiscord(sockPath) {
  const got = []; let client = null; const sockets = [];
  const server = net.createServer((s) => {
    client = s; sockets.push(s); let buf = Buffer.alloc(0);
    s.on('data', (c) => {
      buf = Buffer.concat([buf, c]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
        if (buf.length < 8 + len) return;
        const msg = JSON.parse(buf.subarray(8, 8 + len).toString()); buf = buf.subarray(8 + len);
        got.push({ op, msg });
        if (op === discord.OP.HANDSHAKE) s.write(discord.frame(discord.OP.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } }));
      }
    });
    s.on('error', () => {});
  });
  return new Promise((r) => { try { fs.unlinkSync(sockPath); } catch { /* new */ } server.listen(sockPath, () => r({ got, server, ping: () => client.write(discord.frame(discord.OP.PING, { n: 1 })), kill: () => sockets.forEach((s) => s.destroy()), close: () => { sockets.forEach((s) => s.destroy()); server.close(); } })); });
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxrpc-'));
  const sock = path.join(dir, 'discord-ipc-0');
  const fd = await fakeDiscord(sock);

  await test('endpoint list: Windows named pipes, Unix sockets in the runtime dir', () => {
    assert.strictEqual(discord.endpoints({}, 'win32')[0], '\\\\?\\pipe\\discord-ipc-0');
    assert.ok(discord.endpoints({ XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux').includes('/run/user/1000/discord-ipc-0'));
  });

  const rpc = discord.create({ clientId: '1580929161835585560', endpointList: [path.join(dir, 'nothing-here'), sock], minGapMs: 120, retryMs: 150, pid: 4242 });

  await test('connects (skipping a dead endpoint), handshakes with the application id, then sends the activity', async () => {
    rpc.set({ details: 'In NYX Launcher', state: 'Browsing mods' });
    await until(() => fd.got.some((g) => g.msg.cmd === 'SET_ACTIVITY'));
    assert.deepStrictEqual(fd.got[0].msg, { v: 1, client_id: '1580929161835585560' });
    const set = fd.got.find((g) => g.msg.cmd === 'SET_ACTIVITY').msg;
    assert.strictEqual(set.args.pid, 4242);
    assert.strictEqual(set.args.activity.details, 'In NYX Launcher');
    assert.ok(set.nonce);
  });

  await test('updates are throttled and coalesced: only the LAST of a burst is sent, after the minimum gap', async () => {
    const before = fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').length;
    rpc.set({ details: 'a' }); rpc.set({ details: 'b' }); rpc.set({ details: 'c' });
    await until(() => fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').length > before);
    await wait(250);
    const sent = fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').slice(before).map((g) => g.msg.args.activity.details);
    assert.deepStrictEqual(sent, ['c']);
  });

  await test('an identical activity is not sent twice', async () => {
    const n = fd.got.length; rpc.set({ details: 'c' }); await wait(300);
    assert.strictEqual(fd.got.length, n);
  });

  await test('answers Discord PING with PONG', async () => {
    fd.ping(); await until(() => fd.got.some((g) => g.op === discord.OP.PONG));
  });

  await test('reconnects after Discord restarts and shows the current activity again', async () => {
    rpc.set({ details: 'after restart' });
    await wait(150);
    const n = fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').length;
    fd.kill();
    await until(() => fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').length > n && fd.got.filter((g) => g.op === 0).length >= 2, 5000);
    const last = fd.got.filter((g) => g.msg.cmd === 'SET_ACTIVITY').pop().msg.args.activity.details;
    assert.strictEqual(last, 'after restart');
  });

  await test('stop() clears the activity', async () => {
    await wait(200); rpc.stop();
    await until(() => fd.got.some((g) => g.msg.cmd === 'SET_ACTIVITY' && g.msg.args.activity === undefined));
  });
  fd.close(); fs.rmSync(dir, { recursive: true, force: true });

  // ---- what is shown ----
  const game = { phase: 'running', since: 1700000000000, instanceName: 'NYX COMBAT', mcVersion: '1.21.11' };
  await test('status: launcher pages, launching, playing (server / singleplayer / party), disabled', () => {
    assert.strictEqual(presence.build({ enabled: false }), null);
    assert.strictEqual(presence.build({ enabled: true, view: 'mods' }).state, 'Browsing mods');
    assert.strictEqual(presence.build({ enabled: true, view: 'whatever' }).state, 'Getting ready to play');
    const l = presence.build({ enabled: true, game: { ...game, phase: 'preparing' } });
    assert.strictEqual(l.details, 'Launching Minecraft 1.21.11'); assert.strictEqual(l.timestamps.start, game.since);
    assert.strictEqual(presence.build({ enabled: true, game, activity: 'Hypixel' }).details, 'Playing on Hypixel');
    assert.strictEqual(presence.build({ enabled: true, game, activity: 'Singleplayer' }).details, 'Singleplayer');
    assert.strictEqual(presence.build({ enabled: true, game }).details, 'In game');
    const p = presence.build({ enabled: true, game, party: { size: 3, max: 4 } });
    assert.deepStrictEqual(p.party, { size: [3, 4] }); assert.strictEqual(p.state, 'In a party');
  });
  await test('status: image key, one safe button, text is cleaned and clipped', () => {
    const a = presence.build({ enabled: true, game, activity: 'x\u0000y'.repeat(50) });
    assert.strictEqual(a.assets.large_image, 'nyx_logo');
    assert.deepStrictEqual(a.buttons, [{ label: 'Get NYX Launcher', url: presence.DOWNLOAD_URL }]);
    assert.ok(a.details.length <= 60 && !/\u0000/.test(a.details));
  });
  console.log(`\n${passed} tests passed`);
})();
