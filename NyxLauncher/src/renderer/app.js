'use strict';
// NYX Launcher UI. All DOM is built with h() (no innerHTML with dynamic data -> no injection from API text).

const ACCENTS = [
  { name: 'NyPack Blue', c: '#3d94ff', ink: '#ffffff' },
  { name: 'Crimson', c: '#e05252', ink: '#ffffff' },
  { name: 'Emerald', c: '#4fc98a', ink: '#08130d' },
  { name: 'Violet', c: '#a97bff', ink: '#ffffff' },
  { name: 'Amber', c: '#e8b04a', ink: '#17110a' },
  { name: 'White', c: '#ededed', ink: '#101012' },
];

const ICONS = {
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v8a1 1 0 001 1h12a1 1 0 001-1v-8"/><path d="M12 8c-2-4-6-4-6-1.5S10 8 12 8zm0 0c2-4 6-4 6-1.5S14 8 12 8z"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  news: '<path d="M4 5h13a2 2 0 012 2v12H6a2 2 0 01-2-2V5z"/><path d="M19 9h2v8a2 2 0 01-2 2"/><path d="M8 9h7M8 13h7M8 16h4"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  puzzle: '<path d="M10 3h4v3a2 2 0 104 0h3v5h-3a2 2 0 100 4h3v6H3v-6h3a2 2 0 100-4H3V6h3a2 2 0 104 0V3z"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 00-2-1.2L14 3h-4l-.6 2.6a7 7 0 00-2 1.2l-2.3-.9-2 3.4 2 1.5A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-.9a7 7 0 002 1.2L10 21h4l.6-2.6a7 7 0 002-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>',
};

const NAV = [
  ['home', 'Play', 'home'],
  ['instances', 'Instances', 'box'],
  ['mods', 'Mods', 'puzzle'],
  ['servers', 'Servers', 'server'],
  ['nyx', 'NYX Account', 'user'],
  ['settings', 'Settings', 'gear'],
];

const S = {
  view: 'home',
  data: null,
  game: {}, // instanceId -> 'preparing' | 'running' | 'stopped'
  progress: null,
  logs: [],
  launchedAt: {},
  stopping: {},
  showConsole: false,
  mods: { type: 'mod', query: '', sort: 'relevance', results: [], total: 0, loading: false, instance: null, tab: 'browse' },
  pings: {},
  nyx: { status: null, me: null, items: null, pending: null },
  news: { items: null, error: null, at: 0 },
  event: null,          // the Winter Event as the server reports it (+ local deadlines for the countdown)
  update: null,         // state from the auto-updater
  eventItems: null,     // catalog rows of the event (with owned/equipped when signed in)
};

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function svg(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = ICONS[name]; // constant strings only
  return s;
}

function toast(msg, kind = '', action = null) {
  const t = h('div', { class: 'toast ' + kind }, msg);
  if (action) t.append(h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn small primary', onclick: () => { t.remove(); action.run(); } }, action.label)));
  $('#toasts').append(t);
  setTimeout(() => t.remove(), action ? 12000 : kind === 'error' ? 7000 : 3500);
}

function fmt(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

function applyAccent() {
  const festiveDefault = document.body.classList.contains('xmas') && S.data.settings.accent === 0;
  const a = festiveDefault ? { c: '#ff5a52', ink: '#ffffff' } : (ACCENTS[S.data.settings.accent] || ACCENTS[0]);
  document.documentElement.style.setProperty('--accent', a.c);
  document.documentElement.style.setProperty('--accent-ink', a.ink);
}

// ---------- winter event + theme ----------
function festiveOn() {
  const mode = (S.data && S.data.settings.festive) || 'auto';
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  if (S.event) return S.event.state === 'active';
  const now = new Date(); // no server answer (offline / not connected): December until Jan 6
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);
}
function applyFestive() {
  const on = festiveOn();
  document.body.classList.toggle('xmas', on);
  if (on) { Festive.start(); Festive.lights($('#lights')); } else Festive.stop();
  if (S.data) applyAccent();
}
/** Public Storage URL of a cosmetic preview, derived from the API address the launcher was built with. */
function previewUrl(id) {
  const api = S.nyx.status && S.nyx.status.api;
  return api ? `${api.replace(/\/functions\/v1\/api$/, '')}/storage/v1/object/public/cosmetics/previews/${encodeURIComponent(id)}.png` : '';
}
async function loadEvent() {
  try {
    const { event } = await window.api.nyx.event();
    if (event) {
      const t = Date.now();
      S.event = { ...event, localEnd: t + (event.state === 'active' ? event.msLeft : 0), localStart: t + (event.state === 'upcoming' ? event.msLeft : 0) };
    } else S.event = null;
  } catch { S.event = null; }
  applyFestive();
  renderSidebar();
  if (S.view === 'home' || S.view === 'event') renderView();
}
const cdBoxes = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return [[Math.floor(t / 86400), 'days'], [Math.floor(t / 3600) % 24, 'hrs'], [Math.floor(t / 60) % 60, 'min'], [t % 60, 'sec']]
    .map(([n, l]) => h('div', null, h('b', null, String(n).padStart(2, '0')), h('small', null, l)));
};
function tickCountdowns() {
  if (!S.event) return;
  for (const el of document.querySelectorAll('[data-cd]')) {
    const ms = S.event.state === 'upcoming' ? S.event.localStart - Date.now() : S.event.localEnd - Date.now();
    el.replaceChildren(...cdBoxes(ms));
  }
}

async function reload() {
  S.data = await window.api.state();
}

async function guard(fn) {
  try {
    return await fn();
  } catch (e) {
    const input = { message: e.message || String(e), code: e.code, instanceId: S.data && S.data.selectedInstance };
    toast(input.message, 'error', await helpAction(input));
  }
}

/** A "Fix it" button for the toast, only when the problem is one the launcher recognises. */
async function helpAction(input) {
  try {
    const d = await window.api.diagnose.run({ ...input, log: [] });
    return d.known ? { label: 'Fix it', run: () => showProblem(d, input) } : null;
  } catch { return null; }
}

function sw(on, onToggle) {
  const el = h('div', { class: 'switch' + (on ? ' on' : '') });
  el.addEventListener('click', () => {
    const next = !el.classList.contains('on');
    el.classList.toggle('on', next);
    onToggle(next);
  });
  return el;
}

function modal({ title, body, confirm = 'Save', onConfirm, cancel = 'Cancel' }) {
  const root = $('#modal-root');
  const close = () => (root.textContent = '');
  const ok = h('button', { class: 'btn primary', onclick: async () => {
    const res = await onConfirm();
    if (res !== false) close();
  } }, confirm);
  const box = h('div', { class: 'modal' }, h('h2', null, title), body,
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, cancel), onConfirm ? ok : null));
  root.textContent = '';
  root.append(h('div', { class: 'overlay', onmousedown: (e) => { if (e.target.classList.contains('overlay')) close(); } }, box));
  const first = box.querySelector('input,select');
  if (first) first.focus();
  return close;
}

const inst = () => S.data.instances.find((i) => i.id === S.data.selectedInstance) || S.data.instances[0];
const account = () => S.data.accounts.find((a) => a.selected);
const head = (title, sub) => h('div', { class: 'page-head' }, h('h1', null, title), sub ? h('p', null, sub) : null, h('div', { class: 'bar' }));

// ---------- shell ----------
function renderUpdatePill() {
  const u = S.update;
  const slot = $('#update-slot');
  if (!slot) return;
  if (!u || !['available', 'downloading', 'ready'].includes(u.state)) return slot.replaceChildren();
  slot.replaceChildren(u.state === 'ready'
    ? h('button', { class: 'update-pill ready', title: 'Install the update and restart the launcher', onclick: installUpdate }, svg('play'), `Update to ${u.version}`)
    : h('div', { class: 'update-pill' }, h('span', { class: 'spin' }), u.state === 'downloading' ? `Updating ${u.percent}%` : `Update ${u.version}...`));
}
async function installUpdate() {
  try { await window.api.update.install(); } catch (e) { toast(e.message, 'error'); }
}

function renderSidebar() { // side rail: sections, then every instance, then "new"
  const acc = account();
  const items = NAV.filter(([id]) => !['instances', 'settings'].includes(id)).map(([id, label, icon]) => (id === 'mods' ? [id, 'Discover', icon] : [id, label, icon]));
  if (S.event && S.event.state !== 'ended') items.splice(1, 0, ['event', S.event.name || 'Event', 'gift']);
  const navBtn = ([id, label, icon]) => h('button', { class: S.view === id || (id === 'mods' && S.view === 'project') ? 'active' : '', title: label, 'aria-label': label, onclick: () => go(id) }, svg(icon), label,
    id === 'event' && S.event && S.event.state === 'active' && S.view !== 'event' ? h('span', { class: 'dotbadge' }) : null);
  $('#topnav').replaceChildren(...items.map(navBtn), h('hr', null),
    h('div', { class: 'rail-list' }, S.data.instances.map((i) => h('button', { class: 'rail-inst' + (S.view === 'instance' && S.openInstance === i.id ? ' active' : ''), title: `${i.name} (${i.mcVersion})`, 'aria-label': i.name, onclick: () => openInstance(i.id) }, badge(i)))),
    h('button', { class: 'rail-add', title: 'New instance', 'aria-label': 'New instance', onclick: newInstanceModal }, '+'),
    navBtn(NAV.find((n) => n[0] === 'settings')));
  $('#account-chip').replaceChildren(h('div', { class: 'account', onclick: () => go('settings') },
    acc ? h('img', { src: `https://minotar.net/avatar/${encodeURIComponent(acc.name)}/32`, alt: '' }) : h('div', { class: 'ph' }),
    h('b', null, acc ? acc.name : 'No account')));
}

