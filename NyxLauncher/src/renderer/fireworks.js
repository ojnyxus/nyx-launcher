'use strict';
// New Year fireworks (1-15 January 2027): a few bursts on the home screen and on PLAY. Never blocks clicks.
(function () {
  const on = () => { const d = new Date(); return d.getFullYear() === 2027 && d.getMonth() === 0 && d.getDate() <= 15; };
  function burst(seconds = 3) {
    if (!on() || matchMedia('(prefers-reduced-motion: reduce)').matches || document.getElementById('fireworks')) return;
    const c = document.createElement('canvas');
    c.id = 'fireworks';
    c.style.cssText = 'position:fixed;inset:0;z-index:250;pointer-events:none';
    c.width = innerWidth; c.height = innerHeight;
    document.body.appendChild(c);
    const g = c.getContext('2d');
    const parts = [];
    const colors = ['#ff5a5a', '#ffd250', '#5ac8ff', '#be78ff', '#6eff96'];
    let last = 0;
    const start = performance.now();
    (function frame(now) {
      const t = (now - start) / 1000;
      if (t < seconds && now - last > 260) {
        last = now;
        const x = c.width * (0.15 + Math.random() * 0.7), y = c.height * (0.12 + Math.random() * 0.4), col = colors[(Math.random() * colors.length) | 0];
        for (let i = 0; i < 46; i++) { const a = (i / 46) * Math.PI * 2, v = 1.5 + Math.random() * 2.6; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col }); }
      }
      g.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.035; p.vx *= 0.985; p.life -= 0.012;
        if (p.life <= 0) continue;
        g.globalAlpha = p.life; g.fillStyle = p.col; g.fillRect(p.x, p.y, 3, 3);
      }
      if (t < seconds + 1.6) requestAnimationFrame(frame); else c.remove();
    })(start);
  }
  window.Fireworks = { burst, on };
})();
