// Two browser pages with a fake microphone connect through the REAL signalling of the NYX backend and must hear each other.
// Usage: node test/voice-webrtc.mjs   (starts nothing itself: needs NYX_STACK=http://localhost:8787 from tools/dev-stack.mjs)
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const STACK = process.env.NYX_STACK || 'http://localhost:8787';
const API = STACK + '/functions/v1/api';
async function post(path, body, token) { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'anon-key', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, json: await r.json().catch(() => null) }; }
async function get(path, token) { const r = await fetch(API + path, { headers: { apikey: 'anon-key', Authorization: 'Bearer ' + token } }); return r.json(); }
async function signUp(email, name) { const r = await fetch(STACK + '/auth/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'anon-key' }, body: JSON.stringify({ email, password: 'password123' }) }); const t = (await r.json()).access_token; await post('/profile/init', { username: name }, t); return t; }
const tag = Date.now().toString(36).slice(-4);
const ta = await signUp(`va${tag}@x.test`, `Vo_A${tag}`), tb = await signUp(`vb${tag}@x.test`, `Vo_B${tag}`);
await post('/friends/request', { to: `Vo_B${tag}` }, ta);
await post('/friends/respond', { id: (await get('/social', tb)).requests.incoming[0].id, action: 'accept' }, tb);
await post('/party/create', {}, ta);
await post('/party/join', { friendId: (await get('/social', ta)).me.id }, tb);
const sa = await get('/social', ta), sb = await get('/social', tb);
const ids = sa.party.members.map((m) => m.id);

const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--allow-file-access-from-files'] });
const errors = [];
async function page(token, myId) {
  const ctx = await b.newContext({ permissions: ['microphone'] });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errors.push(String(e)));
  await pg.exposeFunction('nyxCall', async (method, path, body) => { // plays the role of the launcher's main process: token stays outside the page
    const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', apikey: 'anon-key', Authorization: 'Bearer ' + token }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
  });
  await pg.goto('file://' + process.cwd() + '/test/voice-harness.html');
  await pg.evaluate((myId) => { window.events = []; window.v = new Voice({ call: (m, p, b) => nyxCall(m, p, b), myId, onSpeaking: (id, on) => events.push([id, on]), onState: () => {} }); }, myId);
  return pg;
}
const pa = await page(ta, sa.me.id), pb = await page(tb, sb.me.id);
await Promise.all([pa.evaluate((ids) => v.join(ids), ids), pb.evaluate((ids) => v.join(ids), ids)]);
let connected = false;
for (let i = 0; i < 60 && !connected; i++) {
  await pa.waitForTimeout(250);
  const [x, y] = await Promise.all([pa.evaluate(() => v.state().peers.map((p) => p.state)), pb.evaluate(() => v.state().peers.map((p) => p.state))]);
  connected = x[0] === 'connected' && y[0] === 'connected';
}
console.log('both peer connections connected:', connected);
// the fake microphone plays a beep: the REMOTE side must measure audio level > 0 and report the other player as speaking
let heard = false;
for (let i = 0; i < 40 && !heard; i++) { await pa.waitForTimeout(250); heard = await pb.evaluate((id) => (v.level.get(id) || 0) > 0.02, sa.me.id) && await pa.evaluate((id) => (v.level.get(id) || 0) > 0.02, sb.me.id); }
console.log('each side hears audio from the other (level > 0.02):', heard);
console.log('speaking events A:', JSON.stringify(await pa.evaluate(() => events.slice(0, 4))));
// mute: the remote level must fall to silence
await pa.evaluate(() => v.setMuted(true)); await pa.waitForTimeout(2500);
const mutedLevel = await pb.evaluate((id) => v.level.get(id) || 0, sa.me.id);
console.log('after A muted, B hears level:', mutedLevel.toFixed(4), mutedLevel < 0.005 ? '(silent)' : '(STILL AUDIBLE)');
await pa.evaluate(() => v.setMuted(false));
// a stranger who is not in the party cannot inject signals
const tc = await signUp(`vc${tag}@x.test`, `Vo_C${tag}`);
const hack = await post('/voice/signal', { to: sa.me.id, kind: 'offer', payload: {} }, tc);
console.log('outsider signalling refused:', hack.status === 404 || hack.status === 403, '(HTTP ' + hack.status + ')');
// leaving cleans up
await pb.evaluate(() => v.leave()); await pa.waitForTimeout(1500);
console.log('after B left, A peers:', JSON.stringify(await pa.evaluate(() => v.state().peers)));
await pa.evaluate(() => v.leave());
console.log('errors', JSON.stringify(errors));
await b.close();
process.exit(connected && heard && mutedLevel < 0.005 && !errors.length ? 0 : 1);