function go(view) {
  S.view = view;
  document.body.dataset.view = view;
  document.body.dataset.sky = skyNow();
  try { window.api.rpcView(view); } catch { /* Discord status only */ }
  renderSidebar();
  renderView();
}

function renderView() {
  const v = $('#view');
  v.replaceChildren();
  ({ home: viewHome, event: viewEvent, instances: viewInstances, mods: viewDiscover, instance: viewInstance, project: viewProject, servers: viewServers, nyx: viewNyx, settings: viewSettings })[S.view](v);
}

// ---------- problem sheet ----------
async function reportProblem(input) {
  try {
    showProblem(await window.api.diagnose.run({ ...input, log: S.logs.slice(-300) }), input);
  } catch {
    toast(input.message || 'The game stopped unexpectedly.', 'error'); // the helper itself must never hide the error
  }
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  const ta = h('textarea', { style: 'position:fixed;opacity:0' }, text);
  document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  return Promise.resolve();
}

function showProblem(d, input) {
  const root = $('#modal-root');
  const close = () => (root.textContent = '');
  const instanceId = input.instanceId || S.data.selectedInstance;
  const status = h('div', { class: 'sheet-status' });
  const again = h('div', { style: 'display:none' }, h('button', { class: 'btn primary', onclick: () => { close(); play(instanceId); } }, 'Launch again'));
  const say = (text, bad) => { status.textContent = text; status.className = 'sheet-status ' + (bad ? 'bad' : 'ok'); };

  async function runFix(fx, btn) {
    if (fx.run === 'ui') {
      if (fx.id === 'retry') { close(); return play(instanceId); }
      if (fx.id === 'goto') { close(); return go(fx.args.view); }
      if (fx.id === 'search-mod') { close(); S.mods.tab = 'browse'; S.mods.type = 'mod'; S.mods.query = fx.args.query || ''; S.mods.results = []; return go('mods'); }
      if (fx.id === 'copy-report') { await copyText(d.report); return say('Report copied. Paste it when you ask for help.'); }
      return;
    }
    btn.disabled = true;
    try {
      say(await window.api.diagnose.fix(fx.id, { instanceId, args: fx.args, sinceMs: input.sinceMs }));
      again.style.display = '';
      await reload();
    } catch (e) {
      say(e.message, true);
    }
    btn.disabled = false;
  }

  const VERB = { retry: 'Launch', goto: 'Open', 'search-mod': 'Search', 'copy-report': 'Copy' };
  const fixRows = d.fixes.filter((fx) => fx.id !== 'copy-report').map((fx) => { // "Copy report" lives in the footer
    const btn = h('button', { class: 'btn' + (fx.primary ? ' primary' : ''), onclick: () => runFix(fx, btn) }, fx.run === 'ui' ? (VERB[fx.id] || 'Go') : 'Fix');
    return h('div', { class: 'fix-row' }, h('div', { style: 'min-width:0' }, h('b', null, fx.label), fx.hint ? h('div', { class: 'sub' }, fx.hint) : null), btn);
  });
  const box = h('div', { class: 'modal sheet' },
    h('div', { class: 'sheet-icon' + (d.known ? '' : ' unknown') }, '!'),
    h('h2', null, d.title),
    h('p', { class: 'sheet-text' }, d.explain),
    d.detail ? h('div', { class: 'sheet-detail' }, d.detail) : null,
    h('div', { class: 'fix-list' }, fixRows),
    status, again,
    h('div', { class: 'foot' },
      h('button', { class: 'btn small', onclick: async () => { await copyText(d.report); say('Report copied. It has no passwords or tokens.'); } }, 'Copy report'),
      h('button', { class: 'btn small', onclick: () => { close(); S.showConsole = true; go('home'); } }, 'Show log'),
      h('span', { style: 'flex:1' }),
      h('button', { class: 'btn', onclick: close }, 'Close')));
  root.textContent = '';
  root.append(h('div', { class: 'overlay', onmousedown: (e) => { if (e.target.classList.contains('overlay')) close(); } }, box));
}

// ---------- play ----------
async function play(id, joinAddress, world) {
  Fireworks.burst(2.2);
  Skin3D.cinematic(S.look || {}, (S.data.instances.find((x) => x.id === id) || {}).name);
  S.logs = [];
  S.launchedAt[id] = Date.now();
  S.stopping[id] = false;
  S.progress = { label: 'Starting...', pct: 0 };
  S.game[id] = 'preparing';
  const ci = S.data.instances.find((i) => i.id === id) || {};
  Loading.launch.show({ name: ci.name, version: ci.mcVersion, scene: Festive.scene(), onCancel: () => { S.stopping[id] = true; window.api.game.stop(id); } });
  if (S.view === 'home') renderView();
  try {
    await window.api.game.launch({ instanceId: id, joinAddress, world });
  } catch (e) {
    S.game[id] = 'stopped';
    Loading.launch.hide(0);
    if (S.view === 'home') renderView();
    await reportProblem({ message: e.message, code: e.code, instanceId: id, sinceMs: S.launchedAt[id] });
  }
}

function playButton(id, joinAddress, cls = 'btn primary play') {
  const st = S.game[id];
  if (st === 'running') return h('button', { class: 'btn danger play', onclick: () => { S.stopping[id] = true; window.api.game.stop(id); } }, 'STOP');
  if (S.view !== 'instance') return h('button', { class: cls, onclick: () => openInstance(id, joinAddress) }, joinAddress ? 'JOIN' : 'OPEN');
  return h('button', { class: cls, disabled: st === 'preparing', onclick: () => play(id, joinAddress) }, st === 'preparing' ? 'PREPARING...' : [svg('play'), 'PLAY']);
}

// ---------- continue / update all / what's new ----------
function continueButton() {
  const slot = h('span', null);
  window.api.game.continueInfo().then((c) => {
    if (!c) return;
    slot.replaceChildren(h('button', { class: 'btn continue', title: 'Jump back in', onclick: () => openInstance(c.instanceId, c.address) }, 'Last played: ' + c.label));
  }).catch(() => {});
  return slot;
}

function updateAllBar(id) {
  const msg = h('span', { class: 'sub' });
  const undo = h('button', { class: 'btn small', style: 'display:none', onclick: async () => { if (await guard(() => window.api.game.undoModUpdate(id))) renderView(); } }, 'Undo last update');
  window.api.game.canUndoModUpdate(id).then((yes) => { if (yes) undo.style.display = ''; }).catch(() => {});
  const btn = h('button', { class: 'btn small primary', onclick: async () => {
    btn.disabled = true; msg.textContent = 'Checking Modrinth...';
    const r = await guard(() => window.api.game.updateMods(id));
    btn.disabled = false;
    if (!r) { msg.textContent = ''; return; }
    msg.textContent = (r.updated.length ? 'Updated: ' + r.updated.join(', ') : 'Everything is up to date.') + (r.failed.length ? ' Failed: ' + r.failed.join('; ') : '');
    if (r.updated.length) undo.style.display = '';
  } }, 'Update all mods');
  return h('div', { class: 'card', style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, btn, undo, msg);
}

const WHATS_NEW = ['New Year 2027 event: animated Fireworks cape and a party hat', 'Update all mods with one button, and undo it', 'Continue: jump back into your last world or server', 'New cosmetics: Night of Nyx (animated, owner), Welcome cape, a crown for 10 hours of play'];
function showWhatsNew() {
  const v = S.data.system.version;
  if (S.data.settings.seenVersion === v) return;
  modal({ title: `What's new in ${v}`, confirm: 'Nice', cancel: 'Close', body: h('ul', null, WHATS_NEW.map((t) => h('li', null, t))), onConfirm: () => {} });
  saveSetting({ seenVersion: v });
}

// ---------- my mod files ----------
function libraryCard() {
  const body = h('div', null);
  const draw = async () => {
    const list = await window.api.library.list().catch(() => []);
    body.replaceChildren(...(list.length ? list.map((m) => h('div', { class: 'srow' },
      h('div', null, h('b', null, `${m.name} ${m.version}`), h('span', null, `${m.loader} · Minecraft ${[].concat(m.mc).join(' or ')} · ${m.file}`)),
      h('button', { class: 'btn small danger', onclick: async () => { await guard(() => window.api.library.remove(m.sha)); draw(); } }, 'Remove')))
      : [h('div', { class: 'empty' }, 'Add your jar files once - NYX picks the right one for every instance.')]));
  };
  draw();
  return h('div', { class: 'card', style: 'margin-top:18px' },
    h('div', { class: 'row', style: 'padding:0' }, h('h3', { style: 'margin:0' }, 'My mod files'),
      h('button', { class: 'btn small primary', onclick: async () => {
        const r = await guard(() => window.api.library.add());
        if (r && r.failed.length) alert('Could not read:\n' + r.failed.join('\n'));
        draw();
      } }, 'Add .jar files')), body);
}

// ---------- your character ----------
async function loadLook() {
  try {
    const st = await window.api.nyx.status();
    if (!st || !st.signedIn) return {};
    const [me, cat] = await Promise.all([window.api.nyx.me(), window.api.nyx.catalog()]);
    const user = (me && me.user) || me || {};
    const cape = ((cat && cat.items) || []).find((i) => i.slot === 'cape' && i.equipped);
    return { skin: user.skin && user.skin.url, slim: user.skin && user.skin.model === 'slim', cape: cape && cape.texture };
  } catch { return {}; }
}

const skyNow = () => { const hr = new Date().getHours(); return hr < 6 || hr >= 21 ? 'night' : hr < 9 ? 'dawn' : hr < 17 ? 'day' : 'dusk'; };

async function worldsSheet(i) {
  const close = () => wrap.remove();
  const body = h('div', { class: 'sheet' });
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, body);
  const draw = async () => {
    const ws = await guard(() => window.api.instances.worlds(i.id));
    if (!ws) return close();
    body.replaceChildren(h('div', { class: 'sect', style: 'margin-top:0' }, h('h3', null, `Worlds in ${i.name}`), h('button', { class: 'link', onclick: close }, 'Close')),
      ...(ws.length ? ws.map((w) => h('div', { class: 'card' },
        h('div', { class: 'row', style: 'padding:0' }, h('b', null, w.name), h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.instances.backupWorld(i.id, w.name))) draw(); } }, 'Back up now')),
        w.backups.map((b) => {
          const btn = h('button', { class: 'btn small', onclick: async () => {
            if (btn.textContent !== 'Sure?') { btn.textContent = 'Sure?'; return; }
            if (await guard(() => window.api.instances.restoreWorld(i.id, w.name, b.file))) draw();
          } }, 'Restore');
          return h('div', { class: 'srow' }, h('div', null, h('b', null, new Date(b.at).toLocaleString()), h('span', null, `${(b.size / 1048576).toFixed(1)} MB`)), btn);
        }))) : [h('div', { class: 'empty' }, 'No singleplayer worlds yet.')]));
  };
  document.body.appendChild(wrap);
  draw();
}

