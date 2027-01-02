'use strict';
// NYX Lobby 3D: a small Plains scene plus Minecraft player models wearing their REAL skins. Built on three.js (vendor/three.min.js).
// Cheap on purpose: one low-poly terrain, a few blocky trees, instanced flowers, a handful of cloud blocks, one shadow-casting sun.
// Nothing here fetches anything: skins arrive as data URLs from the main process (which validates and caches them).
const Lobby3D = (() => {
  const PX = 1 / 16; // one skin pixel in world units: a player is 32 px = 2 units tall
  const FACE_ORDER = ['left', 'right', 'top', 'bottom', 'front', 'back']; // three.js BoxGeometry order: +x, -x, +y, -y, +z, -z

  /** Minecraft skin layout of a box w*h*d whose texture block starts at (u, v). The character looks toward +z. */
  function skinRects(w, h, d, u, v) {
    return {
      right: [u, v + d, d, h], front: [u + d, v + d, w, h], left: [u + d + w, v + d, d, h], back: [u + d + w + d, v + d, w, h],
      top: [u + d, v, w, d], bottom: [u + d + w, v, w, d],
    };
  }

  /** UV array (24 vertices x 2) for a BoxGeometry, from the skin rectangles. */
  function boxUVs(rects, texW, texH) {
    const out = [];
    for (const face of FACE_ORDER) {
      const [x, y, w, h] = rects[face];
      const u0 = x / texW, u1 = (x + w) / texW, v0 = 1 - y / texH, v1 = 1 - (y + h) / texH;
      out.push(u0, v0, u1, v0, u0, v1, u1, v1); // top-left, top-right, bottom-left, bottom-right (BoxGeometry vertex order)
    }
    return out;
  }

  /** Old 64x32 skins have no left arm/leg: copy the right ones, mirrored, into the 64x64 positions (what the game does). */
  function upgradeLegacy(ctx, img) {
    ctx.clearRect(0, 0, 64, 64);
    ctx.drawImage(img, 0, 0);
    const flip = (sx, sy, dx, dy, w, h) => {
      ctx.save(); ctx.translate(dx + w, dy); ctx.scale(-1, 1);
      ctx.drawImage(ctx.canvas, sx, sy, w, h, 0, 0, w, h); ctx.restore();
    };
    const limb = (sx, sy, dx, dy, w, h, d) => {
      flip(sx + d, sy, dx + d, dy, w, d);                       // top
      flip(sx + d + w, sy, dx + d + w, dy, w, d);               // bottom
      flip(sx + d + w, sy + d, dx, dy + d, d, h);               // new right side <- old left side
      flip(sx + d, sy + d, dx + d, dy + d, w, h);               // front
      flip(sx, sy + d, dx + d + w, dy + d, d, h);               // new left side <- old right side
      flip(sx + d + w + d, sy + d, dx + d + w + d, dy + d, w, h); // back
    };
    limb(0, 16, 16, 48, 4, 12, 4);   // leg
    limb(40, 16, 32, 48, 4, 12, 4);  // arm
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('skin image failed')); i.src = src; });
  }

  // ---- seeded random so the scenery is the same on every start ----
  const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  function create(canvas, labelHost, opts = {}) {
    const T = THREE;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio || 1.5));
    // r150 default (legacy) colour handling: hex colours and textures are used as authored, which keeps Minecraft colours true.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    const scene = new T.Scene();
    const sky = { top: new T.Color('#4d9be8'), bottom: new T.Color('#cfe8ff') };
    scene.fog = new T.Fog(sky.bottom, 22, 70);
    const camera = new T.PerspectiveCamera(42, 1, 0.1, 200);

    // sky dome with a simple vertical gradient
    const dome = new T.Mesh(new T.SphereGeometry(90, 24, 12), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: sky.top }, bottom: { value: sky.bottom } },
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float h; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(0.0, 0.7, h)), 1.0); }',
    }));
    scene.add(dome);

    // light: warm sun with soft shadows + sky/ground fill
    const sun = new T.DirectionalLight('#fff1d6', 1.15);
    sun.position.set(-8, 14, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
    sun.shadow.bias = -0.0005;
    scene.add(sun, sun.target);
    scene.add(new T.HemisphereLight('#bfe0ff', '#6b8f4e', 0.75));
    const sunDisc = new T.Mesh(new T.BoxGeometry(5, 5, 1), new T.MeshBasicMaterial({ color: '#fff7d6', fog: false }));
    sunDisc.position.set(-34, 40, -60); sunDisc.lookAt(0, 0, 0); scene.add(sunDisc);

    // terrain: rolling hills, flat around the stage
    const R = rng(11);
    const hillAt = (x, z) => {
      const r = Math.hypot(x, z);
      const k = Math.min(1, Math.max(0, (r - 7) / 9)); const flat = k * k * (3 - 2 * k);
      return flat * (Math.sin(x * 0.13) * 2.2 + Math.cos(z * 0.11 + 1) * 2.0 + Math.sin((x + z) * 0.07) * 3.0 + 3.2);
    };
    const tg = new T.PlaneGeometry(130, 130, 70, 70); tg.rotateX(-Math.PI / 2);
    const tp = tg.attributes.position; const colors = [];
    const g1 = new T.Color('#5fa84a'), g2 = new T.Color('#3f7f36'), g3 = new T.Color('#86c25a'), tmp = new T.Color();
    for (let i = 0; i < tp.count; i++) {
      const y = hillAt(tp.getX(i), tp.getZ(i)); tp.setY(i, y);
      tmp.copy(g2).lerp(g1, Math.min(1, y / 4 + 0.35)).lerp(g3, R() * 0.25);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    tg.setAttribute('color', new T.Float32BufferAttribute(colors, 3)); tg.computeVertexNormals();
    const terrain = new T.Mesh(tg, new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    terrain.receiveShadow = true; scene.add(terrain);

    // trees: layered square canopies on a trunk, each swaying a little in the wind
    const trees = [];
    const trunkMat = new T.MeshStandardMaterial({ color: '#6b4a2a', roughness: 1 });
    const leafMats = ['#3f8f3a', '#4aa043', '#3a8636'].map((c) => new T.MeshStandardMaterial({ color: c, roughness: 1 }));
    const spots = [[-9, -6], [-13, 2], [-7.5, 8], [9, -5], [12.5, 3], [8, 9], [-4, -13], [5, -14], [0, -10], [-16, -9], [16, -8], [-11, 14], [13, 13], [2, -19]];
    for (const [x, z] of spots) {
      const g = new T.Group(); const s = 0.8 + R() * 0.7; const trunkH = 2.4 * s;
      const trunk = new T.Mesh(new T.BoxGeometry(0.5 * s, trunkH, 0.5 * s), trunkMat); trunk.position.y = trunkH / 2; trunk.castShadow = true; g.add(trunk);
      [[2.6, 0.9, 0], [2.0, 0.9, 0.9], [1.2, 0.8, 1.7]].forEach(([w, h, up], i) => {
        const leaf = new T.Mesh(new T.BoxGeometry(w * s, h * s, w * s), leafMats[i % 3]);
        leaf.position.y = trunkH - 0.4 * s + up * s; leaf.castShadow = true; leaf.receiveShadow = true; g.add(leaf);
      });
      g.position.set(x, hillAt(x, z), z); g.rotation.y = R() * 3; scene.add(g); trees.push({ g, ph: R() * 6.28, amp: 0.012 + R() * 0.012 });
    }

    // flowers + grass blades (instanced)
    const FL = 170;
    const stems = new T.InstancedMesh(new T.BoxGeometry(0.04, 0.3, 0.04), new T.MeshStandardMaterial({ color: '#3f8f3a' }), FL);
    const heads = new T.InstancedMesh(new T.BoxGeometry(0.13, 0.13, 0.13), new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), FL);
    const petal = ['#e8453c', '#ffd23f', '#ffffff', '#4da3ff', '#ff8fd0'].map((c) => new T.Color(c));
    const flowers = [];
    for (let i = 0; i < FL; i++) {
      const a = R() * 6.28, r = 3.5 + R() * 24; const x = Math.cos(a) * r, z = Math.sin(a) * r;
      flowers.push({ x, y: hillAt(x, z), z, ph: R() * 6.28 }); heads.setColorAt(i, petal[(R() * petal.length) | 0]);
    }
    scene.add(stems, heads);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v3 = new T.Vector3(), one = new T.Vector3(1, 1, 1);
    const sway = (t) => {
      flowers.forEach((f, i) => {
        const w = Math.sin(t * 1.6 + f.ph) * 0.18;
        e.set(w, 0, w * 0.6); q.setFromEuler(e);
        m4.compose(v3.set(f.x, f.y + 0.15, f.z), q, one); stems.setMatrixAt(i, m4);
        m4.compose(v3.set(f.x + Math.sin(w) * 0.15, f.y + 0.32, f.z), q, one); heads.setMatrixAt(i, m4);
      });
      stems.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
    };

    // clouds: a few clusters of white blocks drifting slowly
    const clouds = [];
    const cloudMat = new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, fog: false });
    for (let i = 0; i < 7; i++) {
      const c = new T.Group(); const n = 5 + ((R() * 5) | 0);
      for (let k = 0; k < n; k++) { const b = new T.Mesh(new T.BoxGeometry(2.4 + R() * 3, 0.9, 2 + R() * 2.5), cloudMat); b.position.set(k * 2.2 - n, R() * 0.4, R() * 2); c.add(b); }
      c.position.set(-60 + R() * 120, 22 + R() * 10, -30 - R() * 40); scene.add(c); clouds.push({ c, v: 0.5 + R() * 0.6 });
    }

    // ---- players ----
    const rigs = new Map();
    const unskinned = new T.MeshStandardMaterial({ color: '#8b93a8', roughness: 0.9 });

    function makeRig(id) {
      const root = new T.Group();
      const parts = {};
      root.userData = { id, appear: 0, leaving: false };
      const tag = document.createElement('div'); tag.className = 'lobby-tag'; labelHost.append(tag);
      return { id, root, parts, tag, mats: [], tex: null, slim: false, emote: null, emoteT0: 0, seed: Math.random() * 6, info: {} };
    }

    function buildBody(rig, slim) {
      const t = THREE;
      while (rig.root.children.length) { const c = rig.root.children.pop(); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      const armW = slim ? 3 : 4;
      const spec = {
        head: { w: 8, h: 8, d: 8, uv: [0, 0], ov: [32, 0], pivot: [0, 24, 0], off: [0, 4, 0], grow: 0.5 },
        body: { w: 8, h: 12, d: 4, uv: [16, 16], ov: [16, 32], pivot: [0, 12, 0], off: [0, 6, 0], grow: 0.25 },
        armR: { w: armW, h: 12, d: 4, uv: [40, 16], ov: [40, 32], pivot: [-(4 + armW / 2), 22, 0], off: [0, -4, 0], grow: 0.25 },
        armL: { w: armW, h: 12, d: 4, uv: [32, 48], ov: [48, 48], pivot: [4 + armW / 2, 22, 0], off: [0, -4, 0], grow: 0.25 },
        legR: { w: 4, h: 12, d: 4, uv: [0, 16], ov: [0, 32], pivot: [-2, 12, 0], off: [0, -6, 0], grow: 0.25 },
        legL: { w: 4, h: 12, d: 4, uv: [16, 48], ov: [0, 48], pivot: [2, 12, 0], off: [0, -6, 0], grow: 0.25 },
      };
      rig.slim = slim;
      for (const [name, s] of Object.entries(spec)) {
        const pivot = new t.Group(); pivot.position.set(s.pivot[0] * PX, s.pivot[1] * PX, s.pivot[2] * PX);
        for (const layer of ['base', 'over']) {
          const g = layer === 'base' ? 0 : s.grow;
          const geo = new t.BoxGeometry((s.w + g * 2) * PX, (s.h + g * 2) * PX, (s.d + g * 2) * PX);
          const [u, v] = layer === 'base' ? s.uv : s.ov;
          geo.setAttribute('uv', new t.Float32BufferAttribute(boxUVs(skinRects(s.w, s.h, s.d, u, v), 64, 64), 2));
          const mesh = new t.Mesh(geo, unskinned);
          mesh.position.set(s.off[0] * PX, s.off[1] * PX, s.off[2] * PX);
          mesh.castShadow = layer === 'base'; mesh.userData.layer = layer;
          if (layer === 'over') mesh.visible = false; // no overlay until a real skin is applied
          pivot.add(mesh);
        }
        rig.parts[name] = pivot; rig.root.add(pivot);
      }
    }

    async function applySkin(rig, skin) {
      const slim = skin.model === 'slim';
      if (!rig.parts.head || slim !== rig.slim) buildBody(rig, slim);
      const img = await loadImage(skin.dataUrl);
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
      const ctx = cv.getContext('2d', { willReadFrequently: false });
      if (img.height === 32) upgradeLegacy(ctx, img); else ctx.drawImage(img, 0, 0);
      const tex = new T.CanvasTexture(cv);
      tex.magFilter = T.NearestFilter; tex.minFilter = T.NearestFilter; tex.generateMipmaps = false;
      const base = new T.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.95 });
      const over = new T.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.95, side: T.DoubleSide });
      if (rig.tex) rig.tex.dispose(); rig.mats.forEach((m) => m.dispose());
      rig.tex = tex; rig.mats = [base, over];
      for (const p of Object.values(rig.parts)) p.children.forEach((m) => { m.material = m.userData.layer === 'over' ? over : base; m.visible = true; });
      if (img.height === 32) for (const n of ['armR', 'armL', 'legR', 'legL', 'body']) rig.parts[n].children[1].visible = n === 'body' ? false : false; // legacy skins have no overlay layers
      rig.skinned = true;
    }

    function setPlayers(list, meId) {
      const ids = new Set(list.map((p) => p.id));
      for (const [id, rig] of rigs) if (!ids.has(id) && !rig.root.userData.leaving) { rig.root.userData.leaving = true; rig.root.userData.t = 0; }
      // me in the middle, the others alternate left and right
      const sorted = [...list].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));
      const order = []; sorted.forEach((p, i) => { if (i === 0) order.push(p); else if (i % 2) order.push(p); else order.unshift(p); });
      const n = order.length, gap = 1.45;
      order.forEach((p, i) => {
        let rig = rigs.get(p.id);
        if (!rig) { rig = makeRig(p.id); buildBody(rig, p.model === 'slim'); rigs.set(p.id, rig); scene.add(rig.root); rig.root.scale.setScalar(0.001); }
        rig.root.userData.leaving = false;
        const x = (i - (n - 1) / 2) * gap;
        rig.target = { x, z: -Math.abs(x) * 0.14, ry: -x * 0.07 };
        if (rig.root.position.x === 0 && rig.root.position.z === 0 && !rig.placed) { rig.root.position.set(x, hillAt(x, 0), rig.target.z); rig.placed = true; }
        rig.info = p;
        const key = `${p.skinKey || ''}|${p.model || ''}`;
        if (rig.skinKey !== key) {
          rig.skinKey = key;
          if (p.skin && p.skin.dataUrl) applySkin(rig, p.skin).catch(() => { rig.skinned = false; });
        }
        rig.tag.replaceChildren(...tagContent(p, !!p.skin));
        rig.tag.dataset.me = p.id === meId ? '1' : '';
      });
    }

    function tagContent(p, hasSkin) {
      const out = [];
      const name = document.createElement('span'); name.className = 'nm'; name.textContent = p.name; out.push(name);
      if (p.leader) { const c = document.createElement('i'); c.className = 'crown'; c.title = 'Party leader'; c.textContent = '\u265B'; out.unshift(c); }
      if (p.ready) { const r = document.createElement('i'); r.className = 'rdy'; r.title = 'Ready'; r.textContent = '\u2713'; out.push(r); }
      if (p.speaking) { const s = document.createElement('i'); s.className = 'spk'; s.title = 'Speaking'; out.push(s); }
      if (p.muted) { const m = document.createElement('i'); m.className = 'mut'; m.title = 'Muted'; m.textContent = '\u2715'; out.push(m); }
      if (!hasSkin) { const h = document.createElement('small'); h.textContent = p.noSkinText || 'no skin'; out.push(h); }
      return out;
    }

    const EMOTES = {
      wave: (r, t) => { r.parts.armR.rotation.z = -2.5 + Math.sin(t * 9) * 0.35; r.parts.armR.rotation.x = 0; },
      dance: (r, t) => { r.root.rotation.y += Math.sin(t * 6) * 0.35; r.parts.armL.rotation.z = 2.2 + Math.sin(t * 12) * 0.4; r.parts.armR.rotation.z = -2.2 - Math.sin(t * 12) * 0.4; r.root.position.y += Math.abs(Math.sin(t * 6)) * 0.12; },
      cheer: (r, t) => { r.parts.armL.rotation.z = 2.9; r.parts.armR.rotation.z = -2.9; r.root.position.y += Math.abs(Math.sin(t * 7)) * 0.16; },
      bow: (r, t) => { const k = Math.sin(Math.min(1, t / 2.4) * Math.PI); r.parts.body.rotation.x = k * 0.9; r.parts.head.rotation.x = k * 0.3; },
    };
    function emote(id, name) { const r = rigs.get(id); if (r && EMOTES[name]) { r.emote = name; r.emoteT0 = performance.now() / 1000; } }

    // ---- camera: a few presets, a slow drift and a smooth move between them ----
    const presets = [
      { pos: [0, 1.55, 6.0], look: [0, 1.05, 0] }, { pos: [-4.4, 1.35, 4.6], look: [0.2, 1.1, 0] },
      { pos: [4.2, 2.3, 5.6], look: [-0.2, 1.0, 0] }, { pos: [0.4, 3.6, 8.2], look: [0, 0.9, 0] },
    ];
    let presetIdx = 0, auto = !reduce, lastSwitch = 0;
    const camPos = new T.Vector3(...presets[0].pos), camLook = new T.Vector3(...presets[0].look);
    function setPreset(i) { presetIdx = ((i % presets.length) + presets.length) % presets.length; lastSwitch = performance.now() / 1000; }
    const fit = () => 1 + Math.max(0, rigs.size - 1) * 0.16;

    function resize() {
      const w = canvas.clientWidth || canvas.parentElement.clientWidth, h = canvas.clientHeight || canvas.parentElement.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(resize); ro.observe(canvas.parentElement); resize();

    // ---- loop ----
    let running = false, raf = 0, last = performance.now() / 1000, frame = 0;
    const proj = new T.Vector3();
    function tick() {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      const now = performance.now() / 1000, dt = Math.min(0.05, now - last); last = now; frame++;
      if (document.hidden) return;
      if (auto && now - lastSwitch > 16) setPreset(presetIdx + 1);
      const pr = presets[presetIdx], f = fit();
      const drift = reduce ? 0 : Math.sin(now * 0.22) * 0.35;
      const goal = new T.Vector3(pr.pos[0] * (pr.pos[0] ? 1 : 1) + drift, pr.pos[1], pr.pos[2] * f);
      camPos.lerp(goal, 1 - Math.pow(0.04, dt)); camLook.lerp(new T.Vector3(...pr.look), 1 - Math.pow(0.03, dt));
      camera.position.copy(camPos); camera.lookAt(camLook);

      if (!reduce) {
        trees.forEach((t) => { t.g.rotation.z = Math.sin(now * 0.9 + t.ph) * t.amp; t.g.rotation.x = Math.cos(now * 0.7 + t.ph) * t.amp * 0.7; });
        clouds.forEach((c) => { c.c.position.x += c.v * dt; if (c.c.position.x > 70) c.c.position.x = -70; });
        if (frame % 2 === 0) sway(now);
      }

      for (const [id, rig] of rigs) {
        const u = rig.root.userData;
        if (u.leaving) { u.t += dt; const k = Math.max(0, 1 - u.t * 3); rig.root.scale.setScalar(Math.max(0.001, k)); if (k <= 0) { disposeRig(rig); rigs.delete(id); continue; } }
        else { u.appear = Math.min(1, u.appear + dt * 2.6); const k = 1 - Math.pow(1 - u.appear, 3); rig.root.scale.setScalar(Math.max(0.001, k * (1 + Math.sin(u.appear * 3.14) * 0.12))); }
        const tg = rig.target; if (tg) { rig.root.position.x += (tg.x - rig.root.position.x) * (1 - Math.pow(0.02, dt)); rig.root.position.z += (tg.z - rig.root.position.z) * (1 - Math.pow(0.02, dt)); }
        const baseY = hillAt(rig.root.position.x, rig.root.position.z);
        rig.root.position.y = baseY; rig.root.rotation.y = (tg ? tg.ry : 0);
        const p = rig.parts, s = now + rig.seed;
        if (p.head) {
          p.head.rotation.y = Math.sin(s * 0.5) * 0.18; p.head.rotation.x = Math.sin(s * 0.37) * 0.05;
          p.body.rotation.x = 0; p.body.position.y = 12 * PX + Math.sin(s * 1.7) * 0.004;
          p.armR.rotation.set(Math.sin(s * 1.7) * 0.05, 0, -0.04 + Math.sin(s * 1.3) * 0.02); p.armL.rotation.set(-Math.sin(s * 1.7) * 0.05, 0, 0.04 - Math.sin(s * 1.3) * 0.02);
          if (rig.emote) { const et = now - rig.emoteT0; if (et > 3) rig.emote = null; else EMOTES[rig.emote](rig, et); }
        }
        proj.set(rig.root.position.x, rig.root.position.y + 2.45 * rig.root.scale.y, rig.root.position.z).project(camera);
        const vis = proj.z < 1 && rig.root.scale.x > 0.2;
        rig.tag.style.display = vis ? '' : 'none';
        rig.tag.style.transform = `translate(-50%, -100%) translate(${((proj.x + 1) / 2) * canvas.clientWidth}px, ${((1 - proj.y) / 2) * canvas.clientHeight}px)`;
      }
      renderer.render(scene, camera);
    }

    function disposeRig(rig) {
      scene.remove(rig.root);
      rig.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      if (rig.tex) rig.tex.dispose(); rig.mats.forEach((m) => m.dispose());
      rig.tag.remove();
    }

    function destroy() {
      running = false; cancelAnimationFrame(raf); ro.disconnect();
      for (const rig of rigs.values()) disposeRig(rig); rigs.clear();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== unskinned) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); });
      unskinned.dispose(); renderer.dispose(); renderer.forceContextLoss();
    }

    return {
      setPlayers, emote, setPreset, nextPreset: () => { auto = false; setPreset(presetIdx + 1); }, setAuto: (v) => { auto = !!v && !reduce; },
      start() { if (!running) { running = true; last = performance.now() / 1000; resize(); raf = requestAnimationFrame(tick); } },
      stop() { running = false; cancelAnimationFrame(raf); }, destroy, resize, emotes: Object.keys(EMOTES),
      stats: () => ({ players: rigs.size, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, presets: presets.length, preset: presetIdx }),
      renderOnce() { last = performance.now() / 1000; running = true; tick(); running = false; cancelAnimationFrame(raf); },
    };
  }

  return { create, skinRects, boxUVs };
})();
if (typeof module !== 'undefined') module.exports = Lobby3D;
