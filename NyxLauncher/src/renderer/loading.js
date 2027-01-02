'use strict';
// Loading screens: (1) the start-up splash while the launcher loads, (2) the full-screen screen shown while Minecraft
// starts. The progress is real: launcher downloads report their own percentage, and after the process starts the
// phase is read from Minecraft's own log lines. Only static text goes into the DOM (log text is never displayed).
const Loading = (() => {
  /** Minecraft log line -> phase. Returns null for every other line. Pure, so it is unit-tested in Node. */
  function phaseOfLog(line) {
    const s = String(line || '');
    if (/Setting user:/.test(s)) return { id: 'signin', pct: 0.66, label: 'Signing in' };
    if (/Reloading ResourceManager|Loading Minecraft .* with Fabric Loader/.test(s)) return { id: 'resources', pct: 0.78, label: 'Loading resources' };
    if (/Created: \d+x\d+x\d+ .*atlas/.test(s)) return { id: 'textures', pct: 0.9, label: 'Building textures' };
    if (/Sound engine started/.test(s)) return { id: 'ready', pct: 1, label: 'Ready' };
    return null;
  }
  /** Launcher progress (0..1) fills the first 60 % of the bar, the game's phases fill the rest. Never moves backwards. */
  const mapLauncher = (p) => Math.max(0, Math.min(1, Number(p) || 0)) * 0.6;

  const TIPS = [
    ['Max FPS.', 'Mods > Performance has profiles: Max FPS, Balanced and Low-end PC.'],
    ['Winter Event.', 'The limited Emoji heads can only be claimed while the event runs. You keep them forever.'],
    ['Something wrong?', 'If a launch fails, the launcher explains why and offers one-click fixes.'],
    ['Your look.', 'Your skin and cape are shown to other NYX players.'],
    ['Always fresh.', 'NYX Launcher updates itself in the background.'],
  ];

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- start-up splash (markup is static in index.html so it is visible from the first paint) ----------
  const boot = {
    shown: Date.now(),
    step(text, pct) {
      const b = document.getElementById('boot');
      if (!b) return;
      const t = b.querySelector('.boot-text'); if (t) t.textContent = text;
      const bar = b.querySelector('.boot-bar i'); if (bar) bar.style.width = Math.round(pct * 100) + '%';
    },
    /** Fades out, but never before 900 ms so a fast start does not look like a flicker. */
    finish() {
      const b = document.getElementById('boot');
      if (!b) return;
      boot.step('Ready', 1);
      const wait = Math.max(0, 900 - (Date.now() - boot.shown));
      setTimeout(() => { b.classList.add('hide'); setTimeout(() => b.remove(), 700); }, wait);
    },
  };

  // ---------- game launch screen ----------
  const launch = { root: null, pct: 0, phase: '', tipTimer: null, safety: null, hideTimer: null, cancelCb: null, sceneFn: null };

  function setBar(p01, label) {
    if (!launch.root) return;
    launch.pct = Math.max(launch.pct, p01);
    const n = Math.round(launch.pct * 100);
    launch.root.querySelector('.ls-bar i').style.width = n + '%';
    launch.root.querySelector('.ls-pct').textContent = n + '%';
    if (label) launch.root.querySelector('.ls-label').textContent = label;
  }

  launch.show = function show({ name, version, scene, onCancel }) {
    clearTimeout(launch.hideTimer); clearTimeout(launch.safety); clearInterval(launch.tipTimer);
    launch.cancelCb = onCancel || null;
    launch.pct = 0; launch.phase = 'prepare';
    document.getElementById('launch')?.replaceChildren();
    const host = document.getElementById('launch');
    if (!host) return;
    const root = el('div', 'ls');
    const art = el('div', 'ls-art'); if (scene) art.append(scene);
    const card = el('div', 'ls-card');
    const title = el('h2', null, name || 'NYX COMBAT');
    const sub = el('div', 'ls-sub', version ? `Minecraft ${version} · Fabric` : 'Fabric');
    const label = el('div', 'ls-label', 'Preparing');
    const bar = el('div', 'ls-bar'); bar.append(el('i'));
    const row = el('div', 'ls-row'); row.append(label, el('span', 'ls-pct', '0%'));
    const tip = el('div', 'ls-tip');
    const actions = el('div', 'ls-actions');
    const cancel = el('button', 'btn', 'Cancel'); cancel.onclick = () => { if (launch.cancelCb) launch.cancelCb(); launch.hide(0); };
    const hideBtn = el('button', 'btn', 'Hide'); hideBtn.onclick = () => launch.hide(0);
    actions.append(cancel, hideBtn);
    card.append(title, sub, bar, row, tip, actions);
    root.append(art, card);
    host.append(root);
    launch.root = root;
    requestAnimationFrame(() => root.classList.add('on'));
    let i = Math.floor(Math.random() * TIPS.length);
    const showTip = () => { const [b, x] = TIPS[i++ % TIPS.length]; tip.replaceChildren(el('b', null, b + ' '), document.createTextNode(x)); };
    showTip(); launch.tipTimer = setInterval(showTip, 4500);
    setBar(0, 'Preparing');
  };

  /** Launcher side: downloading / checking files. p01 is 0..1 from the launcher. */
  launch.progress = function progress(label, p01) { if (launch.phase === 'prepare') setBar(mapLauncher(p01), label || 'Preparing'); };

  /** The game process exists now. If no log line ever shows up, the screen closes by itself after 90 s. */
  launch.running = function running() {
    if (!launch.root) return;
    launch.phase = 'game';
    setBar(0.62, 'Starting Minecraft');
    clearTimeout(launch.safety);
    launch.safety = setTimeout(() => launch.hide(0), 90 * 1000);
  };

  launch.log = function log(line) {
    if (!launch.root || launch.phase !== 'game') return;
    const p = phaseOfLog(line);
    if (!p) return;
    setBar(p.pct, p.label);
    if (p.id === 'ready') launch.hide(900);
  };

  launch.hide = function hide(delay = 0) {
    clearInterval(launch.tipTimer); clearTimeout(launch.safety);
    const r = launch.root;
    if (!r) return;
    launch.root = null;
    launch.hideTimer = setTimeout(() => { r.classList.remove('on'); setTimeout(() => r.remove(), 500); }, delay);
  };
  launch.active = () => !!launch.root;

  return { boot, launch, phaseOfLog, mapLauncher, TIPS };
})();
if (typeof module !== 'undefined') module.exports = Loading;
