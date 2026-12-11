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
  showConsole: false,
  mods: { type: 'mod', query: '', sort: 'relevance', results: [], total: 0, loading: false, instance: null, tab: 'browse' },
  pings: {},
  nyx: { status: null, me: null, items: null, pending: null },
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

function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 3500);
}

function fmt(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

function applyAccent() {
  const a = ACCENTS[S.data.settings.accent] || ACCENTS[0];
  document.documentElement.style.setProperty('--accent', a.c);
  document.documentElement.style.setProperty('--accent-ink', a.ink);
}

async function reload() {
  S.data = await window.api.state();
}

async function guard(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message || String(e), 'error');
  }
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
function renderSidebar() {
  const acc = account();
  const nav = h('div', { class: 'nav' }, NAV.map(([id, label, icon]) =>
    h('button', { class: S.view === id ? 'active' : '', onclick: () => go(id) }, svg(icon), label)));
  const chip = h('div', { class: 'account', onclick: () => go('settings') },
    acc ? h('img', { src: `https://minotar.net/avatar/${encodeURIComponent(acc.name)}/32`, alt: '' }) : h('div', { class: 'ph', style: 'width:30px;height:30px;border-radius:6px;background:#1d1d22' }),
    h('div', null, h('b', null, acc ? acc.name : 'No account'), h('small', null, acc ? (acc.type === 'msa' ? 'Microsoft' : 'Offline') : 'Add one in Settings')));
  $('#sidebar').replaceChildren(
    h('div', { class: 'logo' }, h('img', { src: '../../assets/icon.png', alt: '' }), h('div', null, h('b', null, 'NYX'), h('span', null, 'COMBAT'))),
    nav, chip);
}

function go(view) {
  S.view = view;
  renderSidebar();
  renderView();
}

function renderView() {
  const v = $('#view');
  v.replaceChildren();
  ({ home: viewHome, instances: viewInstances, mods: viewMods, servers: viewServers, nyx: viewNyx, settings: viewSettings })[S.view](v);
}

// ---------- play ----------
async function play(id, joinAddress) {
  S.logs = [];
  S.progress = { label: 'Starting...', pct: 0 };
  S.game[id] = 'preparing';
  if (S.view === 'home') renderView();
  try {
    await window.api.game.launch({ instanceId: id, joinAddress });
  } catch (e) {
    S.game[id] = 'stopped';
    toast(e.message, 'error');
    if (S.view === 'home') renderView();
  }
}

function playButton(id, joinAddress, cls = 'btn primary play') {
  const st = S.game[id];
  if (st === 'running') return h('button', { class: 'btn danger play', onclick: () => window.api.game.stop(id) }, 'STOP');
  return h('button', { class: cls, disabled: st === 'preparing', onclick: () => play(id, joinAddress) }, st === 'preparing' ? 'PREPARING...' : 'PLAY');
}

