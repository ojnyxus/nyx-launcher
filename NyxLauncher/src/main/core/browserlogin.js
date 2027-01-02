'use strict';
// "Sign in with browser": the launcher opens the NYX website, the user signs in THERE (password, Discord, Google, GitHub -
// whatever the site offers) and the site hands the session back to the launcher through a one-shot loopback server on
// 127.0.0.1 (the same idea as the Claude / VS Code / GitHub CLI logins). The launcher never sees the password.
//
// Safety:
//  * the server listens on 127.0.0.1 only, on a random port, and lives for one login (max 5 minutes);
//  * `state` is a random 128-bit value made by the launcher; a callback with another state is refused (CSRF);
//  * Host and Origin must be exactly this loopback address (DNS rebinding / other web pages cannot post here);
//  * the tokens travel in the URL #fragment (never sent to a server, not in logs) and the callback page moves them
//    into a POST body and wipes the address bar;
//  * the first valid token wins, the server closes at once, a replay gets nothing.
const http = require('http');
const crypto = require('crypto');

const SITE_URL = (process.env.NYX_SITE_URL || 'https://nyxlauncher.gt.tc').replace(/\/+$/, '');
const TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BODY = 16 * 1024;

let active = null;

class LoginError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function page(nonce) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NYX Launcher</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f0f0f4;font:16px system-ui,Segoe UI,sans-serif}
main{max-width:420px;padding:32px;text-align:center}h1{font-size:22px;margin:0 0 10px}p{color:#9a9aa6;line-height:1.5;margin:0}b{color:#3d94ff;letter-spacing:3px}</style></head>
<body><main><h1><b>NYX</b> Launcher</h1><p id="m">Finishing sign-in...</p></main>
<script nonce="${nonce}">
(async () => {
  const m = document.getElementById('m');
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  if (!p.get('access_token')) { m.textContent = 'Sign-in did not finish. Go back to NYX Launcher and try again.'; return; }
  try {
    const r = await fetch('/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      state: p.get('state'), access_token: p.get('access_token'), refresh_token: p.get('refresh_token'),
      expires_at: Number(p.get('expires_at')) || 0, expires_in: Number(p.get('expires_in')) || 0 }) });
    m.textContent = r.ok ? 'You are signed in. You can close this tab and return to NYX Launcher.' : 'The launcher refused this sign-in. Start it again from NYX Launcher.';
  } catch (e) { m.textContent = 'Could not reach NYX Launcher. Is it still open?'; }
})();
</script></body></html>`;
}

function validSession(s) {
  const ok = (v) => typeof v === 'string' && v.length >= 20 && v.length <= 4096 && /^[A-Za-z0-9._~+/=-]+$/.test(v);
  return s && ok(s.access_token) && (s.refresh_token === undefined || (typeof s.refresh_token === 'string' && s.refresh_token.length > 0 && s.refresh_token.length <= 4096));
}

/**
 * Starts one login. Returns { url, wait, cancel } - open `url` in the user's browser, await `wait` for the session
 * ({ access_token, refresh_token, expires_at, expires_in }). `wait` rejects with code "cancelled" or "timeout".
 */
function begin({ siteUrl = SITE_URL, timeoutMs = TIMEOUT_MS } = {}) {
  if (active) active.cancel();
  return new Promise((resolveBegin, rejectBegin) => {
    const state = crypto.randomBytes(16).toString('hex');
    let finish, fail;
    const wait = new Promise((res, rej) => { finish = res; fail = rej; });
    wait.catch(() => {}); // never an unhandled rejection when nobody awaits it any more
    let done = false;
    let timer = null;
    const server = http.createServer((req, res) => {
      const port = server.address().port;
      const origin = `http://127.0.0.1:${port}`;
      const deny = (code) => { res.writeHead(code, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end(); };
      if (req.headers.host !== `127.0.0.1:${port}`) return deny(403);
      const path = (req.url || '').split('?')[0];
      if (req.method === 'GET' && path === '/callback') {
        const nonce = crypto.randomBytes(16).toString('base64');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'`,
        });
        return res.end(page(nonce));
      }
      if (req.method === 'POST' && path === '/token') {
        if (req.headers.origin !== origin) return deny(403);
        if (!/^application\/json/i.test(req.headers['content-type'] || '')) return deny(415);
        let size = 0;
        const chunks = [];
        req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { deny(413); req.destroy(); } else chunks.push(c); });
        req.on('end', () => {
          if (res.writableEnded) return;
          if (done) return deny(409);
          let body;
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return deny(400); }
          if (!body || !safeEqual(body.state || '', state)) return deny(403);
          if (!validSession(body)) return deny(422);
          done = true;
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          res.end();
          finish({ access_token: body.access_token, refresh_token: body.refresh_token, expires_at: Number(body.expires_at) || undefined, expires_in: Number(body.expires_in) || undefined });
          stop();
        });
        return undefined;
      }
      return deny(404);
    });

    function stop() {
      clearTimeout(timer);
      if (active === flow) active = null;
      try { server.close(); if (server.closeAllConnections) server.closeAllConnections(); } catch { /* already closed */ }
    }
    const flow = {
      cancel() { if (!done) { done = true; fail(new LoginError('Sign-in cancelled.', 'cancelled')); } stop(); },
    };

    server.on('error', (e) => rejectBegin(new LoginError('Could not start the sign-in helper: ' + e.message, 'listen')));
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      active = flow;
      timer = setTimeout(() => { if (!done) { done = true; fail(new LoginError('Sign-in timed out. Try again.', 'timeout')); } stop(); }, timeoutMs);
      if (timer.unref) timer.unref();
      resolveBegin({ url: `${siteUrl}/launcher-login.html?port=${port}&state=${state}`, port, state, wait, cancel: flow.cancel });
    });
  });
}

function cancel() { if (active) active.cancel(); }

module.exports = { begin, cancel, LoginError, SITE_URL };