// ---------- home ----------
function greeting(name) {
  const hr = new Date().getHours();
  const part = hr < 5 ? 'Late night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name}` : part;
}

function viewHome(v) {
  const cur = inst();
  const acc = account();
  const st = S.game[cur.id];
  const select = h('select', { onchange: async (e) => { await window.api.instances.select(e.target.value); await reload(); renderView(); } },
    S.data.instances.map((i) => h('option', { value: i.id, selected: i.id === cur.id }, i.name)));
  const prog = h('div', { class: 'progress', id: 'progress-home', style: st === 'preparing' ? '' : 'display:none' }, h('i'));
  const label = h('div', { class: 'sub', id: 'progress-label-home' }, st === 'preparing' ? (S.progress ? S.progress.label : '') : (st === 'running' ? 'Game is running' : ''));

  v.append(h('div', { class: 'home-head' },
    h('div', null, h('h1', null, greeting(acc && acc.name)), h('p', null, 'Pick up where you left off.')),
    S.event && S.event.state === 'active' ? h('button', { class: 'btn event-pill', onclick: () => go('event') }, svg('gift'), S.event.name) : null));

  const hero = h('div', { class: 'hero3d' }, Skin3D.create(S.look || {}));
  loadLook().then((look) => { if (JSON.stringify(look) !== JSON.stringify(S.look || {})) { S.look = look; hero.replaceChildren(Skin3D.create(look)); } });
  document.body.dataset.view = 'home';
  document.body.dataset.sky = skyNow();
  const scenes = h('div', { class: 'scenes' }, [['dawn', 'Frozen lake'], ['day', 'Meadow'], ['dusk', 'Desert coast'], ['night', 'Cherry grove']].map(([id, label]) =>
    h('button', { class: (S.scene || skyNow()) === id ? 'on' : '', title: label, 'aria-label': label, style: `background-image:url("bg/${id}.jpg")`, onclick: () => { S.scene = id; renderView(); } })));
  v.append(h('section', { class: 'playbar sky-' + (S.scene || skyNow()) },
    scenes,
    h('div', { class: 'playbar-info' },
      h('span', { class: 'eyebrow' }, `${LOADER_NAMES[cur.loader] || 'Fabric'} ${cur.mcVersion}`),
      h('h2', null, cur.name),
      h('div', { class: 'facts' },
        h('span', null, `${cur.modCount} mods`), h('span', null, `${((cur.ramMax || S.data.settings.ramMax) / 1024).toFixed(1)} GB RAM`),
        cur.loader === 'fabric' && cur.mcVersion === '1.21.11' ? [h('span', { id: 'mod-status', class: 'pill warn' }, 'checking...'), h('span', { id: 'api-status', class: 'pill warn' }, 'checking...')] : null)),
    hero,
    h('div', { class: 'playbar-act' }, playButton(cur.id), select, continueButton()),
    h('div', { class: 'playbar-prog' }, prog, label)));

  // popular mods, straight from Modrinth
  const cards = h('div', { class: 'discover' }, [0, 1, 2, 3].map(() => h('div', { class: 'mcard ghost' })));
  v.append(h('div', { class: 'sect' }, h('h3', null, 'Popular on Modrinth'), h('button', { class: 'link', onclick: () => go('mods') }, 'Browse all')), cards);
  const fill = (hits) => cards.replaceChildren(...hits.slice(0, 4).map((m) => h('button', { class: 'mcard', onclick: () => { S.mods.tab = 'browse'; go('mods'); } },
    h('div', { class: 'cover', style: m.image ? `background-image:url("${encodeURI(m.image)}")` : '' }, m.icon ? h('img', { src: m.icon, alt: '' }) : null),
    h('div', { class: 'body' }, h('b', null, m.title), h('p', null, m.description), h('span', null, `${m.author} · ${compact(m.downloads)} downloads`)))));
  if (S.popular) fill(S.popular);
  else window.api.mods.search({ type: 'mod', sort: 'downloads', limit: 4 }).then((r) => { S.popular = r.hits; fill(r.hits); })
    .catch(() => cards.replaceChildren(h('div', { class: 'empty' }, 'Modrinth is not reachable right now.')));

  // servers (real ping) and playtime (measured by this launcher)
  const servers = (S.data.servers || []).slice(0, 4);
  const list = h('div', { class: 'panel' }, servers.length ? servers.map((sv) => {
    const state = h('span', { class: 'ping' }, '...');
    window.api.servers.ping(sv.address).then((r) => {
      const on = r && (r.online === true || (r.players && r.online !== false));
      state.className = 'ping ' + (on ? 'on' : 'off');
      state.textContent = on ? `${r.players && r.players.online != null ? r.players.online : r.players || 0} online` : 'offline';
    }).catch(() => { state.className = 'ping off'; state.textContent = 'offline'; });
    return h('div', { class: 'srow' }, h('div', null, h('b', null, sv.name), h('span', null, sv.address)), state, playButton(cur.id, sv.address, 'btn small play'));
  }) : h('div', { class: 'empty' }, 'No saved servers yet.', h('button', { class: 'btn small', onclick: () => go('servers') }, 'Add a server')));

  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d; });
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const mins = days.map((d) => (S.data.playtime || {})[key(d)] || 0);
  const max = Math.max(60, ...mins), total = mins.reduce((a, b) => a + b, 0);
  const chart = h('div', { class: 'panel playtime' },
    h('div', { class: 'total' }, h('b', null, total >= 60 ? `${Math.floor(total / 60)} h ${total % 60} min` : `${total} min`), h('span', null, 'last 7 days')),
    h('div', { class: 'bars' }, days.map((d, i) => h('div', { class: 'bar', title: `${mins[i]} min` }, h('i', { style: `height:${Math.max(3, Math.round(mins[i] / max * 100))}%` }), h('span', null, d.toLocaleDateString('en', { weekday: 'short' }))))));

  v.append(h('div', { class: 'duo' },
    h('div', null, h('div', { class: 'sect' }, h('h3', null, 'Servers'), h('button', { class: 'link', onclick: () => go('servers') }, 'Manage')), list),
    h('div', null, h('div', { class: 'sect' }, h('h3', null, 'Your playtime')), chart)));

  v.append(h('div', { class: 'card news-card', id: 'news-card' }, h('h3', null, 'News'), h('div', { id: 'news-body' })),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: 'padding:0' }, h('h3', { style: 'margin:0' }, 'Game console'),
        h('button', { class: 'btn small', onclick: () => { S.showConsole = !S.showConsole; renderView(); } }, S.showConsole ? 'Hide' : 'Show')),
      S.showConsole ? h('div', { class: 'console', id: 'console' }, S.logs.join('\n')) : null));
  if (!S.nyx.status) window.api.nyx.status().then((s2) => { S.nyx.status = s2; }).catch(() => {});
  updateProgress();
  renderNews();
  loadNews();
  const c = $('#console');
  if (c) c.scrollTop = c.scrollHeight;
  if (cur.loader === 'fabric' && cur.mcVersion === '1.21.11') fillModStatus(cur.id);
}

const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0));

function eventCard() {
  const e = S.event;
  const rot = [-10, -3, 6, 12];
  const pics = ['emoji_cool', 'emoji_happy', 'emoji_mad', 'emoji_surprised_2'].map((id, i) => h('img', { src: previewUrl(id), alt: '', style: `--r:${rot[i]}deg`, onerror: (ev) => ev.target.remove() }));
  const active = e.state === 'active';
  return h('div', { class: 'card event-card' },
    h('h3', null, active ? 'Limited event' : e.state === 'upcoming' ? 'Coming soon' : 'Event ended'),
    h('div', { class: 'big' }, e.name),
    h('p', null, active ? `Claim ${e.items.length} limited Emoji heads. Only while the event runs.` : e.state === 'upcoming' ? 'Starts in:' : 'Thanks for playing! Owners keep their items.'),
    e.state !== 'ended' ? h('div', { class: 'cd', 'data-cd': '1' }, ...cdBoxes(active ? e.localEnd - Date.now() : e.localStart - Date.now())) : null,
    e.state !== 'ended' ? h('button', { class: 'btn', onclick: () => go('event') }, active ? 'Open Winter Event' : 'Preview') : null,
    h('div', { class: 'emojis' }, pics));
}

