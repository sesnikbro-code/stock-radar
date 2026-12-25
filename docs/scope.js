/* The radar scope: the first thing the app shows. Every stock the scan analysed is a faint dot, the day's picks are
   bright echoes. Direction = sector (always the same place), distance from the centre = risk, length = strength.
   The beam goes round twice when the screen opens and stops; a tap on the centre starts it again. */
'use strict';
(function () {
  const SECTORS = ['טכנולוגיה', 'תקשורת', 'צריכה מחזורית', 'צריכה בסיסית', 'בריאות', 'פיננסים', 'נדל"ן', 'תעשייה',
    'חומרי גלם', 'אנרגיה', 'תשתיות'];
  const SHORT = { 'צריכה מחזורית': 'צריכה', 'צריכה בסיסית': 'מזון ובית', 'חומרי גלם': 'חומרים' };
  const TAU = Math.PI * 2;
  const RINGS = [[10, ''], [35, 'נמוך'], [60, 'בינוני'], [85, 'גבוה']];
  const MAX_RISK = 85, TURN = 2600, TURNS = 2;
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const num = (v) => typeof v === 'number' && isFinite(v);

  // the same ticker always lands on the same spot inside its sector
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; }
  const HUB = 0.2;                                       // the disc in the middle: the S&P 500, the home position
  const radius = (risk, R) => R * (HUB + 0.1 + (0.9 - HUB) * Math.pow(Math.min(MAX_RISK, Math.max(1, num(risk) ? risk : 45)) / MAX_RISK, 0.62));

  function layout(items, size) {
    const c = size / 2, R = c - 24;                       // 24 px for the ring with the sector names
    const slot = (sec) => { const k = SECTORS.indexOf(sec); return k >= 0 ? k : SECTORS.length - 1; };
    const picks = items.filter((x) => x.pick), dots = items.filter((x) => !x.pick);
    const at = (a, r) => [c + r * Math.sin(a), c - r * Math.cos(a)];
    const bySlot = {};
    picks.forEach((p) => { (bySlot[slot(p.sector)] = bySlot[slot(p.sector)] || []).push(p); });
    // the order of the sectors never changes; a sector with picks gets a wider slice. Technology stays at the top.
    const wide = SECTORS.map((_, k) => 1 + 0.55 * Math.min(4, (bySlot[k] || []).length));
    const sum = wide.reduce((x, y) => x + y, 0);
    const slices = []; let from = -wide[0] / sum * TAU / 2;
    wide.forEach((w) => { const d = w / sum * TAU; slices.push({ a0: from, a1: from + d, mid: from + d / 2, d }); from += d; });
    const pts = [];
    Object.keys(bySlot).forEach((k) => {
      const S = slices[k], list = bySlot[k].sort((a, b) => (a.risk || 0) - (b.risk || 0));
      list.forEach((p, j) => pts.push({ p, k: +k, S, a: S.a0 + S.d * ((j + 0.5) / list.length), r: radius(p.risk, R) }));
    });
    // echoes that touch move apart inside their own sector; only when there is no room does the distance give a little
    for (let it = 0; it < 120; it++) {
      let moved = false;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const A = pts[i], B = pts[j], [x1, y1] = at(A.a, A.r), [x2, y2] = at(B.a, B.r);
          if (Math.hypot(x1 - x2, y1 - y2) >= 40) continue;
          let da = A.a - B.a; da -= TAU * Math.round(da / TAU);
          const s = da >= 0 ? 1 : -1, clampA = (q, a) => Math.min(q.S.a1 - 9 / q.r, Math.max(q.S.a0 + 9 / q.r, a));
          A.a = clampA(A, A.a + s * 1.6 / A.r); B.a = clampA(B, B.a - s * 1.6 / B.r);
          if (it > 50) { const o = A.r >= B.r ? 1 : -1; A.r = Math.min(R - 12, Math.max(R * (HUB + 0.08), A.r + o * 0.5)); B.r = Math.min(R - 12, Math.max(R * (HUB + 0.08), B.r - o * 0.5)); }
          moved = true;
        }
      }
      if (!moved) break;
    }
    pts.forEach((q) => { [q.x, q.y] = at(q.a, q.r); });
    // the name of each echo goes where it covers the least
    const W = (t) => t.length * 8.6 + 6, boxes = [];
    const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    pts.slice().sort((a, b) => a.y - b.y).forEach((q) => {
      const w = W(q.p.ticker), h = 15;
      const opts = [['b', q.x - w / 2, q.y + 15], ['t', q.x - w / 2, q.y - 15 - h], ['r', q.x + 17, q.y - h / 2], ['l', q.x - 17 - w, q.y - h / 2]];
      let best = null;
      opts.forEach(([side, x, y], n) => {
        const box = [x, y, x + w, y + h];
        let cost = n * 3 + over(box, [c - R * HUB, c - R * HUB, c + R * HUB, c + R * HUB]) * 2;
        pts.forEach((o) => { if (o !== q) cost += over(box, [o.x - 12, o.y - 10, o.x + 12, o.y + 10]) * 3; });
        boxes.forEach((b) => { cost += over(box, b) * 3; });
        [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(([px, py]) => { const e = Math.hypot(px - c, py - c) - (R - 2); if (e > 0) cost += e * 30; });
        if (!best || cost < best.cost) best = { cost, side, box };
      });
      q.side = best.side; boxes.push(best.box);
    });
    const field = dots.map((p) => {
      const k = slot(p.sector), h = hash(p.ticker), h2 = hash(p.ticker + '*');
      const a = slices[k].a0 + slices[k].d * (0.06 + 0.88 * h);
      const r = Math.min(R - 4, radius(p.risk, R) + (h2 - 0.5) * 9);
      const [x, y] = at(a, r);
      return { p, a, r, x, y };
    });
    return { c, R, slices, pts, field };
  }

  function drawStatic(ctx, L, size) {
    const { c, R, slices, field } = L;
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(c, c, 0, c, c, R);
    g.addColorStop(0, '#12465a'); g.addColorStop(0.55, '#0b2f3f'); g.addColorStop(1, '#071f2b');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, TAU); ctx.fill();
    // sector borders
    ctx.strokeStyle = 'rgba(111,190,214,.13)'; ctx.lineWidth = 1;
    slices.forEach(({ a1: a }) => {
      ctx.beginPath(); ctx.moveTo(c + R * HUB * Math.sin(a), c - R * HUB * Math.cos(a)); ctx.lineTo(c + R * Math.sin(a), c - R * Math.cos(a)); ctx.stroke();
    });
    // range rings: how risky
    RINGS.forEach(([v], i) => {
      const r = i === RINGS.length - 1 ? R : radius(v, R);
      ctx.strokeStyle = i === RINGS.length - 1 ? 'rgba(134,212,235,.75)' : 'rgba(111,190,214,.34)';
      ctx.lineWidth = i === RINGS.length - 1 ? 1.5 : 1;
      ctx.beginPath(); ctx.arc(c, c, r, 0, TAU); ctx.stroke();
    });
    // bezel ticks
    for (let d = 0; d < 360; d += 5) {
      const a = d * Math.PI / 180, l = d % 30 === 0 ? 6 : 3;
      ctx.strokeStyle = d % 30 === 0 ? 'rgba(134,212,235,.8)' : 'rgba(134,212,235,.4)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(c + (R + 1) * Math.sin(a), c - (R + 1) * Math.cos(a)); ctx.lineTo(c + (R + 1 + l) * Math.sin(a), c - (R + 1 + l) * Math.cos(a)); ctx.stroke();
    }
    // the home position in the middle
    ctx.fillStyle = 'rgba(4,22,31,.62)'; ctx.beginPath(); ctx.arc(c, c, R * HUB, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(134,212,235,.55)'; ctx.lineWidth = 1; ctx.stroke();
    // all the other stocks of the scan
    field.forEach((f) => {
      const up = num(f.p.upside) ? f.p.upside : 50;
      ctx.fillStyle = `rgba(126,205,226,${(0.2 + 0.45 * Math.min(1, Math.max(0, (up - 35) / 40))).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.p.saved ? 2.4 : 1.6, 0, TAU); ctx.fill();
    });
  }

  function echo(ctx, L, q, light, on) {
    const { c } = L, len = (6 + 7 * q.p.strength) / q.r, a0 = q.a - Math.PI / 2;
    ctx.save(); ctx.lineCap = 'round';
    const col = on ? [255, 244, 214] : [255, 196, 77];
    [[14, 0.1], [9, 0.22], [5, 1]].forEach(([w, al]) => {
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${(al * light).toFixed(3)})`; ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(c, c, q.r, a0 - len, a0 + len); ctx.stroke();
    });
    ctx.restore();
  }

  function create(host, opts) {
    const items = opts.items || [];
    const size = Math.min(430, Math.max(260, Math.floor(host.clientWidth)));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const L = layout(items, size);
    host.style.height = size + 'px';
    host.innerHTML = `<canvas width="${size * dpr}" height="${size * dpr}" style="width:${size}px;height:${size}px" aria-hidden="true"></canvas><div class="scope-over" style="width:${size}px;height:${size}px"></div>`;
    const cv = host.querySelector('canvas'), over = host.querySelector('.scope-over'), ctx = cv.getContext('2d');
    const back = document.createElement('canvas'); back.width = cv.width; back.height = cv.height;
    const bctx = back.getContext('2d'); bctx.scale(dpr, dpr); drawStatic(bctx, L, size);
    ctx.scale(dpr, dpr);
    let sel = opts.selected || null, raf = 0, t0 = 0, dead = false;

    const names = SECTORS.map((s, k) => {
      const deg = (L.slices[k].mid * 180 / Math.PI + 360) % 360, low = deg > 95 && deg < 265;
      const r = L.R + 15, a = deg * Math.PI / 180, x = L.c + r * Math.sin(a), y = L.c - r * Math.cos(a);
      const has = items.some((i) => i.pick && i.sector === s);
      return `<span class="sec${has ? ' has' : ''}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;transform:translate(-50%,-50%) rotate(${(low ? deg + 180 : deg).toFixed(1)}deg)">${SHORT[s] || s}</span>`;
    }).join('');
    // the ring names go where there are the fewest echoes and names
    const spots = [];
    for (let d = 0; d < 360; d += 6) {
      const a = d * Math.PI / 180;
      const cost = RINGS.slice(1).reduce((x, [v], i) => {
        const r = i === 2 ? L.R - 9 : radius(v, L.R) - 9, px = L.c + r * Math.sin(a), py = L.c - r * Math.cos(a);
        return x + L.pts.reduce((y, q) => y + Math.max(0, 60 - Math.hypot(q.x - px, q.y - py)), 0);
      }, 0);
      spots.push([cost + Math.abs(d - 180) * 0.05, a]);
    }
    const ra = spots.sort((x, y) => x[0] - y[0])[0][1];
    const rings = RINGS.slice(1).map(([v, l], i) => {
      const r = i === 2 ? L.R - 9 : radius(v, L.R) - 9;
      return `<span class="rng" style="left:${(L.c + r * Math.sin(ra)).toFixed(1)}px;top:${(L.c - r * Math.cos(ra)).toFixed(1)}px">${l}</span>`;
    }).join('');
    over.innerHTML = names + rings + `<button type="button" class="hub" aria-label="הפעל שוב את האלומה" style="left:${L.c}px;top:${L.c}px;width:${(L.R * HUB * 2).toFixed(0)}px;height:${(L.R * HUB * 2).toFixed(0)}px">${opts.hub || ''}</button>`
      + L.pts.map((q) => `<button type="button" class="blip ${q.side}" data-t="${q.p.ticker}" style="left:${q.x.toFixed(1)}px;top:${q.y.toFixed(1)}px" aria-label="${q.p.ticker}, ${String(q.p.sector || '').replace(/"/g, '״')}, סיכון ${Math.round(q.p.risk || 0)}"><i></i><span>${q.p.ticker}</span></button>`).join('');

    function frame(angle, running) {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(back, 0, 0, size, size);
      if (running && ctx.createConicGradient) {
        const g = ctx.createConicGradient(angle - Math.PI / 2, L.c, L.c), tail = 0.2;
        g.addColorStop(0, 'rgba(63,208,234,0)'); g.addColorStop(1 - tail, 'rgba(63,208,234,0)');
        g.addColorStop(1 - 0.05, 'rgba(63,208,234,.2)'); g.addColorStop(1, 'rgba(120,232,250,.52)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.c, L.c, L.R, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(190,245,255,.85)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(L.c, L.c); ctx.lineTo(L.c + L.R * Math.sin(angle), L.c - L.R * Math.cos(angle)); ctx.stroke();
      }
      L.pts.forEach((q) => {
        let light = 1;
        if (running) {
          const done = Math.floor((angle - q.a) / TAU) >= 0;        // the beam has reached it at least once
          const behind = ((angle - q.a) % TAU + TAU) % TAU;
          light = done ? 0.72 + 0.6 * Math.exp(-behind * 2.2) : 0;
        }
        if (light > 0) echo(ctx, L, q, Math.min(1.25, light), q.p.ticker === sel);
        const b = over.querySelector(`[data-t="${CSS.escape(q.p.ticker)}"]`);
        if (b) b.classList.toggle('off', light <= 0);
      });
    }
    function sweep() {
      cancelAnimationFrame(raf);
      if (reduced()) { frame(0, false); return; }
      t0 = performance.now();
      const run = (t) => {
        if (dead) return;
        const k = (t - t0) / TURN;
        if (k >= TURNS) { frame(0, false); return; }
        frame(k * TAU, true);
        raf = requestAnimationFrame(run);
      };
      raf = requestAnimationFrame(run);
    }
    function select(t) {
      sel = t;
      over.querySelectorAll('.blip').forEach((b) => { const on = b.dataset.t === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      if (!raf || performance.now() - t0 > TURN * TURNS) frame(0, false);
    }
    over.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      e.stopPropagation();
      if (b.classList.contains('hub')) { sweep(); return; }
      select(b.dataset.t);
      if (opts.onSelect) opts.onSelect(b.dataset.t);
    });
    if (opts.still) frame(0, false); else sweep();
    select(sel);
    return { select, sweep, stop() { dead = true; cancelAnimationFrame(raf); } };
  }

  window.RadarScope = { create, SECTORS };
})();
