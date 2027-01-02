'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { prepare } = require('../tools/prepare-update');

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } };

function fakeDist(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-dist-'));
  const name = over.name || 'NYX-Launcher-Setup-2.5.0.exe';
  const bytes = Buffer.from('installer-bytes-' + (over.salt || ''));
  fs.writeFileSync(path.join(dir, name), bytes);
  if (!over.noBlockmap) fs.writeFileSync(path.join(dir, name + '.blockmap'), 'map');
  const sha = over.sha || crypto.createHash('sha512').update(bytes).digest('base64');
  fs.writeFileSync(path.join(dir, 'latest.yml'), `version: ${over.version || '2.5.0'}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${bytes.length}\npath: ${name}\nsha512: ${sha}\nreleaseDate: '2026-12-20T10:00:00.000Z'\n`);
  fs.writeFileSync(path.join(dir, 'junk.txt'), 'x');
  return dir;
}

test('copies only the three update files and checks version + checksum', () => {
  const dist = fakeDist();
  const r = prepare({ distDir: dist, version: '2.5.0' });
  assert.deepStrictEqual(fs.readdirSync(r.outDir).sort(), ['NYX-Launcher-Setup-2.5.0.exe', 'NYX-Launcher-Setup-2.5.0.exe.blockmap', 'latest.yml']);
  assert.strictEqual(r.version, '2.5.0');
});
test('refuses a stale build, a tampered installer, a spaced file name and a missing blockmap', () => {
  assert.throws(() => prepare({ distDir: fakeDist({ version: '2.4.0' }), version: '2.5.0' }), /package.json says 2.5.0/);
  assert.throws(() => prepare({ distDir: fakeDist({ sha: 'AAAA' }), version: '2.5.0' }), /checksum/);
  assert.throws(() => prepare({ distDir: fakeDist({ name: 'NYX Launcher Setup 2.5.0.exe' }), version: '2.5.0' }), /spaces/);
  assert.throws(() => prepare({ distDir: fakeDist({ noBlockmap: true }), version: '2.5.0' }), /blockmap/);
  assert.throws(() => prepare({ distDir: fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-empty-')) }), /latest.yml is missing/);
});
console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