// ---------- home ----------
function viewHome(v) {
  const cur = inst();
  const acc = account();
  const st = S.game[cur.id];
  const select = h('select', { onchange: async (e) => { await window.api.instances.select(e.target.value); await reload(); renderView(); } },
    S.data.instances.map((i) => h('option', { value: i.id, selected: i.id === cur.id }, i.name)));
  const prog = h('div', { class: 'progress', id: 'progress', style: st === 'preparing' ? '' : 'display:none' }, h('i'));
  const label = h('div', { class: 'sub', id: 'progress-label', style: 'color:var(--dim);font-size:12px' }, st === 'preparing' ? (S.progress ? S.progress.label : '') : (st === 'running' ? 'Game is running' : ''));

  v.append(
    h('div', { class: 'hero' }, h('div', { class: 'hero-in' },
      h('h2', null, 'NYX COMBAT'),
      h('p', null, `Fabric ${cur.mcVersion} · client-side PvP utility`),
      h('div', { class: 'play-row' }, playButton(cur.id), select),
      prog, label)),
    h('div', { class: 'grid g3' },
      h('div', { class: 'card stat' }, h('span', null, 'Account'), h('b', null, acc ? acc.name : '-')),
      h('div', { class: 'card stat' }, h('span', null, 'Memory'), h('b', null, `${((cur.ramMax || S.data.settings.ramMax) / 1024).toFixed(1)} GB`)),
      h('div', { class: 'card stat' }, h('span', null, 'Mods installed'), h('b', null, cur.modCount))),
    h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
      h('div', { class: 'card' }, h('h3', null, 'NYX COMBAT'),
        h('div', { class: 'row', style: 'padding-top:0' }, 'Mod in this instance', h('span', { id: 'mod-status', class: 'pill warn' }, 'checking...')),
        h('div', { class: 'row' }, 'Fabric API', h('span', { id: 'api-status', class: 'pill warn' }, 'checking...')),
        h('div', { class: 'sub', style: 'color:var(--dim);font-size:12px' }, 'Both are installed automatically when you press PLAY.')),
      h('div', { class: 'card' }, h('h3', null, "What's new in 2.0"),
        h('div', { style: 'color:var(--dim);font-size:12.5px;line-height:1.7' },
          '• Armor wear, combo, totem pops, fight summary', h('br'), '• Zoom, freelook, crosshair, Mod Menu support', h('br'),
          '• Drag-and-drop HUD layout editor', h('br'), '• Launcher: Modrinth browser, servers, instances'))),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: 'padding-top:0' }, h('h3', { style: 'margin:0' }, 'Game console'),
        h('button', { class: 'btn small', onclick: () => { S.showConsole = !S.showConsole; renderView(); } }, S.showConsole ? 'Hide' : 'Show')),
      S.showConsole ? h('div', { class: 'console', id: 'console' }, S.logs.join('\n')) : null));
  updateProgress();
  const c = $('#console');
  if (c) c.scrollTop = c.scrollHeight;
  fillModStatus(cur.id);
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
    h('div', { style: 'margin-bottom:14px' }, h('button', { class: 'btn primary', onclick: newInstanceModal }, '+ New instance')));
  const cards = S.data.instances.map((i) => h('div', { class: 'card inst' + (i.id === S.data.selectedInstance ? ' sel' : '') },
    h('div', null, h('h4', null, i.name), h('div', { class: 'meta' }, `Fabric ${i.mcVersion} · ${i.modCount} mods · ${i.ramMax ? i.ramMax + ' MB' : 'default RAM'}`)),
    h('div', { class: 'actions' },
      playButton(i.id, null, 'btn primary small'),
      h('button', { class: 'btn small', onclick: async () => { await window.api.instances.select(i.id); await reload(); renderView(); } }, 'Select'),
      h('button', { class: 'btn small', onclick: () => window.api.instances.openFolder(i.id) }, 'Folder'),
      h('button', { class: 'btn small', onclick: () => editInstanceModal(i) }, 'Edit'),
      S.data.instances.length > 1 ? h('button', { class: 'btn small danger', onclick: () => deleteInstance(i) }, 'Delete') : null)));
  v.append(h('div', { class: 'grid gauto' }, cards));
}

