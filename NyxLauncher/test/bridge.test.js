'use strict';
const assert = require('assert');
const http = require('http');
const bridge = require('../src/main/core/bridge');
let passed = 0;
const test = async (n, f) => { try { await f(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };

function req(b, { method = 'GET', path = '/v1/token', headers = {}, body, host } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: b.port, method, path, headers: { ...(host ? { Host: host } : {}), ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch { /* none */ } resolve({ status: res.statusCode, json: j, headers: res.headers }); });
    });
    r.on('error', reject); if (body !== undefined) r.write(typeof body === 'string' ? body : JSON.stringify(body)); r.end();
  });
}

(async () => {
  let signedIn = true; const cmds = []; const acts = [];
  const b = await bridge.start({
    getToken: async () => (signedIn ? { accessToken: 'jwt.fresh.token', expiresAt: 1900000000000, username: 'Notch_1' } : null),
    onActivity: (a) => acts.push(a),
    voice: { state: () => ({ joined: true, muted: false }), command: async (a) => { cmds.push(a); return { joined: true, muted: a === 'mute' }; } },
  });
  const H = { 'X-Nyx-Secret': b.secret };

  await test('the game can report what the player is doing (for Discord); needs the secret, is cleaned and clipped', async () => {
    const r = await req(b, { method: 'POST', path: '/v1/activity', headers: { 'X-Nyx-Secret': b.secret }, body: { status: 'game', activity: 'play.example.net\u0000' + 'x'.repeat(200) } });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(acts[0].status, 'game'); assert.ok(acts[0].activity.length <= 60 && !/\u0000/.test(acts[0].activity));
    assert.strictEqual((await req(b, { method: 'POST', path: '/v1/activity', body: { activity: 'x' } })).status, 401);
  });

  await test('only the loopback address, with a random secret that goes to the game as JVM arguments', () => {
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(b.url) && b.secret.length >= 48);
    assert.deepStrictEqual(bridge.jvmArgs(b), [`-Dnyx.bridge=${b.url}`, `-Dnyx.bridgeSecret=${b.secret}`]);
    assert.deepStrictEqual(bridge.jvmArgs(null), []);
  });
  await test('token: needs the secret, answers with the NYX token only, 401 when signed out', async () => {
    assert.strictEqual((await req(b)).status, 401);
    assert.strictEqual((await req(b, { headers: { 'X-Nyx-Secret': 'wrong' } })).status, 401);
    const ok = await req(b, { headers: H });
    assert.strictEqual(ok.status, 200); assert.deepStrictEqual(Object.keys(ok.json).sort(), ['accessToken', 'expiresAt', 'username']);
    assert.ok(!('access_token' in ok.json) && !JSON.stringify(ok.json).includes('refresh'), 'never the refresh token');
    assert.ok(!ok.headers['access-control-allow-origin'], 'no CORS: web pages cannot read it');
    signedIn = false; assert.strictEqual((await req(b, { headers: H })).status, 401); signedIn = true;
  });
  await test('DNS-rebinding style requests (foreign Host header) are refused even with the secret', async () => {
    assert.strictEqual((await req(b, { headers: H, host: 'evil.example.com' })).status, 403);
    assert.strictEqual((await req(b, { headers: H, host: `localhost:${b.port}` })).status, 403);
  });
  await test('voice: state, whitelisted commands only, size limit, methods and paths', async () => {
    assert.strictEqual((await req(b, { path: '/v1/voice', headers: H })).json.joined, true);
    for (const a of bridge.VOICE_ACTIONS) assert.strictEqual((await req(b, { method: 'POST', path: '/v1/voice', headers: H, body: { action: a } })).status, 200);
    assert.deepStrictEqual(cmds, bridge.VOICE_ACTIONS);
    assert.strictEqual((await req(b, { method: 'POST', path: '/v1/voice', headers: H, body: { action: 'format-c' } })).status, 400);
    assert.strictEqual((await req(b, { method: 'POST', path: '/v1/voice', headers: H, body: 'not json' })).status, 400);
    assert.strictEqual((await req(b, { method: 'POST', path: '/v1/voice', headers: H, body: { action: 'join', pad: 'x'.repeat(4000) } })).status, 413);
    assert.strictEqual((await req(b, { method: 'DELETE', path: '/v1/voice', headers: H })).status, 405);
    assert.strictEqual((await req(b, { path: '/v1/anything', headers: H })).status, 404);
    assert.strictEqual((await req(b, { method: 'POST', path: '/v1/token', headers: H, body: {} })).status, 404);
  });
  await b.stop();
  console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