// ---------- Winter Event page ----------
function viewEvent(v) {
  const e = S.event;
  if (!e) return v.append(h('div', { class: 'empty' }, 'No event is running right now.'));
  const signedIn = !!(S.nyx.status && S.nyx.status.signedIn);
  const grid = h('div', { class: 'collection' });
  const claimBtn = h('button', { class: 'btn claim', disabled: true }, 'Loading...');
  const status = h('div', { class: 'sub', style: 'margin-top:10px;color:rgba(255,255,255,.85)' });

  v.append(
    h('div', { class: 'event-hero' },
      h('h1', null, e.name),
      h('p', null, e.description),
      e.state !== 'ended' ? h('div', { class: 'cd', 'data-cd': '1' }, ...cdBoxes(e.state === 'active' ? e.localEnd - Date.now() : e.localStart - Date.now())) : null,
      claimBtn, status),
    grid);

  async function draw() {
    let items = [];
    try { items = (await window.api.nyx.catalog()).items.filter((it) => it.event === e.id); } catch (err) { status.textContent = err.message; }
    S.eventItems = items;
    const owned = items.filter((it) => it.owned).length;
    const all = items.length || e.items.length;
    if (e.state === 'ended') { claimBtn.textContent = 'Event ended'; claimBtn.disabled = true; }
    else if (e.state === 'upcoming') { claimBtn.textContent = 'Not started yet'; claimBtn.disabled = true; }
    else if (!signedIn) { claimBtn.textContent = 'Sign in to claim'; claimBtn.disabled = false; claimBtn.onclick = () => go('nyx'); }
    else if (owned >= all && all > 0) { claimBtn.textContent = 'All claimed'; claimBtn.disabled = true; }
    else {
      claimBtn.textContent = `Claim all ${all}`; claimBtn.disabled = false;
      claimBtn.onclick = async () => {
        claimBtn.disabled = true;
        const r = await guard(() => window.api.nyx.claim(e.id));
        if (r) { toast(r.granted.length ? `Claimed ${r.granted.length} items!` : 'Already claimed.', 'ok'); await draw(); } else claimBtn.disabled = false;
      };
    }
    status.textContent = signedIn ? `${owned} of ${all} collected` : 'You need a NYX account to claim the items.';
    grid.replaceChildren(...items.map((it) => {
      const equipped = it.equipped === true;
      const action = !it.owned ? h('span', { class: 'pill warn' }, e.state === 'active' ? 'Claim to unlock' : 'Missed')
        : equipped ? h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.nyx.unequip(it.slot))) draw(); } }, 'Unequip')
          : h('button', { class: 'btn small primary', onclick: async () => { if (await guard(() => window.api.nyx.equip(it.id))) draw(); } }, 'Equip');
      return h('div', { class: 'coll-item' + (it.owned ? '' : ' locked'), style: equipped ? 'box-shadow:0 0 0 2px var(--accent)' : '' },
        h('span', { class: 'ltd' }, 'LIMITED'),
        h('div', { class: 'pic' }, h('img', { src: it.preview, alt: it.name })),
        h('b', null, it.name),
        h('div', { class: 'meta' }, h('span', { class: 'rar ' + it.rarity }, it.rarity), action));
    }));
    if (!items.length) grid.replaceChildren(h('div', { class: 'empty', style: 'grid-column:1/-1' }, 'The collection could not be loaded.'));
  }
  draw();
  tickCountdowns();
}

// ---------- news (Home) ----------
const NEWS_TAGS = { update: 'UPDATE', launch: 'LAUNCH', event: 'EVENT', fix: 'FIX' };
function renderNews() {
  const box = $('#news-body');
  if (!box) return;
  const n = S.news;
  if (n.items === null && !n.error) return box.replaceChildren(h('div', { class: 'skeleton' }), h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton' }));
  if (n.error) return box.replaceChildren(h('div', { class: 'sub news-empty' }, n.error));
  if (!n.items.length) return box.replaceChildren(h('div', { class: 'sub news-empty' }, 'No news yet.'));
  box.replaceChildren(...n.items.slice(0, 3).map((it) => h('article', { class: 'news-row' },
    h('div', { class: 'news-top' }, h('span', { class: 'ntag ' + (NEWS_TAGS[it.tag] ? it.tag : 'update') }, NEWS_TAGS[it.tag] || 'UPDATE'),
      h('small', null, it.createdAt ? new Date(it.createdAt).toLocaleDateString() : '')),
    h('b', null, it.title), h('p', null, it.body))));
}
async function loadNews() {
  if (S.news.items && Date.now() - S.news.at < 5 * 60 * 1000) return; // cached for 5 minutes
  try {
    const r = await window.api.nyx.news(5);
    S.news = { items: r.items || [], error: null, at: Date.now() };
  } catch (e) {
    S.news = { items: null, error: e.code === 'not_configured' ? 'News need the NYX server (not available in this build).' : 'News unavailable right now.', at: 0 };
  }
  if (S.view === 'home') renderNews();
}

async function fillModStatus(id) {
  try {
    const mods = await window.api.content.list(id, 'mod');
    const set = (sel, ok, text) => { const el = $(sel); if (el) { el.className = 'pill ' + (ok ? 'ok' : 'warn'); el.textContent = text; } };
    const nyx = mods.find((m) => /nyx/i.test(m.file));
    const api = mods.find((m) => /fabric-api/i.test(m.file));
    set('#mod-status', !!nyx && nyx.enabled, nyx ? (nyx.enabled ? 'Installed' : 'Disabled') : 'Added on PLAY');
    set('#api-status', !!api && api.enabled, api ? (api.enabled ? 'Installed' : 'Disabled') : 'Added on PLAY');
  } catch { /* UI only */ }
}

function updateProgress() {
  const bar = $('#progress i');
  const lab = $('#progress-label');
  if (bar && S.progress) bar.style.width = Math.round((S.progress.pct || 0) * 100) + '%';
  if (lab && S.progress && S.game[(inst() || {}).id] === 'preparing') lab.textContent = `${S.progress.label} ${Math.round((S.progress.pct || 0) * 100)}%`;
}

// ---------- instances ----------
function viewInstances(v) {
  v.append(head('Instances', 'Separate game folders with their own mods, saves and options.'),
    h('div', { style: 'margin-bottom:14px' }, h('button', { class: 'btn primary', onclick: newInstanceModal }, '+ New instance'), ' ',
      h('button', { class: 'btn', onclick: async () => { const r = await guard(() => window.api.instances.importPack()); if (r) { await reload(); renderView(); } } }, 'Import .mrpack')));
  const cards = S.data.instances.map((i) => h('div', { class: 'card inst' + (i.id === S.data.selectedInstance ? ' sel' : '') },
    h('div', null, h('h4', null, i.name), h('div', { class: 'meta' }, `${LOADER_NAMES[i.loader] || 'Fabric'} ${i.mcVersion} · ${i.modCount} mods · ${i.ramMax ? i.ramMax + ' MB' : 'default RAM'}`)),
    h('div', { class: 'actions' },
      playButton(i.id, null, 'btn primary play small'),
      h('button', { class: 'btn small', onclick: async () => { await window.api.instances.select(i.id); await reload(); renderView(); } }, 'Select'),
      h('button', { class: 'btn small', onclick: () => window.api.instances.openFolder(i.id) }, 'Folder'),
      h('button', { class: 'btn small', onclick: () => guard(() => window.api.instances.exportPack(i.id)) }, 'Export'),
      h('button', { class: 'btn small', onclick: () => worldsSheet(i) }, 'Worlds'),
      h('button', { class: 'btn small', onclick: () => editInstanceModal(i) }, 'Edit'),
      S.data.instances.length > 1 ? h('button', { class: 'btn small danger', onclick: () => deleteInstance(i) }, 'Delete') : null)));
  v.append(h('div', { class: 'grid gauto' }, cards));
  v.append(libraryCard());
}

const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

function newInstanceModal() {
  const name = h('input', { type: 'text', placeholder: 'My instance', maxlength: '40' });
  const ram = h('input', { type: 'text', placeholder: 'Default (see Settings)' });
  const version = h('select', null, h('option', { value: '1.21.11' }, '1.21.11'));
  const loader = h('select', null, Object.entries(LOADER_NAMES).map(([v, l]) => h('option', { value: v, selected: v === 'fabric' }, l)));
  const snaps = h('input', { type: 'checkbox', style: 'width:auto;margin-right:8px' });
  const note = h('p', { style: 'color:var(--dim);font-size:12px' });
  let all = [];
  const fill = () => {
    const picked = version.value;
    const list = all.filter((v) => snaps.checked || v.type === 'release');
    if (!list.length) return;
    version.replaceChildren(...list.map((v) => h('option', { value: v.id }, v.id)));
    version.value = list.some((v) => v.id === picked) ? picked : list[0].id;
    hint();
  };
  const hint = () => {
    note.textContent = version.value === '1.21.11' && loader.value === 'fabric' ? 'Includes the NYX client and performance mods.'
      : 'Without the NYX client. Your own Minecraft skin still works.';
  };
  version.addEventListener('change', hint); loader.addEventListener('change', hint); snaps.addEventListener('change', fill);
  hint();
  window.api.instances.versions().then((r) => { all = r.versions; fill(); }).catch(() => { note.textContent = 'Could not load the version list - check your internet connection.'; });
  modal({ title: 'New instance', confirm: 'Create',
    body: h('div', null, h('label', null, 'Name'), name, h('label', null, 'Minecraft version'), version,
      h('label', { style: 'display:flex;align-items:center' }, snaps, 'Show snapshots and old versions'), h('label', null, 'Mod loader'), loader, note,
      h('label', null, 'Memory in MB (optional)'), ram),
    onConfirm: async () => {
      const r = await guard(() => window.api.instances.create({ name: name.value || `${LOADER_NAMES[loader.value]} ${version.value}`, ramMax: Number(ram.value) || 0, mcVersion: version.value, loader: loader.value }));
      if (!r) return false;
      await reload(); renderView();
    } });
}

function editInstanceModal(i) {
  const name = h('input', { type: 'text', value: i.name, maxlength: '40' });
  const ram = h('input', { type: 'text', value: i.ramMax || '', placeholder: 'Default (see Settings)' });
  modal({ title: 'Edit instance', body: h('div', null, h('label', null, 'Name'), name, h('label', null, 'Memory in MB (empty = default)'), ram),
    onConfirm: async () => {
      const r = await guard(() => window.api.instances.update(i.id, { name: name.value, ramMax: Number(ram.value) || 0 }));
      if (!r) return false;
      await reload(); renderView();
    } });
}

function deleteInstance(i) {
  modal({ title: 'Delete instance', confirm: 'Delete', body: h('p', null, `Delete "${i.name}" with all its mods and worlds? This cannot be undone.`),
    onConfirm: async () => {
      const r = await guard(() => window.api.instances.remove(i.id));
      if (!r) return false;
      await reload(); renderView();
    } });
}

// ---------- mods (Modrinth) ----------
const TYPE_LABEL = { mod: 'Mods', resourcepack: 'Resource packs', shader: 'Shaders' };
let searchTimer = null;

function viewMods(v) {
  const M = S.mods;
  if (!M.instance || !S.data.instances.some((i) => i.id === M.instance)) M.instance = S.data.selectedInstance;
  const target = S.data.instances.find((i) => i.id === M.instance);

  v.append(head('Mods', 'Browse Modrinth - filtered for the version and loader of the chosen instance.'));
  v.append(h('div', { class: 'toolbar', style: 'margin-bottom:0' },
    h('div', { class: 'tabs', style: 'margin:0' },
      ['browse', 'installed', 'performance'].map((t) => h('button', { class: 'tab' + (M.tab === t ? ' active' : ''), onclick: () => { M.tab = t; renderView(); } }, t === 'browse' ? 'Browse Modrinth' : t === 'installed' ? 'Installed' : 'Performance'))),
    h('span', { style: 'flex:1' }),
    h('select', { style: 'width:200px;flex:none', onchange: (e) => { M.instance = e.target.value; renderView(); } },
      S.data.instances.map((i) => h('option', { value: i.id, selected: i.id === M.instance }, 'Instance: ' + i.name)))));
  v.append(h('div', { style: 'height:16px' }));

  if (M.tab === 'performance') return viewPerformance(v, target);

  v.append(h('div', null, h('div', { class: 'tabs' }, Object.entries(TYPE_LABEL).map(([t, label]) =>
    h('button', { class: 'tab' + (M.type === t ? ' active' : ''), onclick: () => { M.type = t; M.results = []; M.total = 0; renderView(); if (M.tab === 'browse') runSearch(true); } }, label)))));

  if (M.tab === 'installed') { v.append(updateAllBar(target.id || target)); return viewInstalled(v, target); }

  const input = h('input', { type: 'search', placeholder: `Search ${TYPE_LABEL[M.type].toLowerCase()}...`, value: M.query, oninput: (e) => {
    M.query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(true), 350);
  } });
  const sort = h('select', { onchange: (e) => { M.sort = e.target.value; runSearch(true); } },
    [['relevance', 'Relevance'], ['downloads', 'Downloads'], ['follows', 'Follows'], ['newest', 'Newest'], ['updated', 'Recently updated']]
      .map(([val, label]) => h('option', { value: val, selected: M.sort === val }, label)));
  v.append(h('div', { class: 'toolbar' }, input, sort), h('div', { id: 'results' }));
  renderResults();
  if (!M.results.length && !M.loading) runSearch(true);
}

