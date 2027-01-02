'use strict';
// Discord Rich Presence without any dependency: Discord (the desktop app) listens on a local IPC pipe/socket and speaks a tiny
// framed JSON protocol (4-byte opcode + 4-byte length + JSON). This module connects, does the handshake, sends SET_ACTIVITY (at most
// once per 15 s, as Discord allows) and reconnects by itself when Discord is started later or restarted. Nothing leaves this PC
// except through the Discord client the user already runs.
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const MIN_GAP_MS = 15 * 1000;
const RETRY_MS = 20 * 1000;

function frame(op, data) {
  const json = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

/** Where Discord's IPC endpoint can live (slots 0-9). Windows: named pipe; Linux/macOS: a socket in a runtime/temp dir. */
function endpoints(env = process.env, platform = process.platform) {
  const out = [];
  for (let i = 0; i < 10; i++) {
    if (platform === 'win32') out.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    else {
      const bases = [env.XDG_RUNTIME_DIR, env.TMPDIR, env.TMP, env.TEMP, '/tmp'].filter(Boolean);
      for (const b of [...new Set(bases)]) {
        out.push(path.join(b, `discord-ipc-${i}`));
        out.push(path.join(b, 'snap.discord', `discord-ipc-${i}`), path.join(b, 'app', 'com.discordapp.Discord', `discord-ipc-${i}`));
      }
    }
  }
  return out;
}

function create({ clientId, endpointList = endpoints(), pid = process.pid, now = Date.now, log = () => {}, minGapMs = MIN_GAP_MS, retryMs = RETRY_MS } = {}) {
  let sock = null, ready = false, buf = Buffer.alloc(0), stopped = false;
  let wanted = null;            // the activity we want shown (null = clear)
  let lastSent = 0, lastKey = '__none__', timer = null, retryTimer = null, connecting = false;

  const key = (a) => JSON.stringify(a || null);

  function schedule() {
    if (timer || !ready) return;
    const wait = Math.max(0, lastSent + minGapMs - now());
    timer = setTimeout(() => { timer = null; flush(); }, wait);
    if (timer.unref) timer.unref();
  }

  function flush() {
    if (!ready || stopped) return;
    if (key(wanted) === lastKey) return;
    if (now() - lastSent < minGapMs) return schedule();
    lastSent = now();
    lastKey = key(wanted);
    sock.write(frame(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid, activity: wanted || undefined }, nonce: crypto.randomUUID() }));
  }

  function dropped() {
    ready = false; sock = null; buf = Buffer.alloc(0); connecting = false; lastKey = '__none__';
    if (stopped) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, retryMs);
    if (retryTimer.unref) retryTimer.unref();
  }

  function onData(chunk) {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (len < 0 || len > 64 * 1024) { try { sock.destroy(); } catch { /* closing */ } return; }
      if (buf.length < 8 + len) return;
      let msg = null;
      try { msg = JSON.parse(buf.subarray(8, 8 + len).toString('utf8')); } catch { /* ignore garbage */ }
      buf = buf.subarray(8 + len);
      if (op === OP.PING) sock.write(frame(OP.PONG, msg || {}));
      else if (op === OP.CLOSE) { try { sock.destroy(); } catch { /* closing */ } return; }
      else if (op === OP.FRAME && msg && msg.evt === 'READY') { ready = true; log('discord ready'); flush(); }
      else if (op === OP.FRAME && msg && msg.evt === 'ERROR') log('discord error: ' + (msg.data && msg.data.message));
    }
  }

  function tryEndpoint(i) {
    if (stopped) return;
    if (i >= endpointList.length) { connecting = false; return dropped(); }
    const s = net.createConnection(endpointList[i]);
    let opened = false;
    s.once('connect', () => {
      opened = true; sock = s;
      s.on('data', onData);
      s.write(frame(OP.HANDSHAKE, { v: 1, client_id: String(clientId) }));
    });
    s.on('error', () => { if (!opened) { s.destroy(); tryEndpoint(i + 1); } });
    s.on('close', () => { if (opened && sock === s) dropped(); });
  }

  function connect() {
    if (stopped || connecting || sock) return;
    connecting = true;
    tryEndpoint(0);
  }

  return {
    /** Show this activity (or clear it with null). Safe to call as often as you like. */
    set(activity) { wanted = activity || null; if (ready) flush(); else connect(); },
    stop() {
      stopped = true; clearTimeout(timer); clearTimeout(retryTimer);
      try { if (ready) sock.write(frame(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid }, nonce: crypto.randomUUID() })); } catch { /* gone */ }
      try { if (sock) sock.end(); } catch { /* gone */ }
    },
    get ready() { return ready; },
  };
}

module.exports = { create, endpoints, frame, OP };
