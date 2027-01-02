'use strict';
// NYX Setup UI. Three screens: welcome (+ options), installing, done / error. All DOM via h() (no innerHTML with data).
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (s) => document.querySelector(s);
const TIPS = [
  ['Faster from the start.', 'Sodium, Lithium, FerriteCore and ImmediatelyFast are installed for you on the first launch.'],
  ['Winter Event.', 'Claim limited Emoji heads in the launcher while the event runs. You keep them forever.'],
  ['Stays up to date.', 'NYX Launcher updates itself in the background, so you never download a setup again.'],
  ['Problems?', 'If a launch fails, the launcher explains why and offers one-click fixes.'],
];

const state = { info: null, dir: '', desktop: true, run: true, custom: false, busy: false };

function art() {
  const a = $('#art');
  a.querySelector('svg')?.remove();
  const svg = Festive.scene();
  a.prepend(svg);
  Festive.parallax(a);
}

function welcome() {
  const m = state.info.manifest;
  const err = h('div', { class: 'error' }, m.error || '');
  const opts = h('div', { class: 'opts' },
    h('label', null, 'Install folder'),
    h('div', { class: 'dirrow' },
      h('input', { type: 'text', value: state.dir, spellcheck: 'false', oninput: (e) => { state.dir = e.target.value; } }),
      h('button', { class: 'btn', onclick: async () => { const d = await window.setup.pickDir(state.dir); if (d) { state.dir = d; draw(); } } }, 'Browse')),
    check('Desktop shortcut', 'desktop'), check('Start NYX Launcher when finished', 'run'));
  $('#panel').replaceChildren(...[
    h('img', { class: 'logo', src: '../assets/icon.png', alt: '' }),
    h('h1', null, 'NYX Launcher', m.version ? h('span', { class: 'ver' }, 'v' + m.version) : null),
    h('p', { class: 'sub' }, 'The fast PvP launcher with skins, capes and the Winter Event.'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary big', disabled: !!m.error, onclick: install }, 'Install')),
    h('button', { class: 'link', onclick: () => { state.custom = !state.custom; draw(); } }, state.custom ? 'Hide options' : 'Customize installation'),
    state.custom ? opts : null, err].filter(Boolean)); // replaceChildren(null) would print the word "null"
}
function check(label, key) {
  return h('div', { class: 'check' + (state[key] ? ' on' : ''), onclick: () => { state[key] = !state[key]; draw(); } }, h('i'), label);
}

async function install() {
  if (state.busy) return;
  state.busy = true;
  $('#close').disabled = true;
  const bar = h('i'); const pct = h('span', null, '0%'); const what = h('span', null, 'Installing...');
  const tip = h('div', { class: 'tip' });
  let t = 0; const showTip = () => { const [b, x] = TIPS[t++ % TIPS.length]; tip.replaceChildren(h('b', null, b + ' '), x); };
  showTip(); const tipTimer = setInterval(showTip, 4500);
  $('#panel').replaceChildren(
    h('img', { class: 'logo', src: '../assets/icon.png', alt: '' }), h('h1', null, 'Installing...'),
    h('p', { class: 'sub' }, 'This takes about a minute. You can keep using your PC.'),
    h('div', null, h('div', { class: 'bar' }, bar), h('div', { class: 'pct' }, what, pct)), tip);
  window.setup.onProgress((p) => { bar.style.width = p + '%'; pct.textContent = p + '%'; });
  try {
    const r = await window.setup.install({ dir: state.dir, desktopShortcut: state.desktop });
    clearInterval(tipTimer); state.busy = false; $('#close').disabled = false;
    done(r.dir);
  } catch (e) {
    clearInterval(tipTimer); state.busy = false; $('#close').disabled = false;
    failed(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

function done(dir) {
  $('#panel').replaceChildren(
    h('div', { class: 'done-ico' }), h('h1', null, 'You are all set'),
    h('p', { class: 'sub' }, 'NYX Launcher is installed. Open it and claim the Winter Event items.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary big', onclick: () => window.setup.launch(dir) }, 'Open NYX Launcher'),
      h('button', { class: 'btn', onclick: () => window.setup.quit() }, 'Close')));
  if (state.run) setTimeout(() => window.setup.launch(dir).catch(() => {}), 2500);
}
function failed(msg) {
  $('#panel').replaceChildren(
    h('img', { class: 'logo', src: '../assets/icon.png', alt: '' }), h('h1', null, 'Installation failed'),
    h('p', { class: 'sub' }, msg),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => { state.custom = true; draw(); } }, 'Back'), h('button', { class: 'btn', onclick: () => window.setup.quit() }, 'Close')));
}

function draw() { welcome(); }

(async () => {
  $('#min').onclick = () => window.setup.minimize();
  $('#close').onclick = () => window.setup.quit();
  Festive.init($('#snow'));
  document.body.classList.add('xmas');
  Festive.start();
  art();
  state.info = await window.setup.info();
  state.dir = state.info.dir;
  draw();
})();