async function runSearch(reset) {
  const M = S.mods;
  if (M.loading) return;
  M.loading = true;
  if (reset) { M.results = []; M.total = 0; }
  renderResults();
  try {
    const res = await window.api.mods.search({ query: M.query, type: M.type, sort: M.sort, offset: M.results.length, instanceId: M.instance });
    M.results = M.results.concat(res.hits);
    M.total = res.total;
  } catch (e) {
    toast('Modrinth: ' + e.message, 'error');
  }
  M.loading = false;
  renderResults();
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const M = S.mods;
  const target = S.data.instances.find((i) => i.id === M.instance);
  const installedIds = new Set(((target && target.installed) || []).map((r) => r.projectId));
  box.replaceChildren();
  if (!M.results.length && !M.loading) box.append(h('div', { class: 'empty' }, 'No results.'));
  for (const p of M.results) {
    const isIn = installedIds.has(p.id);
    const btn = h('button', { class: 'btn small' + (isIn ? '' : ' primary'), disabled: isIn, onclick: () => installProject(p, btn) }, isIn ? 'Installed' : 'Install');
    box.append(h('div', { class: 'item' },
      p.icon ? h('img', { src: p.icon, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
      h('div', { class: 'body' }, h('b', null, p.title), ' ', h('span', null, `by ${p.author} · ${fmt(p.downloads)} downloads`),
        h('div', { class: 'desc' }, p.description)),
      h('button', { class: 'btn small', onclick: () => window.api.openExternal('https://modrinth.com/project/' + p.slug) }, 'Page'),
      btn));
  }
  if (M.loading) box.append(h('div', { class: 'empty' }, 'Loading...'));
  else if (M.results.length < M.total) box.append(h('div', { style: 'text-align:center;margin:12px' }, h('button', { class: 'btn', onclick: () => runSearch(false) }, 'Load more')));
}

async function installProject(p, btn) {
  const M = S.mods;
  btn.disabled = true;
  btn.textContent = 'Installing...';
  try {
    const done = await window.api.mods.install(M.instance, p.id, M.type);
    const failed = done.filter((d) => d.error);
    toast(`Installed ${p.title}` + (done.length > 1 ? ` (+${done.length - 1} dependencies)` : ''), 'ok');
    failed.forEach((f) => toast(`Dependency failed: ${f.title} - ${f.error}`, 'error'));
    await reload();
    renderResults();
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
    btn.textContent = 'Install';
  }
}

function viewPerformance(v, target) {
  if (!target) return v.append(h('div', { class: 'empty' }, 'No instance selected.'));
  const box = h('div', null, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  v.append(h('p', { class: 'sub', style: 'margin:0 0 14px;color:var(--dim)' },
    'Pick a profile, or switch single mods below. Mods are downloaded from Modrinth the next time you press PLAY. Turning one off keeps its file (renamed .disabled).'), box);
  let profiles = [];
  let current = target.perfProfile || 'custom';
  let list = [];
  const stateInfo = (x) => x.state === 'installed' ? h('span', { class: 'pill ok' }, 'Installed')
    : x.state === 'disabled' ? h('span', { class: 'pill warn' }, 'Off')
      : x.on ? h('span', { class: 'pill warn' }, 'Installs on next PLAY') : null;

  async function choose(id) {
    try {
      const r = await window.api.perf.apply(target.id, id, false);
      current = id; list = r.status; await reload(); draw();
      toast(`Profile "${profiles.find((p) => p.id === id).label}" set. Press PLAY to download the mods.`, 'ok');
    } catch (e) { toast(e.message, 'error'); }
  }
  function applyVideo() {
    const p = profiles.find((x) => x.id === current);
    if (!p) return toast('Pick a profile first.', 'error');
    modal({ title: 'Apply video settings?', confirm: 'Apply', body: h('p', { style: 'color:var(--dim);margin:0' },
      `This changes render distance, clouds, particles and a few more options for "${target.name}" to the "${p.label}" values. Everything else in options.txt stays, and your old file is saved as options.txt.nyxbak. Close the game first.`),
      onConfirm: async () => {
        try { const r = await window.api.perf.apply(target.id, current, true); toast(`${r.optionsWritten} video settings written.`, 'ok'); }
        catch (e) { toast(e.message, 'error'); return false; }
      } });
  }
  function draw() {
    const note = (profiles.find((p) => p.id === current) || {}).note || 'You changed single mods, so this is a custom set-up.';
    box.replaceChildren(
      h('div', { class: 'card' }, h('h3', null, 'Profile'),
        h('div', { class: 'tabs', style: 'margin-bottom:10px' }, profiles.map((p) => h('button', { class: 'tab' + (current === p.id ? ' active' : ''), onclick: () => choose(p.id) }, p.label))),
        h('div', { class: 'sub', style: 'margin-bottom:6px' }, note),
        h('div', { class: 'row' },
          h('div', { style: 'min-width:0' }, h('b', null, 'Video settings'), h('div', { class: 'sub' }, 'Render distance, clouds, particles, VSync and more. Saved to this instance only.')),
          h('button', { class: 'btn small', onclick: applyVideo }, 'Apply'))),
      ...[['core', 'Recommended'], ['extra', 'Extra']].map(([tier, title]) =>
        h('div', { class: 'card' }, h('h3', null, title), list.filter((x) => x.tier === tier).map((x) =>
          h('div', { class: 'row' },
            h('div', { style: 'min-width:0' }, h('b', null, x.name + ' '), stateInfo(x), h('div', { class: 'sub' }, x.note)),
            sw(x.on, async (on) => {
              try { list = await window.api.perf.set(target.id, x.key, on); current = 'custom'; await reload(); draw(); } catch (e) { toast(e.message, 'error'); renderView(); }
            }))))));
  }
  Promise.all([window.api.perf.profiles(), window.api.perf.status(target.id)])
    .then(([p, st]) => { profiles = p; list = st; draw(); })
    .catch((e) => box.replaceChildren(h('div', { class: 'empty' }, e.message)));
}

async function viewInstalled(v, target) {
  const M = S.mods;
  const holder = h('div');
  v.append(holder);
  const list = await guard(() => window.api.content.list(M.instance, M.type)) || [];
  const draw = (items) => {
    holder.replaceChildren();
    if (!items.length) holder.append(h('div', { class: 'empty' }, `No ${TYPE_LABEL[M.type].toLowerCase()} installed in "${target ? target.name : ''}".`));
    for (const f of items) {
      holder.append(h('div', { class: 'item' },
        h('div', { class: 'ph' }),
        h('div', { class: 'body' }, h('b', null, f.title), h('div', { class: 'desc' }, f.file)),
        sw(f.enabled, async () => { const r = await guard(() => window.api.content.toggle(M.instance, M.type, f.file)); if (r) draw(r); }),
        h('button', { class: 'btn small danger', onclick: async () => { const r = await guard(() => window.api.content.remove(M.instance, M.type, f.file)); if (r) { await reload(); draw(r); } } }, 'Remove')));
    }
  };
  draw(list);
}

// ---------- servers ----------
function stripCodes(s) { return String(s || '').replace(/§./g, ''); }

function viewServers(v) {
  v.append(head('Servers', 'Your saved servers with live status. Join starts the selected instance directly on the server.'),
    h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', onclick: () => serverModal() }, '+ Add server'),
      h('button', { class: 'btn', onclick: () => pingAll() }, 'Refresh'), h('span', { style: 'flex:1' })),
    h('div', { id: 'server-list' }));
  renderServers();
  pingAll();
}

function renderServers() {
  const box = $('#server-list');
  if (!box) return;
  box.replaceChildren();
  const servers = S.data.servers;
  if (!servers.length) box.append(h('div', { class: 'empty' }, 'No servers yet. Click "Add server".'));
  servers.forEach((s, idx) => {
    const p = S.pings[s.address];
    const online = p && p.online;
    box.append(h('div', { class: 'item' },
      h('span', { class: 'dot ' + (p ? (online ? 'on' : 'off') : '') }),
      h('div', { class: 'body' }, h('b', null, s.name), ' ', h('span', null, s.address),
        h('div', { class: 'desc' }, !p ? 'Checking...' : online ? `${stripCodes(p.motd) || 'Online'}` : `Offline (${p.error || 'no response'})`)),
      online ? h('span', { class: 'pill ok' }, `${p.players}/${p.max}${p.latency != null ? ' · ' + p.latency + ' ms' : ''}`) : null,
      h('button', { class: 'btn small primary', onclick: () => play(S.data.selectedInstance, s.address) }, 'Join'),
      h('button', { class: 'btn small', onclick: () => serverModal(idx) }, 'Edit'),
      h('button', { class: 'btn small danger', onclick: () => saveServers(S.data.servers.filter((_, i) => i !== idx)) }, 'Delete')));
  });
}

async function saveServers(list) {
  const saved = await guard(() => window.api.servers.save(list));
  if (saved) { S.data.servers = saved; renderServers(); pingAll(); }
}

function pingAll() {
  for (const s of S.data.servers) {
    window.api.servers.ping(s.address).then((r) => { S.pings[s.address] = r; if (S.view === 'servers') renderServers(); }).catch(() => {});
  }
}

function serverModal(idx) {
  const cur = idx != null ? S.data.servers[idx] : { name: '', address: '' };
  const name = h('input', { type: 'text', value: cur.name, placeholder: 'My server', maxlength: '40' });
  const addr = h('input', { type: 'text', value: cur.address, placeholder: 'play.example.com', maxlength: '100' });
  modal({ title: idx != null ? 'Edit server' : 'Add server', body: h('div', null, h('label', null, 'Name'), name, h('label', null, 'Address'), addr),
    onConfirm: async () => {
      if (!name.value.trim() || !addr.value.trim()) { toast('Name and address are required.', 'error'); return false; }
      const list = S.data.servers.slice();
      const entry = { name: name.value.trim(), address: addr.value.trim() };
      if (idx != null) list[idx] = entry; else list.push(entry);
      await saveServers(list);
    } });
}


// ---------- NYX account (skins, cosmetics) ----------
function drawSkinFront(canvas, img, scale) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const legacy = img.naturalHeight === 32;
  const px = (sx, sy, sw, sh, dx, dy, flip) => {
    ctx.save();
    if (flip) { ctx.translate((dx + sw) * scale, dy * scale); ctx.scale(-1, 1); ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw * scale, sh * scale); }
    else ctx.drawImage(img, sx, sy, sw, sh, dx * scale, dy * scale, sw * scale, sh * scale);
    ctx.restore();
  };
  px(8, 8, 8, 8, 4, 0); px(20, 20, 8, 12, 4, 8); px(44, 20, 4, 12, 0, 8); px(4, 20, 4, 12, 4, 20);
  if (legacy) { px(44, 20, 4, 12, 12, 8, true); px(4, 20, 4, 12, 8, 20, true); }
  else { px(36, 52, 4, 12, 12, 8); px(20, 52, 4, 12, 8, 20); }
  px(40, 8, 8, 8, 4, 0);
  if (!legacy) { px(20, 36, 8, 12, 4, 8); px(44, 36, 4, 12, 0, 8); px(52, 52, 4, 12, 12, 8); px(4, 36, 4, 12, 4, 20); px(4, 52, 4, 12, 8, 20); }
}

