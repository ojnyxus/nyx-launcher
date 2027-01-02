'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../src/main/core/paths');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxlib-'));
paths.init(tmp);
const lib = require('../src/main/core/library');
const zip = require('../src/main/core/zip');
const jar = (name, entry, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, zip.write([{ name: entry, data: Buffer.from(text) }])); return f; };
const fab = (name, id, version, mc) => jar(name, 'fabric.mod.json', JSON.stringify({ id, version, depends: { minecraft: mc } }));

for (const [spec, mc, want] of [['~1.21.11', '1.21.11', true], ['~1.21.11', '1.21.1', false], ['~1.20', '1.20.4', true], ['^1.20', '1.21.1', true], ['1.21.x', '1.21', true],
  ['>=1.20 <1.21', '1.20.6', true], ['>=1.20 <1.21', '1.21', false], [['1.19.2', '1.20.1'], '1.20.1', true], ['[1.21,1.22)', '1.21.4', true], ['[1.20.1]', '1.20.1', true], ['*', '1.8.9', true]]) {
  assert.strictEqual(lib.matches(spec, mc), want, `${spec} / ${mc}`);
}
console.log('  ok  version predicates');
const r = lib.add([fab('a.jar', 'mymod', '1.0.0', '~1.21.11'), fab('b.jar', 'mymod', '1.1.0', '~1.21.11'), fab('c.jar', 'mymod', '1.0.0', '~1.20.1'),
  jar('d.jar', 'META-INF/neoforge.mods.toml', 'modLoader="javafml"\n[[mods]]\nmodId="neo"\nversion="2"\n[[dependencies.neo]]\nmodId="minecraft"\nversionRange="[1.21.1]"\n'), jar('bad.jar', 'x.txt', 'x')]);
assert.strictEqual(r.added.length, 4); assert.strictEqual(r.failed.length, 1);
assert.deepStrictEqual(lib.pick(lib.list(), '1.21.11', 'fabric').map((e) => e.version), ['1.1.0']);
assert.deepStrictEqual(lib.pick(lib.list(), '1.21.1', 'neoforge').map((e) => e.modId), ['neo']);
console.log('  ok  detects loader and version, picks the newest match');
const game = path.join(tmp, 'inst');
fs.mkdirSync(path.join(game, 'mods'), { recursive: true });
fs.writeFileSync(path.join(game, 'mods', 'own.jar'), 'user file');
lib.sync(game, '1.21.11', 'fabric');
assert.deepStrictEqual(fs.readdirSync(path.join(game, 'mods')).sort(), ['nyxlib-mymod.jar', 'own.jar']);
lib.sync(game, '1.8.9', 'fabric');
assert.deepStrictEqual(fs.readdirSync(path.join(game, 'mods')), ['own.jar']);
console.log('  ok  syncs into the instance without touching the player\'s own files');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('\n3 tests passed');
