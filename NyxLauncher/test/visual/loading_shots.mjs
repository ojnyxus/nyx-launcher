import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1180, height: 760 } });
const errs=[]; pg.on('pageerror', e=>errs.push(String(e)));
await pg.addInitScript(() => {
  const ok = (v) => Promise.resolve(v);
  let prog = null, log = null, st = null;
  window.__emit = { progress: (p) => prog(p), log: (l) => log(l), state: (s) => st(s) };
  window.api = { state: () => new Promise((r) => setTimeout(() => r({ settings: { accent: 0, ramMax: 4096, festive: 'on' }, accounts: [{ id: 'a', name: 'Notch', type: 'msa', selected: true }], instances: [{ id: 'i', name: 'NYX COMBAT', mcVersion: '1.21.11', modCount: 9, ramMax: 0 }], selectedInstance: 'i', servers: [] }), 1500)),
    onProgress: (c) => { prog = c; }, onLog: (c) => { log = c; }, onGameState: (c) => { st = c; }, onUpdateState() {}, update: { state: () => ok(null) },
    game: { launch: () => ok(), stop: () => ok() }, nyx: { status: () => ok({ api: 'https://x/functions/v1/api' }), event: () => ok({ event: null }), news: () => ok({ items: [] }) }, perf: {}, content: { list: () => ok([]) } };
});
await pg.goto('file://' + process.cwd() + '/src/renderer/index.html'); await pg.waitForTimeout(500);
await pg.screenshot({ path: '/tmp/ld_boot.png' });
await pg.waitForTimeout(3000);
console.log('boot removed:', await pg.evaluate(() => !document.getElementById('boot')));
await pg.locator('.btn.play').click(); await pg.waitForTimeout(500);
await pg.evaluate(() => window.__emit.progress({ label: 'Downloading libraries', pct: 0.5 })); await pg.waitForTimeout(700);
await pg.screenshot({ path: '/tmp/ld_launch1.png' });
await pg.evaluate(() => { window.__emit.state({ id: 'i', state: 'running' }); window.__emit.log('[Render thread/INFO]: Reloading ResourceManager: vanilla'); }); await pg.waitForTimeout(700);
await pg.screenshot({ path: '/tmp/ld_launch2.png' });
await pg.evaluate(() => window.__emit.log('[Render thread/INFO]: Sound engine started')); await pg.waitForTimeout(2200);
console.log('launch screen closed:', await pg.evaluate(() => document.getElementById('launch').children.length === 0));
console.log('errors', JSON.stringify(errs));
await b.close();
