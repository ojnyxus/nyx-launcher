'use strict';
// A real 3D Minecraft player made of CSS boxes (no library): skin + cape, drag to turn, click to wave, idle animation.
(function () {
  const S = 7; // screen pixels per skin pixel

  function defaultSkin() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const box = (u, v, w, h, d, col) => { g.fillStyle = col; g.fillRect(u + d, v, w * 2, d); g.fillRect(u, v + d, (w + d) * 2, h); };
    box(0, 0, 8, 8, 8, '#c99b7a'); g.fillStyle = '#2a2a33'; g.fillRect(8, 8, 8, 2); g.fillStyle = '#3d94ff'; g.fillRect(9, 12, 2, 1); g.fillRect(13, 12, 2, 1);
    box(16, 16, 8, 12, 4, '#23232c'); box(40, 16, 4, 12, 4, '#2c2c37'); box(32, 48, 4, 12, 4, '#2c2c37');
    box(0, 16, 4, 12, 4, '#15151b'); box(16, 48, 4, 12, 4, '#15151b');
    return c.toDataURL();
  }

  function el(cls, style) { const d = document.createElement('div'); d.className = cls; if (style) d.style.cssText = style; return d; }

  function box(img, u, v, w, h, d, texH = 64, grow = 0) {
    const g = el('sk-box');
    const face = (fu, fv, fw, fh, transform) => {
      const f = el('sk-face', `width:${fw * S}px;height:${fh * S}px;left:${-fw * S / 2}px;top:${-fh * S / 2}px;transform:${transform};`
        + `background-size:${64 * S}px ${texH * S}px;background-position:${-fu * S}px ${-fv * S}px`);
      f.style.backgroundImage = `url("${img}")`;
      g.appendChild(f);
    };
    const k = 1 + grow;
    face(u + d, v + d, w, h, `translateZ(${d * S / 2 * k}px) scale(${k})`);
    face(u + d + w + d, v + d, w, h, `rotateY(180deg) translateZ(${d * S / 2 * k}px) scale(${k})`);
    face(u, v + d, d, h, `rotateY(-90deg) translateZ(${w * S / 2 * k}px) scale(${k})`);
    face(u + d + w, v + d, d, h, `rotateY(90deg) translateZ(${w * S / 2 * k}px) scale(${k})`);
    face(u + d, v, w, d, `rotateX(90deg) translateZ(${h * S / 2 * k}px) scale(${k})`);
    face(u + d + w, v, w, d, `rotateX(-90deg) translateZ(${h * S / 2 * k}px) scale(${k})`);
    return g;
  }

  /** A limb or part whose pivot sits at (x, y) in skin pixels; dy moves the box below the pivot (shoulder, hip). */
  function part(cls, x, y, dy, ...boxes) {
    const p = el('sk-part', `transform:translate3d(${x * S}px,${y * S}px,0)`);
    const swing = el('sk-swing ' + cls);
    const off = el('sk-box', `transform:translateY(${dy * S}px)`);
    boxes.forEach((b) => off.appendChild(b));
    swing.appendChild(off); p.appendChild(swing);
    return p;
  }

  function create({ skin, slim, cape } = {}) {
    const img = skin || defaultSkin();
    const arm = slim ? 3 : 4;
    const stage = el('sk-stage'), turn = el('sk-turn'), body = el('sk-body');
    body.append(
      part('head', 0, -6, -4, box(img, 0, 0, 8, 8, 8), box(img, 32, 0, 8, 8, 8, 64, 0.12)),
      part('torso', 0, 0, 0, box(img, 16, 16, 8, 12, 4)),
      part('arm r', -(4 + arm / 2), -4, 4, box(img, 40, 16, arm, 12, 4)),
      part('arm l', 4 + arm / 2, -4, 4, box(img, 32, 48, arm, 12, 4)),
      part('leg r', -2, 6, 6, box(img, 0, 16, 4, 12, 4)),
      part('leg l', 2, 6, 6, box(img, 16, 48, 4, 12, 4)));
    if (cape) {
      const outer = box(cape, 0, 0, 10, 16, 1, 32);
      outer.style.transform = 'rotateY(180deg)'; // the printed side of a cape faces away from the player
      const c = part('cape', 0, -6, 8, outer);
      c.style.transform += ` translateZ(${-2.8 * S}px)`;
      body.appendChild(c);
    }
    turn.appendChild(body); stage.appendChild(turn);

    let angle = cape ? 150 : -24, from = null;
    const apply = () => { turn.style.transform = `rotateX(-8deg) rotateY(${angle}deg)`; };
    apply();
    stage.addEventListener('pointerdown', (e) => { from = { x: e.clientX, a: angle, moved: false }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => { if (!from) return; const dx = e.clientX - from.x; if (Math.abs(dx) > 3) from.moved = true; angle = from.a + dx * 0.8; apply(); });
    stage.addEventListener('pointerup', () => {
      if (from && !from.moved) { stage.classList.add('wave'); setTimeout(() => stage.classList.remove('wave'), 1400); }
      from = null;
    });
    stage.title = 'Drag to turn, click to wave';
    return stage;
  }

  /** Short "here we go" moment on PLAY. Never blocks clicks and removes itself. */
  function cinematic(look, title) {
    document.querySelector('.cine')?.remove();
    const o = el('cine');
    const name = el('cine-name'); name.textContent = title || 'NYX';
    o.append(create(look), name);
    document.body.appendChild(o);
    setTimeout(() => o.remove(), 2400);
  }

  window.Skin3D = { create, cinematic };
})();
