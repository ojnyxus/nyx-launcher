'use strict';
// "Sign in with browser" loopback server: real HTTP against the real module (no Electron needed).
const assert = require('assert');
const http = require('http');
const { begin } = require('../src/main/core/browserlogin');

const TOKEN = 'a'.repeat(30) + '.' + 'b'.repeat(30);
const REFRESH = 'r'.repeat(12);

function req({ port, method = 'GET', path = '/', headers = {}, body, host }) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: host || `127.0.0.1:${port}`, ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}
const post = (f, payload, extra = {}) => req({ port: f.port, method: 'POST', path: '/token', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${f.port}`, ...extra.headers }, body: JSON.stringify(payload), host: extra.host });
const good = (f) => ({ state: f.state, access_token: TOKEN, refresh_token: REFRESH, expires_at: 1900000000 });

(async () => {
  // url carries the port and a 128-bit state
  let f = await begin({ siteUrl: 'https://example.test' });
  assert.match(f.url, /^https:\/\/example\.test\/launcher-login\.html\?port=\d+&state=[a-f0-9]{32}$/);
  console.log('  ok  url has port and random state');

  // callback page: strict CSP, nonce script, no external resources
  let r = await req({ port: f.port, path: '/callback' });
  assert.strictEqual(r.status, 200);
  assert.match(r.headers['content-security-policy'], /script-src 'nonce-/);
  assert.ok(!/https?:\/\/[^"' ]*\.(js|css)/.test(r.body));
  console.log('  ok  callback page is served with a nonce CSP');

  // attacks are refused and do NOT end the login
  assert.strictEqual((await post(f, { ...good(f), state: 'x'.repeat(32) })).status, 403);              // wrong state
  assert.strictEqual((await post(f, good(f), { host: 'evil.example:80' })).status, 403);                // DNS rebinding (Host)
  assert.strictEqual((await post(f, good(f), { headers: { Origin: 'https://evil.example' } })).status, 403); // other site (Origin)
  assert.strictEqual((await req({ port: f.port, method: 'POST', path: '/token', headers: { 'Content-Type': 'text/plain', Origin: `http://127.0.0.1:${f.port}` }, body: 'x' })).status, 415);
  assert.strictEqual((await post(f, { state: f.state, access_token: 'short' })).status, 422);           // junk token
  assert.strictEqual((await req({ port: f.port, path: '/other' })).status, 404);
  console.log('  ok  wrong state / Host / Origin / content-type / junk token are refused');

  // the right call completes it, once
  const waiting = f.wait;
  assert.strictEqual((await post(f, good(f))).status, 204);
  const s = await waiting;
  assert.strictEqual(s.access_token, TOKEN);
  assert.strictEqual(s.refresh_token, REFRESH);
  assert.strictEqual(s.expires_at, 1900000000);
  await assert.rejects(post(f, good(f)));                                                               // server is closed: replay impossible
  console.log('  ok  valid callback returns the session and closes the server');

  // cancel and timeout reject with a clear code
  f = await begin({ siteUrl: 'https://example.test' });
  const p1 = f.wait; f.cancel();
  await assert.rejects(p1, (e) => e.code === 'cancelled');
  f = await begin({ siteUrl: 'https://example.test', timeoutMs: 80 });
  await assert.rejects(f.wait, (e) => e.code === 'timeout');
  console.log('  ok  cancel and timeout reject');

  // a new login replaces a running one
  const a = await begin({ siteUrl: 'https://example.test' });
  const b = await begin({ siteUrl: 'https://example.test' });
  await assert.rejects(a.wait, (e) => e.code === 'cancelled');
  b.cancel();
  console.log('  ok  a second login cancels the first');
  console.log('\n6 tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
