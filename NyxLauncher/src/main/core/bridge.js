'use strict';
// The link between NYX Launcher and the game it started. A tiny HTTP server on 127.0.0.1 (this PC only) with a random
// secret that is passed to the game as -Dnyx.bridgeSecret. The game uses it to
//   - get a fresh, short-lived NYX access token (the NYX login stays here; Minecraft/Microsoft tokens are never exposed),
//   - read and control the party voice chat, which runs in the launcher (WebRTC) while the game is in the lobby.
// Hardening: loopback bind, secret in a header (timing-safe compare), Host header must be our own address (no DNS
// rebinding), no CORS headers at all (a web page cannot call it), GET/POST only, tiny bodies.
const crypto = require('crypto');
const http = require('http');

const VOICE_ACTIONS = ['join', 'leave', 'mute', 'unmute', 'deafen', 'undeafen'];

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * deps.getToken() -> Promise<{ accessToken, expiresAt(ms), username } | null>
 * deps.voice.state() -> object,  deps.voice.command(action) -> Promise<object>
 * deps.onActivity({ status, activity }) (optional) - what the game says the player is doing
 */
function start(deps) {
  const secret = crypto.randomBytes(24).toString('hex');
  let port = 0;
  const send = (res, status, obj) => { const b = JSON.stringify(obj); res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(b) }); res.end(b); };

  const server = http.createServer((req, res) => {
    (async () => {
      if (req.headers.host !== `127.0.0.1:${port}`) return send(res, 403, { error: 'Bad host.' });
      if (!safeEqual(req.headers['x-nyx-secret'] || '', secret)) return send(res, 401, { error: 'Unauthorized.' });
      if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
      const url = req.url.split('?')[0];
      let body = {};
      if (req.method === 'POST') {
        const chunks = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 2048) return send(res, 413, { error: 'Too large.' }); chunks.push(c); }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'Bad JSON.' }); }
      }
      if (req.method === 'GET' && url === '/v1/token') {
        const t = await deps.getToken();
        if (!t) return send(res, 401, { error: 'Not signed in to NYX in the launcher.' });
        return send(res, 200, { accessToken: t.accessToken, expiresAt: t.expiresAt, username: t.username || null });
      }
      if (req.method === 'GET' && url === '/v1/voice') return send(res, 200, deps.voice.state());
      if (req.method === 'POST' && url === '/v1/voice') {
        if (!VOICE_ACTIONS.includes(body.action)) return send(res, 400, { error: 'Unknown voice action.' });
        return send(res, 200, await deps.voice.command(body.action));
      }
      if (req.method === 'POST' && url === '/v1/activity') {
        // the game reports where the player is (e.g. a server name) so the launcher can show it on Discord
        const status = String(body.status || '').slice(0, 16), activity = String(body.activity || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 60);
        if (deps.onActivity) deps.onActivity({ status, activity });
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found.' });
    })().catch((e) => send(res, 500, { error: String((e && e.message) || e).slice(0, 200) }));
  });
  server.requestTimeout = 5000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      resolve({ port, secret, url: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => server.close(r)) });
    });
  });
}

/** The JVM arguments that connect a game to this bridge (empty when the bridge is not running). */
const jvmArgs = (b) => (b ? [`-Dnyx.bridge=${b.url}`, `-Dnyx.bridgeSecret=${b.secret}`] : []);

module.exports = { start, jvmArgs, VOICE_ACTIONS };
