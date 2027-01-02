'use strict';
// Instance page (the only place with PLAY), Discover (Modrinth / CurseForge) and the project page (the only place with Install).
const initials = (name) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const hue = (id) => [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const badge = (i, cls = 'ibadge') => h('span', { class: cls, style: `--h:${hue(i.id)}` }, initials(i.name));
const loaderName = (i) => LOADER_NAMES[i.loader] || 'Fabric';

function openInstance(id, join) {
  S.openInstance = id;
  S.pendingJoin = join || null;
  window.api.instances.select(id).catch(() => {});
  S.data.selectedInstance = id;
  go('instance');
}

function viewInstance(v) {
  const i = S.data.instances.find((x) => x.id === S.openInstance) || inst();
  const tab = S.itab || 'mod';
  const tabs = [['mod', 'Mods'], ['resourcepack', 'Resource packs'], ['shader', 'Shaders'], ['worlds', 'Worlds']];
  if (i.loader === 'fabric' && i.mcVersion === '1.21.11') tabs.push(['perf', 'Performance']);

  v.append(h('section', { class: 'ihead' },
    badge(i, 'ibadge big'),
    h('div', { class: 'ihead-text' }, h('span', null, `${loaderName(i)} · ${i.mcVersion}`), h('h1', null, i.name),
      S.pendingJoin ? h('span', { class: 'pill ok' }, 'Will join ' + S.pendingJoin) : null,
      h('div', { class: 'progress', id: 'progress', style: 'display:none' }, h('i')), h('div', { class: 'sub', id: 'progress-label' }, '')),
    h('div', { class: 'ihead-act' }, playButton(i.id, S.pendingJoin),
      h('button', { class: 'btn', onclick: () => editInstanceModal(i) }, 'Settings'),
      h('button', { class: 'btn', onclick: () => window.api.instances.openFolder(i.id) }, 'Folder'))));
  updateProgress();

  v.append(h('div', { class: 'itabs' },
    h('div', { class: 'tabs' }, tabs.map(([id, label]) => h('button', { class: 'tab' + (tab === id ? ' active' : ''), onclick: () => { S.itab = id; renderView(); } }, label))),
    ['mod', 'resourcepack', 'shader'].includes(tab) ? h('div', { class: 'iadd' },
      h('button', { class: 'btn', onclick: async () => { if (await guard(() => window.api.content.addFiles(i.id, tab))) renderView(); } }, 'Add files'),
      h('button', { class: 'btn primary', onclick: () => { Object.assign(S.mods, { instance: i.id, type: tab, results: [], total: 0 }); go('mods'); } }, '+ Add ' + tabs.find((t) => t[0] === tab)[1].toLowerCase())) : null));

  const box = h('div', { class: 'ibody' });
  v.append(box);
  if (tab === 'perf') return viewPerformance(box, i);
  if (tab === 'worlds') {
    box.append(h('button', { class: 'btn', onclick: () => worldsSheet(i) }, 'World backups'));
    return window.api.instances.worlds(i.id).then((ws) => box.append(...(ws.length ? ws.map((w) => h('div', { class: 'frow' }, h('div', null, h('b', null, w.name), h('span', null, `${w.backups.length} backups`)),
      h('button', { class: 'btn small primary', onclick: () => play(i.id, null, w.name) }, 'Play this world'))) : [h('div', { class: 'empty' }, 'No worlds yet.')])));
  }
  if (tab === 'mod') box.append(updateAllBar(i.id));
  const list = h('div', null);
  box.append(list);
  const draw = (files) => list.replaceChildren(...(files.length ? files.map((f) => h('div', { class: 'frow' + (f.enabled ? '' : ' off') },
    h('div', null, h('b', null, f.title), h('span', null, f.file)),
    sw(f.enabled, async () => { const r = await guard(() => window.api.content.toggle(i.id, tab, f.file)); if (r) draw(r); }),
    h('button', { class: 'btn small danger', onclick: async (e) => {
      if (e.currentTarget.textContent !== 'Sure?') { e.currentTarget.textContent = 'Sure?'; return; }
      const r = await guard(() => window.api.content.remove(i.id, tab, f.file)); if (r) draw(r);
    } }, 'Delete'))) : [h('div', { class: 'empty' }, 'Nothing here yet. Use "+ Add" or "Add files".')]));
  window.api.content.list(i.id, tab).then(draw).catch((e) => toast(e.message, 'error'));
}

function viewDiscover(v) {
  const M = S.mods;
  M.source = M.source || 'modrinth';
  if (!M.instance || !S.data.instances.some((i) => i.id === M.instance)) M.instance = S.data.selectedInstance;
  const reset = () => { M.results = []; M.total = 0; renderView(); };
  v.append(head('Discover', 'Open a project to read about it and install it.'));
  const input = h('input', { type: 'search', placeholder: 'Search...', value: M.query, oninput: (e) => { M.query = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => runDiscover(true), 350); } });
  v.append(h('div', { class: 'dbar' },
    h('div', { class: 'tabs' }, ['modrinth', 'curseforge'].map((s) => h('button', { class: 'tab' + (M.source === s ? ' active' : ''), onclick: () => { M.source = s; reset(); } }, s === 'modrinth' ? 'Modrinth' : 'CurseForge'))),
    h('div', { class: 'tabs' }, Object.entries(TYPE_LABEL).map(([t, label]) => h('button', { class: 'tab' + (M.type === t ? ' active' : ''), onclick: () => { M.type = t; reset(); } }, label))),
    h('select', { onchange: (e) => { M.instance = e.target.value; reset(); } }, S.data.instances.map((i) => h('option', { value: i.id, selected: i.id === M.instance }, 'For: ' + i.name)))));
  v.append(input, h('div', { id: 'results', class: 'dgrid' }));
  drawDiscover();
  if (!M.results.length && !M.loading) runDiscover(true);
}

