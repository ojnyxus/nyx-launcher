'use strict';
// Shared helpers: HTTP, hashing, downloads, concurrency. No Electron imports (testable in plain Node).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'NyxLauncher/2.3.0 (https://github.com/nyxmods/nyxcombat)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const sha512 = (buf) => crypto.createHash('sha512').update(buf).digest('hex');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Atomic JSON write: write to a temp file, then rename. */
function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

/**
 * Downloads a file with retries and optional hash check.
 * Skips the download when the file exists and (if given) its size matches.
 * Returns true when something was downloaded.
 */
async function downloadFile(url, dest, opts = {}) {
  if (fs.existsSync(dest)) {
    const st = fs.statSync(dest);
    if (!opts.size || st.size === opts.size) return false;
  }
  ensureDir(path.dirname(dest));
  const tmp = dest + '.part';
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (opts.sha1 && sha1(buf) !== opts.sha1) throw new Error(`SHA-1 mismatch for ${url}`);
      if (opts.sha512 && sha512(buf) !== opts.sha512) throw new Error(`SHA-512 mismatch for ${url}`);
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      return true;
    } catch (e) {
      lastErr = e;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastErr;
}

/** Runs fn over items with at most `limit` tasks in flight. */
async function pool(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

/** Maven coordinates "group:artifact:version[:classifier]" -> relative repository path. */
function mavenPath(name) {
  const [group, artifact, version, classifier] = name.split(':');
  const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.jar`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

module.exports = { UA, sleep, sha1, sha512, ensureDir, readJson, writeJson, fetchJson, downloadFile, pool, mavenPath };
