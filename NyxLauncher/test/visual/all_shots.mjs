import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const OUT = '/mnt/user-data/outputs/screenshots';
const b = await chromium.launch();
const errs = [];
function stubs(festive) {
  return (mode) => {
    const ok = (v) => Promise.resolve(v);
    const names = ['cool','girly_pop','happy','mad','nerd','neutral','sad','silly','surprised','surprised_2'];
    const items = names.map((n, i) => ({ id: 'emoji_' + n, name: 'Emoji ' + n.replace('_', ' '), slot: 'head', rarity: ['rare','epic','legendary'][i % 3], unlock: 'event', available: true, event: 'xmas2026', limited: true, owned: i < 4, equipped: i === 1, preview: `file:///home/claude/NyxCloud/cosmetics/previews/emoji_${n}.png`, description: 'x' }));
    const perf = [['sodium','Sodium','Much faster rendering. The biggest FPS gain.','core',true,'installed'],['lithium','Lithium','Faster game logic, physics and mob AI.','core',true,'installed'],['ferritecore','FerriteCore','Uses noticeably less RAM.','core',true,'installed'],['immediatelyfast','ImmediatelyFast','Faster HUD, menus and text drawing.','core',true,'missing'],['entityculling','Entity Culling','Skips drawing entities hidden behind walls.','extra',true,'missing'],['modernfix','ModernFix','Faster loading and lower memory use.','extra',false,'disabled']].map(([key,name,note,tier,on,state]) => ({ key, name, note, tier, on, state }));
    window.__items = items;
    window.api = {
      state: () => ok({ settings: { accent: 0, ramMax: 4096, festive: mode, autoUpdate: true, javaPath: '', jvmArgs: '' }, accounts: [{ id: 'a', name: 'Notch', type: 'msa', selected: true }], instances: [{ id: 'i', name: 'NYX COMBAT', mcVersion: '1.21.11', modCount: 9, ramMax: 0, perfProfile: 'max' }, { id: 'j', name: 'Practice', mcVersion: '1.21.11', modCount: 3, ramMax: 6144, perfProfile: 'balanced' }], selectedInstance: 'i', servers: [{ id: 's1', name: 'My server', address: 'play.example.net' }], system: { totalMemMB: 16384, platform: 'win32', version: '2.5.0', dataDir: 'C:\\Users\\You\\AppData\\Roaming\\NyxLauncher' } }),
      onProgress() {}, onLog() {}, onGameState() {}, onUpdateState() {}, win: {}, game: { launch: () => ok(), stop: () => ok() },
      update: { state: () => ok({ state: 'ready', current: '2.5.0', version: '2.6.0', percent: 100, notes: 'Winter Event items, faster startup.' }), check: () => ok(), install: () => ok() },
      nyx: { status: () => ok({ configured: true, signedIn: true, api: 'https://x.supabase.co/functions/v1/api', username: 'Notch', email: 'n@x.pl' }),
        event: () => ok({ event: { id: 'xmas2026', name: 'NYX Winter Event', description: 'Claim the limited Emoji Head collection. It can only be claimed while the event is running - you keep it forever.', state: 'active', msLeft: 13 * 86400e3 + 5 * 3600e3 + 22 * 60e3, items: names.map((n) => 'emoji_' + n) } }),
        catalog: () => ok({ items }), news: () => ok({ items: [{ id: 2, title: 'Winter Event is live', body: 'Claim 10 limited emoji heads until January 6.', tag: 'event', createdAt: Date.now() }, { id: 1, title: 'FPS profiles', body: 'Max FPS, Balanced and Low-end profiles in Mods.', tag: 'update', createdAt: Date.now() - 864e5 * 2 }] }), claim: () => ok({ granted: [] }),
        me: () => ok({ username: 'Notch', email: 'n@x.pl', minecraft: { name: 'Notch', uuid: 'b50ad385829d3141a2167e7d7539ba7f' }, skin: null, isAdmin: false }), dashboard: () => ok({}) },
      perf: { profiles: () => ok([{ id: 'max', label: 'Max FPS', note: 'Every optimisation mod, short render distance, fast graphics, no VSync. Best for PvP.' }, { id: 'balanced', label: 'Balanced', note: 'The four core mods, normal looks, no frame limit.' }, { id: 'lowend', label: 'Low-end PC', note: 'x' }]), status: () => ok(perf), set: () => ok(perf), apply: () => ok({ status: perf, optionsWritten: 11 }) },
      mods: { search: () => ok({ hits: [], total: 0 }) }, content: { list: () => ok([]) }, servers: { list: () => ok([]) },
      diagnose: { run: () => ok({}), fix: () => ok('Memory for "NYX COMBAT" raised from 4096 MB to 6144 MB.') },
      testJava: () => ok({ ok: true, version: '21' }),
    };
  };
}
async function page(mode, scheme) {
  const ctx = await b.newContext({ viewport: { width: 1180, height: 780 }, colorScheme: scheme || 'dark' });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.addInitScript(stubs(), mode);
  await pg.goto('file://' + process.cwd() + '/src/renderer/index.html');
  await pg.waitForTimeout(1800);
  await pg.evaluate(() => document.querySelectorAll('.event-card .emojis img').forEach((im, i) => { im.src = `file:///home/claude/NyxCloud/cosmetics/previews/${['emoji_cool','emoji_happy','emoji_mad','emoji_surprised_2'][i]}.png`; }));
  return pg;
}
const shot = async (pg, name) => { await pg.waitForTimeout(700); await pg.screenshot({ path: `${OUT}/${name}.png` }); console.log('ok', name); };

