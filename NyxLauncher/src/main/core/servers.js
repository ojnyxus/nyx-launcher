'use strict';
// Minecraft Server List Ping (status protocol) + SRV lookup. Used for the server list.
const net = require('net');
const dns = require('dns').promises;

function varint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}

function readVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  for (;;) {
    if (pos >= buf.length) return null; // need more data
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if (!(b & 0x80)) break;
    shift += 7;
    if (shift > 35) throw new Error('VarInt too long');
  }
  return { value: result, next: pos };
}

function packet(id, payload) {
  const body = Buffer.concat([varint(id), payload]);
  return Buffer.concat([varint(body.length), body]);
}

function str(s) {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([varint(b.length), b]);
}

function splitAddress(address) {
  const m = String(address).trim().match(/^(\[[^\]]+\]|[^:]+)(?::(\d{1,5}))?$/);
  if (!m) throw new Error('Invalid address');
  return { host: m[1].replace(/^\[|\]$/g, ''), port: m[2] ? Number(m[2]) : 25565, explicitPort: !!m[2] };
}

async function resolveTarget(address) {
  const { host, port, explicitPort } = splitAddress(address);
  if (!explicitPort) {
    try {
      const srv = await dns.resolveSrv('_minecraft._tcp.' + host);
      if (srv && srv[0]) return { host: srv[0].name, port: srv[0].port, original: host };
    } catch {}
  }
  return { host, port, original: host };
}

/** Pings a server. Resolves { online, motd, players, max, version, latency } - never rejects. */
async function ping(address, timeoutMs = 4000) {
  let target;
  try {
    target = await resolveTarget(address);
  } catch (e) {
    return { online: false, error: e.message };
  }
  return new Promise((resolve) => {
    const sock = net.connect({ host: target.host, port: target.port });
    let buf = Buffer.alloc(0);
    let stage = 'status';
    let status = null;
    let t0 = 0;
    let finished = false;
    const finish = (r) => {
      if (finished) return;
      finished = true;
      sock.destroy();
      resolve(r);
    };
    sock.setTimeout(timeoutMs, () => finish(status ? summarize(status, null) : { online: false, error: 'Timed out' }));
    sock.on('error', (e) => finish({ online: false, error: e.code || e.message }));
    sock.on('connect', () => {
      const hs = Buffer.concat([varint(774), str(target.original), Buffer.from([(target.port >> 8) & 0xff, target.port & 0xff]), varint(1)]);
      sock.write(Buffer.concat([packet(0x00, hs), packet(0x00, Buffer.alloc(0))]));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        for (;;) {
          const len = readVarint(buf, 0);
          if (!len || buf.length < len.next + len.value) return;
          const body = buf.subarray(len.next, len.next + len.value);
          buf = buf.subarray(len.next + len.value);
          const id = readVarint(body, 0);
          if (stage === 'status' && id.value === 0x00) {
            const sl = readVarint(body, id.next);
            status = JSON.parse(body.subarray(sl.next, sl.next + sl.value).toString('utf8'));
            stage = 'pong';
            t0 = Date.now();
            const payload = Buffer.alloc(8);
            payload.writeBigInt64BE(BigInt(t0));
            sock.write(packet(0x01, payload));
          } else if (stage === 'pong' && id.value === 0x01) {
            finish(summarize(status, Date.now() - t0));
            return;
          }
        }
      } catch (e) {
        finish(status ? summarize(status, null) : { online: false, error: 'Bad response' });
      }
    });
    sock.on('close', () => finish(status ? summarize(status, null) : { online: false, error: 'Connection closed' }));
  });
}

function flatten(desc) {
  if (desc == null) return '';
  if (typeof desc === 'string') return desc;
  let s = desc.text || '';
  for (const e of desc.extra || []) s += flatten(e);
  return s;
}

function summarize(status, latency) {
  return {
    online: true,
    motd: flatten(status.description).replace(/§./g, '').replace(/\s+/g, ' ').trim(),
    players: status.players ? status.players.online : 0,
    max: status.players ? status.players.max : 0,
    version: status.version ? status.version.name : '',
    latency,
  };
}

module.exports = { ping, splitAddress, varint, readVarint };
