'use strict';
// Tests for the error helper: rule matching, secret removal, and the one-click fixes on a temporary data folder.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-diag-'));
const paths = require('../src/main/core/paths');
paths.init(tmp);
const store = require('../src/main/core/store');
const instances = require('../src/main/core/instances');
const { diagnose, redact, buildReport, readCrash } = require('../src/main/core/diagnose');
const fixes = require('../src/main/core/fixes');

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
};
const ids = (d) => d.fixes.map((f) => f.id);

(async () => {
  await test('launcher errors map to the right diagnosis', () => {
    const cases = [
      [{ message: 'spawn C:\\Java\\bin\\java.exe ENOENT' }, 'java-missing', 'clear-java-path'],
      [{ message: 'boom', log: ['java.lang.UnsupportedClassVersionError: class file version 65.0'] }, 'java-version', 'clear-java-path'],
      [{ message: 'x', log: ['Error occurred during initialization of VM', 'Could not reserve enough space for 8388608KB object heap'] }, 'ram-too-high', 'lower-ram'],
      [{ message: 'x', log: ['java.lang.OutOfMemoryError: Java heap space'] }, 'ram-too-low', 'raise-ram'],
      [{ message: 'x', log: ['Unrecognized VM option \'UseFoo\''] }, 'bad-jvm-args', 'reset-jvm-args'],
      [{ message: 'Cannot reach the NYX server (https://x.supabase.co). fetch failed' }, 'nyx-server-unreachable', 'retry'],
      [{ message: 'getaddrinfo ENOTFOUND piston-meta.mojang.com' }, 'network', 'retry'],
      [{ message: 'HTTP 429 from api.modrinth.com' }, 'rate-limited', 'retry'],
      [{ message: 'HTTP 503 from launchermeta' }, 'server-down', 'retry'],
      [{ message: 'ENOSPC: no space left on device, write' }, 'disk-full', 'open-data'],
      [{ message: 'EBUSY: resource busy or locked, unlink libraries/x.jar' }, 'permission', 'open-data'],
      [{ message: 'SHA-1 mismatch for client.jar' }, 'corrupt-files', 'repair-files'],
      [{ message: 'Unexpected end of JSON input' }, 'corrupt-files', 'repair-files'],
      [{ message: 'Failed to verify username! Invalid session' }, 'auth', 'goto'],
      [{ message: 'NYX server: sign in first (HTTP 401) NYX account' }, 'nyx-signed-out', 'goto'],
      [{ message: '', exitCode: -1073741819 }, 'graphics', 'disable-perf-mods'],
      [{ message: '', exitCode: 1 }, 'game-exit', 'disable-extra-mods'],
    ];
    for (const [input, id, fix] of cases) {
      const d = diagnose(input);
      assert.strictEqual(d.id, id, `${JSON.stringify(input).slice(0, 70)} -> ${d.id}`);
      assert.ok(ids(d).includes(fix), `${id} should offer ${fix}, has ${ids(d)}`);
      assert.ok(d.title && d.explain && d.fixes.length, `${id} has text and fixes`);
    }
    assert.strictEqual(diagnose({ message: 'something nobody has seen' }).known, false);
    assert.ok(diagnose({}).fixes.length >= 2, 'empty input still gives a usable answer');
  });

  await test('missing Fabric API and mod conflicts name the mods involved', () => {
    const fab = diagnose({ message: '', log: ["Mod 'NYX COMBAT' (nyxcombat) 2.3.0 requires any version of fabric-api, which is missing!"], mods: ['nyxcombat.jar'] });
    assert.strictEqual(fab.id, 'fabric-api-missing');
    assert.ok(ids(fab).includes('install-fabric-api'));

    const dep = diagnose({ message: '', log: ["Mod 'Foo' (foo) 1.0 requires version 2.0 of cloth-config, which is missing!"] });
    assert.strictEqual(dep.id, 'mod-dependency');
    assert.deepStrictEqual(dep.fixes[0].args, { query: 'cloth-config' });

    const conflict = diagnose({ message: '', mods: ['nyxcombat.jar', 'sodium-fabric-0.8.jar', 'bad_mod-1.2.jar'],
      log: ['net.fabricmc.loader.impl.FormattedException: Incompatible mod set!', "Mod 'Bad Mod' (bad_mod) 1.2 is incompatible with mod 'Sodium' (sodium)!"] });
    assert.strictEqual(conflict.id, 'mod-conflict');
    const off = conflict.fixes.filter((f) => f.id === 'disable-mod').map((f) => f.args.file).sort();
    assert.deepStrictEqual(off, ['bad_mod-1.2.jar', 'sodium-fabric-0.8.jar']);
    assert.ok(!off.some((f) => /nyx/.test(f)), 'never suggests turning off NYX COMBAT itself');
    assert.strictEqual(ids(conflict).filter((x) => x === 'disable-extra-mods').length, 1);

    const mixin = diagnose({ message: '', mods: ['lithium-fabric-0.21.jar'], log: ['Mixin apply for mod lithium failed lithium.mixins.json:x.Y -> net.minecraft.Z: InvalidInjectionException'] });
    assert.strictEqual(mixin.id, 'mixin-failure');
    assert.ok(ids(mixin).includes('disable-perf-mods'));
  });

  await test('crash reports: NYX crash gets a config reset; others get safe mode; stale reports are ignored', () => {
    const game = path.join(tmp, 'game');
    fs.mkdirSync(path.join(game, 'crash-reports'), { recursive: true });
    const file = path.join(game, 'crash-reports', 'crash-2026-12-12_10.00.00-client.txt');
    fs.writeFileSync(file, '---- Minecraft Crash Report ----\nDescription: Rendering overlay\n\njava.lang.NullPointerException\n\tat dev.nyxcombat.hud.CrosshairRenderer.draw(CrosshairRenderer.java:30)\n');
    const crash = readCrash(game, Date.now() - 60000);
    assert.ok(crash && crash.description === 'Rendering overlay');
    const d = diagnose({ message: '', exitCode: 1, crash });
    assert.strictEqual(d.id, 'nyx-mod-crash');
    assert.ok(ids(d).includes('reset-mod-config'));

    fs.writeFileSync(file, '---- Minecraft Crash Report ----\nDescription: Ticking entity\n\njava.lang.RuntimeException at some.other.Mod\n');
    assert.strictEqual(diagnose({ message: '', exitCode: 1, crash: readCrash(game, Date.now() - 60000) }).id, 'game-crash');
    const old = new Date(Date.now() - 3600 * 1000); fs.utimesSync(file, old, old);
    assert.strictEqual(readCrash(game, Date.now() - 60000), null, 'a report from before this launch is not blamed');
  });

  await test('redact removes tokens, bearer keys and the Windows user name', () => {
    const raw = 'java -cp x --accessToken eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghij --username Steve C:\\Users\\Maciek\\AppData\\Roaming\\NyxLauncher Authorization: Bearer abcdefghijklmnop12345';
    const out = redact(raw);
    assert.ok(!/eyJ|Maciek|abcdefghijklmnop/.test(out), out);
    assert.ok(/<hidden>/.test(out) && /Users\\<user>/.test(out));
    const rep = buildReport({ diagnosis: { id: 'x', title: 'T', detail: 'C:\\Users\\Ala\\x' }, log: ['--accessToken secret123'], mods: ['a.jar'], instance: { name: 'N' }, system: { version: '2.4.0' } });
    assert.ok(!/Ala|secret123/.test(rep));
    assert.ok(/NYX Launcher problem report/.test(rep) && /a\.jar/.test(rep));
  });

  await test('fixes: repair only touches cached game files', async () => {
    for (const d of ['versions/1.21.11', 'libraries/org', 'natives/x']) fs.mkdirSync(paths.dir(...d.split('/')), { recursive: true });
    fs.writeFileSync(paths.dir('versions', '1.21.11', 'a.jar'), 'x');
    fs.mkdirSync(paths.dir('assets', 'objects'), { recursive: true });
    const inst = instances.create({ name: 'Fix Test' });
    fs.mkdirSync(path.join(instances.gameDir(inst.id), 'saves', 'World'), { recursive: true });
    fs.writeFileSync(path.join(instances.gameDir(inst.id), 'saves', 'World', 'level.dat'), 'precious');
    const msg = await fixes.run('repair-files', { instanceId: inst.id });
    assert.ok(/downloaded again/.test(msg));
    assert.deepStrictEqual(fs.readdirSync(paths.dir('versions')), []);
    assert.deepStrictEqual(fs.readdirSync(paths.dir('libraries')), []);
    assert.ok(fs.existsSync(paths.dir('assets', 'objects')), 'assets are kept');
    assert.strictEqual(fs.readFileSync(path.join(instances.gameDir(inst.id), 'saves', 'World', 'level.dat'), 'utf8'), 'precious', 'worlds are never touched');
  });

  await test('fixes: memory, java settings, mods on/off, config reset', async () => {
    const inst = instances.create({ name: 'Ram Test' });
    store.get().settings.ramMax = 4096;
    const total = Math.floor(os.totalmem() / 1048576);
    const before = inst.ramMax || 4096;
    try {
      await fixes.run('raise-ram', { instanceId: inst.id });
      assert.ok(instances.read(inst.id).ramMax > before);
      assert.ok(instances.read(inst.id).ramMax <= Math.floor(total * 0.6), 'never above 60% of the PC memory');
    } catch (e) { assert.ok(/cannot get more/.test(e.message), e.message); } // tiny CI machine
    await fixes.run('lower-ram', { instanceId: inst.id });
    assert.ok(instances.read(inst.id).ramMax <= 4096 && instances.read(inst.id).ramMax >= 1024);

    store.get().settings.jvmArgs = '-Xbogus'; store.get().settings.javaPath = 'C:\\nope\\java.exe';
    await fixes.run('reset-jvm-args', {}); await fixes.run('clear-java-path', {});
    assert.strictEqual(store.get().settings.jvmArgs, store.DEFAULT_JVM);
    assert.strictEqual(store.get().settings.javaPath, '');

    const modDir = instances.typeDir(inst.id, 'mod'); fs.mkdirSync(modDir, { recursive: true });
    for (const f of ['nyxcombat.jar', 'fabric-api-0.141.jar', 'sodium-fabric.jar', 'other.jar']) fs.writeFileSync(path.join(modDir, f), 'j');
    await fixes.run('disable-mod', { instanceId: inst.id, args: { file: 'other.jar' } });
    assert.ok(fs.existsSync(path.join(modDir, 'other.jar.disabled')));
    await assert.rejects(fixes.run('disable-mod', { instanceId: inst.id, args: { file: '../../evil.jar' } }), /not installed/);
    fs.renameSync(path.join(modDir, 'other.jar.disabled'), path.join(modDir, 'other.jar'));
    await fixes.run('disable-extra-mods', { instanceId: inst.id });
    const state = Object.fromEntries(instances.content(inst.id, 'mod').map((m) => [m.file.replace('.disabled', ''), m.enabled]));
    assert.deepStrictEqual(state, { 'nyxcombat.jar': true, 'fabric-api-0.141.jar': true, 'sodium-fabric.jar': false, 'other.jar': false });
    await fixes.run('disable-perf-mods', { instanceId: inst.id });
    assert.strictEqual(instances.read(inst.id).perfMods, false);

    const cfg = path.join(instances.gameDir(inst.id), 'config'); fs.mkdirSync(cfg, { recursive: true });
    fs.writeFileSync(path.join(cfg, 'nyxcombat.json'), '{ broken');
    await fixes.run('reset-mod-config', { instanceId: inst.id });
    assert.ok(!fs.existsSync(path.join(cfg, 'nyxcombat.json')) && fs.readFileSync(path.join(cfg, 'nyxcombat.json.bak'), 'utf8') === '{ broken');
  });

  await test('fixes: unknown ids are refused and open-* only use the injected opener', async () => {
    await assert.rejects(fixes.run('rm-rf', {}), /Unknown fix/);
    await assert.rejects(fixes.run('constructor', {}), /Unknown fix/);
    const opened = [];
    const inst = instances.create({ name: 'Open Test' });
    await fixes.run('open-folder', { instanceId: inst.id }, { openPath: async (p) => opened.push(p) });
    await fixes.run('open-data', {}, { openPath: async (p) => opened.push(p) });
    assert.strictEqual(opened.length, 2);
    await assert.rejects(fixes.run('open-crash', { instanceId: inst.id }, { openPath: async () => {} }), /No recent crash/);
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
