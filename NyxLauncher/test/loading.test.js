'use strict';
const assert = require('assert');
const Loading = require('../src/renderer/loading');
let passed = 0;
const test = (n, f) => { try { f(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };

test('Minecraft log lines map to loading phases (and nothing else does)', () => {
  const p = Loading.phaseOfLog;
  assert.strictEqual(p('[12:00:01] [Render thread/INFO]: Setting user: Notch').id, 'signin');
  assert.strictEqual(p('[12:00:03] [Render thread/INFO]: Reloading ResourceManager: vanilla, fabric-api, nyxcombat').id, 'resources');
  assert.strictEqual(p('[12:00:05] [Datafixer Bootstrap/INFO]: Loading Minecraft 1.21.11 with Fabric Loader 0.18.4').id, 'resources');
  assert.strictEqual(p('[12:00:09] [Worker-Main-2/INFO]: Created: 1024x512x0 minecraft:textures/atlas/blocks.png-atlas').id, 'textures');
  const ready = p('[12:00:12] [Render thread/INFO]: Sound engine started');
  assert.strictEqual(ready.id, 'ready'); assert.strictEqual(ready.pct, 1);
  for (const noise of ['', null, undefined, '[Render thread/WARN]: Failed to fetch user properties', 'Created: nothing']) assert.strictEqual(p(noise), null);
  const order = ['signin', 'resources', 'textures', 'ready'].map((id) => ['Setting user: A', 'Reloading ResourceManager: x', 'Created: 1x1x0 a-atlas', 'Sound engine started'].map(p).find((x) => x.id === id).pct);
  assert.deepStrictEqual([...order].sort((a, b) => a - b), order, 'phases only move forward');
});
test('launcher progress fills the first 60 % and is clamped', () => {
  assert.strictEqual(Loading.mapLauncher(0), 0);
  assert.ok(Math.abs(Loading.mapLauncher(0.5) - 0.3) < 1e-9);
  assert.ok(Math.abs(Loading.mapLauncher(1) - 0.6) < 1e-9);
  assert.strictEqual(Loading.mapLauncher(7), 0.6);
  assert.strictEqual(Loading.mapLauncher('x'), 0);
  assert.ok(Loading.TIPS.length >= 4 && Loading.TIPS.every((t) => t.length === 2));
});
console.log(`\n${passed} tests passed` + (process.exitCode ? ' (with failures)' : ''));
