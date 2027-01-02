'use strict';
const assert = require('assert');
const lib = require('../lib');
let passed = 0;
const test = (n, f) => { try { f(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };

test('install folder validation', () => {
  assert.deepStrictEqual(lib.validateDir('C:\\Users\\Ala\\AppData\\Local\\Programs\\NYX Launcher\\'), { ok: true, dir: 'C:\\Users\\Ala\\AppData\\Local\\Programs\\NYX Launcher' });
  assert.ok(lib.validateDir('D:/Games/NYX').ok);
  for (const bad of ['', 'relative\\path', 'C:\\', 'C:', 'C:\\Games\\a|b', 'C:\\Games\\..\\x', 'C:\\Windows\\NYX', 'C:\\Program Files\\NYX', 'C:\\Program Files (x86)\\NYX', '\\\\server\\share', 'C:\\' + 'a'.repeat(250)]) {
    const r = lib.validateDir(bad); assert.strictEqual(r.ok, false, bad); assert.ok(r.error);
  }
});
test('NSIS arguments: silent, and /D= last and unquoted', () => {
  const a = lib.installerArgs('C:\\My Games\\NYX Launcher');
  assert.deepStrictEqual(a, ['/S', '/D=C:\\My Games\\NYX Launcher']);
  assert.strictEqual(a[a.length - 1].startsWith('/D='), true);
  assert.ok(!a.some((x) => x.includes('"')));
});
test('progress never reaches 100 before the installer exits', () => {
  assert.strictEqual(lib.estimateProgress(0, 1000, false), 0);
  assert.strictEqual(lib.estimateProgress(500, 1000, false), 50);
  assert.strictEqual(lib.estimateProgress(5000, 1000, false), 96);
  assert.strictEqual(lib.estimateProgress(10, 0, false), 0, 'unknown size: no fake numbers');
  assert.strictEqual(lib.estimateProgress(10, 1000, true), 100);
});
test('manifest parsing and messages', () => {
  assert.deepStrictEqual(lib.parseManifest('{"version":"2.5.0","file":"NYX-Launcher-Setup-2.5.0.exe","installedBytes":12345}'), { version: '2.5.0', file: 'NYX-Launcher-Setup-2.5.0.exe', installedBytes: 12345 });
  assert.throws(() => lib.parseManifest('nope'), /not valid JSON/);
  assert.throws(() => lib.parseManifest('{"version":"1","file":"..\\\\evil.exe"}'), /missing/);
  assert.strictEqual(lib.defaultDir('C:\\Users\\A\\AppData\\Local'), 'C:\\Users\\A\\AppData\\Local\\Programs\\NYX Launcher');
  assert.strictEqual(lib.explainExit(0), ''); assert.match(lib.explainExit(2), /write/); assert.match(lib.explainExit(7), /code 7/);
});
test('make-payload copies the installer and measures the unpacked app', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { makePayload } = require('../../tools/make-payload');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-pl-'));
  fs.writeFileSync(path.join(dist, 'NYX-Launcher-Setup-2.5.0.exe'), 'exe');
  fs.mkdirSync(path.join(dist, 'win-unpacked', 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'win-unpacked', 'a.dll'), Buffer.alloc(1000));
  fs.writeFileSync(path.join(dist, 'win-unpacked', 'resources', 'app.asar'), Buffer.alloc(500));
  const out = path.join(dist, 'payload');
  const m = makePayload({ distDir: dist, payloadDir: out, version: '2.5.0' });
  assert.strictEqual(m.installedBytes, 1500);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['NYX-Launcher-Setup-2.5.0.exe', 'manifest.json']);
  assert.throws(() => makePayload({ distDir: dist, payloadDir: out, version: '9.9.9' }), /Run "npm run dist"/);
});
console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