async function viewNyx(v) {
  v.append(head('NYX Account', 'Custom skin and cosmetics, shown to other NYX players.'));
  const holder = h('div');
  v.append(holder);
  const N = S.nyx;
  try { N.status = await window.api.nyx.status(); } catch (e) { toast(e.message, 'error'); return; }
  if (!N.status.configured) {
    return holder.append(h('div', { class: 'card', style: 'max-width:520px' }, h('h3', null, 'NYX server not set up'),
      h('p', { style: 'margin:0 0 10px;color:var(--dim)' }, 'This build of the launcher is not connected to the NYX server yet.'),
      h('button', { class: 'btn primary', onclick: () => go('settings') }, 'Open Settings')));
  }
  if (!N.status.signedIn) return nyxSignedOut(holder);
  try {
    N.me = await window.api.nyx.me();
  } catch (e) {
    if (e.code === 'no_profile') return nyxChooseName(holder);
    toast(e.message, 'error');
    return nyxSignedOut(holder);
  }
  nyxDashboard(holder);
}

const labelStyle = 'display:block;margin:10px 0 5px;color:var(--dim);font-size:12px';

function nyxChooseName(box) {
  const user = h('input', { type: 'text', placeholder: 'Username (3-16 characters)', maxlength: '16' });
  box.append(h('div', { class: 'card', style: 'max-width:420px' }, h('h3', null, 'Choose your username'),
    h('p', { style: 'margin:0 0 10px;color:var(--dim);font-size:12px' }, 'Letters, digits or underscore. It cannot be changed later.'), user,
    h('div', { style: 'display:flex;gap:8px;margin-top:12px' },
      h('button', { class: 'btn primary', onclick: async () => { if (await guard(() => window.api.nyx.init(user.value.trim()))) renderView(); } }, 'Continue'),
      h('button', { class: 'btn', onclick: async () => { await guard(() => window.api.nyx.logout()); renderView(); } }, 'Sign out'))));
}

function nyxSignedOut(box) {
  // The password is only ever typed on the NYX website (or the Discord/Google/GitHub login it offers), never in the launcher.
  const btn = h('button', { class: 'btn primary', style: 'width:100%;padding:12px 0;font-size:15px' }, 'Sign in with browser');
  const wait = h('div', { style: 'display:none;margin-top:12px;text-align:center;color:var(--dim);font-size:13px' },
    'Waiting for the browser... finish signing in there. ',
    h('button', { class: 'btn small', style: 'margin-left:6px', onclick: () => window.api.nyx.browserCancel() }, 'Cancel'));
  btn.addEventListener('click', async () => {
    btn.disabled = true; wait.style.display = '';
    const r = await guard(() => window.api.nyx.browserLogin());
    btn.disabled = false; wait.style.display = 'none';
    if (r) renderView();
  });
  box.append(h('div', { class: 'card', style: 'max-width:420px' }, h('h3', null, 'NYX account'),
    h('p', { style: 'color:var(--dim);font-size:13px;margin:0 0 16px' }, 'Sign in on the NYX website - your password never goes through the launcher.'),
    btn, wait,
    h('p', { style: 'color:var(--dim);font-size:12.5px;text-align:center;margin:16px 0 0' }, 'No account yet? ',
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); window.api.openExternal('https://nyxlauncher.gt.tc/account.html'); } }, 'Create one on the website'), ' and then sign in here.')));
}