async function runDiscover(reset) {
  const M = S.mods;
  if (M.loading) return;
  M.loading = true;
  M.error = null;
  if (reset) { M.results = []; M.total = 0; }
  drawDiscover();
  try {
    const q = { query: M.query, type: M.type, offset: M.results.length, instanceId: M.instance };
    const res = M.source === 'curseforge' ? await window.api.cf.search(q) : await window.api.mods.search({ ...q, sort: M.query ? 'relevance' : 'downloads' });
    M.results = M.results.concat(res.hits);
    M.total = res.total;
  } catch (e) { M.error = e.message; }
  M.loading = false;
  drawDiscover();
}

function drawDiscover() {
  const box = $('#results');
  if (!box) return;
  const M = S.mods;
  box.replaceChildren(...M.results.map((p) => h('button', { class: 'pcard', onclick: () => { S.project = { ...p, source: M.source }; go('project'); } },
    p.icon ? h('img', { src: p.icon, alt: '', loading: 'lazy' }) : h('span', { class: 'ibadge', style: `--h:${hue(p.id)}` }, initials(p.title)),
    h('div', null, h('b', null, p.title), h('p', null, p.description), h('span', null, `${p.author} · ${compact(p.downloads)} downloads`)))));
  if (M.error) box.append(h('div', { class: 'empty' }, M.error));
  else if (M.loading) box.append(h('div', { class: 'empty' }, 'Loading...'));
  else if (!M.results.length) box.append(h('div', { class: 'empty' }, 'No results.'));
  else if (M.results.length < M.total) box.append(h('button', { class: 'btn dmore', onclick: () => runDiscover(false) }, 'Load more'));
}

function viewProject(v) {
  const p = S.project;
  const M = S.mods;
  if (!p) return go('mods');
  const target = S.data.instances.find((i) => i.id === M.instance) || inst();
  const key = p.source === 'curseforge' ? 'cf:' + p.id : p.id;
  const installed = ((target.installed) || []).some((r) => r.projectId === key);
  const btn = h('button', { class: 'btn primary play', disabled: installed }, installed ? 'Installed' : 'Install');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Installing...';
    try {
      const done = p.source === 'curseforge' ? await window.api.cf.install(target.id, p.id, M.type) : await window.api.mods.install(target.id, p.id, M.type);
      toast(`Installed ${p.title} into ${target.name}`, 'ok');
      done.filter((d) => d.error).forEach((d) => toast(`Dependency failed: ${d.title} - ${d.error}`, 'error'));
      await reload();
      renderView();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Install'; }
  });
  const body = h('div', { class: 'card pbody' }, p.description);
  v.append(h('div', { class: 'pnav' }, h('button', { class: 'link', onclick: () => go('mods') }, '‹ Back to Discover'), h('button', { class: 'link', onclick: () => openInstance(target.id) }, 'Open ' + target.name)),
    h('section', { class: 'ihead' }, p.icon ? h('img', { class: 'ibadge big', src: p.icon, alt: '' }) : h('span', { class: 'ibadge big', style: `--h:${hue(p.id)}` }, initials(p.title)),
      h('div', { class: 'ihead-text' }, h('span', null, `${p.author} · ${compact(p.downloads)} downloads · ${p.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}`), h('h1', null, p.title), h('span', null, `Installs into: ${target.name} (${loaderName(target)} ${target.mcVersion})`)),
      h('div', { class: 'ihead-act' }, btn)),
    body);
  (p.source === 'curseforge' ? window.api.cf.project(p.id) : window.api.mods.project(p.id))
    .then((d) => { if (d && d.body) body.textContent = d.body; }).catch(() => {});
}
