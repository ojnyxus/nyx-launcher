import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const root = process.cwd() + '/test';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await pg.goto('file://' + root + '/lobby3d-harness.html');
const url = (n) => 'data:image/png;base64,' + fs.readFileSync(`${root}/fixtures/skin_${n}.png`).toString('base64');
const skins = { steve: url('steve'), alex: url('alex'), legacy: url('legacy'), fourth: url('fourth') };
await pg.evaluate((skins) => {
  window.L = Lobby3D.create(document.getElementById('c'), document.getElementById('tags'), {});
  L.setPlayers([
    { id: 'me', name: 'Notch', leader: true, ready: true, skin: { dataUrl: skins.steve, model: 'classic' }, skinKey: 'a' },
    { id: 'f1', name: 'Alex_Pro', ready: true, skin: { dataUrl: skins.alex, model: 'slim' }, skinKey: 'b' },
    { id: 'f2', name: 'OldSkin', skin: { dataUrl: skins.legacy, model: 'classic' }, skinKey: 'c' },
    { id: 'f3', name: 'NoSkinYet', skin: null },
  ], 'me');
  L.start();
}, skins);
await pg.waitForTimeout(2500);
await pg.screenshot({ path: '/tmp/l3d_a.png' });
await pg.evaluate(() => { L.setAuto(false); L.setPreset(1); L.emote('me', 'wave'); L.emote('f1', 'dance'); }); await pg.waitForTimeout(2200);
await pg.screenshot({ path: '/tmp/l3d_b.png' });
await pg.evaluate(() => { L.setPreset(0); L.emote('me', 'cheer'); }); await pg.waitForTimeout(1800);
await pg.screenshot({ path: '/tmp/l3d_close.png', clip: { x: 340, y: 120, width: 600, height: 480 } });
console.log('stats', JSON.stringify(await pg.evaluate(() => L.stats())));
// leave + dispose
await pg.evaluate(() => L.setPlayers([{ id: 'me', name: 'Notch', leader: true, skin: null }], 'me')); await pg.waitForTimeout(6000);
console.log('after 3 left', JSON.stringify(await pg.evaluate(() => L.stats())), 'tags', await pg.evaluate(() => document.querySelectorAll('.lobby-tag').length));
console.log('errors', JSON.stringify(errs));
await b.close();