function nyxDashboard(box) {
  const me = S.nyx.me;
  const mc = me.minecraft;

  // profile + link
  const profile = h('div', { class: 'card' }, h('h3', null, 'Profile'),
    h('div', { class: 'row', style: 'padding-top:0' }, 'NYX username', h('b', null, me.username)),
    h('div', { class: 'row' }, 'Minecraft account', mc ? h('span', null, h('b', null, mc.name), ' ', h('span', { class: 'pill ok' }, 'linked')) : h('span', { class: 'pill warn' }, 'not linked')),
    h('div', { style: 'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap' },
      mc ? h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.nyx.unlink())) renderView(); } }, 'Unlink')
        : h('button', { class: 'btn primary small', onclick: async () => {
          toast('Verifying with Mojang...');
          const r = await guard(() => window.api.nyx.link());
          if (r) { toast('Minecraft account linked: ' + r.minecraft.name, 'ok'); renderView(); }
        } }, 'Link Minecraft account'),
      h('button', { class: 'btn small danger', onclick: async () => { await guard(() => window.api.nyx.logout()); renderView(); } }, 'Sign out')),
    !mc ? h('p', { style: 'color:var(--dim);font-size:12px;margin:10px 0 0' }, 'Needs a Microsoft account selected in Settings. Offline accounts cannot be linked.') : null);

  // skin
  const canvas = h('canvas', { width: '128', height: '256', style: 'background:#0f0f0f;border:1px solid var(--line);border-radius:10px;image-rendering:pixelated' });
  if (me.skin) { const im = new Image(); im.onload = () => drawSkinFront(canvas, im, 8); im.src = me.skin.url; }
  const model = h('select', null, h('option', { value: 'classic' }, 'Classic (4 px arms)'), h('option', { value: 'slim' }, 'Slim (3 px arms)'));
  if (me.skin) model.value = me.skin.model;
  const file = h('input', { type: 'file', accept: 'image/png' });
  const save = h('button', { class: 'btn primary small', disabled: true }, 'Save skin');
  file.addEventListener('change', () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 24 * 1024) return toast('Skin file is too large (max 24 KB).', 'error');
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        if (im.naturalWidth !== 64 || ![64, 32].includes(im.naturalHeight)) return toast(`Skin must be 64x64 or 64x32 (this is ${im.naturalWidth}x${im.naturalHeight}).`, 'error');
        S.nyx.pending = fr.result;
        drawSkinFront(canvas, im, 8);
        save.disabled = false;
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(f);
  });
  save.addEventListener('click', async () => {
    if (!S.nyx.pending) return;
    save.disabled = true;
    const r = await guard(() => window.api.nyx.uploadSkin(S.nyx.pending, model.value));
    if (r) { S.nyx.pending = null; toast('Skin saved.', 'ok'); renderView(); } else save.disabled = false;
  });
  const skin = h('div', { class: 'card' }, h('h3', null, 'Custom skin'),
    h('div', { style: 'display:flex;gap:18px;flex-wrap:wrap' }, canvas,
      h('div', { style: 'flex:1;min-width:220px' },
        h('p', { style: 'margin:0 0 8px;color:var(--dim);font-size:12px' }, '64x64 (or 64x32) PNG, up to 24 KB.'),
        file, h('div', { style: 'height:8px' }), model,
        h('div', { style: 'display:flex;gap:8px;margin-top:12px' }, save,
          me.skin ? h('button', { class: 'btn small danger', onclick: async () => { if (await guard(() => window.api.nyx.removeSkin())) renderView(); } }, 'Remove') : null))));

  // redeem + wardrobe
  const code = h('input', { type: 'text', placeholder: 'NYX-XXXXX-XXXXX', style: 'max-width:240px' });
  const redeem = h('div', { class: 'card' }, h('h3', null, 'Redeem a code'),
    h('div', { style: 'display:flex;gap:8px' }, code,
      h('button', { class: 'btn', onclick: async () => {
        const r = await guard(() => window.api.nyx.redeem(code.value));
        if (r) { toast('Unlocked: ' + r.cosmetic, 'ok'); renderView(); }
      } }, 'Redeem')));
  const wardrobe = h('div', { class: 'card' }, h('h3', null, 'Cosmetics'), h('div', { id: 'cos', class: 'grid gauto' }, h('div', { class: 'empty' }, 'Loading...')));
  box.append(h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px' }, profile, skin), redeem, wardrobe);
  loadWardrobe(me);
}

async function loadWardrobe(me) {
  const grid = $('#cos');
  const r = await guard(() => window.api.nyx.catalog());
  if (!r) return;
  grid.replaceChildren(); // items carry owned/equipped flags because the request is signed
  for (const it of r.items) {
    const equipped = me.equipped && me.equipped[it.slot] === it.id;
    let action;
    if (!it.available) action = h('span', { class: 'pill warn' }, 'soon');
    else if (!it.owned) action = h('span', { class: 'pill warn' }, it.unlock === 'code' ? 'needs code' : it.unlock === 'event' ? 'Winter Event' : 'locked');
    else if (equipped) action = h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.nyx.unequip(it.slot))) renderView(); } }, 'Unequip');
    else action = h('button', { class: 'btn small primary', onclick: async () => { if (await guard(() => window.api.nyx.equip(it.id))) renderView(); } }, 'Equip');
    grid.append(h('div', { class: 'item', style: 'flex-direction:column;align-items:stretch;margin:0;' + (equipped ? 'border-color:var(--accent)' : '') },
      it.preview ? h('img', { src: it.preview, alt: it.name, style: `width:100%;height:auto;aspect-ratio:${it.slot === 'cape' ? '2/3' : '1/1'};object-fit:${it.slot === 'cape' ? 'cover' : 'contain'};image-rendering:${it.slot === 'cape' ? 'pixelated' : 'auto'};border-radius:8px` }) : null,
      h('div', { class: 'body' }, h('b', null, it.name), h('div', { class: 'desc' }, it.description)),
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('span', { class: 'sub', style: 'color:var(--dim);font-size:11px;text-transform:uppercase' }, it.rarity), action)));
  }
}