function newInstanceModal() {
  const name = h('input', { type: 'text', placeholder: 'My instance', maxlength: '40' });
  const ram = h('input', { type: 'text', placeholder: 'Default (see Settings)' });
  modal({ title: 'New instance', confirm: 'Create',
    body: h('div', null, h('label', null, 'Name'), name, h('label', null, 'Memory in MB (optional)'), ram),
    onConfirm: async () => {
      const r = await guard(() => window.api.instances.create({ name: name.value, ramMax: Number(ram.value) || 0 }));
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

  v.append(head('Mods', 'Browse Modrinth - everything is filtered for Minecraft 1.21.11 and Fabric.'));
  v.append(h('div', { class: 'tabs' },
    ['browse', 'installed'].map((t) => h('button', { class: 'tab' + (M.tab === t ? ' active' : ''), onclick: () => { M.tab = t; renderView(); } }, t === 'browse' ? 'Browse Modrinth' : 'Installed')),
    h('span', { style: 'flex:1' }),
    h('select', { style: 'width:200px', onchange: (e) => { M.instance = e.target.value; renderView(); } },
      S.data.instances.map((i) => h('option', { value: i.id, selected: i.id === M.instance }, 'Instance: ' + i.name)))));

  v.append(h('div', { class: 'tabs' }, Object.entries(TYPE_LABEL).map(([t, label]) =>
    h('button', { class: 'tab' + (M.type === t ? ' active' : ''), onclick: () => { M.type = t; M.results = []; M.total = 0; renderView(); if (M.tab === 'browse') runSearch(true); } }, label))));

  if (M.tab === 'installed') return viewInstalled(v, target);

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
    const res = await window.api.mods.search({ query: M.query, type: M.type, sort: M.sort, offset: M.results.length });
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
      h('p', { style: 'margin:0 0 10px;color:var(--dim)' }, 'Enter your Supabase project URL and anon key in Settings > NYX server (see SUPABASE_SETUP.md).'),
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
  let mode = 'login';
  const email = h('input', { type: 'text', placeholder: 'E-mail', autocomplete: 'email' });
  const user = h('input', { type: 'text', placeholder: 'Username (3-16 characters)', maxlength: '16' });
  const userLabel = h('label', { style: labelStyle }, 'Username');
  const pass = h('input', { type: 'password', placeholder: 'Password (min. 8 characters)' });
  const go = h('button', { class: 'btn primary', style: 'width:100%;margin-top:14px' }, 'Sign in');
  const forgot = h('button', { class: 'btn small', style: 'margin-top:10px', onclick: async () => {
    if (!email.value.trim()) return toast('Type your e-mail first.', 'error');
    if (await guard(() => window.api.nyx.reset(email.value.trim()))) toast('If that account exists, a reset link was sent.', 'ok');
  } }, 'Forgot password?');
  const tabs = h('div', { class: 'tabs' });
  const draw = () => {
    tabs.replaceChildren(
      h('button', { class: 'tab' + (mode === 'login' ? ' active' : ''), onclick: () => { mode = 'login'; draw(); } }, 'Sign in'),
      h('button', { class: 'tab' + (mode === 'register' ? ' active' : ''), onclick: () => { mode = 'register'; draw(); } }, 'Create account'));
    go.textContent = mode === 'login' ? 'Sign in' : 'Create account';
    user.style.display = userLabel.style.display = mode === 'register' ? '' : 'none';
    forgot.style.display = mode === 'login' ? '' : 'none';
  };
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await guard(() => (mode === 'login' ? window.api.nyx.login(email.value.trim(), pass.value) : window.api.nyx.register(email.value.trim(), user.value.trim(), pass.value)));
    go.disabled = false;
    if (r) { renderView(); }
  });
  pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
  draw();
  box.append(h('div', { class: 'card', style: 'max-width:420px' }, h('h3', null, 'NYX account'), tabs,
    h('label', { style: labelStyle }, 'E-mail'), email, userLabel, user,
    h('label', { style: labelStyle }, 'Password'), pass, go, forgot,
    h('p', { style: 'color:var(--dim);font-size:12px;margin:12px 0 0' }, 'Server: ' + S.nyx.status.api)));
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
    else if (!it.owned) action = h('span', { class: 'pill warn' }, it.unlock === 'code' ? 'needs code' : 'locked');
    else if (equipped) action = h('button', { class: 'btn small', onclick: async () => { if (await guard(() => window.api.nyx.unequip(it.slot))) renderView(); } }, 'Unequip');
    else action = h('button', { class: 'btn small primary', onclick: async () => { if (await guard(() => window.api.nyx.equip(it.id))) renderView(); } }, 'Equip');
    grid.append(h('div', { class: 'item', style: 'flex-direction:column;align-items:stretch;margin:0;' + (equipped ? 'border-color:var(--accent)' : '') },
      it.preview ? h('img', { src: it.preview, alt: it.name, style: 'width:100%;height:auto;aspect-ratio:2/3;object-fit:cover;image-rendering:pixelated;border-radius:8px' }) : null,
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

  // NYX server (Supabase)
  v.append(h('div', { class: 'card' }, h('h3', null, 'NYX server (Supabase)'),
    h('div', { class: 'sub', style: 'color:var(--dim);margin-bottom:8px' }, 'Where accounts, skins and cosmetics live. Both values are public (Supabase dashboard > Project Settings > API).'),
    h('label', { style: 'display:block;margin:0 0 5px;color:var(--dim);font-size:12px' }, 'Project URL'),
    h('input', { type: 'text', value: s.supabaseUrl || '', placeholder: 'https://abcdefghijkl.supabase.co', onchange: (e) => saveSetting({ supabaseUrl: e.target.value.trim() }) }),
    h('label', { style: 'display:block;margin:10px 0 5px;color:var(--dim);font-size:12px' }, 'Anon / publishable key'),
    h('input', { type: 'text', value: s.supabaseKey || '', placeholder: 'eyJ... or sb_publishable_...', onchange: (e) => saveSetting({ supabaseKey: e.target.value.trim() }) })));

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

  window.api.onProgress((p) => { S.progress = p; updateProgress(); });
  window.api.onLog((line) => {
    S.logs.push(line);
    if (S.logs.length > 800) S.logs.splice(0, S.logs.length - 800);
    const c = $('#console');
    if (c) { c.append(line + '\n'); c.scrollTop = c.scrollHeight; }
  });
  window.api.onGameState(async (s) => {
    S.game[s.id] = s.state;
    if (s.state === 'stopped') {
      S.progress = null;
      if (s.error) toast('Launch failed: ' + s.error, 'error');
      else if (s.code && s.code !== 0) { toast(`Game exited with code ${s.code}. Open the console on the Play page for details.`, 'error'); S.showConsole = true; }
      await reload();
    }
    if (S.view === 'home' || S.view === 'instances') renderView();
  });

  try {
    await reload();
  } catch (e) {
    document.body.textContent = 'Failed to start: ' + e.message;
    return;
  }
  applyAccent();
  renderSidebar();
  renderView();
}

boot();
