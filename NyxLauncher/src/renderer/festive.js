'use strict';
// Winter theme helpers: snowfall canvas, string lights and the winter scene. Static content only (no API text is
// ever put into innerHTML). Everything animated stops under prefers-reduced-motion and when the window is hidden.
const Festive = (() => {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let canvas = null, ctx = null, flakes = [], running = false, raf = 0, w = 0, h = 0, last = 0;

  function resize() {
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(140, Math.max(50, (w * h) / 14000)));
    while (flakes.length < n) flakes.push(spawn(true));
    flakes.length = n;
  }
  function spawn(anywhere) {
    const z = Math.random();                       // depth: small + slow = far, big + fast = near
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : -10, r: 0.8 + z * 2.6, v: 14 + z * 46, d: Math.random() * Math.PI * 2, s: 0.4 + Math.random() * 0.9, a: 0.35 + z * 0.55 };
  }
  function frame(t) {
    if (!running) return;
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.y += f.v * dt; f.d += f.s * dt; f.x += Math.sin(f.d) * 14 * dt;
      if (f.y > h + 8) Object.assign(f, spawn(false), { x: Math.random() * w });
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fillStyle = '#fff'; ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (reduce || running || !canvas) return;
    running = true; last = performance.now(); resize(); raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(raf); if (ctx) ctx.clearRect(0, 0, w, h); }

  document.addEventListener('visibilitychange', () => { if (document.hidden) { running = false; cancelAnimationFrame(raf); } else if (document.body.classList.contains('xmas')) start(); });
  window.addEventListener('resize', () => { if (running) resize(); });

  /** Colourful string lights along the top bar. */
  function lights(el) {
    const COLORS = ['#ff4d4d', '#ffd166', '#3ddc84', '#4da3ff'];
    const n = Math.max(12, Math.floor(window.innerWidth / 46));
    el.replaceChildren();
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i');
      b.style.left = `${((i + 0.5) / n) * 100}%`;
      b.style.setProperty('--c', COLORS[i % COLORS.length]);
      b.style.animationDelay = `${(i % 7) * 0.35}s`;
      b.style.top = `${Math.sin(i * 1.1) * 2 + 3}px`;
      el.append(b);
    }
  }

  /** Winter landscape for the Play hero. Layers carry data-depth so the scene can drift with the mouse (parallax). */
  function scene() {
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    let stars = '';
    for (let i = 0; i < 70; i++) stars += `<circle cx="${Math.round(rnd() * 1200)}" cy="${Math.round(rnd() * 230)}" r="${(0.5 + rnd() * 1.3).toFixed(1)}" opacity="${(0.35 + rnd() * 0.6).toFixed(2)}"/>`;
    const pine = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${c}"><polygon points="0,-120 34,-62 16,-62 46,-18 22,-18 54,30 -54,30 -22,-18 -46,-18 -16,-62 -34,-62"/><rect x="-6" y="30" width="12" height="14"/></g>`;
    let pines = '';
    [[60, 392, 1.0], [150, 402, .75], [250, 396, .9], [880, 398, .85], [980, 392, 1.05], [1090, 400, .8], [1170, 394, .95]].forEach(([x, y, s]) => { pines += pine(x, y, s, 'var(--pine)'); });
    let back = '';
    [[330, 410, .6], [420, 414, .5], [760, 412, .55], [820, 416, .45]].forEach(([x, y, s]) => { back += pine(x, y, s, 'var(--pine-far)'); });
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 1200 440" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky-top)"/><stop offset="1" stop-color="var(--sky-bot)"/></linearGradient>
        <radialGradient id="moon" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#cfe3ff" stop-opacity=".35"/><stop offset="1" stop-color="#cfe3ff" stop-opacity="0"/></radialGradient>
        <radialGradient id="win" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd27a" stop-opacity=".9"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="1200" height="440" fill="url(#sky)"/>
      <g fill="#fff" data-depth="3">${stars}</g>
      <g data-depth="6"><circle cx="930" cy="110" r="120" fill="url(#moon)"/><circle cx="930" cy="110" r="34" fill="#f4f8ff"/><circle cx="941" cy="102" r="30" fill="var(--sky-top)" opacity=".16"/></g>
      <g data-depth="10"><path d="M0 300 L120 210 L210 270 L330 170 L470 290 L560 230 L700 320 L800 220 L930 300 L1060 200 L1200 290 L1200 440 L0 440Z" fill="var(--mount-far)"/><path d="M330 170 L300 205 L322 198 L338 214 L352 196 L372 204Z M1060 200 L1038 226 L1056 220 L1068 232 L1080 218 L1096 226Z" fill="#eaf3ff" opacity=".85"/></g>
      <g data-depth="16"><path d="M0 340 L140 262 L260 330 L400 250 L540 335 L690 270 L830 342 L980 268 L1100 330 L1200 290 L1200 440 L0 440Z" fill="var(--mount-near)"/>${back}</g>
      <g data-depth="24">
        <path d="M0 392 Q150 372 300 392 T600 390 T900 394 T1200 386 L1200 440 L0 440Z" fill="var(--snow-far)"/>
        ${pines}
        <g><rect x="520" y="352" width="96" height="58" fill="#1a1f2e"/><polygon points="508,352 568,306 628,352" fill="#eef4ff"/><polygon points="508,352 568,310 628,352 616,352 568,318 520,352" fill="#c7d6ee"/><rect x="578" y="372" width="20" height="38" fill="#0c101a"/><rect x="534" y="366" width="26" height="22" fill="#ffcf70"/><circle cx="547" cy="377" r="46" fill="url(#win)"/><rect x="596" y="322" width="12" height="26" fill="#1a1f2e"/></g>
        <path d="M0 418 Q200 396 420 414 T840 410 T1200 404 L1200 440 L0 440Z" fill="var(--snow-near)"/>
      </g>
    </svg>`;
    return t.content.firstElementChild;
  }

  function parallax(host) {
    if (reduce) return;
    host.addEventListener('mousemove', (e) => {
      const r = host.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      host.querySelectorAll('[data-depth]').forEach((g) => { g.style.transform = `translateX(${(-nx * Number(g.dataset.depth)).toFixed(1)}px)`; });
    });
    host.addEventListener('mouseleave', () => host.querySelectorAll('[data-depth]').forEach((g) => { g.style.transform = ''; }));
  }

  return { init(c) { canvas = c; ctx = c.getContext('2d'); }, start, stop, lights, scene, parallax };
})();
