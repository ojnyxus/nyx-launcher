'use strict';
const assert = require('assert');
const { EventEmitter } = require('events');
const { create, friendly } = require('../src/main/core/updater');

let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } };

function fake() {
  const au = new EventEmitter();
  au.calls = [];
  au.checkForUpdates = async () => { au.calls.push('check'); au.emit('checking-for-update'); if (au.next) au.next(); };
  au.quitAndInstall = (...a) => au.calls.push(['install', ...a]);
  return au;
}

(async () => {
  await test('walks through checking -> available -> downloading -> ready and tells the UI each step', async () => {
    const au = fake(); const seen = [];
    const up = create({ autoUpdater: au, currentVersion: '2.4.0', isPackaged: true, send: (s) => seen.push(s.state + ':' + s.percent) });
    au.next = () => au.emit('update-available', { version: '2.5.0', releaseNotes: '<p>New <b>winter</b> theme</p>' });
    await up.check({ manual: true });
    assert.strictEqual(up.state.version, '2.5.0');
    assert.strictEqual(up.state.notes, 'New winter theme', 'HTML is stripped from release notes');
    au.emit('download-progress', { percent: 41.6 }); au.emit('download-progress', { percent: 250 });
    assert.strictEqual(up.state.percent, 100, 'percent is clamped');
    au.emit('update-downloaded', { version: '2.5.0' });
    assert.strictEqual(up.state.state, 'ready');
    const order = seen.map((x) => x.split(':')[0]).filter((x, i, arr) => x !== arr[i - 1]);
    assert.deepStrictEqual(order.filter((x) => x !== 'idle'), ['checking', 'available', 'downloading', 'ready']);
    assert.ok(seen.includes('downloading:42') && seen.includes('ready:100'));
  });

  await test('up to date, errors are friendly, and a failed check can be repeated', async () => {
    const au = fake(); const up = create({ autoUpdater: au, currentVersion: '2.4.0', isPackaged: true });
    au.next = () => au.emit('update-not-available', {});
    await up.check();
    assert.strictEqual(up.state.state, 'none');
    au.checkForUpdates = async () => { throw new Error('getaddrinfo ENOTFOUND nyxlauncher.gt.tc'); };
    await up.check();
    assert.strictEqual(up.state.state, 'error');
    assert.match(up.state.error, /Cannot reach the update server/);
    au.checkForUpdates = async () => { au.calls.push('check'); au.emit('update-not-available', {}); };
    await up.check();
    assert.strictEqual(up.state.state, 'none', 'recovered after the network came back');
    assert.match(friendly(new Error('sha512 checksum mismatch')), /safety check/);
    assert.match(friendly(new Error('HTTP 404')), /No update information/);
  });

  await test('install only when an update is ready and no game is running; never in a source checkout', async () => {
    const au = fake(); let running = true;
    const up = create({ autoUpdater: au, currentVersion: '2.4.0', isPackaged: true, canInstall: () => !running });
    assert.throws(() => up.install(), /No update is ready/);
    au.emit('update-downloaded', { version: '2.5.0' });
    assert.throws(() => up.install(), /Close Minecraft/);
    running = false; up.install();
    assert.deepStrictEqual(au.calls.pop(), ['install', true, true]);

    const dev = create({ autoUpdater: fake(), currentVersion: '2.4.0', isPackaged: false });
    await dev.check();
    assert.match(dev.state.error, /installed launcher/);
  });

  await test('does not start a second check while one runs or while downloading; schedule respects the on/off switch', async () => {
    const au = fake(); au.checkForUpdates = async () => { au.calls.push('check'); au.emit('checking-for-update'); };
    const timers = { st: [], si: [], setTimeout: (f, ms) => timers.st.push([f, ms]), setInterval: (f, ms) => { timers.si.push([f, ms]); return 1; }, clearInterval() {} };
    let on = false;
    const up = create({ autoUpdater: au, currentVersion: '2.4.0', isPackaged: true, enabled: () => on, timers });
    await up.check(); await up.check();
    assert.strictEqual(au.calls.length, 1, 'second call ignored while the first is in flight');
    au.emit('download-progress', { percent: 10 }); await up.check();
    assert.strictEqual(au.calls.length, 1);
    au.emit('update-not-available', {}); // finished
    up.start();
    assert.strictEqual(timers.st[0][1], 8000); assert.strictEqual(timers.si[0][1], 4 * 3600 * 1000);
    timers.st[0][0](); await new Promise((r) => setImmediate(r));
    assert.strictEqual(au.calls.length, 1, 'automatic checks are off');
    on = true; timers.si[0][0](); await new Promise((r) => setImmediate(r));
    assert.strictEqual(au.calls.length, 2, 'and on again');
  });

  console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