let pg = await page('on');
await shot(pg, 'launcher-01-home-winter');
await pg.evaluate(() => go('event')); await shot(pg, 'launcher-02-winter-event');
await pg.evaluate(() => { S.mods.tab = 'performance'; go('mods'); }); await shot(pg, 'launcher-03-performance');
await pg.evaluate(() => go('settings')); await shot(pg, 'launcher-04-settings-updates');
await pg.evaluate(() => { S.view = 'home'; renderView(); showProblem({ id: 'ram-too-low', known: true, title: 'The game ran out of memory', explain: 'Minecraft used all the memory it was given. Giving it more usually fixes this, especially with many mods or high render distance.', detail: 'java.lang.OutOfMemoryError: Java heap space', report: 'r', fixes: [{ id: 'raise-ram', run: 'main', label: 'Give the game more memory', primary: true, hint: "Adds 2 GB, never more than 60% of your PC's RAM." }, { id: 'disable-extra-mods', run: 'main', label: 'Turn off all extra mods', hint: 'Keeps NYX COMBAT and Fabric API.' }, { id: 'retry', run: 'ui', label: 'Try again' }] }, { instanceId: 'i' }); });
await shot(pg, 'launcher-05-problem-helper');
await pg.evaluate(() => document.querySelector('#modal-root').textContent = '');
await pg.evaluate(() => { Loading.launch.show({ name: 'NYX COMBAT', version: '1.21.11', scene: Festive.scene(), onCancel() {} }); Loading.launch.progress('Downloading libraries', 0.55); });
await shot(pg, 'launcher-06-launch-loading');
await pg.context().close();

pg = await page('off', 'light');
await shot(pg, 'launcher-07-home-light-no-theme');
await pg.evaluate(() => { S.mods.tab = 'performance'; go('mods'); }); await shot(pg, 'launcher-08-performance-light');
await pg.context().close();

// boot splash
{
  const ctx = await b.newContext({ viewport: { width: 1180, height: 780 } }); const p2 = await ctx.newPage();
  await p2.addInitScript(() => { window.api = { state: () => new Promise(() => {}), onProgress() {}, onLog() {}, onGameState() {}, onUpdateState() {}, update: { state: () => Promise.resolve(null) }, nyx: { status: () => Promise.resolve({}) } }; });
  await p2.goto('file://' + process.cwd() + '/src/renderer/index.html'); await p2.waitForTimeout(700);
  await p2.evaluate(() => Loading.boot.step('Connecting to NYX...', 0.7));
  await shot(p2, 'launcher-09-startup-splash'); await ctx.close();
}
console.log('errors', JSON.stringify(errs.filter((e) => !/ERR_NAME|ERR_FILE/.test(e))));
await b.close();
