'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../src/main/core/paths');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxver-'));
paths.init(tmp);
const mojang = require('../src/main/core/mojang');
const launch = require('../src/main/core/launch');
const loaders = require('../src/main/core/loaders');
const instances = require('../src/main/core/instances');
const skinpack = require('../src/main/core/skinpack');
let n = 0;
const test = (name, f) => { f(); n++; console.log('  ok  ' + name); };

test('old versions: one argument string, classifier natives, --server instead of quick play', () => {
  const old = { releaseTime: '2015-12-03T00:00:00+00:00', mainClass: 'net.minecraft.client.main.Main', minecraftArguments: '--username ${auth_player_name} --version ${version_name}',
    libraries: [{ name: 'org.lwjgl:lwjgl-platform:2.9', natives: { windows: 'natives-windows', linux: 'natives-linux', osx: 'natives-osx' },
      downloads: { classifiers: { 'natives-windows': { path: 'a/w.jar', url: 'u' }, 'natives-linux': { path: 'a/l.jar', url: 'u' }, 'natives-osx': { path: 'a/o.jar', url: 'u' } } } }] };
  const libs = mojang.collectLibraries(old, { os: 'windows', arch: 'x64' });
  assert.deepStrictEqual(libs.map((l) => [l.path, l.native]), [['a/w.jar', true]]);
  const m = launch.mergeVersions(old, null);
  const args = launch.buildArguments({ merged: m, vars: { auth_player_name: 'Bob', version_name: '1.8.9', classpath: 'cp', natives_directory: 'n' }, ramMax: 1024, joinAddress: 'mc.example.net:25570' });
  assert.ok(args.includes('-Djava.library.path=n') && args.includes('Bob'));
  assert.deepStrictEqual(args.slice(-4), ['--server', 'mc.example.net', '--port', '25570']);
});
test('loader profiles add to the vanilla arguments; an old Forge string replaces them', () => {
  const vanilla = { mainClass: 'v', arguments: { jvm: ['-a'], game: ['--x'] }, libraries: [] };
  const m = launch.mergeVersions(vanilla, { mainClass: 'f', arguments: { jvm: ['-b'], game: ['--y'] } });
  assert.deepStrictEqual([m.mainClass, m.jvm, m.game], ['f', ['-a', '-b'], ['--x', '--y']]);
  assert.deepStrictEqual(launch.mergeVersions({ mainClass: 'v', minecraftArguments: '--a', libraries: [] }, { minecraftArguments: '--a --tweakClass T' }).game, ['--a', '--tweakClass', 'T']);
});
test('NeoForge version prefixes and installer addresses', () => {
  assert.strictEqual(loaders.neoPrefix('1.21.11'), '21.11.');
  assert.strictEqual(loaders.neoPrefix('1.21'), '21.0.');
  assert.strictEqual(loaders.neoPrefix('26.1'), '26.1.0.');
  assert.ok(loaders.installerUrl('forge', '1.20.1', '47.3.0').endsWith('/1.20.1-47.3.0/forge-1.20.1-47.3.0-installer.jar'));
});
test('the NYX client and performance mods only on Fabric 1.21.11', () => {
  const a = instances.create({ name: 'Client', bundled: true });
  const b = instances.create({ name: 'Old Forge', mcVersion: '1.12.2', loader: 'forge', bundled: true });
  const c = instances.create({ name: 'Plain', loader: 'vanilla' });
  assert.ok(instances.isClient(a) && a.bundled && a.perfMods);
  for (const x of [b, c]) assert.ok(!instances.isClient(x) && !x.bundled && !x.perfMods && !x.autoFabricApi);
  assert.throws(() => instances.create({ name: 'x', loader: 'liteloader' }), /loader/);
  assert.throws(() => instances.create({ name: 'x', mcVersion: '../..' + '/x' }), /version/);
});
test('offline skin pack is added to options.txt and removed again, other settings untouched', () => {
  const dir = path.join(tmp, 'game');
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'options.txt'), 'fov:0.5\nresourcePacks:["vanilla","file/mine"]\n');
  skinpack.apply(dir, '1.21.1', Buffer.from('png'));
  let o = fs.readFileSync(path.join(dir, 'options.txt'), 'utf8');
  assert.ok(o.includes('resourcePacks:["vanilla","file/mine","file/nyx-skin"]') && o.includes('fov:0.5'));
  assert.ok(fs.existsSync(path.join(dir, 'resourcepacks', 'nyx-skin', 'assets', 'minecraft', 'textures', 'entity', 'player', 'wide', 'steve.png')));
  skinpack.apply(dir, '1.21.1', null);
  o = fs.readFileSync(path.join(dir, 'options.txt'), 'utf8');
  assert.ok(o.includes('resourcePacks:["vanilla","file/mine"]') && !o.includes('nyx-skin'));
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n} tests passed`);