// ---------- settings ----------
function viewSettings(v) {
  const s = S.data.settings;
  const sys = S.data.system;
  v.append(head('Settings', 'Accounts, memory, Java and look.'));

  // Accounts
  const accRows = S.data.accounts.length ? S.data.accounts.map((a) => h('div', { class: 'row' },
    h('div', { style: 'display:flex;align-items:center;gap:10px' },
      h('img', { src: `https://minotar.net/avatar/${encodeURIComponent(a.name)}/28`, alt: '', style: 'width:28px;height:28px;border-radius:6px' }),
      h('div', null, h('b', null, a.name), ' ', h('span', { class: 'pill ' + (a.type === 'msa' ? 'ok' : 'warn') }, a.type === 'msa' ? 'Microsoft' : 'Offline'))),
    h('div', { style: 'display:flex;gap:6px' },
      a.type === 'msa' ? ['classic', 'slim'].map((m) => h('button', { class: 'btn small', title: 'Change the official Minecraft skin (' + m + ' arms)', onclick: () => guard(() => window.api.accounts.changeSkin(a.id, m)) }, 'Skin: ' + m)) : null,
      a.selected ? h('span', { class: 'pill ok' }, 'Selected') : h('button', { class: 'btn small', onclick: async () => { await guard(() => window.api.accounts.select(a.id)); await reload(); renderSidebar(); renderView(); } }, 'Use'),
      h('button', { class: 'btn small danger', onclick: async () => { await guard(() => window.api.accounts.remove(a.id)); await reload(); renderSidebar(); renderView(); } }, 'Remove'))))
    : [h('div', { class: 'sub', style: 'color:var(--dim)' }, 'No accounts yet.')];
  v.append(h('div', { class: 'card' }, h('h3', null, 'Accounts'), accRows,
    h('div', { style: 'display:flex;gap:8px;margin-top:12px' },
      h('button', { class: 'btn primary', onclick: msLogin }, 'Sign in with Microsoft'),
      h('button', { class: 'btn', onclick: offlineModal }, 'Add offline account'))));

  // Performance
  const ramLabel = h('b', null, (s.ramMax / 1024).toFixed(1) + ' GB');
  const maxRam = Math.max(2048, Math.min(32768, Math.floor(sys.totalMemMB * 0.75 / 256) * 256));
  const ram = h('input', { type: 'range', min: '1024', max: String(maxRam), step: '256', value: String(Math.min(s.ramMax, maxRam)), oninput: (e) => { ramLabel.textContent = (e.target.value / 1024).toFixed(1) + ' GB'; },
    onchange: (e) => saveSetting({ ramMax: Number(e.target.value) }) });
  v.append(h('div', { class: 'card' }, h('h3', null, 'Performance'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Memory (RAM)'), h('div', { class: 'sub' }, `Default for all instances. Your PC has ${(sys.totalMemMB / 1024).toFixed(0)} GB.`)), h('div', { style: 'display:flex;align-items:center;gap:12px' }, ram, ramLabel)),
    h('div', { class: 'row', style: 'display:block' }, h('b', null, 'JVM arguments'),
      h('textarea', { spellcheck: 'false', onchange: (e) => saveSetting({ jvmArgs: e.target.value }) }, s.jvmArgs))));

  // Java
  const javaPath = h('input', { type: 'text', value: s.javaPath, placeholder: 'Empty = automatic Java 21 from Mojang (recommended)', onchange: (e) => saveSetting({ javaPath: e.target.value.trim() }) });
  v.append(h('div', { class: 'card' }, h('h3', null, 'Java'),
    h('div', { class: 'sub', style: 'color:var(--dim);margin-bottom:8px' }, 'By default the launcher downloads the Java runtime that Minecraft 1.21.11 needs. Set a path only if you want your own Java 21.'),
    h('div', { style: 'display:flex;gap:8px' }, javaPath,
      h('button', { class: 'btn', onclick: async () => {
        const p = javaPath.value.trim();
        if (!p) return toast('Automatic Java is used - nothing to test.');
        const r = await guard(() => window.api.testJava(p));
        if (r) toast(r, 'ok');
      } }, 'Test'))));

  // Appearance + behavior
  v.append(h('div', { class: 'card' }, h('h3', null, 'Appearance & behavior'),
    h('div', { class: 'row' }, h('b', null, 'Accent color'), h('div', { class: 'swatches' }, ACCENTS.map((a, i) =>
      h('div', { class: 'swatch' + (s.accent === i ? ' sel' : ''), title: a.name, style: `background:${a.c}`, onclick: async () => { await saveSetting({ accent: i }); applyAccent(); renderView(); } })))),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Minimize launcher when the game starts')), sw(s.closeOnLaunch, (on) => saveSetting({ closeOnLaunch: on })))));

  // NYX platform: fixed at build time, shown for information only
  v.append(h('div', { class: 'card' }, h('h3', null, 'NYX platform'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Accounts, skins and cosmetics'), h('div', { class: 'sub' }, 'Provided by the NYX server this launcher was built for.')),
      h('span', { class: 'pill ' + (S.nyx.status && S.nyx.status.configured ? 'ok' : 'warn') }, S.nyx.status && S.nyx.status.configured ? 'Connected' : 'Not available')),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Winter theme'), h('div', { class: 'sub' }, 'Snow and festive colours. Automatic = only while the Winter Event runs.')),
      h('select', { style: 'width:150px', onchange: async (e) => { await saveSetting({ festive: e.target.value }); applyFestive(); renderView(); } },
        [['auto', 'Automatic'], ['on', 'Always on'], ['off', 'Off']].map(([v2, t]) => h('option', { value: v2, selected: (s.festive || 'auto') === v2 }, t))))));

  // Updates
  const u = S.update || { state: 'idle', current: sys.version };
  const statusText = { idle: 'Not checked yet.', checking: 'Checking...', none: 'You are up to date.', available: `Version ${u.version} found, downloading...`, downloading: `Downloading version ${u.version}... ${u.percent}%`, ready: `Version ${u.version} is ready.`, error: u.error || 'Update check failed.' }[u.state];
  v.append(h('div', { class: 'card' }, h('h3', null, 'Updates'),
    h('div', { class: 'row' }, h('div', null, h('b', null, `NYX Launcher ${u.current || sys.version}`), h('div', { class: 'sub', id: 'update-status' }, statusText),
        u.state === 'ready' && u.notes ? h('div', { class: 'sub', style: 'white-space:pre-line;margin-top:4px' }, u.notes) : null),
      u.state === 'ready' ? h('button', { class: 'btn primary', onclick: installUpdate }, 'Restart and update')
        : h('button', { class: 'btn', disabled: ['checking', 'downloading'].includes(u.state), onclick: async () => { try { await window.api.update.check(); } catch (e) { toast(e.message, 'error'); } } }, 'Check for updates')),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Update automatically'), h('div', { class: 'sub' }, 'Looks for a new version every few hours and installs it when you close the launcher.')),
      sw(s.autoUpdate !== false, (on) => saveSetting({ autoUpdate: on })))));

  v.append(h('div', { class: 'card' }, h('h3', null, 'Worlds'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Back up worlds before every start'), h('div', { class: 'sub' }, 'Keeps the last 5 copies of each changed world. Restore them from Instances > Worlds.')),
      sw(s.autoBackup !== false, (on) => saveSetting({ autoBackup: on })))));

  v.append(h('div', { class: 'card' }, h('h3', null, 'Skins for offline accounts'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Show NYX skins and capes'), h('div', { class: 'sub' }, 'Uses authlib-injector for offline accounts: you and other NYX Launcher players see each other\'s NYX skin and cape, without a mod. Your in-game name must match your NYX username.')),
      sw(s.offlineSkin !== false, (on) => saveSetting({ offlineSkin: on })))));

  v.append(h('div', { class: 'card' }, h('h3', null, 'Window'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Minimize to the tray'), h('div', { class: 'sub' }, 'The launcher hides next to the clock and keeps running. Click its icon to bring it back.')),
      sw(s.minimizeToTray !== false, (on) => saveSetting({ minimizeToTray: on })))));

  // Sync with the NYX account
  v.append(h('div', { class: 'card' }, h('h3', null, 'Sync'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Launcher look and behaviour'), h('div', { class: 'sub' }, 'Accent colour, festive mode, Discord status and auto-update, saved in your NYX account. In-game settings sync from NYX Lobby.')),
      h('div', { style: 'display:flex;gap:6px' },
        h('button', { class: 'btn small', onclick: () => guard(() => window.api.nyx.syncUpload()) }, 'Upload'),
        h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.nyx.syncDownload())) { await reload(); renderView(); } } }, 'Download')))));

  // Discord
  v.append(h('div', { class: 'card' }, h('h3', null, 'Discord'),
    h('div', { class: 'row' }, h('div', null, h('b', null, 'Show what I am doing on Discord'), h('div', { class: 'sub' }, 'Rich Presence: shows that you are in NYX Launcher or playing (and the server name or party size). Needs the Discord app running; nothing is sent anywhere else.')),
      sw(s.discordRpc !== false, (on) => saveSetting({ discordRpc: on })))));

  // About
  v.append(h('div', { class: 'card' }, h('h3', null, 'About'),
    h('div', { class: 'row' }, 'Version', h('b', null, sys.version)),
    h('div', { class: 'row' }, 'Data folder', h('span', { style: 'color:var(--dim);user-select:text' }, sys.dataDir)),
    h('div', { class: 'row' }, 'Mod browser', h('button', { class: 'btn small', onclick: () => window.api.openExternal('https://modrinth.com') }, 'modrinth.com'))));
}

async function saveSetting(patch) {
  const s = await guard(() => window.api.setSettings(patch));
  if (s) S.data.settings = s;
}

async function msLogin() {
  toast('A Microsoft sign-in window will open...');
  const r = await guard(() => window.api.accounts.addMicrosoft());
  if (r) { toast('Signed in.', 'ok'); await reload(); renderSidebar(); renderView(); }
}

function offlineModal() {
  const name = h('input', { type: 'text', placeholder: 'Nickname (3-16 characters)', maxlength: '16' });
  modal({ title: 'Add offline account', confirm: 'Add',
    body: h('div', null, h('label', null, 'Nickname'), name, h('p', { style: 'color:var(--dim);font-size:12px' }, 'Offline accounts can join singleplayer and offline-mode servers only.')),
    onConfirm: async () => {
      const r = await guard(() => window.api.accounts.addOffline(name.value.trim()));
      if (!r) return false;
      await reload(); renderSidebar(); renderView();
    } });
}

// ---------- boot ----------
async function boot() {
  $('#tb-min').onclick = () => window.api.win.minimize();
  $('#tb-max').onclick = () => window.api.win.maximize();
  $('#tb-close').onclick = () => window.api.win.close();

  window.api.onProgress((p) => { S.progress = p; updateProgress(); Loading.launch.progress(p.label, p.pct); });
  window.api.onLog((line) => {
    Loading.launch.log(line);
    S.logs.push(line);
    if (S.logs.length > 800) S.logs.splice(0, S.logs.length - 800);
    const c = $('#console');
    if (c) { c.append(line + '\n'); c.scrollTop = c.scrollHeight; }
  });
  window.api.onGameState(async (s) => {
    S.game[s.id] = s.state;
    if (s.state === 'running') Loading.launch.running();
    if (s.state === 'stopped') {
      Loading.launch.hide(0);
      S.progress = null;
      const input = { message: s.error || '', exitCode: typeof s.code === 'number' ? s.code : null, instanceId: s.id, sinceMs: S.launchedAt[s.id] };
      if (s.error) await reportProblem(input);
      else if (s.code && s.code !== 0 && !S.stopping[s.id]) { S.showConsole = true; await reportProblem(input); }
      await reload();
    }
    if (S.view === 'home' || S.view === 'instances') renderView();
  });

  Loading.boot.step('Loading your settings...', 0.2);
  try {
    await reload();
  } catch (e) {
    document.body.textContent = 'Failed to start: ' + e.message;
    return;
  }
  Loading.boot.step('Preparing the interface...', 0.45);
  window.api.onUpdateState((st) => { S.update = st; renderUpdatePill(); if (S.view === 'settings') renderView(); });
  window.api.update.state().then((st) => { S.update = st; renderUpdatePill(); }).catch(() => {});
  VoiceCtl.init();
  Festive.init($('#snow'));
  applyFestive();
  applyAccent();
  renderSidebar();
  renderView();
  Loading.boot.step('Connecting to NYX...', 0.7);
  try { S.nyx.status = await window.api.nyx.status(); } catch { /* shown as "not connected" */ }
  Loading.boot.step('Checking for events and updates...', 0.88);
  await loadEvent();
  Loading.boot.finish();
  Fireworks.burst(4);
  showWhatsNew();
  setInterval(tickCountdowns, 1000);
  setInterval(loadEvent, 5 * 60 * 1000); // keeps the countdown honest (server time) and notices when the event ends
}

boot();
