'use strict';
// Offline unit tests for the pure launcher logic (no network, no Electron). Run: npm test
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyx-test-'));
const paths = require('../src/main/core/paths');
paths.init(tmp);
const { ruleAllows, collectLibraries } = require('../src/main/core/mojang');
const { mergeVersions, buildArguments, flattenArgs } = require('../src/main/core/launch');
const { mavenPath } = require('../src/main/core/util');
const auth = require('../src/main/core/auth');
const instances = require('../src/main/core/instances');
const servers = require('../src/main/core/servers');

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
};

(async () => {
  await test('rules: os + features', () => {
    const env = { os: 'windows', arch: 'x64' };
    assert.strictEqual(ruleAllows(undefined, env), true);
    assert.strictEqual(ruleAllows([{ action: 'allow', os: { name: 'windows' } }], env), true);
    assert.strictEqual(ruleAllows([{ action: 'allow', os: { name: 'linux' } }], env), false);
    assert.strictEqual(ruleAllows([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], env), true);
    assert.strictEqual(ruleAllows([{ action: 'allow' }, { action: 'disallow', os: { name: 'windows' } }], env), false);
    assert.strictEqual(ruleAllows([{ action: 'allow', features: { is_demo_user: true } }], env), false);
  });

  await test('mavenPath', () => {
    assert.strictEqual(mavenPath('net.fabricmc:fabric-loader:0.18.4'), 'net/fabricmc/fabric-loader/0.18.4/fabric-loader-0.18.4.jar');
    assert.strictEqual(mavenPath('org.lwjgl:lwjgl:3.3.3:natives-windows'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar');
  });

  const vanilla = {
    mainClass: 'net.minecraft.client.main.Main',
    libraries: [
      { name: 'org.ow2.asm:asm:9.6', downloads: { artifact: { path: 'org/ow2/asm/asm/9.6/asm-9.6.jar', url: 'https://libraries.minecraft.net/org/ow2/asm/asm/9.6/asm-9.6.jar', sha1: 'a', size: 1 } } },
      { name: 'org.lwjgl:lwjgl:3.3.3:natives-windows', rules: [{ action: 'allow', os: { name: 'windows' } }], downloads: { artifact: { path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar', url: 'u', sha1: 'b', size: 2 } } },
      { name: 'org.lwjgl:lwjgl:3.3.3:natives-linux', rules: [{ action: 'allow', os: { name: 'linux' } }], downloads: { artifact: { path: 'x', url: 'u', sha1: 'c', size: 3 } } },
    ],
    arguments: {
      jvm: ['-Djava.library.path=${natives_directory}', { rules: [{ action: 'allow', os: { name: 'osx' } }], value: '-XstartOnFirstThread' }, '-cp', '${classpath}'],
      game: ['--username', '${auth_player_name}', '--version', '${version_name}', { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}'] }],
    },
  };
  const fabric = {
    mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
    libraries: [
      { name: 'org.ow2.asm:asm:9.9', url: 'https://maven.fabricmc.net/' },
      { name: 'net.fabricmc:fabric-loader:0.18.4', url: 'https://maven.fabricmc.net/' },
    ],
    arguments: { jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '], game: [] },
  };

  await test('collectLibraries + fabric override', () => {
    const env = { os: 'windows', arch: 'x64' };
    const libs = collectLibraries(vanilla, env);
    assert.strictEqual(libs.length, 2); // linux natives filtered out
    const merged = mergeVersions(vanilla, fabric);
    const asm = merged.libs.find((l) => l.key === 'org.ow2.asm:asm');
    assert.strictEqual(asm.path, 'org/ow2/asm/asm/9.9/asm-9.9.jar'); // fabric wins
    assert.strictEqual(asm.url, 'https://maven.fabricmc.net/org/ow2/asm/asm/9.9/asm-9.9.jar');
    assert.strictEqual(merged.mainClass, fabric.mainClass);
  });

  await test('buildArguments', () => {
    const merged = mergeVersions(vanilla, fabric);
    const vars = { natives_directory: 'C:\\n', classpath: 'a;b', auth_player_name: 'Steve', version_name: 'fabric-loader-0.18.4-1.21.11' };
    const args = buildArguments({ merged, vars, ramMax: 4096, customJvm: '-XX:+UseG1GC', logging: { argument: '-Dlog4j.configurationFile=${path}', path: 'C:\\log.xml' }, joinAddress: 'play.example.com' });
    assert.ok(args.includes('-Xmx4096M'));
    assert.ok(args.includes('-Xms1024M'));
    assert.ok(args.includes('-XX:+UseG1GC'));
    assert.ok(args.includes('-Dlog4j.configurationFile=C:\\log.xml'));
    assert.ok(args.includes('-Djava.library.path=C:\\n'));
    assert.ok(!args.includes('-XstartOnFirstThread'));
    assert.ok(!args.includes('--width'));
    const mainIdx = args.indexOf(fabric.mainClass);
    assert.ok(mainIdx > args.indexOf('-cp'));
    assert.deepStrictEqual(args.slice(mainIdx + 1, mainIdx + 5), ['--username', 'Steve', '--version', 'fabric-loader-0.18.4-1.21.11']);
    assert.deepStrictEqual(args.slice(-2), ['--quickPlayMultiplayer', 'play.example.com']);
  });

  await test('flattenArgs keeps unknown placeholders untouched', () => {
    assert.deepStrictEqual(flattenArgs(['${nope}'], {}), ['${nope}']);
  });

  await test('offline uuid', () => {
    const u = auth.offlineUuid('Steve');
    assert.match(u, /^[0-9a-f]{32}$/);
    assert.strictEqual(u[12], '3'); // UUID version 3
    assert.ok('89ab'.includes(u[16]));
    assert.strictEqual(auth.offlineUuid('Steve'), u);
    assert.ok(auth.validName('Nick_1') && !auth.validName('a') && !auth.validName('bad name'));
  });

  await test('instances: create, bundled sync, toggle, remove', () => {
    instances.ensureDefault();
    const list = instances.list();
    assert.strictEqual(list[0].id, 'nyx-combat');
    const bundled = path.join(tmp, 'bundled');
    fs.mkdirSync(bundled);
    fs.writeFileSync(path.join(bundled, 'nyxcombat.jar'), 'jar-bytes');
    assert.deepStrictEqual(instances.syncBundled('nyx-combat', bundled), ['nyxcombat.jar']);
    assert.deepStrictEqual(instances.syncBundled('nyx-combat', bundled), []); // idempotent
    let c = instances.content('nyx-combat', 'mod');
    assert.strictEqual(c.length, 1);
    instances.toggle('nyx-combat', 'mod', 'nyxcombat.jar');
    c = instances.content('nyx-combat', 'mod');
    assert.strictEqual(c[0].enabled, false);
    assert.deepStrictEqual(instances.syncBundled('nyx-combat', bundled), []); // respects "disabled"
    const b = instances.create({ name: 'My Test!' });
    assert.strictEqual(b.id, 'my-test');
    assert.strictEqual(instances.create({ name: 'My Test!' }).id, 'my-test-2');
    instances.remove('my-test');
    assert.ok(!instances.list().some((i) => i.id === 'my-test'));
    assert.throws(() => instances.create({ name: '  ' }));
  });

  await test('server list ping against a fake server', async () => {
    const status = { version: { name: '1.21.11', protocol: 774 }, players: { online: 3, max: 20 }, description: { text: '§aHello ', extra: [{ text: 'World' }] } };
    const srv = net.createServer((sock) => {
      let buf = Buffer.alloc(0);
      let answeredStatus = false;
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        // handshake + status request arrive together; the ping packet comes later
        if (!answeredStatus && buf.length > 10) {
          answeredStatus = true;
          const json = Buffer.from(JSON.stringify(status));
          const body = Buffer.concat([servers.varint(0), servers.varint(json.length), json]);
          sock.write(Buffer.concat([servers.varint(body.length), body]));
          buf = Buffer.alloc(0);
        } else if (answeredStatus && buf.length >= 10) {
          const body = Buffer.concat([servers.varint(1), buf.subarray(buf.length - 8)]);
          sock.write(Buffer.concat([servers.varint(body.length), body]));
        }
      });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const res = await servers.ping(`127.0.0.1:${port}`, 3000);
    srv.close();
    assert.strictEqual(res.online, true);
    assert.strictEqual(res.motd, 'Hello World');
    assert.strictEqual(res.players, 3);
    assert.strictEqual(res.max, 20);
    assert.ok(res.latency !== null && res.latency >= 0);
    const down = await servers.ping('127.0.0.1:1', 1500);
    assert.strictEqual(down.online, false);
    assert.deepStrictEqual(servers.splitAddress('play.example.com'), { host: 'play.example.com', port: 25565, explicitPort: false });
  });

  await test('Optimisation mods are installed from Modrinth once, respect opt-out, per-mod switches and disabled jars', async () => {
    const crypto = require('crypto');
    const modrinth = require('../src/main/core/modrinth');
    const calls = [];
    const jar = (name) => Buffer.from('jar-bytes-of-' + name);
    const realFetch = global.fetch;
    global.fetch = async (url) => {
      const u = String(url);
      calls.push(u);
      let m;
      const NAMES = { AANobbMI: 'sodium', gvQqBUqZ: 'lithium', uXXizFIs: 'ferritecore', '5ZwdcRci': 'immediatelyfast' };
      if ((m = u.match(/api\.modrinth\.com\/v2\/project\/(AANobbMI|gvQqBUqZ|uXXizFIs|5ZwdcRci)\/version/))) {
        const name = NAMES[m[1]];
        if (process.env.FAIL_LITHIUM && name === 'lithium') return new Response('[]', { status: 200 });
        return Response.json([{ id: 'v-' + name, version_type: 'release', dependencies: [],
          files: [{ primary: true, filename: `${name}-fabric-1.0+mc1.21.11.jar`, url: `https://cdn.modrinth.com/${name}.jar`, hashes: { sha512: crypto.createHash('sha512').update(jar(name)).digest('hex') } }] }]);
      }
      if ((m = u.match(/api\.modrinth\.com\/v2\/project\/(AANobbMI|gvQqBUqZ|uXXizFIs|5ZwdcRci)$/))) return Response.json({ id: m[1], title: NAMES[m[1]] });
      if ((m = u.match(/cdn\.modrinth\.com\/(\w+)\.jar/))) return new Response(jar(m[1]));
      return new Response('nope', { status: 404 });
    };
    try {
      const inst = instances.create({ name: 'Perf Test', perfProfile: 'balanced' });
      assert.strictEqual(inst.perfMods, true);
      const first = await modrinth.ensurePerfMods(inst.id);
      assert.deepStrictEqual(first.sort(), ['FerriteCore', 'ImmediatelyFast', 'Lithium', 'Sodium']);
      const files = instances.content(inst.id, 'mod').map((m) => m.file).sort();
      assert.deepStrictEqual(files, ['ferritecore-fabric-1.0+mc1.21.11.jar', 'immediatelyfast-fabric-1.0+mc1.21.11.jar', 'lithium-fabric-1.0+mc1.21.11.jar', 'sodium-fabric-1.0+mc1.21.11.jar']);
      assert.strictEqual(fs.readFileSync(path.join(instances.typeDir(inst.id, 'mod'), 'sodium-fabric-1.0+mc1.21.11.jar'), 'utf8'), 'jar-bytes-of-sodium');
      assert.ok(!files.some((f) => /culling|modernfix|dynamic/.test(f)), 'extras stay off by default');
      assert.ok(instances.read(inst.id).installed.some((r) => r.projectId === 'AANobbMI' || r.title === 'Sodium'));

      const before = calls.length;
      assert.deepStrictEqual(await modrinth.ensurePerfMods(inst.id), [], 'second run installs nothing');
      assert.strictEqual(calls.length, before, 'and makes no network calls');

      instances.toggle(inst.id, 'mod', 'sodium-fabric-1.0+mc1.21.11.jar'); // user disabled Sodium
      assert.deepStrictEqual(await modrinth.ensurePerfMods(inst.id), [], 'a disabled jar is the user\'s choice');

      // Performance tab: status + per-mod switch (off renames to .disabled, on renames back)
      let st = modrinth.perfStatus(inst.id);
      assert.strictEqual(st.find((x) => x.key === 'sodium').state, 'disabled');
      assert.strictEqual(st.find((x) => x.key === 'entityculling').on, false);
      st = modrinth.setPerf(inst.id, 'lithium', false);
      assert.strictEqual(st.find((x) => x.key === 'lithium').state, 'disabled');
      assert.ok(instances.content(inst.id, 'mod').some((m) => /lithium/.test(m.file) && !m.enabled));
      st = modrinth.setPerf(inst.id, 'lithium', true);
      assert.strictEqual(st.find((x) => x.key === 'lithium').state, 'installed');
      assert.throws(() => modrinth.setPerf(inst.id, 'nope', true), /Unknown/);

      const optOut = instances.create({ name: 'No Perf', perfMods: false });
      assert.deepStrictEqual(await modrinth.ensurePerfMods(optOut.id), []);
      assert.strictEqual(instances.content(optOut.id, 'mod').length, 0);

      process.env.FAIL_LITHIUM = '1'; // Modrinth has no compatible Lithium: Sodium still installs, nothing throws
      const partial = instances.create({ name: 'Partial' });
      const logs = [];
      assert.deepStrictEqual((await modrinth.ensurePerfMods(partial.id, (l) => logs.push(l))).sort(), ['FerriteCore', 'ImmediatelyFast', 'Sodium']);
      assert.ok(logs.some((l) => /could not install Lithium/.test(l)));
      const again = [];
      assert.deepStrictEqual(await modrinth.ensurePerfMods(partial.id, (l) => again.push(l)), [], 'a mod with no build is not retried on the very next launch');
      assert.strictEqual(again.length, 0);
      delete process.env.FAIL_LITHIUM;
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('performance profiles: new instances default to Max FPS, options.txt is merged safely, profile switch is clean', async () => {
    const pp = require('../src/main/core/perfprofile');
    const modrinth = require('../src/main/core/modrinth');
    const a = instances.create({ name: 'Profile A' });
    assert.strictEqual(a.perfProfile, 'max');
    assert.ok(a.perf.entityculling && a.perf.sodium && !a.perf.noisium);
    assert.ok(/DisableExplicitGC/.test(a.jvmArgs));
    assert.strictEqual(instances.create({ name: 'Profile B', perfProfile: 'balanced' }).perf.entityculling, false);
    assert.strictEqual(instances.create({ name: 'Profile C', perfProfile: 'nonsense' }).perfProfile, 'max', 'unknown profile falls back');

    // first launch of a new instance writes the profile's video settings; a second call does nothing
    assert.strictEqual(pp.firstLaunchOptions(a.id), true);
    const opt = path.join(instances.gameDir(a.id), 'options.txt');
    const txt = fs.readFileSync(opt, 'utf8');
    assert.ok(/^renderDistance:10$/m.test(txt) && /^maxFps:260$/m.test(txt) && /^enableVsync:false$/m.test(txt));
    assert.strictEqual(pp.firstLaunchOptions(a.id), false);

    // an existing options.txt is never overwritten on first launch...
    const b = instances.create({ name: 'Profile D' });
    fs.mkdirSync(instances.gameDir(b.id), { recursive: true });
    fs.writeFileSync(path.join(instances.gameDir(b.id), 'options.txt'), 'fov:0.5\nrenderDistance:32\n');
    assert.strictEqual(pp.firstLaunchOptions(b.id), false);
    assert.ok(/renderDistance:32/.test(fs.readFileSync(path.join(instances.gameDir(b.id), 'options.txt'), 'utf8')));

    // ...but "apply video settings" merges: changed keys replaced, unrelated keys kept, backup made once
    const r = pp.apply(b.id, 'lowend', { options: true });
    assert.ok(r.optionsWritten > 5);
    const merged = fs.readFileSync(path.join(instances.gameDir(b.id), 'options.txt'), 'utf8');
    assert.ok(/^fov:0\.5$/m.test(merged) && /^renderDistance:6$/m.test(merged) && !/renderDistance:32/.test(merged));
    assert.strictEqual(fs.readFileSync(path.join(instances.gameDir(b.id), 'options.txt.nyxbak'), 'utf8'), 'fov:0.5\nrenderDistance:32\n');
    pp.apply(b.id, 'balanced', { options: true });
    assert.ok(/renderDistance:32|renderDistance:12/.test(fs.readFileSync(path.join(instances.gameDir(b.id), 'options.txt.nyxbak'), 'utf8')) && fs.readFileSync(path.join(instances.gameDir(b.id), 'options.txt.nyxbak'), 'utf8').includes('renderDistance:32'), 'backup keeps the ORIGINAL file');

    // switching profile flips mods; a manual switch marks the profile custom
    assert.strictEqual(modrinth.perfStatus(b.id).find((x) => x.key === 'entityculling').on, false);
    pp.apply(b.id, 'max');
    assert.strictEqual(modrinth.perfStatus(b.id).find((x) => x.key === 'entityculling').on, true);
    modrinth.setPerf(b.id, 'entityculling', false);
    assert.strictEqual(instances.read(b.id).perfProfile, 'custom');
    assert.throws(() => pp.apply(b.id, 'turbo'), /Unknown profile/);
    assert.strictEqual(pp.list().length, 3);
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
})();
