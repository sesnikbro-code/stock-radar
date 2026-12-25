/* רדאר מניות – phone app. Plain JavaScript, no build step. Reads the JSON files that the daily cloud
   run writes to ./data and can start cloud runs through the GitHub API with the user's own token.
   Parts: scope.js (the radar picture), train.js (practice and lessons), app.js (everything else). */
'use strict';
(function () {
  const EMBED = window.__RADAR_EMBED__ || null;      // single-file preview: data is embedded, no network
  const PREVIEW = !!EMBED;
  const WORKFLOW = window.RADAR_WORKFLOW || '';
  const LRM = '‎';
  const app = document.getElementById('app');
  document.documentElement.setAttribute('dir', 'rtl');
  document.documentElement.setAttribute('lang', 'he');

  // ------------------------------------------------------------------ storage (best effort)
  const store = {
    get(k, d = null) { try { const v = localStorage.getItem('radar.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('radar.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
    del(k) { try { localStorage.removeItem('radar.' + k); } catch (e) { /* ignore */ } },
  };

  // ------------------------------------------------------------------ formatting
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  function pct(v, d = 0, sign = false) {
    if (!isNum(v)) return '–';
    const s = (sign && v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%';
    return (s[0] === '+' || s[0] === '-') ? LRM + s : s;
  }
  function price(v) {
    if (!isNum(v)) return '–';
    const s = v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v >= 100 ? v.toFixed(1) : v.toFixed(2);
    return s + '$';
  }
  function money(v) {
    if (!isNum(v)) return '–';
    const a = Math.abs(v);
    let s;
    if (a >= 1e9) s = (a / 1e9).toFixed(1) + ' מיליארד $';
    else if (a >= 1e6) s = (a / 1e6).toFixed(1) + ' מיליון $';
    else if (a >= 1e5) s = Math.round(a / 1e3) + ' אלף $';
    else s = Math.round(a).toLocaleString('en-US') + ' $';
    return (v < 0 ? LRM + '-' : '') + s;
  }
  function dmy(iso) {
    if (!iso) return '–';
    const m = String(iso).match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
  }
  const dm = (iso) => { const m = String(iso).match(/\d{4}-(\d{2})-(\d{2})/); return m ? `${m[2]}/${m[1]}` : String(iso); };
  const daysSince = (iso) => (Date.now() - new Date(iso + (String(iso).length === 10 ? 'T12:00:00Z' : '')).getTime()) / 864e5;
  function ago(iso) {
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 6e4);
    if (!isFinite(mins)) return '';
    if (mins < 1) return 'עכשיו';
    if (mins < 60) return `לפני ${mins} דק׳`;
    const h = Math.round(mins / 60);
    if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`;
    const d = Math.round(h / 24);
    return d === 1 ? 'אתמול' : `לפני ${d} ימים`;
  }
  const riskLevel = (r) => (r < 35 ? ['good', 'נמוך'] : r < 60 ? ['warn', 'בינוני'] : ['bad', 'גבוה']);
  const riskColor = (r) => `var(--${riskLevel(r)[0]})`;
  const GROUP_HE = {
    defense: 'ביטחון', oil_gas: 'נפט וגז', gold: 'זהב', shipping: 'ספנות', airlines: 'תעופה', travel: 'תיירות',
    fertilizer: 'דשנים', semis: 'שבבים', cyber: 'סייבר', steel: 'פלדה', importers: 'קמעונאות מיובאת', autos: 'רכב',
  };

  // ------------------------------------------------------------------ icons
  const ICON = {
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    saved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    starOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="15.5" cy="9" r="1.2" fill="currentColor" stroke="none"/></svg>',
    market: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/></svg>',
    perf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/><path d="M15 6h5v5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>',
    results: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/><path d="M15 6h5v5"/></svg>',
    learn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3z"/><path d="M12 7.5v3l1.8 1.2"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.9.8c0 1.6-2.5 2.2-2.5 3.7"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/></svg>',
  };
  Object.assign(ICON, {
    radar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9.2"/><circle cx="12" cy="12" r="4.6"/><path d="M12 12l6.4-6.6"/><path d="M6.2 8.6a7 7 0 0 1 2-2.4" stroke-width="2.4"/><path d="M15.6 16.4a6 6 0 0 1-2 1.1" stroke-width="2.4"/></svg>',
    train: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h16"/><path d="M7 14l3.2-3.6 2.6 2L16 8"/><path d="M16 8h0M18 3.5v5M15.5 6h5" stroke-width="1.9"/></svg>',
    results: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 17a8.5 8.5 0 1 1 17 0"/><path d="M12 17l4-6"/><circle cx="12" cy="17" r="1.6" fill="currentColor" stroke="none"/><path d="M6.4 11.5l1 .8M12 8.2v1.3"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="6.4" height="17" rx="1.4"/><rect x="13.6" y="3.5" width="6.4" height="17" rx="1.4"/><path d="M7.2 7v4M16.8 13v4" stroke-width="2.6"/></svg>',
    tests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 12l2 2 4-4.4M9 17.5h6"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 4.5L3.5 11l5.3 2.1L18 7l-7 7.4 6.2 4.6z"/><path d="M8.8 13.1V19l2.9-3"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 12a8.4 8.4 0 1 0 2.7-6.1L3.6 8.4"/><path d="M3.6 4v4.4H8M12 7.5V12l3 2"/></svg>',
  });
  const APP_VERSION = 9;  // shown once: what is new in this version
  const SYSTEM_VERSION = '9.0';  // shown at the top; the scan data carries the version of the code that made it
  const RADAR_MARK = '<svg class="radar-mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.6" fill="#0b2f3f" stroke="#86d4eb" stroke-width="1.3"/><circle cx="16" cy="16" r="8.6" fill="none" stroke="#6fbed6" stroke-width=".9" opacity=".6"/><path d="M16 16L16 1.6A14.4 14.4 0 0 1 28.5 8.8z" fill="#46cfe8" opacity=".3"/><path d="M16 16L28.5 8.8" stroke="#a8effc" stroke-width="1.5" stroke-linecap="round"/><path d="M8.3 11.6A9 9 0 0 1 11.4 8.3" fill="none" stroke="#ffc44d" stroke-width="2.6" stroke-linecap="round"/><path d="M20.8 23.2A8.6 8.6 0 0 1 17.6 24.5" fill="none" stroke="#ffc44d" stroke-width="2.6" stroke-linecap="round"/></svg>';

  // ------------------------------------------------------------------ state
  const state = {
    tab: 'radar', data: null, demo: false, status: null, index: null, viewing: null, loading: true,
    backtest: undefined, model: undefined, review: undefined, study: null, pmAll: false, pmShow: 'all', tickers: undefined,
    sel: null, swept: false,          // the echo marked on the scope; the beam runs once per scan
    search: '', searchMsg: null, job: store.get('job'),
    installEvt: null, sheet: null, savedInfo: {}, unsaveAsk: null, noteDraft: {}, noteStance: {}, noteAsk: null, tradeAsk: null,
  };
  const THEMES = [['auto', 'כמו הטלפון'], ['light', 'בהיר'], ['dark', 'כהה']];
  function applyTheme() {
    const t = store.get('theme', 'auto');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }
  applyTheme();

  async function getJSON(path) {
    if (PREVIEW) return EMBED[path] ? JSON.parse(JSON.stringify(EMBED[path])) : null;
    try {
      const r = await fetch(`data/${path}?v=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  }

  async function loadAll() {
    state.loading = true;
    const [status, latest, study] = await Promise.all([getJSON('status.json'), getJSON('latest.json'), state.study || getJSON('research.json')]);
    state.status = status; state.study = study;
    if (latest) { state.data = latest; state.demo = false; state.index = await getJSON('index.json'); }
    else if (PREVIEW) { state.data = await getJSON('demo/latest.json'); state.demo = !!state.data; state.index = null; }
    else { state.data = null; state.demo = false; state.index = null; }  // the real app never shows demo data
    state.viewing = null; state.sel = null; state.swept = false;
    state.backtest = undefined; state.model = undefined; state.review = undefined; state.tickers = undefined; state.tg = undefined;
    state.savedInfo = {};
    state.loading = false;
    render();
    reconcileSaved();
    reconcileNotes();
  }

  // ------------------------------------------------------------------ small components
  function divRow(label, v, valText, note) {
    const w = Math.min(50, Math.abs(v) * 50);
    const pos = v >= 0;
    const style = pos ? `inset-inline-start:50%;width:${w}%;background:var(--good)` : `inset-inline-end:50%;width:${w}%;background:var(--bad)`;
    return `<div class="div-row"><span>${esc(label)}${note ? `<span class="note">${esc(note)}</span>` : ''}</span>
      <div class="div-track" role="img" aria-label="${esc(label)} ${esc(valText)}"><i style="${style}"></i></div><span class="v">${esc(valText)}</span></div>`;
  }
  const divHead = (neg, posTxt) => `<div class="div-head"><span>${neg}</span><span>${posTxt}</span></div>`;
  function banner(kind, title, text, extra = '') {
    return `<div class="banner ${kind}"><span class="dot${kind === 'info' && /רצה/.test(title) ? ' pulse' : ''}"></span><div class="grow"><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}${extra}</div></div>`;
  }
  const changeOver = (closes, n) => {
    const v = (closes || []).filter(isNum);
    if (v.length < 2) return null;
    const a = v[Math.max(0, v.length - 1 - n)], b = v[v.length - 1];
    return a ? b / a - 1 : null;
  };

  // ------------------------------------------------------------------ charts (SVG, drawn after layout)
  let chartSeq = 0;
  const charts = new Map();
  function chartSlot(cls, cfg) {
    const id = 'c' + (++chartSeq);
    charts.set(id, cfg);
    return `<div class="${cls}" data-chart="${id}"></div>`;
  }
  function niceTicks(lo, hi, count) {
    const span = hi - lo;
    if (!(span > 0)) return [lo];
    const raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
    const out = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(10));
    return out;
  }
  function drawLine(el, cfg) {
    const W = Math.max(cfg.axes === false ? 48 : 140, Math.floor(el.clientWidth)), H = cfg.height || 200, axes = cfg.axes !== false;
    const padL = axes ? 4 : 3, padR = axes ? 48 : 5, padT = 8, padB = axes ? 22 : 4;
    const n = cfg.series[0].v.length;
    const vals = [];
    cfg.series.forEach((s) => s.v.forEach((x) => { if (isNum(x)) vals.push(x); }));
    (cfg.refs || []).forEach((r) => { if (isNum(r.y)) vals.push(r.y); });
    if (vals.length < 2 || n < 2) { el.innerHTML = '<div class="muted small">אין מספיק נתונים לגרף</div>'; return; }
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) { lo -= Math.abs(lo) * 0.02 || 1; hi += Math.abs(hi) * 0.02 || 1; }
    const pad = (hi - lo) * 0.07; lo -= pad; hi += pad;
    if (cfg.floor != null) lo = Math.max(lo, cfg.floor);
    const X = (i) => padL + (i * (W - padL - padR)) / (n - 1);
    const Y = (v) => padT + ((hi - v) * (H - padT - padB)) / (hi - lo);
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.label || 'גרף')}">`;
    if (axes) {
      niceTicks(lo, hi, cfg.yTicks || 3).forEach((t) => {
        const y = Y(t).toFixed(1);
        s += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" style="stroke:${cfg.glass ? 'var(--glass-line)' : 'var(--line)'}" stroke-width="1"/>`;
        s += `<text x="${W - padR + 6}" y="${(+y + 4).toFixed(1)}" font-size="11" style="fill:${cfg.glass ? 'var(--glass-muted)' : 'var(--muted)'};font-family:var(--font-data)">${esc(cfg.fmtY ? cfg.fmtY(t) : t)}</text>`;
      });
      const idx = [0, Math.round((n - 1) / 2), n - 1];
      idx.forEach((i, k) => {
        const anchor = k === 0 ? 'start' : k === 2 ? 'end' : 'middle';
        s += `<text x="${X(i).toFixed(1)}" y="${H - 6}" font-size="11" text-anchor="${anchor}" style="fill:${cfg.glass ? 'var(--glass-muted)' : 'var(--muted)'};font-family:var(--font-data)">${esc(cfg.fmtX ? cfg.fmtX(i) : i)}</text>`;
      });
    }
    (cfg.refs || []).forEach((r) => {
      if (!isNum(r.y) || r.y < lo || r.y > hi) return;
      const y = Y(r.y).toFixed(1);
      s += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" style="stroke:${r.color}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
      if (r.label) s += `<text x="${padL + 4}" y="${(+y - 5).toFixed(1)}" font-size="11.5" style="fill:${r.color}" font-weight="700">${esc(r.label)}</text>`;
    });
    cfg.series.forEach((ser) => {
      let d = '', started = false, first = null, last = null;
      ser.v.forEach((v, i) => {
        if (!isNum(v)) { started = false; return; }
        d += `${started ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
        started = true;
        if (first == null) first = i;
        last = i;
      });
      if (!d) return;
      if (ser.area) {
        s += `<path d="${d}L${X(last).toFixed(1)},${H - padB}L${X(first).toFixed(1)},${H - padB}Z" style="fill:var(--area)" stroke="none"/>`;
      }
      s += `<path d="${d}" fill="none" style="stroke:${ser.color}" stroke-width="${ser.width || 2}" stroke-linejoin="round" stroke-linecap="round"${ser.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
      if (ser.dot !== false) {
        s += `<circle cx="${X(last).toFixed(1)}" cy="${Y(ser.v[last]).toFixed(1)}" r="${axes ? 4 : 3}" style="fill:${ser.color};stroke:${cfg.glass ? 'var(--glass)' : 'var(--surface)'}" stroke-width="2"/>`;
      }
    });
    if (cfg.tip) {
      s += `<g class="cross" style="display:none"><line y1="${padT}" y2="${H - padB}" style="stroke:var(--muted)" stroke-width="1"/>`;
      cfg.series.forEach((ser) => { s += `<circle r="4.5" style="fill:${ser.color};stroke:var(--surface)" stroke-width="2"/>`; });
      s += '</g>';
    }
    s += '</svg>';
    el.innerHTML = s + (cfg.tip ? '<div class="tip" hidden></div>' : '');
    if (!cfg.tip) return;
    const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), tip = el.querySelector('.tip');
    const line = cross.querySelector('line'), dots = cross.querySelectorAll('circle');
    const show = (ev) => {
      const rect = svg.getBoundingClientRect();
      let i = Math.round(((ev.clientX - rect.left - padL) / (W - padL - padR)) * (n - 1));
      i = Math.max(0, Math.min(n - 1, i));
      const x = X(i);
      line.setAttribute('x1', x); line.setAttribute('x2', x);
      const parts = [];
      cfg.series.forEach((ser, k) => {
        const v = ser.v[i];
        if (isNum(v)) { dots[k].setAttribute('cx', x); dots[k].setAttribute('cy', Y(v)); dots[k].style.display = ''; parts.push(`${ser.name ? ser.name + ': ' : ''}<b>${esc(cfg.fmtTip ? cfg.fmtTip(v) : v)}</b>`); }
        else dots[k].style.display = 'none';
      });
      cross.style.display = '';
      tip.innerHTML = `<span>${esc(cfg.fmtX ? cfg.fmtX(i, true) : i)}</span>, ${parts.join(', ')}`;
      tip.hidden = false;
      const tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(W - tw, x - tw / 2)) + 'px';
    };
    const hide = () => { cross.style.display = 'none'; tip.hidden = true; };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('pointercancel', hide);
  }
  function drawCharts(root) {
    (root || document).querySelectorAll('[data-chart]').forEach((el) => {
      const cfg = charts.get(el.dataset.chart);
      if (cfg) (cfg.trade ? drawTrade : drawLine)(el, cfg);
    });
  }
  let resizeT;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => drawCharts(), 150); });


  // ------------------------------------------------------------------ the chart of one trade (on the glass)
  // Left: what the price did. Right of "now": the plan - green up to the target, red down to the stop, for as long as the
  // plan lasts. In practice the real path is drawn into that window after the choice (cfg.future).
  function drawTrade(el, cfg) {
    const W = Math.max(220, Math.floor(el.clientWidth)), H = cfg.height || 250;
    const past = (cfg.past || []).map((v) => (isNum(v) ? v : null)), n = past.length;
    const vals = past.filter(isNum);
    if (vals.length < 3) { el.innerHTML = '<div class="muted small" style="padding:40px 14px;text-align:center">אין מספיק מחירים לגרף</div>'; return; }
    const entry = isNum(cfg.entry) ? cfg.entry : vals[vals.length - 1];
    const has = isNum(cfg.stop), zone = has ? (cfg.wide ? 0.42 : 0.27) : 0;
    const padT = 14, padB = 24, padL = 8, x1 = Math.round(W * (1 - zone)) - (has ? 0 : 44), x2 = W - (has ? 8 : 44);
    const all = vals.concat([entry, cfg.stop, cfg.target].filter(isNum), (cfg.future || []).filter(isNum));
    let lo = Math.min(...all), hi = Math.max(...all);
    const pad = (hi - lo) * 0.06 || hi * 0.02; lo = Math.max(0, lo - pad); hi += pad;
    const X = (i) => padL + (i * (x1 - padL)) / Math.max(1, n - 1);
    const Y = (v) => padT + ((hi - v) * (H - padT - padB)) / (hi - lo);
    const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 11.5}" text-anchor="${o.a || 'start'}" style="fill:${o.fill || 'var(--glass-muted)'};font-family:var(--font-data);paint-order:stroke;stroke:rgba(4,22,31,.75);stroke-width:3px${o.b ? ';font-weight:700' : ''}"${o.dir ? ' direction="rtl"' : ''}>${s}</text>`;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.label || 'גרף העסקה')}">
      <defs><linearGradient id="ta" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46cfe8" stop-opacity=".26"/><stop offset="1" stop-color="#46cfe8" stop-opacity="0"/></linearGradient>
      <linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4fd39a" stop-opacity=".02"/><stop offset="1" stop-color="#4fd39a" stop-opacity=".3"/></linearGradient></defs>`;
    niceTicks(lo, hi, 4).forEach((t) => {
      const y = Y(t).toFixed(1);
      s += `<line x1="${padL}" x2="${has ? x1 : x2}" y1="${y}" y2="${y}" style="stroke:var(--glass-line)" stroke-width="1"/>`;
      s += T(has ? padL : W - 4, +y - 4, esc(cfg.fmtY ? cfg.fmtY(t) : t), { size: 10.5, a: has ? 'start' : 'end' });
    });
    if (has) {
      const ye = Y(entry), yt = isNum(cfg.target) ? Y(cfg.target) : padT, ys = Y(cfg.stop);
      s += `<rect x="${x1}" y="${yt.toFixed(1)}" width="${x2 - x1}" height="${Math.max(0, ye - yt).toFixed(1)}" fill="${isNum(cfg.target) ? '#4fd39a' : 'url(#tg)'}" opacity="${isNum(cfg.target) ? '.2' : '1'}"/>
        <rect x="${x1}" y="${ye.toFixed(1)}" width="${x2 - x1}" height="${Math.max(0, ys - ye).toFixed(1)}" fill="#ff8675" opacity=".26"/>
        ${isNum(cfg.target) ? `<line x1="${x1}" x2="${x2}" y1="${yt.toFixed(1)}" y2="${yt.toFixed(1)}" stroke="#4fd39a" stroke-width="2"/>` : ''}
        <line x1="${x1}" x2="${x2}" y1="${ys.toFixed(1)}" y2="${ys.toFixed(1)}" stroke="#ff8675" stroke-width="2"/>
        <line x1="${padL}" x2="${x2}" y1="${ye.toFixed(1)}" y2="${ye.toFixed(1)}" stroke="#e6f3f7" stroke-width="1" stroke-dasharray="3 4" opacity=".7"/>`;
    }
    const pathOf = (a, fx) => { let d = '', on = false; a.forEach((v, i) => { if (!isNum(v)) { on = false; return; } d += `${on ? 'L' : 'M'}${fx(i).toFixed(1)},${Y(v).toFixed(1)}`; on = true; }); return d; };
    const d = pathOf(past, X), lastI = n - 1;
    s += `<path d="${d}L${X(lastI).toFixed(1)},${H - padB}L${X(0).toFixed(1)},${H - padB}Z" fill="url(#ta)"/>`;
    s += `<path d="${d}" fill="none" stroke="#46cfe8" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (cfg.future) {
      const m = cfg.days || cfg.future.length, FX = (i) => x1 + ((i + 1) * (x2 - x1)) / m;
      const f = [entry].concat(cfg.future), fd = pathOf(f, (i) => FX(i - 1)), end = f.length - 1;
      s += `<path class="fut" d="${fd}" fill="none" stroke="#ffc44d" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" pathLength="100"/>
        <circle class="fut-end" cx="${FX(end - 1).toFixed(1)}" cy="${Y(f[end]).toFixed(1)}" r="5.5" fill="#ffc44d" stroke="#04161f" stroke-width="2"/>`;
    }
    // the price jumped between the last close and the purchase
    if (Math.abs(Y(vals[vals.length - 1]) - Y(entry)) > 7) s += `<line x1="${X(lastI).toFixed(1)}" x2="${X(lastI).toFixed(1)}" y1="${Y(vals[vals.length - 1]).toFixed(1)}" y2="${Y(entry).toFixed(1)}" stroke="#46cfe8" stroke-width="2" stroke-dasharray="2 4"/>`;
    s += `<circle cx="${X(lastI).toFixed(1)}" cy="${Y(entry).toFixed(1)}" r="5" fill="#e6f3f7" stroke="#04161f" stroke-width="2"/>`;
    if (has) {
      const mid = (x1 + x2) / 2, yt = isNum(cfg.target) ? Y(cfg.target) : null, ys = Y(cfg.stop);
      if (yt != null) s += T(mid, yt + 16, esc(cfg.targetText || ''), { a: 'middle', fill: '#c9f5df', b: true });
      else if (cfg.openText) s += T(mid, padT + 14, esc(cfg.openText), { a: 'middle', fill: '#c9f5df', b: true });
      s += T(mid, Math.min(H - padB - 3, ys + 15), esc(cfg.stopText || ''), { a: 'middle', fill: '#ffd0c8', b: true });
    }
    const xl = cfg.xl || [];
    if (xl[0]) s += T(padL, H - 6, esc(xl[0]), { size: 11 });
    if (xl[1]) s += T(has ? x1 : x2, H - 6, esc(xl[1]), { size: 11, a: has ? 'middle' : 'end' });
    if (xl[2] && has) s += T(x2, H - 6, esc(xl[2]), { size: 11, a: 'end' });
    s += `<g class="cross" style="display:none"><line y1="${padT}" y2="${H - padB}" stroke="#e6f3f7" stroke-width="1" opacity=".6"/><circle r="4.5" fill="#46cfe8" stroke="#04161f" stroke-width="2"/></g></svg>`;
    el.innerHTML = s + '<div class="tip" hidden></div>';
    const fut = el.querySelector('.fut'), endDot = el.querySelector('.fut-end');
    if (fut && cfg.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches && fut.animate) {
      cfg.animate = false;              // once: turning the phone must not play it again
      fut.style.strokeDasharray = '100 100';
      fut.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 1500, easing: 'cubic-bezier(.4,0,.5,1)', fill: 'both' });
      endDot.animate([{ opacity: 0 }, { opacity: 0, offset: 0.92 }, { opacity: 1 }], { duration: 1500, fill: 'both' });
    }
    if (!cfg.tip) return;
    const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), tip = el.querySelector('.tip'), dot = cross.querySelector('circle'), ln = cross.querySelector('line');
    const show = (ev) => {
      const rect = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(lastI, Math.round(((ev.clientX - rect.left - padL) / (x1 - padL)) * (n - 1))));
      if (!isNum(past[i])) return;
      ln.setAttribute('x1', X(i)); ln.setAttribute('x2', X(i)); dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(past[i]));
      cross.style.display = ''; tip.innerHTML = cfg.tip(i, past[i]); tip.hidden = false;
      tip.style.left = Math.max(4, Math.min(W - tip.offsetWidth - 4, X(i) - tip.offsetWidth / 2)) + 'px';
    };
    const hide = () => { cross.style.display = 'none'; tip.hidden = true; };
    svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', hide); svg.addEventListener('pointercancel', hide);
  }

  // ------------------------------------------------------------------ the US market's clock (same rules as radar/usmarket.py)
  const DAY = 864e5;
  const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
  const wday = (t) => (new Date(t).getUTCDay() + 6) % 7;       // Monday = 0
  function nthDay(y, m, w, n) {                                // the n-th given weekday of a month, n = -1: the last one
    if (n > 0) { const a = Date.UTC(y, m - 1, 1); return a + (((w - wday(a)) % 7 + 7) % 7 + 7 * (n - 1)) * DAY; }
    const z = Date.UTC(y, m, 1) - DAY; return z - ((wday(z) - w + 7) % 7) * DAY;
  }
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, m = (32 + 2 * e + 2 * i - h - k) % 7, n = Math.floor((a + 11 * h + 22 * m) / 451);
    const q = h + m - 7 * n + 114; return Date.UTC(y, Math.floor(q / 31) - 1, q % 31 + 1);
  }
  const holCache = {};
  function holidays(y) {
    if (holCache[y]) return holCache[y];
    const obs = (t) => (wday(t) === 5 ? t - DAY : wday(t) === 6 ? t + DAY : t), ny = Date.UTC(y, 0, 1);
    const l = [nthDay(y, 1, 0, 3), nthDay(y, 2, 0, 3), easter(y) - 2 * DAY, nthDay(y, 5, 0, -1), obs(Date.UTC(y, 5, 19)), obs(Date.UTC(y, 6, 4)),
      nthDay(y, 9, 0, 1), nthDay(y, 11, 3, 4), obs(Date.UTC(y, 11, 25))];
    if (wday(ny) !== 5) l.push(obs(ny));
    return (holCache[y] = new Set(l.map(isoDay)));
  }
  const tradingDay = (t) => wday(t) < 5 && !holidays(new Date(t).getUTCFullYear()).has(isoDay(t));
  function closingBell(t) {                                    // the real time of that day's closing bell
    const y = new Date(t).getUTCFullYear(), d = isoDay(t);
    const early = d === isoDay(nthDay(y, 11, 3, 4) + DAY) || d.slice(5) === '12-24' || d.slice(5) === '07-03';
    const summer = t >= nthDay(y, 3, 6, 2) && t < nthDay(y, 11, 6, 1);
    return t + ((early ? 13 : 16) + (summer ? 4 : 5)) * 36e5;
  }
  function lastClose(now = Date.now()) {                       // the last finished trading day
    const n = new Date(now);
    let t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
    for (let i = 0; i < 14; i++, t -= DAY) if (tradingDay(t) && now >= closingBell(t) + 12e5) return { date: isoDay(t), at: closingBell(t) };
    return { date: '', at: 0 };
  }
  // the day n trading days after a date (a plan with 126 trading days ends about six months later)
  function plusDays(iso, n) {
    let t = new Date(String(iso).slice(0, 10) + 'T00:00:00Z').getTime();
    if (!isFinite(t)) return null;
    for (let k = 0; k < n;) { t += DAY; if (tradingDay(t)) k += 1; }
    return isoDay(t);
  }
  const months = (days) => { const m = Math.max(1, Math.round((days || 63) / 21)); return m === 1 ? 'חודש' : m === 2 ? 'חודשיים' : `${m} חודשים`; };
  // the trading day whose closing prices a scan used
  const barDate = (d) => String((d && (d.bar_date || (d.spark_dates || []).slice(-1)[0] || d.date)) || '').slice(0, 10);
  const WEEKDAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const dayName = (iso) => { const t = new Date(String(iso).slice(0, 10) + 'T12:00:00Z'); return isFinite(t) ? `יום ${WEEKDAY[t.getUTCDay()]}` : ''; };
  // late = a trading day ended more than 3 hours ago and its scan is not here yet
  const isStale = () => !!(state.data && !state.viewing && !state.demo && !PREVIEW && barDate(state.data) < lastClose().date && Date.now() - lastClose().at > 3 * 36e5);
  // with a cloud connection the app starts a late scan by itself (at most once every 6 hours, and never next to a running one)
  async function maybeAutoScan() {
    if (!isStale() || !cloudReady() || state.job) return;
    if (Date.now() - (store.get('autoScan', 0) || 0) < 6 * 3600e3) return;
    store.set('autoScan', Date.now());
    try {
      const repo = ghRepo();
      const run = await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml/runs?per_page=6`);
      if ((run.workflow_runs || []).some((x) => x.status !== 'completed')) return;
    } catch (e) { return; }
    startRun('scan');
  }

  // ------------------------------------------------------------------ messages above the scope: only when something needs attention
  function statusBanners() {
    const out = [];
    const job = state.job;
    if (job) {
      const what = { ticker: `ניתוח ${job.symbols}`, backtest: 'בדיקה לאחור', 'test-alert': 'הודעת בדיקה', train: 'אימון מודל הסיכוי', telegram: 'משיכה מהטלגרם' }[job.mode] || 'סריקה';
      out.push(banner('info', `${what} ${job.state === 'queued' ? 'ממתינה בתור' : 'רצה עכשיו'} בענן`, `התחילה ${ago(new Date(job.since).toISOString())}. האפליקציה תתעדכן לבד כשתסתיים.`));
    }
    const st = state.status;
    if (st && st.ok === false) out.push(banner('bad', 'הריצה האחרונה בענן לא הסתיימה', `${st.message || ''} (${ago(st.finished)})`));
    else if (st && st.ok && st.mode === 'setup' && (!state.data || daysSince(st.finished) < 0.2)) out.push(banner('good', state.data ? 'העדכון הותקן' : 'ההתקנה הצליחה', st.message));
    const deg = (state.data && state.data.degraded) || [];
    // one notice, not two: a missing day and missing details are said together
    const noPrices = deg.some((x) => /מחירי הסגירה/.test(x)), other = deg.filter((x) => !/מחירי הסגירה/.test(x));
    const stale = !state.demo && isStale() && !job;
    if (other.length && !state.demo && !stale) out.push(banner('warn', 'בסריקה חסרים נתונים', `${other.join('. ')}. ${state.data.paper_ok === false ? 'לכן לא נפתחו עסקאות חדשות בחשבון הנייר. ' : 'הבחירות עצמן לא מושפעות: הן לפי מחירים. '}הסריקה הבאה תשלים.`));
    if (state.viewing) out.push(banner('warn', `מוצגת הסריקה מ־${dmy(state.viewing)}`, '', '<div style="margin-top:8px"><button class="btn small ghost" data-act="today-latest">חזרה לסריקה האחרונה</button></div>'));
    if (state.demo) out.push(banner('info', 'נתוני דמו', 'המניות כאן בדויות (DMO). מניות אמיתיות יופיעו אחרי הסריקה הראשונה בענן.'));
    else if (stale) {
      out.push(banner('warn', `הסריקה של ${dayName(lastClose().date)} עוד לא הגיעה`, `מוצגת הסגירה של ${dmy(barDate(state.data))}. ${cloudReady() ? 'אפשר להפעיל אותה עכשיו, 20 דקות בערך.' : noPrices ? 'המחירים עוד לא הגיעו מ־Yahoo. ננסה שוב לבד.' : 'GitHub מפעיל אותה באיחור. היא תופיע לבד.'}`,
        cloudReady() ? '<div style="margin-top:8px"><button class="btn small ghost" data-run="scan">הפעל סריקה עכשיו</button></div>' : ''));
    }
    return out.join('');
  }

  // the model's rule: 'r' = target is N x the distance to the stop, 'pct' = a fixed % rise (scans from version 3)
  const isPctRule = (r) => !r.prob_rule || r.prob_rule.mode === 'pct';
  const rulePct = (r) => (r.prob_rule && r.prob_rule.pct) || 0.3;
  function probTitle(r) {
    if (isPctRule(r)) return `סיכוי לעלות ${pct(rulePct(r))} לפני הסטופ`;
    return 'סיכוי להגיע ליעד לפני הסטופ';
  }
  const bandFrac = () => { const d = state.data || {}; return d.band_frac || (d.model && d.model.band_frac) || null; };
  // the model's expected result per trade (what stocks at the same place in its ranking did in the test,
  // corrected by what really happened to my own recommendations since), against all stocks
  function expLine(r) {
    const h = r.prob_hist, lv = r.prob_live || {};
    const exp = isNum(lv.ret_adj) ? lv.ret_adj : (h && isNum(h.ret) ? h.ret : null);
    if (!isNum(exp) || !isNum(r.exp_base)) return '';
    const diff = exp - r.exp_base;
    const tone = diff >= 0.005 ? 'good' : diff <= -0.005 ? 'bad' : '';
    const mx = Math.max(0.01, Math.abs(exp), Math.abs(r.exp_base)) * 1.15;
    const w = (Math.max(0, exp) / mx) * 100, bw = (Math.max(0, r.exp_base) / mx) * 100;
    const bf = bandFrac();
    const where = h && h.band && bf ? `בין ${pct(bf, 1)} המובילות של המודל, ` : isNum(r.model_pct) ? `במקום ה־${pct(1 - r.model_pct, 0)} העליונים בדירוג, ` : '';
    return `<div class="prob ${tone}" role="img" aria-label="תוצאה צפויה לעסקה ${pct(exp, 1, true)} לעומת ${pct(r.exp_base, 1, true)} לכל המניות">
      <div class="prob-top"><span>תוצאה צפויה לעסקה</span><b class="num">${pct(exp, 1, true)}</b></div>
      <div class="prob-track"><i style="width:${w.toFixed(1)}%"></i><span class="base" style="inset-inline-start:${bw.toFixed(1)}%"></span></div>
      <div class="prob-sub">${where}כל המניות ${pct(r.exp_base, 1, true)}${isNum(r.prob) && r.plan && r.plan.target ? `, הגיעו ליעד ${pct(r.prob)}` : ''}</div></div>`;
  }
  // chance (from the tested model) that the stock reaches its target before its stop is hit
  function probLine(r) {
    const e = expLine(r);
    if (e) return e;
    if (!isNum(r.prob) || !isNum(r.prob_base) || !r.prob_base) return '';
    const ratio = r.prob / r.prob_base;
    const tone = ratio >= 1.3 ? 'good' : ratio <= 0.7 ? 'bad' : '';
    const scale = Math.max(0.5, r.prob * 1.2);
    const w = Math.min(100, (r.prob / scale) * 100), bw = Math.min(100, (r.prob_base / scale) * 100);
    const plan = r.plan || {};
    const levels = !isPctRule(r) && isNum(plan.target_pct) && isNum(plan.stop_pct) ? `יעד ${pct(plan.target_pct, 0, true)} , סטופ ${pct(plan.stop_pct)}, ` : '';
    return `<div class="prob ${tone}" role="img" aria-label="${esc(probTitle(r))} ${pct(r.prob)} לעומת ממוצע ${pct(r.prob_base)}">
      <div class="prob-top"><span>${esc(probTitle(r))}</span><b>${pct(r.prob)}</b></div>
      <div class="prob-track"><i style="width:${w.toFixed(1)}%"></i><span class="base" style="inset-inline-start:${bw.toFixed(1)}%"></span></div>
      <div class="prob-sub">${levels}ממוצע ${pct(r.prob_base)}${ratio >= 1.15 ? `, פי ${ratio.toFixed(1)}` : ratio <= 0.85 ? ', נמוך מהממוצע' : ', בערך כמו הממוצע'}</div></div>`;
  }
  // ------------------------------------------------------------------ what the method stands on
  const MIN_CLOSED = 20;
  const N = (x) => `<span class="num">${esc(x)}</span>`;   // isolated number / Latin name inside Hebrew text
  const SPX = N('S&P 500');
  // proven = the model passed its test AND, a month after each recommendation, at least 20 of its picks did clearly
  // better than the stocks it checked and did not pick, and better than the S&P 500 over the same days
  // 8.15: a simple rule that passed the same 5-year test picks when the model did not pass
  const ruleOn = (d) => !!(d && d.pick_mode === 'rule' && d.method && d.method.active);
  function trustState(d) {
    const m = (d && d.model) || null;
    const rv = (d && d.review) || {};
    if (!ruleOn(d) && (!m || !m.passed || rv.drift === 'bad')) return 'unproven';
    const beatsSpy = isNum(rv.pick_ret) && isNum(rv.pick_spy) && rv.pick_ret > rv.pick_spy;
    return (rv.graded || 0) >= MIN_CLOSED && rv.verdict === 'good' && beatsSpy ? 'proven' : 'tested';
  }
  function modelSpy(m) {
    if (m && isNum(m.spy_ret)) return m.spy_ret;
    const v = state.model && state.model.validation;
    return v && v.money && v.money.model && isNum(v.money.model.spy) ? v.money.model.spy : null;
  }
  // these return HTML: fixed Hebrew text plus isolated numbers
  function modelLine(m) {
    if (!m) return 'מודל הסיכוי עוד לא אומן ונבדק, ולכן אין הוכחה שהבחירות טובות מהממוצע.';
    if (!isNum(m.top_ret) || !isNum(m.all_ret)) {
      return m.passed ? 'מודל הסיכוי עבר את הבדיקה על שנים שלא ראה.' : 'מודל הסיכוי לא עבר את הבדיקה על שנים שלא ראה.';
    }
    const spy = modelSpy(m);
    return `בבדיקה הסופית, על תקופה שלא שימשה לשום החלטה: המובילות של המודל ${N(pct(m.top_ret, 1, true))} לעסקה בממוצע, כל המניות ${N(pct(m.all_ret, 1, true))}${isNum(spy) ? `, ${SPX} ${N(pct(spy, 1, true))}` : ''}.`;
  }
  // what the picks are based on, in one line (HTML)
  function methodLine(d) {
    const mt = (d && d.method) || null;
    if (mt && mt.pinned) {
      const s = state.study;
      return `לפי השיטה "${esc(mt.label)}": ${esc(mt.why || '')}. קונים, שמים סטופ רחוק ומחזיקים עד חצי שנה, בלי יעד.${s && s.method ? ` ב־14 השנים האחרונות זה נתן ${N(pct(s.method.cagr, 1))} בשנה, והמדד ${N(pct(s.spy.cagr, 1))}, לפני מס.` : ''}`;
    }
    if (ruleOn(d)) {
      const both = mt.model_passed && isNum(mt.rule_min_edge) && isNum(mt.model_min_edge)
        ? ` גם המודל עבר, אבל הכלל יציב יותר: גם בתקופה החלשה שלו ניצח את המניה הממוצעת ב־${N(pct(mt.rule_min_edge, 1, true))} לעסקה, המודל ב־${N(pct(mt.model_min_edge, 1, true))}.` : '';
      return `הבחירות לפי הכלל "${esc(mt.label)}": ${esc(mt.why || '')}. הכלל עבר את הבדיקה על 5 שנים – בבדיקה הסופית, על תקופה שלא שימשה לשום החלטה, 10 המובילות שלו ${N(pct(mt.fin_ret, 1, true))} לעסקה, כל המניות ${N(pct(mt.all_ret, 1, true))}${isNum(mt.fin_spy) ? `, ${SPX} ${N(pct(mt.fin_spy, 1, true))}` : ''}.${both}`;
    }
    let t = modelLine(d && d.model);
    if (mt && mt.tried && mt.tried.length && !mt.passed) {
      t += ` גם ${N(mt.tried.length)} כללים פשוטים נבדקו על אותן שנים, ואף אחד לא ניצח את המניה הממוצעת גם בתקופה השנייה.`;
    }
    return t;
  }
  // gaps in today's data that change how far the list can be trusted
  function dataIssues(d) {
    const out = [];
    const res = d.results || [];
    const h = d.health;
    const n = h ? h.n : res.length;
    const news = h ? h.news : res.filter((r) => (r.news || []).length).length;
    if (n >= 10 && news === 0) out.push('לא התקבלו חדשות לאף מניה בסריקה הזו, ולכן אותות החדשות לא פעלו. לבדוק חדשות ידנית.');
    if (res.length && !res.some((r) => 'filings_checked' in r)) out.push('הסריקה הזו מלפני העדכון: בדיקת עסקאות הרכישה תרוץ מהסריקה הבאה.');
    else if (h && n >= 10 && h.filings === 0) out.push('דיווחי SEC לא התקבלו בסריקה הזו, ולכן בדיקת עסקאות הרכישה וההנפקות לא רצה.');
    if (d.telegram && d.telegram.per) {
      const t = d.telegram;
      const miss = Object.keys(t.per).filter((c) => (t.reach && t.reach[c] ? !t.reach[c].ok : t.per[c] === 0));
      if (miss.length && miss.length === Object.keys(t.per).length) out.push('ערוצי הטלגרם לא נקראו בסריקה הזו, ולכן האזכורים שם לא מוצגים.');
      else if (miss.length) out.push(`ערוץ הטלגרם ${miss.map((c) => tgLabel(c)).join(', ')} לא נקרא בסריקה הזו, ולכן האזכורים שם לא מוצגים.`);
    } else if (d.telegram && d.telegram.posts === 0) out.push('ערוצי הטלגרם לא נקראו בסריקה הזו, ולכן האזכורים שם לא מוצגים.');
    return out;
  }
  // ------------------------------------------------------------------ pre-entry checklist
  // Built only from what the scan already knows. Each item: good / bad / unk (not known). Reading the news stays manual.
  function daysUntil(iso, fromIso) {
    if (!iso) return null;
    const from = String(fromIso || new Date().toISOString()).slice(0, 10);
    const a = new Date(from + 'T12:00:00Z').getTime(), b = new Date(String(iso).slice(0, 10) + 'T12:00:00Z').getTime();
    return isFinite(a) && isFinite(b) ? Math.round((b - a) / 864e5) : null;
  }
  const hasCon = (r, re) => (r.cons || []).some((c) => re.test(c));
  const sigScore = (r, key) => { const x = (r.signals || []).find((s) => s.key === key); return x ? x.score : null; };
  const FLAG_TEXT = {
    offering: 'דיווח הנפקה ל־SEC בשבועות האחרונים: ייתכן דילול ולחץ מכירות',
    late: 'החברה הודיעה על איחור בדוח הכספי',
    bankruptcy: 'דיווח על פשיטת רגל או כינוס נכסים',
    restatement: 'החברה הודיעה שאין להסתמך על דוחות כספיים קודמים',
    listing: 'הודעה על אי עמידה בכללי הבורסה',
  };
  const DEAL_CHECK = {
    target: 'בתהליך רכישה: הרווח מוגבל למחיר העסקה', completed: 'עסקת רכישה בשלבי סגירה',
    suspect: 'חשד להצעת רכישה: לבדוק בחדשות', involved: 'מעורבת בעסקת מיזוג: לבדוק את התנאים',
    terminated: 'ייתכן שעסקת מיזוג בוטלה: לבדוק',
  };
  function checklist(r, scanDate) {
    const items = [];
    const add = (st, html) => items.push({ st, html });   // html: Hebrew text, numbers wrapped with N()
    // 1. takeover
    if (r.deal) add('bad', esc(DEAL_CHECK[r.deal.status] || r.deal.short || 'עסקת מיזוג'));
    else if (r.exclude) add('bad', esc(r.exclude));
    else if (r.filings_checked) add('good', 'אין סימן לעסקת רכישה בדיווחי SEC, בכותרות או בתנועת המחיר');
    else if ('filings_checked' in r) add('unk', 'דיווחי SEC לא זמינים למניה הזו: לבדוק בחדשות שאין הצעת רכישה');
    else add('unk', 'עסקת רכישה: לא נבדק בסריקה הזו (נבדק מהסריקה הבאה)');
    // 2. quarterly report
    const dd = daysUntil(r.earnings_date, scanDate);
    if (dd == null || dd < 0) add('unk', 'תאריך הדוח הרבעוני הבא לא ידוע');
    else if (dd <= 10) add('bad', dd === 0 ? 'דוח רבעוני היום: המחיר יכול לקפוץ או לצנוח' : `דוח רבעוני בעוד ${N(dd)} ימים: ביום הדוח המחיר יכול לקפוץ או לצנוח`);
    else add('good', `הדוח הרבעוני הבא רחוק (${N(dmy(r.earnings_date))})`);
    // 3. analysts' price target
    if (isNum(r.target_mean) && isNum(r.price) && r.price > 0) {
      const gap = r.target_mean / r.price - 1;
      if (isNum(r.n_analysts) && r.n_analysts < 3) add('unk', 'מעט מאוד אנליסטים מכסים את המניה');
      else if (gap < 0) add('bad', `מחיר היעד הממוצע של האנליסטים, ${N(price(r.target_mean))}, נמוך מהמחיר ב־${N(pct(-gap))}`);
      else add('good', `מחיר היעד הממוצע של האנליסטים, ${N(price(r.target_mean))}, גבוה מהמחיר ב־${N(pct(gap))}`);
    } else {
      const sc = sigScore(r, 'price_target');
      if (sc == null) add('unk', 'אין נתוני מחיר יעד של אנליסטים');
      else if (sc < -0.05 || hasCon(r, /מחיר היעד הממוצע[^(]*\(\u200e?-\d/)) add('bad', 'מחיר היעד הממוצע של האנליסטים נמוך מהמחיר');
      else add('good', 'מחיר היעד של האנליסטים לא נמוך מהמחיר');
    }
    // 4. stretched after a fast rise
    const hot = isNum(r.rsi) && r.rsi > 75, far = isNum(r.ext50) && r.ext50 > 0.3;
    if (hot || far) add('bad', [hot ? `קנויה־יתר (${N('RSI ' + Math.round(r.rsi))})` : '', far ? `${N(pct(r.ext50))} מעל הממוצע של 50 ימים` : ''].filter(Boolean).join(', ') + ': לרוב עדיף לחכות לתיקון');
    else if (!isNum(r.rsi) && !isNum(r.ext50) && hasCon(r, /קנויה־יתר|מתוחה/)) add('bad', 'המחיר מתוח אחרי עלייה מהירה: לרוב עדיף לחכות לתיקון');
    else add('good', 'המחיר לא מתוח מדי בטווח הקצר');
    // 5. company events from SEC filings (offering, late report, bankruptcy...)
    const flags = (r.flags || []).filter((f) => FLAG_TEXT[f]);
    if (flags.length) flags.forEach((f) => add('bad', FLAG_TEXT[f]));
    else if (hasCon(r, /הנפקת מניות|מצוקה פיננסית/)) add('bad', 'בחדשות: הנפקת מניות או מצוקה פיננסית');
    else if (r.filings_checked) add('good', 'אין בדיווחי SEC הנפקה, איחור בדוחות או פשיטת רגל');
    else add('unk', 'הנפקות ואירועי חברה: לא נבדק');
    // 6. overall risk score
    if (isNum(r.risk) && r.risk >= 60) add('bad', `ציון סיכון גבוה (${N(Math.round(r.risk))})`);
    else if (isNum(r.risk)) add('good', `ציון הסיכון סביר (${N(Math.round(r.risk))})`);
    return items;
  }
  const nBad = (n) => (n === 1 ? 'בעיה אחת' : `${n} בעיות`);
  // ------------------------------------------------------------------ position size by the user's own account (saved on this phone)
  const SIZING_DEFAULT = { account: 50000, risk: 1, maxPos: 5 };
  function mySizing() {
    const z = store.get('sizing') || {};
    const ok = (v, lo, hi) => isNum(v) && v >= lo && v <= hi;
    return {
      account: ok(z.account, 100, 1e9) ? z.account : SIZING_DEFAULT.account,
      risk: ok(z.risk, 0.1, 10) ? z.risk : SIZING_DEFAULT.risk,
      maxPos: ok(z.maxPos, 1, 100) ? z.maxPos : SIZING_DEFAULT.maxPos,
      custom: !!store.get('sizing'),
    };
  }
  // same rule as the cloud: a stop hit costs `risk`% of the account, and no position is bigger than `maxPos`%
  function sizePlan(r) {
    const plan = r.plan || {};
    if (!isNum(r.price) || !isNum(plan.stop) || plan.stop >= r.price) return plan;
    const z = mySizing();
    const perShare = r.price - plan.stop;
    let shares = Math.floor((z.account * z.risk / 100) / perShare);
    const maxValue = z.account * z.maxPos / 100;
    if (shares * r.price > maxValue) shares = Math.floor(maxValue / r.price);
    shares = Math.max(0, shares);
    return { ...plan, shares, value: shares * r.price, risk_amount: shares * perShare, pct_of_account: (shares * r.price) / z.account };
  }
  function saveSizing() {
    const read = (id) => parseFloat(String((document.getElementById(id) || {}).value || '').replace(/[,\s$₪%]/g, ''));
    const z = { account: read('acct'), risk: read('riskp'), maxPos: read('maxp') };
    const msg = document.getElementById('sizing-msg');
    if (!(z.account >= 100 && z.account <= 1e9)) { msg.textContent = 'גודל התיק צריך להיות בין 100 ל־1,000,000,000 דולר.'; return; }
    if (!(z.risk >= 0.1 && z.risk <= 10)) { msg.textContent = 'הסיכון לעסקה צריך להיות בין 0.1% ל־10%. מקובל: 0.5% עד 1%.'; return; }
    if (!(z.maxPos >= 1 && z.maxPos <= 100)) { msg.textContent = 'הפוזיציה המקסימלית צריכה להיות בין 1% ל־100%.'; return; }
    store.set('sizing', z);
    msg.textContent = 'נשמר. הכמויות במסכי המניות מחושבות עכשיו לפי התיק שלך.';
  }
  // ------------------------------------------------------------------ home: the scope and today's picks
  // "Xeris Biopharma Holdings, Inc." -> "Xeris Biopharma"
  const shortName = (s) => { let x = String(s || ''), y; do { y = x; x = x.replace(/[\s,]+(Inc|Incorporated|Corp|Corporation|Co|Company|Holdings?|Group|Ltd|Limited|plc|PLC|N\.?V|S\.?A|A\/S|AG|SE|L\.?P|LLC|Class [A-C]|Common Stock|Ordinary Shares?|The)\.?,?$/i, ''); } while (x !== y && x.length > 3); return x.length > 2 ? x : String(s || ''); };
  const pickKey = (d) => (!d ? null : d.pick_mode === 'rule' && d.method ? `rule:${d.method.key}` : d.pick_mode || null);
  // one line that shows a whole trade: red = what is lost at the stop, green = what is gained at the target
  function planBar(pl, entry, last) {
    if (!pl || !isNum(pl.stop) || !isNum(entry) || pl.stop >= entry) return '';
    const loss = entry - pl.stop, gain = isNum(pl.target) ? pl.target - entry : loss * 3, all = loss + gain;
    const at = isNum(last) ? Math.max(0, Math.min(100, ((last - pl.stop) / all) * 100)) : (loss / all) * 100;
    return `<span class="plan" role="img" aria-label="סטופ ${price(pl.stop)}, ${isNum(pl.target) ? `יעד ${price(pl.target)}` : 'בלי יעד'}">
      <span class="plan-track"><span class="loss" style="flex:${(loss / all).toFixed(4)}"></span><span class="gain${isNum(pl.target) ? '' : ' open'}" style="flex:${(gain / all).toFixed(4)}"></span><span class="now" style="left:${at.toFixed(1)}%"></span></span>
      <span class="plan-lbl"><span>סטופ ${N(price(pl.stop))} <b class="down num">${pct(pl.stop / entry - 1, 0)}</b></span>${isNum(pl.target) ? `<span>יעד ${N(price(pl.target))} <b class="up num">${pct(pl.target / entry - 1, 0, true)}</b></span>` : `<span>בלי יעד, מוכרים אחרי ${months(pl.days)}</span>`}</span></span>`;
  }
  // the few words that change a decision: risk, a near report, problems in the checklist, my own opinion
  function pickTags(r, scanDate) {
    const [rc, rl] = riskLevel(r.risk), dd = daysUntil(r.earnings_date, scanDate), out = [`<span class="t ${rc}">סיכון ${rl}</span>`];
    if (dd != null && dd >= 0 && dd <= 10) out.push(`<span class="t bad">דוח בעוד ${N(dd)} ימים</span>`);
    if (r.deal) out.push(`<span class="t bad">${esc(r.deal.short)}</span>`);
    const bad = checklist(r, scanDate).filter((x) => x.st === 'bad').length - (dd != null && dd >= 0 && dd <= 10 ? 1 : 0) - (r.deal ? 1 : 0);
    if (bad > 0) out.push(`<span class="t warn">${bad === 1 ? 'דבר אחד לבדוק' : `${N(bad)} דברים לבדוק`}</span>`);
    if (notesFor(r.ticker).length) out.push('<span class="t">כתבת דעה</span>');
    return `<span class="tags">${out.join('')}</span>`;
  }
  const todayPicks = () => ((state.data && state.data.results) || []).map((r, i) => [r, i]).filter(([r]) => r.pick);
  function focusCard() {
    const picks = todayPicks();
    if (!picks.length) return '';
    let k = picks.findIndex(([r]) => r.ticker === state.sel);
    if (k < 0) k = 0;
    const [r, i] = picks[k];
    const chg = changeOver(r.closes, 63), con = (r.cons || [])[0];
    return `<div class="f-head"><div class="grow"><span class="tk">${esc(r.ticker)}</span><div class="f-name en">${esc(shortName(r.name))}</div></div>
        <div class="f-price"><b>${price(r.price)}</b><span class="${chg >= 0 ? 'up' : 'down'}">${pct(chg, 0, true)}</span></div>${saveBtn(r)}</div>
      ${planBar(r.plan, r.price)}
      <ul class="why">${(r.pros || []).slice(0, 2).map((p) => `<li>${esc(p)}</li>`).join('')}${con ? `<li class="no">${esc(con)}</li>` : ''}</ul>
      ${pickTags(r, state.data.date)}
      <div class="f-actions"><button class="btn" data-open="${i}">פתח את ${esc(r.ticker)}</button></div>
      ${picks.length > 1 ? `<div class="f-nav" aria-hidden="true">${picks.map((_, j) => `<i class="${j === k ? 'on' : ''}"></i>`).join('')}</div>` : ''}`;
  }
  let scope = null;
  function selectPick(t, from) {
    state.sel = t;
    const el = document.getElementById('focus');
    if (el) el.innerHTML = focusCard();
    if (scope && from !== 'scope') scope.select(t);
  }
  function stepPick(dir) {
    const picks = todayPicks();
    if (picks.length < 2) return;
    let k = picks.findIndex(([r]) => r.ticker === state.sel);
    k = ((k < 0 ? 0 : k) + dir + picks.length) % picks.length;
    selectPick(picks[k][0].ticker);
  }
  function mountScope() {
    if (scope) { scope.stop(); scope = null; }
    const host = document.getElementById('scope'), d = state.data;
    if (!host || !d || !window.RadarScope) return;
    const picks = todayPicks(), n = Math.max(1, picks.length);
    const items = (d.results || []).map((r) => {
      const k = picks.findIndex(([x]) => x === r);
      return { ticker: r.ticker, sector: r.sector, risk: r.risk, upside: r.upside, pick: k >= 0, saved: isSaved(r.ticker), strength: k >= 0 ? 1 - k / n : 0 };
    });
    if (!state.sel && picks.length) state.sel = picks[0][0].ticker;
    const spy = changeOver(d.spy_closes, 1);
    scope = window.RadarScope.create(host, { items, selected: state.sel, still: state.swept, hub: `S&P 500<b>${isNum(spy) ? pct(spy, 1, true) : ''}</b>`,
      onSelect: (t) => selectPick(t, 'scope') });
    state.swept = true;
  }
  // a finger moving sideways on the plate goes to the next pick
  let swipe = null;
  document.addEventListener('pointerdown', (e) => { swipe = e.target.closest && e.target.closest('#focus') ? { x: e.clientX, y: e.clientY } : null; });
  document.addEventListener('pointerup', (e) => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y; swipe = null;
    if (Math.abs(dx) > 46 && Math.abs(dx) > 1.6 * Math.abs(dy)) stepPick(dx > 0 ? 1 : -1);
  });

  // ------------------------------------------------------------------ ready for real money? three lamps
  // Only the method that picks today counts, and only after half a year: that is how long it holds a stock. Then: did the
  // average pick do more than the S&P 500, and is the paper account ahead of it. How often it was right is not a lamp:
  // even the best method of the 14-year study beat the index with only 48 picks out of 100.
  const GATE_MONTHS = 6, GATE_N = 30;
  const currentMethod = (d) => { const l = (state.review && state.review.methods) || []; return l.find((x) => x.key === pickKey(d)) || null; };
  const paperNow = (d) => { const p = (d && d.paper) || {}; return p.account && (!p.mode || p.mode === pickKey(d)) ? p.account : null; };
  function gateState(d) {
    const m = currentMethod(d), n = (m && m.graded63) || 0, a = paperNow(d);
    const run = m && m.since ? Math.max(0, Math.floor((Date.now() - new Date(m.since).getTime()) / 26.6e8)) : 0;   // months since its first pick
    const edge = m && isNum(m.ret63) && isNum(m.spy63) ? m.ret63 - m.spy63 : null;
    const ahead = a && isNum(a.ret) && isNum(a.spy_ret) ? a.ret - a.spy_ret : null;
    const enough = run >= GATE_MONTHS && n >= GATE_N;
    return { m, n, run, edge, ahead, enough, ok: enough && edge > 0 && ahead > 0 };
  }
  // the day the half year is over
  const testEnds = (g) => plusDays((g.m && g.m.since) || isoDay(Date.now()), 126);
  function lampsHTML(g) {
    const lamp = (tone, val, text) => `<div class="lamp ${tone}"><i></i><span><b>${val}</b>${text}</span></div>`;
    const tone = (x) => (x === null ? '' : x > 0 ? (g.enough ? 'good' : 'warn') : g.enough ? 'bad' : 'warn');
    return `<div class="lamps">${lamp(g.enough ? 'good' : g.run ? 'warn' : '', `${Math.min(g.run, GATE_MONTHS)}/${GATE_MONTHS}`, 'חודשים במבחן')}
      ${lamp(tone(g.edge), g.edge === null ? '–' : pct(g.edge, 1, true), 'בחירה ממוצעת מול המדד')}
      ${lamp(tone(g.ahead), g.ahead === null ? '–' : pct(g.ahead, 1, true), 'חשבון הנייר מול המדד')}</div>`;
  }
  function gateCard(d, link) {
    if (state.demo) return '';
    const g = gateState(d);
    const head = g.ok ? 'עד עכשיו השיטה עומדת במבחן' : g.enough ? 'השיטה לא מנצחת את המדד' : 'עוד לא מוכן לכסף אמיתי';
    const text = g.ok ? 'אפשר לחשוב על סכום קטן, עד עשירית מהכסף שמיועד להשקעה. גם שיטה טובה יכולה לפגר אחרי המדד שלוש שנים.'
      : g.enough ? 'כל עוד זה המצב, קרן על S&P 500 עדיפה. הרשימה לתרגול בלבד.'
        : `השיטה חדשה, והיא במבחן עד ${N(dmy(testEnds(g)))}. עד ששלוש הנורות ירוקות: תרגול ותיק נייר, בלי כסף.`;
    return `<section class="card gate" aria-label="מוכן לכסף אמיתי?"><div class="gate-head"><b>${head}</b>${link ? '<button class="linkish" data-tab="results">הפירוט</button>' : ''}</div>
      ${state.review === undefined ? '<p class="muted small" style="margin:0">טוען…</p>' : lampsHTML(g)}<p class="small" style="margin:0">${text}</p></section>`;
  }

  function pickRow(r, i, d) {
    const chg = changeOver(r.closes, 63);
    return `<article class="prow" role="button" tabindex="0" data-open="${i}" aria-label="${esc(r.ticker)} ${esc(r.name)}">
      <span class="prow-id"><span class="tk">${esc(r.ticker)}${isSaved(r.ticker) ? ' <span class="star" aria-label="שמורה">★</span>' : ''}</span><span class="nm en">${esc(shortName(r.name))}</span>${pickTags(r, d.date)}</span>
      ${chartSlot('spark', { series: [{ v: (r.closes || []).slice(-63), color: 'var(--accent)', width: 1.8 }], axes: false, height: 40, label: `המחיר של ${r.ticker} ב־3 חודשים` })}
      <span class="prow-px"><b>${price(r.price)}</b><span class="${chg >= 0 ? 'up' : 'down'}">${pct(chg, 0, true)}</span></span></article>`;
  }
  const smallRow = ([r, i], chip) => `<button class="row" data-open="${i}"><span class="grow"><span class="tk">${esc(r.ticker)}</span><span class="nm en">${esc(shortName(r.name))}</span></span>${chip}</button>`;
  function whatsNew() {
    if (state.demo || PREVIEW || !state.data || store.get('seen', 0) >= APP_VERSION) return '';
    return banner('info', 'גרסה 9', 'שיטת בחירה חדשה, שנבחרה בבדיקה של 14 שנים. מכ״ם במקום רשימה, תרגול על 300 מקרים אמיתיים, ושלוש נורות שאומרות מתי אפשר לסמוך על השיטה.',
      '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-act="seen">הבנתי</button><button class="btn small ghost" data-act="guide">איך קוראים את המכ״ם</button></div>');
  }
  function methodFold(d) {
    const issues = dataIssues(d);
    return `<details class="fold"><summary>איך הן נבחרו</summary><div class="fold-in small">
      <p style="margin:0">${methodLine(d)}</p>
      <p style="margin:0">מתוך ${N(d.counts ? d.counts.universe : '–')} מניות, ${N(d.counts ? d.counts.screened : '–')} עברו את מסנני המסחר, ${N(d.counts ? d.counts.deep : '–')} נבדקו לעומק. סיכון גבוה, עסקאות רכישה ויותר מ־${N(3)} מאותו ענף נפסלים.</p>
      ${issues.length ? `<ul class="list cons">${issues.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="s-actions"><button class="btn small ghost" data-act="page" data-p="tests">הבדיקות על ההיסטוריה</button></div></div></details>`;
  }
  function viewRadar() {
    const d = state.data;
    if (state.loading) return loader();
    if (!d) {
      return `<div class="stack">${statusBanners()}<div class="card empty"><div class="loader" style="padding:16px 0"><div class="sweep"></div></div>
        <h3>הסריקה הראשונה עוד לא הסתיימה</h3>
        <p>בפעם הראשונה זה לוקח 30 עד 60 דקות. אחר כך הסריקה רצה לבד אחרי כל יום מסחר.</p></div></div>`;
    }
    if (state.review === undefined) loadReview();
    const res = d.results || [], picks = todayPicks();
    const watch = res.map((r, i) => [r, i]).filter(([r]) => !r.pick && !r.exclude).slice(0, 12);
    const excluded = res.map((r, i) => [r, i]).filter(([r]) => r.exclude).slice(0, 10);
    const m = d.market || {}, mk = m.score > 0.25 ? 'good' : m.score < -0.25 ? 'bad' : '';
    const bn = statusBanners() + whatsNew();
    return `${bn ? `<div class="stack" style="padding-bottom:14px">${bn}</div>` : ''}
      <section class="glass bleed" aria-label="המכ״ם של היום">
        <div class="gl-row"><button class="gl-btn" data-act="days"><span>סגירת ${dayName(barDate(d))} ${N(dm(barDate(d)))}</span></button>
          <button class="gl-btn" data-act="page" data-p="market"><i class="sdot ${mk}"></i><span>השוק ${esc(String(m.label || '–').replace(/\s*\(.*\)/, ''))}</span></button></div>
        <div class="scope" id="scope"></div>
        <div class="scope-key"><span>כיוון: ענף</span><span>קרוב למרכז: סיכון נמוך</span><span>הד ארוך: בחירה חזקה</span></div>
      </section>
      <div class="stack" style="padding-top:0">
        ${picks.length ? `<section class="focus" id="focus" aria-live="polite">${focusCard()}</section>`
          : '<section class="focus" id="focus"><div class="empty"><h3>אין היום בחירות</h3>אף מניה לא עברה את הסינון. לפעמים הדבר הנכון הוא לחכות.</div></section>'}
        ${gateCard(d, true)}
        ${picks.length ? `<div class="section-title"><h2>כל הבחירות</h2><span class="muted small">${N(picks.length)} מתוך ${N(d.counts ? d.counts.deep : res.length)} שנבדקו</span></div>
        <div class="plist">${picks.map(([r, i]) => pickRow(r, i, d)).join('')}</div>` : ''}
        <div>${methodFold(d)}
          ${watch.length ? `<details class="fold"><summary>כמעט נבחרו<span class="note">${N(watch.length)}</span></summary><div class="fold-in"><div class="rows">${watch.map((x) => smallRow(x, `<span class="muted small" style="max-width:46%;text-align:end">${esc(WHY_NOT[String(x[0].why_not || '').split(':')[0]] || `סיכון ${Math.round(x[0].risk)}`)}</span>`)).join('')}</div></div></details>` : ''}
          ${excluded.length ? `<details class="fold"><summary>נפסלו<span class="note">${N(excluded.length)}</span></summary><div class="fold-in"><div class="rows">${excluded.map((x) => smallRow(x, `<span class="chip bad">${esc(x[0].exclude)}</span>`)).join('')}</div></div></details>` : ''}</div>
      </div>`;
  }
  // ------------------------------------------------------------------ Telegram next to a stock
  // public Telegram channels (e.g. ביזנס 10): shown next to the stock, not part of the score
  const tgLabel = (c) => { const t = state.tg || (state.data && state.data.telegram) || {}; return ((t.labels || {})[c]) || c || 'טלגרם'; };
  function tgNames() {   // the channels this scan read, by their Hebrew names
    const t = (state.data && state.data.telegram) || {};
    const list = t.channels || Object.keys(t.labels || {});
    return list.map((c) => tgLabel(c)).join(', ');
  }
  function whenText(iso) {
    if (!iso) return '';
    const d = Math.floor(daysSince(iso));
    return d <= 0 ? 'היום' : d === 1 ? 'אתמול' : `לפני ${d} ימים`;
  }
  function tgChip(r) {
    const x = (r.tg || [])[0];
    return x ? `<span class="chip">הוזכרה ב${esc(tgLabel(x.c))}, ${whenText(x.d)}</span>` : '';
  }
  function tgCard(r) {
    const list = r.tg || [];
    if (!list.length) {
      return r.tg_n === 0 ? `<p class="muted small" style="margin:0">לא הוזכרה השבוע בערוצי הטלגרם, כלומר עוד לא בכותרות בישראל.</p>` : '';
    }
    return `<div class="card"><h3>בטלגרם</h3>
      <p class="muted small" style="margin:2px 0 8px">${r.tg_n > list.length ? `${N(r.tg_n)} אזכורים בשבוע האחרון, האחרונים:` : 'אזכורים בשבוע האחרון:'}</p>
      <div class="rows">${list.map((x) => `<a class="row" href="${esc(x.u)}" target="_blank" rel="noopener"><span class="grow"><span class="nm" style="white-space:normal;color:var(--ink)">${esc(x.t)}</span>
        <span class="nm">${esc(tgLabel(x.c))}, ${x.d ? dmy(x.d) : ''}, ${whenText(x.d)}</span></span></a>`).join('')}</div>
      <p class="muted small" style="margin:8px 0 0">הערוצים מסכמים בעברית חדשות שכבר פורסמו. אזכור אומר שהמניה כבר בכותרות בישראל, לא שהיא תעלה. הביקורת העצמית בודקת אם מניות שהוזכרו שם הצליחו יותר או פחות.</p></div>`;
  }
  // ---------------------------------------------------------------- versions and the quality meter
  function versionLine() {
    const d = state.data || {};
    const parts = [`גרסה ${SYSTEM_VERSION}`];
    if (d.version && d.version !== SYSTEM_VERSION) parts.push(`סריקה ${d.version}`);
    const m = d.model;
    if (m && m.trained) parts.push(`מודל ${dm(m.trained)}`);
    return parts.join(', ');
  }
  // ---------------------------------------------------------------- saved stocks (the star)
  // Kept on this phone until deleted, whatever the radar shows. The list is also sent to the cloud (mode 'saved'),
  // so the daily scan analyses these stocks every day, picked or not.
  const savedGet = () => { const v = store.get('saved'); return v && Array.isArray(v.list) ? v : { list: [], updated: 0, dirty: false }; };
  const isSaved = (t) => savedGet().list.some((x) => x.t === t);
  function saveBtn(r, big) {
    const on = isSaved(r.ticker);
    return `<button class="save-btn${on ? ' on' : ''}${big ? ' big' : ''}" data-act="save" data-t="${esc(r.ticker)}" aria-pressed="${on}" aria-label="${on ? 'הסר מהשמורות' : 'שמור'} ${esc(r.ticker)}">${on ? ICON.starOn : ICON.star}${big ? `<span>${on ? 'שמורה' : 'שמור'}</span>` : ''}</button>`;
  }
  function findStock(t) {
    const res = (state.data && state.data.results) || [];
    const r = res.find((x) => x.ticker === t);
    if (r) return r;
    if (state.sheet && state.sheet.kind === 'detail' && state.sheet.r.ticker === t) return state.sheet.r;
    return null;
  }
  const lastNum = (a) => { for (let k = (a || []).length - 1; k >= 0; k--) if (isNum(a[k])) return a[k]; return null; };
  // the scan the stock's numbers came from (today's scan, or its own analysis opened from the search tab)
  function findCtx(t) {
    if (state.data && (state.data.results || []).some((x) => x.ticker === t)) return { date: state.data.date, spy_closes: state.data.spy_closes };
    if (state.sheet && state.sheet.kind === 'detail' && state.sheet.r.ticker === t) return state.sheet.ctx || {};
    return {};
  }
  // how the radar saw the stock at the moment of the star (also kept in the cloud by ci/saved.py)
  function makeSnap(r, ctx) {
    const pl = r.plan || {};
    return { date: ctx.date || null, price: r.price, upside: r.upside, risk: r.risk, stop: pl.stop, target: pl.target,
      pick: !!r.pick, why_not: r.why_not || null, pros: (r.pros || []).slice(0, 3), cons: (r.cons || []).slice(0, 2),
      tg_n: r.tg_n, prob: r.prob, earnings_date: r.earnings_date || null, spy: lastNum(ctx.spy_closes), name: r.name };
  }
  function toggleSave(t) {
    const v = savedGet();
    const i = v.list.findIndex((x) => x.t === t);
    if (i >= 0) { v.list.splice(i, 1); toast(`${t} הוסרה מהשמורות`); }
    else {
      const r = findStock(t) || { ticker: t };
      v.list.unshift({ t, name: r.name || '', at: new Date().toISOString().slice(0, 10), price: isNum(r.price) ? r.price : null,
        snap: r.upside !== undefined ? makeSnap(r, findCtx(t)) : null });
      toast(`${t} נשמרה בלשונית "שמורות"`);
    }
    v.updated = Date.now(); v.dirty = true;
    store.set('saved', v);
    state.unsaveAsk = null;
    scheduleSync();
    if (state.sheet) renderSheet(true);
    render();
  }
  let syncT = null;
  function scheduleSync() { clearTimeout(syncT); syncT = setTimeout(syncSaved, 12000); }
  async function syncSaved() {
    const v = savedGet();
    if (!v.dirty || !cloudReady() || PREVIEW || state.demo) return;
    if (state.job) { syncT = setTimeout(syncSaved, 60000); return; }   // never in the middle of the user's own run
    const repo = ghRepo();
    try {
      await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml/dispatches`, {
        method: 'POST', body: JSON.stringify({ ref: store.get('branch', 'main'), inputs: { mode: 'saved', symbols: v.list.map((x) => x.t).join(' ') } }),
      });
      v.syncAt = Date.now(); store.set('saved', v);
    } catch (e) { /* tried again on the next load */ }
  }
  // the cloud copy: adopt it when this phone has no unsent change (a change made on another device), confirm a sync
  async function reconcileSaved() {
    if (PREVIEW || state.demo) return;
    const cloud = await getJSON('saved.json');
    const v = savedGet();
    const mine = v.list.map((x) => x.t);
    const theirs = cloud && Array.isArray(cloud.tickers) ? cloud.tickers : null;
    const same = theirs && theirs.length === mine.length && theirs.every((t) => mine.includes(t));
    const items = (cloud && cloud.items) || {};
    const fromCloud = (t) => {
      const it = items[t] || {}, sn = it.snap || null;
      return { t, name: (sn && sn.name) || '', at: String(it.since || cloud.updated || '').slice(0, 10), price: sn ? sn.price : null, snap: sn };
    };
    if (theirs && same) { if (v.dirty) v.dirty = false; }
    else if (theirs && !v.dirty) v.list = theirs.map((t) => v.list.find((x) => x.t === t) || fromCloud(t));
    else if (!theirs && mine.length) v.dirty = true;
    if (theirs && !cloud.items && mine.length) v.dirty = true;   // an older cloud copy without snapshots: send again
    v.list.forEach((x) => { if (!x.snap && items[x.t] && items[x.t].snap) { x.snap = items[x.t].snap; if (!isNum(x.price)) x.price = x.snap.price; } });
    store.set('saved', v);
    if (v.dirty && (!v.syncAt || Date.now() - v.syncAt > 15 * 60e3)) syncSaved();
    render();
  }
  async function loadSavedInfo(t) {
    state.savedInfo[t] = null;   // loading
    const f = await getJSON(`tickers/${encodeURIComponent(t)}.json`);
    state.savedInfo[t] = f && f.result ? { date: f.date, r: f.result, spark_dates: f.spark_dates, demo: f.demo, spy_closes: f.spy_closes, generated: f.generated } : false;
    if (!state.sheet) render();
  }
  function viewSaved() {
    const v = savedGet();
    if (state.loading) return loader();
    const head = `<div class="section-title"><h2>המניות השמורות שלי</h2>${v.list.length ? `<span class="muted small">${v.list.length === 1 ? 'מניה אחת' : `${N(v.list.length)} מניות`}</span>` : ''}</div>`;
    if (!v.list.length) {
      return `<div class="stack">${head}<div class="card empty"><span class="saved-star big">${ICON.starOn}</span>
        <h3>עוד לא שמרת מניות</h3>
        <p>הכוכב ${ICON.star.replace('<svg', '<svg width="16" height="16" style="vertical-align:-3px"')} ליד מניה שומר אותה כאן עד שתמחק, גם כשהרדאר לא בוחר בה.</p></div></div>`;
    }
    return `<div class="stack">${head}${notesSummary()}${savedSection()}</div>`;
  }
  // a saved stock as it was at the star, and as the radar sees it now (one line per number, no tables)
  function savedNow(t) {
    const d = state.data || {};
    const res = d.results || [];
    const i = res.findIndex((r) => r.ticker === t);
    if (i >= 0) return { r: res[i], i, date: d.date, spy: lastNum(d.spy_closes), dates: d.spark_dates };
    if (state.savedInfo[t] === undefined) loadSavedInfo(t);
    const info = state.savedInfo[t];
    if (info) return { r: info.r, i: -1, date: info.date, generated: info.generated, spy: lastNum(info.spy_closes) || lastNum(d.spy_closes), dates: info.spark_dates, info: true };
    return null;
  }
  const arrow = (a, b, fmt, better) => {
    if (!isNum(a) && !isNum(b)) return '–';
    if (!isNum(b) || !isNum(a)) return fmt(isNum(b) ? b : a);
    const diff = b - a;
    const cls = Math.abs(diff) < 1e-9 ? '' : (diff > 0) === (better > 0) ? 'up' : 'down';
    const sign = Math.abs(diff) < 0.5 ? 'בלי שינוי' : diff > 0 ? '▲' : '▼';
    return `כששמרת ${fmt(a)}, עכשיו <b class="${cls}">${fmt(b)}</b> <span class="${cls}">${sign}</span>`;
  };
  const statusText = (x) => (x.pick ? 'נבחרה' : x.why_not && WHY_NOT[String(x.why_not).split(':')[0]] ? `לא נבחרה (${WHY_NOT[String(x.why_not).split(':')[0]]})` : 'לא נבחרה');
  function savedCard(s) {
    if (state.unsaveAsk === s.t) {
      return `<div class="card saved-item"><div class="row" style="cursor:default;border:0"><span class="grow"><b>למחוק את ${esc(s.t)} מהשמורות?</b>
        <span class="nm wrap">תמונת המצב מהרגע ששמרת תימחק איתה.</span></span>
        <button class="btn small" data-act="unsave" data-t="${esc(s.t)}">מחק</button><button class="btn small ghost" data-act="unsave-no">ביטול</button></div></div>`;
    }
    const sn = s.snap || null;
    const now = savedNow(s.t);
    const r = now && now.r;
    const name = (r && r.name) || (sn && sn.name) || s.name;
    const p0 = sn && isNum(sn.price) ? sn.price : s.price;
    const sameDay = sn && now && sn.date && sn.date === now.date;
    const lines = [];
    // price, and the S&P 500 over the same days
    if (r && isNum(p0) && isNum(r.price) && !sameDay) {
      const chg = r.price / p0 - 1;
      lines.push(['מחיר', `${N(price(p0))} כששמרת, עכשיו ${N(price(r.price))} <b class="num ${chg >= 0 ? 'up' : 'down'}">${pct(chg, 1, true)}</b>`]);
      if (sn && isNum(sn.spy) && isNum(now.spy)) {
        const spy = now.spy / sn.spy - 1;
        const ex = chg - spy;
        lines.push(['מול S&P 500', `המדד באותם ימים ${N(pct(spy, 1, true))}, המניה <b class="${ex >= 0 ? 'up' : 'down'}">${ex >= 0 ? 'הקדימה' : 'פיגרה אחרי'} את המדד ב־${pct(Math.abs(ex), 1)}</b>`]);
      }
    } else if (isNum(p0)) lines.push(['מחיר', `${price(p0)} כששמרת`]);
    if (sn && r && !sameDay) {
      lines.push(['פוטנציאל', arrow(sn.upside, r.upside, (x) => `<span class="num">${Math.round(x)}</span>`, 1)]);
      lines.push(['סיכון', arrow(sn.risk, r.risk, (x) => `<span class="num">${Math.round(x)}</span> ${riskLevel(x)[1]}`, -1)]);
      if (now.i >= 0) {
        const was = statusText(sn), is = statusText(r);
        lines.push(['מצב', was === is ? `${esc(is)} – גם כששמרת וגם היום` : `כששמרת: ${esc(was)}. היום: <b>${esc(is)}</b>`]);
      }
      if (isNum(sn.tg_n) || isNum(r.tg_n)) lines.push(['טלגרם', `${N(sn.tg_n || 0)} אזכורים בשבוע ששמרת, ${N(r.tg_n || 0)} בשבוע האחרון`]);
    } else if (sn) {
      lines.push(['פוטנציאל', `<span class="num">${Math.round(sn.upside)}</span>`]);
      lines.push(['סיכון', `<span class="num">${Math.round(sn.risk)}</span> ${riskLevel(sn.risk)[1]}`]);
      lines.push(['מצב', esc(statusText(sn))]);
    }
    // the plan suggested at the star: where the price is now against it
    if (sn && (isNum(sn.stop) || isNum(sn.target))) {
      const closes = (r && now.i >= 0 && r.closes) || [], dates = (now && now.dates) || [];
      const after = dates.map((dt, k) => [dt, closes[k]]).filter(([dt, c]) => isNum(c) && sn.date && dt > sn.date);
      const hitStop = isNum(sn.stop) ? after.find(([, c]) => c <= sn.stop) : null;
      const hitTgt = isNum(sn.target) ? after.find(([, c]) => c >= sn.target) : null;
      const parts = [];
      if (isNum(sn.stop)) {
        parts.push(hitStop ? `סטופ ${price(sn.stop)}: <b class="down">נסגרה מתחתיו ב־${dm(hitStop[0])}</b>`
          : r && !sameDay ? `סטופ ${price(sn.stop)}: המחיר ${pct(r.price / sn.stop - 1, 0)} מעליו` : `סטופ ${price(sn.stop)}`);
      }
      if (isNum(sn.target)) {
        parts.push(hitTgt ? `יעד ${price(sn.target)}: <b class="up">הגיעה אליו ב־${dm(hitTgt[0])}</b>`
          : r && !sameDay ? `יעד ${price(sn.target)}: עוד ${pct(sn.target / r.price - 1, 0, true)}` : `יעד ${price(sn.target)}`);
      }
      lines.push(['התוכנית כששמרת', parts.join('. ')]);
    }
    if (sn && sn.earnings_date && sn.earnings_date >= String(now ? now.date : sn.date)) lines.push(['דוח רבעוני', dmy(sn.earnings_date)]);
    const head = `${sn && sn.date ? `תמונת מצב מהסריקה של ${dm(sn.date)}` : `נשמרה ב־${dm(s.at)}`}${s.at ? `, שמרת ${ago(s.at + 'T12:00:00Z') === 'עכשיו' ? 'היום' : ago(s.at + 'T12:00:00Z')}` : ''}`;
    const nowLine = !now ? '<span class="chip warn">אין עדיין ניתוח חדש – הסריקה הבאה תנתח אותה</span>'
      : sameDay ? '<span class="chip">נשמרה מהסריקה האחרונה – ההשוואה תתחיל מהסריקה הבאה</span>'
        : now.info ? `<span class="chip">עכשיו = הניתוח מ־${dm(now.date)}</span>` : `<span class="chip">עכשיו = הסריקה של ${dm(now.date)}</span>`;
    const open = now ? (now.i >= 0 ? `data-open="${now.i}"` : `data-act="open-saved" data-t="${esc(s.t)}"`) : '';
    return `<div class="card saved-item">
      <div class="saved-top"><div class="grow"><span class="tk">${esc(s.t)}</span>${name ? ` <span class="nm"><bdi>${esc(name)}</bdi></span>` : ''}
        <div class="muted small">${head}</div></div>
        <button class="icon-btn small x-btn" data-act="unsave-ask" data-t="${esc(s.t)}" aria-label="מחק את ${esc(s.t)} מהשמורות">✕</button></div>
      <div class="chips" style="margin:6px 0 4px">${nowLine}</div>
      <div class="snap-lines">${lines.map(([k, v]) => `<div class="snap-line"><span class="k">${esc(k)}:</span> ${v}</div>`).join('')}</div>
      ${(() => { const n = notesFor(s.t)[0]; return n ? `<p class="small" style="margin:8px 0 0"><b>הדעה שלך (${dm(n.ts)}):</b> ${n.stance ? esc(STANCE[n.stance][0]) + '. ' : ''}${esc((n.text || '').slice(0, 140))}</p>` : ''; })()}
      ${sn && (sn.pros || []).length ? `<details class="snap-why"><summary>למה הרדאר אהב אותה כששמרת</summary><ul class="list pros">${sn.pros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${(sn.cons || []).length ? `<ul class="list cons">${sn.cons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</details>` : ''}
      <div class="s-actions" style="justify-content:flex-start;margin-top:8px">
        ${open ? `<button class="btn small ghost" ${open}>המצב המלא עכשיו</button>` : ''}
        ${!now && cloudReady() ? `<button class="btn small ghost" data-run="ticker" data-sym="${esc(s.t)}">נתח עכשיו</button>` : ''}</div>
    </div>`;
  }
  function savedSection() {
    const v = savedGet();
    const sync = !cloudReady() ? 'שמורות בטלפון הזה. כדי שהסריקה היומית תנתח אותן: חיבור לענן בהגדרות.'
      : v.dirty ? 'השינוי נשלח לענן. מהסריקה הבאה הסריקה היומית תנתח אותן.' : 'הסריקה היומית מנתחת אותן אחרי כל יום מסחר, גם כשהן לא נבחרות.';
    return `<p class="muted small" style="margin:-8px 0 0">${sync}</p>
      ${v.list.map(savedCard).join('')}`;
  }
  // ---------------------------------------------------------------- one stock refreshed on demand
  // The cloud analyses only this stock (mode 'ticker') and writes tickers/SYM.json. When that is newer than the
  // day's scan, the stock's screen shows it, with the morning's scan one tap away.
  async function loadFresh(sym) {
    const f = await getJSON(`${state.demo ? 'demo/' : ''}tickers/${encodeURIComponent(sym)}.json`);
    return f && f.result ? f : null;
  }
  const isNewer = (f) => !!f && (!state.data || !state.data.generated || (!!f.generated && f.generated > state.data.generated));
  const tickerCtx = (f) => ({ spark_dates: f.spark_dates, date: f.date, demo: f.demo, single: true, rules: f.rules,
    generated: f.generated, spy_closes: f.spy_closes || (state.data && state.data.spy_closes) });
  const scanCtx = () => ({ spark_dates: state.data.spark_dates, date: state.data.date, demo: state.demo, spy_closes: state.data.spy_closes, generated: state.data.generated });
  async function upgradeToFresh(r) {
    const f = await loadFresh(r.ticker);
    const sh = state.sheet;
    if (!isNewer(f) || !sh || sh.kind !== 'detail' || sh.r.ticker !== r.ticker || sh.ctx.single) return;
    sh.morning = { r: sh.r, ctx: sh.ctx };
    sh.r = f.result; sh.ctx = tickerCtx(f);
    renderSheet(true);
  }
  function freshBanner() {
    const sh = state.sheet, r = sh.r, ctx = sh.ctx;
    if (!ctx.single) {
      return sh.fresh ? banner('info', 'מוצגת הסריקה היומית', '', ' <button class="linkish" data-act="show-fresh">חזרה לעדכון האחרון</button>') : '';
    }
    const when = ctx.generated ? `${hm(ctx.generated)} (${ago(ctx.generated)})` : dmy(ctx.date);
    const k = String(r.why_not || '').split(':')[0];
    const verdict = r.pick ? 'לפי הכללים של הסריקה היא הייתה נבחרת'
      : `לפי הכללים של הסריקה היא לא הייתה נבחרת${WHY_NOT[k] ? `: ${WHY_NOT[k]}` : ''}`;
    const how = ctx.rules === 'model' ? ' הדירוג מול כל השוק לפי הסריקה האחרונה.' : '';
    return banner('info', `עדכון של המניה הזו בלבד, ${when}`, `${verdict}.${how} לא כולל את המגבלה של 3 מניות לענף ו־10 בחירות ביום.`,
      sh.morning ? ' <button class="linkish" data-act="show-morning">הצג את הסריקה היומית</button>' : '');
  }
  function refreshBlock(r, ctx) {
    if (ctx.demo || PREVIEW) return '';
    const ic = ICON.refresh.replace('<svg', '<svg width="18" height="18"');
    const job = state.job;
    if (job && job.mode === 'ticker' && String(job.symbols || '').split(/\s+/)[0] === r.ticker) {
      return banner('info', `מעדכן את ${r.ticker} עכשיו…`, `התחיל ${ago(new Date(job.since).toISOString())}. בדרך כלל 3 עד 5 דקות, ואם סריקה רצה באותו זמן, אחריה. המסך יתעדכן לבד.`);
    }
    if (!cloudReady()) return `<button class="btn ghost" data-act="settings">${ic} עדכון המניה עכשיו (צריך חיבור לענן)</button>`;
    if (job) return '<p class="muted small" style="margin:0">כבר רצה פעולה בענן. אפשר לעדכן את המניה כשהיא תסתיים.</p>';
    return `<div class="refresh-box"><button class="btn ghost" data-run="ticker" data-sym="${esc(r.ticker)}">${ic} עדכן את ${esc(r.ticker)} עכשיו</button>
      <p class="muted small" style="margin:0">בודק מחדש את המניה הזו בלבד, עם כל מה שהסריקה בודקת. 3 עד 5 דקות.</p></div>`;
  }
  // ---------------------------------------------------------------- my opinion on a stock
  // Kept on this phone and backed up to the cloud (notes.json, mode 'notes'). Each opinion keeps a snapshot of how
  // the radar saw the stock at that moment, so its screen can show: your view, the radar's view then and now, and
  // what the price did since. The opinion never changes the radar's score: that is how we can tell who was right.
  const notesGet = () => { const v = store.get('notes'); return v && Array.isArray(v.list) ? v : { list: [], updated: 0, dirty: false }; };
  const notesFor = (t) => notesGet().list.filter((n) => n.t === t).sort((a, b) => (a.ts < b.ts ? 1 : -1));
  const STANCE = { up: ['אני חיובי', 'up'], flat: ['ניטרלי', ''], down: ['אני שלילי', 'down'] };
  function noteSnap(r, ctx) {
    return { date: ctx.date || null, price: isNum(r.price) ? r.price : null, upside: isNum(r.upside) ? Math.round(r.upside) : null,
      risk: isNum(r.risk) ? Math.round(r.risk) : null, pick: !!r.pick, why_not: r.why_not || null, tg_n: isNum(r.tg_n) ? r.tg_n : null,
      spy: lastNum(ctx.spy_closes), gen: ctx.generated || null };
  }
  function addNote(t) {
    const sh = state.sheet;
    const text = String((state.noteDraft[t] || '')).trim();
    const stance = state.noteStance[t] || null;
    if (!text && !stance) { toast('כתוב משהו או בחר חיובי / ניטרלי / שלילי'); return; }
    const v = notesGet();
    v.list.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, t, ts: new Date().toISOString(),
      stance, text: text.slice(0, 1000), snap: sh && sh.r && sh.r.ticker === t ? noteSnap(sh.r, sh.ctx) : null });
    v.updated = Date.now(); v.dirty = true;
    store.set('notes', v);
    state.noteDraft[t] = ''; state.noteStance[t] = null;
    if (!isSaved(t)) { toggleSave(t); toast('הדעה נשמרה. המניה נוספה גם לשמורות, כדי שהסריקה תבדוק אותה כל יום'); }
    else toast('הדעה נשמרה');
    scheduleNotesSync();
    if (state.sheet) renderSheet(true);
  }
  function delNote(id) {
    const v = notesGet();
    v.list = v.list.filter((n) => n.id !== id);
    v.updated = Date.now(); v.dirty = true;
    store.set('notes', v);
    state.noteAsk = null;
    scheduleNotesSync();
    if (state.sheet) renderSheet(true);
  }
  // what happened since an opinion, from the stock's current numbers
  function noteSince(n, r, ctx) {
    const sn = n.snap || {};
    const out = { ret: null, spy: null, right: null };
    // only data newer than what the opinion was written on (a refresh later that day counts)
    const then = sn.gen || sn.date, now = ctx.generated || ctx.date;
    if (r && isNum(r.price) && isNum(sn.price) && sn.price > 0 && (!then || !now || now > then)) {
      out.ret = r.price / sn.price - 1;
      const sp = lastNum(ctx.spy_closes);
      if (isNum(sp) && isNum(sn.spy) && sn.spy > 0) out.spy = sp / sn.spy - 1;
      if (Math.abs(out.ret) >= 0.005) {   // a move under half a percent says nothing yet
        if (n.stance === 'up') out.right = out.ret > 0;
        else if (n.stance === 'down') out.right = out.ret < 0;
      }
    }
    return out;
  }
  const radarSays = (up) => (!isNum(up) ? null : up >= 60 ? 'חיובי' : up >= 50 ? 'ניטרלי' : 'שלילי');
  function notesCard(r, ctx) {
    const t = r.ticker;
    const list = notesFor(t);
    const draft = state.noteDraft[t] || '';
    const st = state.noteStance[t] || null;
    const items = list.map((n) => {
      if (state.noteAsk === n.id) {
        return `<div class="note"><b>למחוק את הדעה מ־${dm(n.ts)}?</b> <button class="btn small" data-act="note-del" data-id="${esc(n.id)}">מחק</button> <button class="btn small ghost" data-act="note-del-no">ביטול</button></div>`;
      }
      const sn = n.snap || {};
      const since = noteSince(n, r, ctx);
      const [sl, sc] = n.stance ? STANCE[n.stance] : ['הערה', ''];
      const radarThen = radarSays(sn.upside), radarNow = radarSays(r.upside);
      const lines = [];
      if (since.ret !== null) {
        lines.push(`מאז: המניה <b class="${since.ret >= 0 ? 'up' : 'down'}">${pct(since.ret, 1, true)}</b>${since.spy !== null ? `, S&P 500 ${pct(since.spy, 1, true)}` : ''}${since.right === null ? '' : since.right ? '. <b class="up">בינתיים צדקת</b>' : '. <b class="down">בינתיים לא</b>'}`);
      } else if (isNum(sn.price)) lines.push(`נכתב כשהמחיר היה ${price(sn.price)}. ההשוואה תופיע מהסריקה הבאה.`);
      if (radarThen) {
        const agree = n.stance === 'up' ? radarThen === 'חיובי' : n.stance === 'down' ? radarThen === 'שלילי' : null;
        lines.push(`הרדאר אז: ${radarThen} (פוטנציאל ${sn.upside}${sn.pick ? ', בחירה' : ''})${radarNow ? `, עכשיו: ${radarNow} (${Math.round(r.upside)})` : ''}${agree === null ? '' : agree ? '. הסכמתם' : '. לא הסכמתם'}`);
      }
      return `<div class="note"><div class="note-top"><span class="chip ${sc === 'up' ? 'good' : sc === 'down' ? 'bad' : ''}">${esc(sl)}</span>
          <span class="muted small">${dmy(n.ts)} ${hm(n.ts).slice(6)}</span>
          <button class="icon-btn small x-btn" data-act="note-ask" data-id="${esc(n.id)}" aria-label="מחק את הדעה">✕</button></div>
        ${n.text ? `<p class="note-text">${esc(n.text)}</p>` : ''}
        ${lines.map((x) => `<p class="muted small" style="margin:2px 0 0">${x}</p>`).join('')}</div>`;
    }).join('');
    return `<div class="card notes-card"><h3>הדעה שלך</h3>
      ${items || '<p class="muted small" style="margin:2px 0 8px">עוד לא כתבת דעה על המניה הזו.</p>'}
      <div class="note-form">
        <textarea data-note="${esc(t)}" rows="3" maxlength="1000" placeholder="מה דעתך על ${esc(t)}? למשל: מחכה לדוח, נכנס אם תרד ל־30$">${esc(draft)}</textarea>
        <div class="seg" role="group" aria-label="הכיוון שלך">${Object.entries(STANCE).map(([k, [l]]) => `<button data-act="note-stance" data-st="${k}" data-t="${esc(t)}" aria-pressed="${st === k}">${l}</button>`).join('')}</div>
        <button class="btn" data-act="note-save" data-t="${esc(t)}">שמור את הדעה</button>
        <p class="muted small" style="margin:0">הדעה לא משנה את הציון, כדי שאפשר יהיה לבדוק אחר כך מי צדק. היא נשמרת בטלפון ובגיבוי במאגר הציבורי שלך, אז בלי פרטים אישיים.</p>
      </div></div>`;
  }
  // the record of all opinions: how often they were right so far, against the radar on the same stocks
  function notesSummary() {
    const all = notesGet().list.filter((n) => n.stance === 'up' || n.stance === 'down');
    if (!all.length) return '';
    let n = 0, mine = 0, radar = 0, agreeN = 0, agreeRight = 0;
    for (const x of all) {
      const now = savedNow(x.t);
      if (!now) continue;
      const since = noteSince(x, now.r, { date: now.date, generated: now.info ? now.generated : state.data && state.data.generated, spy_closes: now.info ? (state.savedInfo[x.t] || {}).spy_closes : state.data && state.data.spy_closes });
      if (since.right === null) continue;
      n += 1; if (since.right) mine += 1;
      const rs = radarSays((x.snap || {}).upside);
      const radarRight = rs === 'חיובי' ? since.ret > 0 : rs === 'שלילי' ? since.ret < 0 : null;
      if (radarRight) radar += 1;
      if ((x.stance === 'up' && rs === 'חיובי') || (x.stance === 'down' && rs === 'שלילי')) { agreeN += 1; if (since.right) agreeRight += 1; }
    }
    return `<div class="card"><h3>הדעות שלי</h3>
      <p class="small" style="margin:2px 0 0">${N(all.length)} דעות עם כיוון (חיובי או שלילי).${n ? ` עד עכשיו צדקת ב־<b>${N(mine)} מתוך ${N(n)}</b> (${pct(mine / n, 0)}). הרדאר צדק באותן מניות ב־${N(radar)} מתוך ${N(n)}.${agreeN ? ` כשהסכמתם: ${N(agreeRight)} מתוך ${N(agreeN)} צדקו.` : ''}` : ' התוצאות יופיעו מהסריקה הבאה.'}</p>
      <p class="muted small" style="margin:6px 0 0">"צדקת" = המחיר זז בכיוון שכתבת מאז שכתבת. מוקדם לשפוט לפני כמה שבועות.</p></div>`;
  }
  // cloud backup: the list is packed into the 'symbols' field of a cloud run (compressed, in capital letters and
  // digits, the only characters that field lets through) and unpacked there by ci/notes.py into notes.json
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function b32(bytes) {
    let out = '', bits = 0, val = 0;
    for (const b of bytes) {
      val = ((val << 8) | b) & 0xffff; bits += 8;
      while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(val << (5 - bits)) & 31];
    return out;
  }
  async function packNotes(list) {
    const rows = list.map((n) => [n.id, n.t, n.ts, n.stance || '', n.text || '', n.snap || null]);
    // my paper trades travel in the same parcel, without amounts of money
    tradesGet().list.slice(0, 120).forEach((x) => rows.push([x.id, x.t, x.ts, 'buy', '', { date: x.date, price: x.entry, stop: x.stop, target: x.target, days: x.days, spy: x.spy, pick: !!x.pick,
      out: x.exit ? x.exit.price : null, out_spy: x.exit ? x.exit.spy : null, out_date: x.exit ? x.exit.date : null, out_why: x.exit ? x.exit.why : null, held: x.exit ? x.exit.days : null }]));
    let bytes = new TextEncoder().encode(JSON.stringify({ v: 1, n: rows })), head = 'NOTESR1';
    if (typeof CompressionStream !== 'undefined') {
      try {
        const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        bytes = new Uint8Array(await new Response(cs).arrayBuffer()); head = 'NOTESZ1';
      } catch (e) { /* sent uncompressed */ }
    }
    const s32 = b32(bytes), toks = [head];
    for (let i = 0; i < s32.length; i += 9) toks.push(`N${s32.slice(i, i + 9)}`);
    return toks.join(' ');
  }
  let notesT = null;
  function scheduleNotesSync() { clearTimeout(notesT); notesT = setTimeout(syncNotes, 45000); }
  async function syncNotes() {
    const v = notesGet();
    const tv = tradesGet();
    if ((!v.dirty && !tv.dirty) || !cloudReady() || PREVIEW || state.demo) return;
    if (state.job) { notesT = setTimeout(syncNotes, 60000); return; }
    let list = v.list.slice().sort((a, b) => (a.ts < b.ts ? -1 : 1));
    let payload = await packNotes(list);
    while (payload.length > 60000 && list.length > 1) { list = list.slice(Math.ceil(list.length / 10)); payload = await packNotes(list); }
    const repo = ghRepo();
    try {
      await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml/dispatches`, {
        method: 'POST', body: JSON.stringify({ ref: store.get('branch', 'main'), inputs: { mode: 'notes', symbols: payload } }),
      });
      v.syncAt = Date.now(); v.partial = list.length < v.list.length; store.set('notes', v);
    } catch (e) { /* tried again on the next load */ }
  }
  async function reconcileNotes() {
    if (PREVIEW || state.demo) return;
    const cloud = await getJSON('notes.json');
    const v = notesGet();
    const every = cloud && Array.isArray(cloud.notes) ? cloud.notes : null;
    const theirs = every ? every.filter((n) => n.stance !== 'buy') : null;
    reconcileTrades(every ? every.filter((n) => n.stance === 'buy') : null);
    const ids = (a) => a.map((n) => n.id).sort().join(',');
    if (theirs && ids(theirs) === ids(v.list)) { if (v.dirty && !v.partial) v.dirty = false; }
    else if (theirs && !v.dirty) v.list = theirs;
    else if (!theirs && v.list.length) v.dirty = true;
    store.set('notes', v);
    if ((v.dirty || tradesGet().dirty) && (!v.syncAt || Date.now() - v.syncAt > 15 * 60e3)) syncNotes();
  }
  // paper trades on a new phone: taken from the backup; the quantity is computed again from this phone's settings
  function reconcileTrades(rows) {
    const v = tradesGet(), sig = (a) => a.map((x) => `${x.id}${x.exit ? '!' : ''}`).sort().join(',');
    if (!rows) return;
    const theirs = rows.map((n) => { const s = n.snap || {}; return { id: n.id, t: n.t, ts: n.ts, name: '', date: s.date, entry: s.price, stop: s.stop, target: s.target, days: s.days || 63, spy: s.spy, pick: !!s.pick,
      exit: s.out_why ? { why: s.out_why, price: s.out, date: s.out_date, days: s.held, spy: s.out_spy } : undefined }; }).filter((x) => isNum(x.entry) && x.date).sort((a, b) => (a.ts < b.ts ? 1 : -1));
    if (sig(theirs) === sig(v.list)) { if (v.dirty) { v.dirty = false; store.set('trades', v); } }
    else if (!v.dirty && theirs.length) { v.list = theirs; store.set('trades', v); }
  }
  // ---------------------------------------------------------------- Telegram: connection strip, screen, manual pull
  async function loadTg() {
    state.tg = null;   // loading
    const j = await getJSON(state.demo ? 'demo/telegram.json' : 'telegram.json');
    state.tg = j || false;
    if (state.sheet && state.sheet.kind === 'telegram') renderSheet(true);
    else if (!state.sheet) render();
  }
  // the newest of: telegram.json (with the log) and the summary inside the scan
  function tgInfo() {
    const d = state.data || {};
    const f = state.tg || null, s = d.telegram || null;
    if (!f && !s) return null;
    const fAt = f && f.updated, sAt = s && (s.read_at || d.generated);
    const cur = f && (!sAt || (fAt && fAt >= sAt))
      ? { at: fAt, mode: f.mode, per: f.per, posts: f.posts, stats: f.stats, week: f.week, channels: f.channels, reach: f.reach }
      : { at: sAt, mode: s.mode || 'scan', per: s.per, posts: s.posts, stats: s.stats, week: s.stocks, channels: s.channels, reach: s.reach };
    cur.channels = cur.channels || Object.keys(cur.per || (s && s.labels) || {});
    cur.reads = f ? f.reads : null;
    cur.history = f ? f.history : null;
    return cur;
  }
  function tgState(i) {
    if (!i) return ['', 'עוד לא נקרא', 'הקריאה הראשונה תהיה בסריקה הבאה'];
    const failed = i.channels.filter((c) => tgFailed(i, c));
    if (!i.posts && failed.length) return ['bad', 'לא מחובר', 'בקריאה האחרונה לא התקבלה אף הודעה'];
    if (failed.length) return ['warn', 'מחובר חלקית', `לא הצלחתי לקרוא את: ${failed.map((c) => tgLabel(c)).join(', ')}`];
    if (i.at && daysSince(i.at) > 3.5) return ['warn', 'לא עודכן', `הקריאה האחרונה ${ago(i.at)}`];
    return ['good', 'מחובר', ''];
  }
  // a channel failed when it did not answer; one that answered but posted nothing this week is fine
  const tgFailed = (i, c) => (i.reach && i.reach[c] ? !i.reach[c].ok : !!(i.per && !i.per[c]));
  const tgRunning = () => !!(state.job && state.job.mode === 'telegram');
  function tgStrip() {
    if (state.tg === undefined) loadTg();
    const i = tgInfo();
    if (!i && !tgRunning()) return '';
    const [tone, head] = tgState(i);
    const line = tgRunning() ? 'משיכה ידנית רצה עכשיו בענן'
      : `נקרא ${ago(i.at)}: ${N(i.posts || 0)} הודעות, ${N((i.week || []).length)} מניות השבוע`;
    return `<button class="tg-strip ${tone}" data-act="open-tgs" aria-label="טלגרם: ${esc(head)}. לחץ לפרטים">
      <span class="dot${tgRunning() ? ' pulse' : ''}"></span>
      <span class="grow"><b>טלגרם: ${esc(head)}</b><span>${line}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
  }
  function openTelegram() {
    const sh = { kind: 'telegram' };
    if (state.sheet) { state.sheet = sh; renderSheet(); pushSheet(true); } else { state.sheet = sh; renderSheet(); pushSheet(); }
    loadTg();
  }
  const hm = (iso) => { const t = new Date(iso); return isFinite(t) ? `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : ''; };
  const tgMode = (m) => (m === 'manual' ? 'משיכה ידנית' : 'סריקה יומית');
  function tgStockRows(list, hist) {
    const res = (state.data && state.data.results) || [];
    return list.map((x) => {
      const top = (x.tg || [])[0] || {};
      const idx = res.findIndex((r) => r.ticker === x.ticker);
      const pick = idx >= 0 && res[idx].pick;
      const tag = pick ? '<span class="chip good">בחירה של היום</span>' : idx >= 0 ? '<span class="chip">נסרקה היום</span>' : '<span class="chip">לא ברדאר היום</span>';
      const when = hist
        ? `${N(x.n)} ${x.n === 1 ? 'אזכור' : 'אזכורים'}, ${x.first && dm(x.first) !== dm(x.last) ? `${dm(x.first)} עד ${dm(x.last)}` : dm(x.last)}, ${esc(Object.keys(x.channels || {}).map((c) => tgLabel(c)).join(', '))}`
        : `${N(x.n)} ${x.n === 1 ? 'אזכור' : 'אזכורים'}, האחרון ב${esc(tgLabel(top.c))} ${whenText(top.d)}`;
      const inner = `<span class="grow"><span class="tk">${esc(x.ticker)}</span>${x.name && x.name !== x.ticker ? ` <span class="nm"><bdi>${esc(x.name)}</bdi></span>` : ''}
          <span class="nm wrap">${when}</span>
          <span class="nm wrap" style="color:var(--ink)">${esc(top.t || '')}</span></span>${tag}`;
      return idx >= 0 ? `<div class="row" data-open="${idx}" role="button" tabindex="0">${inner}</div>`
        : `<a class="row" href="${esc(top.u || '#')}" target="_blank" rel="noopener">${inner}</a>`;
    }).join('');
  }
  function viewTelegram() {
    const i = tgInfo();
    const [tone, head, sub] = tgState(i);
    const repo = ghRepo();
    const wf = repo ? `https://github.com/${repo.owner}/${repo.repo}/actions/workflows/radar.yml` : '';
    let pull;
    if (tgRunning()) {
      pull = banner('info', 'המשיכה רצה עכשיו בענן', `התחילה ${ago(new Date(state.job.since).toISOString())}. בדרך כלל 3 עד 5 דקות (אם סריקה רצה באותו זמן – אחריה). המסך יתעדכן לבד.`);
    } else if (state.job) {
      pull = '<p class="muted small" style="margin:0">כבר רצה פעולה אחרת בענן. אפשר למשוך מהטלגרם כשהיא תסתיים.</p>';
    } else if (cloudReady()) {
      pull = `<button class="btn" data-run="telegram">${ICON.refresh.replace('<svg', '<svg width="18" height="18"')} משוך עכשיו מהטלגרם</button>
        <p class="muted small" style="margin:0">קורא עכשיו את כל הערוצים, בלי סריקה מלאה. לוקח 3 עד 5 דקות.</p>`;
    } else {
      pull = `<button class="btn" data-act="tg-howto">${ICON.refresh.replace('<svg', '<svg width="18" height="18"')} משוך עכשיו מהטלגרם</button>
        ${state.sheet && state.sheet.howto ? `<div class="banner warn"><span class="dot"></span><div class="grow"><b>האפליקציה עוד לא מחוברת ל־GitHub</b>
          <span>חיבור חד־פעמי בהגדרות ("חיבור לענן") – ואז הכפתור הזה מושך מיד. בינתיים אפשר למשוך דרך GitHub:</span>
          <ol class="steps" style="margin:6px 0 0">
            <li>פתח: <a href="${esc(wf)}" target="_blank" rel="noopener" class="mono" style="word-break:break-all">${esc(wf)}</a></li>
            <li>לחץ <span class="kbd">Run workflow</span> (הפעלת זרימת עבודה).</li>
            <li>בשדה <span class="kbd">mode</span> מחק את <span class="kbd">scan</span> וכתוב <span class="kbd">telegram</span>.</li>
            <li>לחץ על הכפתור הירוק <span class="kbd">Run workflow</span>.</li></ol>
          <div style="margin-top:8px"><button class="btn small ghost" data-act="settings">לחיבור לענן</button></div></div></div>` : ''}`;
    }
    const st = (i && i.stats) || {};
    const chanRows = i ? i.channels.map((c) => {
      const s = st[c] || {};
      const n = s.n != null ? s.n : ((i.per || {})[c] || 0);
      const failed = tgFailed(i, c);
      const newest = i.reach && i.reach[c] && i.reach[c].newest;
      return `<a class="row" href="https://t.me/s/${encodeURIComponent(c)}" target="_blank" rel="noopener">
        <span class="sdot ${n ? 'good' : failed ? 'bad' : ''}"></span><span class="grow">
        <span class="tk" style="font-family:inherit">${esc(tgLabel(c))}</span>
        <span class="nm wrap">${n ? `${N(n)} הודעות נקראו${s.from ? `, מ־${dm(s.from)} עד ${dm(s.to)}` : ''}`
          : failed ? 'לא הצלחתי לקרוא את הערוץ בקריאה האחרונה'
            : `הערוץ נקרא, אבל לא פרסם השבוע${newest ? ` (ההודעה האחרונה מ־${dmy(newest)})` : ''}`}</span>
        ${s.last_t ? `<span class="nm wrap">האחרונה שנקראה (${hm(s.to)}): <span style="color:var(--ink)">${esc(s.last_t)}</span></span>` : ''}</span></a>`;
    }).join('') : '';
    const week = (i && i.week) || [];
    const h = i && i.history;
    const reads = (i && i.reads) || [];
    const loading = state.tg === null;
    return `<div class="sheet-bar"><div class="topbar-in"><button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button>
        <div class="brand"><h1>טלגרם</h1></div></div></div>
      <div class="sheet-in">
        <div class="card stack" style="gap:10px">
          <div class="tg-head ${tone}"><span class="dot"></span><div class="grow"><b>${esc(head)}</b>
            <span class="muted small">${i ? `קריאה אחרונה: ${hm(i.at)} (${ago(i.at)}), ${tgMode(i.mode)}` : esc(sub)}</span>
            ${sub && i ? `<span class="small" style="display:block;color:var(--warn)">${esc(sub)}</span>` : ''}</div></div>
          ${pull}
        </div>
        ${i ? `<div class="card"><h3>הערוצים</h3>
          <p class="muted small" style="margin:2px 0 8px">ערוצים ציבוריים – נקראים בלי חשבון טלגרם. בכל קריאה נקראות ההודעות של השבוע האחרון. לחיצה על ערוץ פותחת אותו בטלגרם.</p>
          <div class="rows">${chanRows}</div></div>
        <div class="card"><h3>השבוע: מניות שהוזכרו (${N(week.length)})</h3>
          ${week.length ? `<p class="muted small" style="margin:2px 0 8px">מניה שנסרקה היום – לחיצה פותחת אותה. אחרת – לחיצה פותחת את ההודעה בטלגרם.</p><div class="rows">${tgStockRows(week)}</div>`
            : '<p class="muted small">אף מניה אמריקאית לא הוזכרה השבוע בערוצים.</p>'}</div>` : ''}
        <div class="card"><h3>עד היום: כל מה שנלקח</h3>
          ${h ? `<p class="muted small" style="margin:2px 0 8px">מאז ${dmy(h.since)}: ${N(h.n_mentions)} אזכורים של ${N(h.n_stocks)} מניות, ב־${N(h.reads)} קריאות של הערוצים. הודעה שנקראה שוב לא נספרת פעמיים.</p>
            ${(h.stocks || []).length ? `<div class="rows">${tgStockRows(h.stocks.slice(0, state.sheet && state.sheet.allTg ? 200 : 15), true)}</div>
              ${h.stocks.length > 15 && !(state.sheet && state.sheet.allTg) ? `<button class="btn small ghost" style="margin-top:8px" data-act="tg-all">הצג את כל ${N(h.stocks.length)} המניות</button>` : ''}` : ''}`
            : `<p class="muted small">${loading ? 'טוען…' : 'היומן מתחיל להיאסף מהקריאה הבאה (הסריקה היומית או משיכה ידנית).'}</p>`}</div>
        ${reads.length ? `<div class="card"><h3>קריאות אחרונות</h3><div class="rows">${reads.slice(0, 12).map((r) => `<div class="row" style="cursor:default"><span class="grow">
            <span class="nm wrap" style="color:var(--ink)">${hm(r.ts)}, ${tgMode(r.mode)}, ${N(r.posts)} הודעות</span>
            <span class="nm wrap">${Object.keys(r.per || {}).map((c) => `${esc(tgLabel(c))} ${N(r.per[c])}`).join(', ')}</span></span>
            <span class="sdot ${r.posts ? 'good' : 'bad'}"></span></div>`).join('')}</div></div>` : ''}
        <p class="muted small">האזכורים מוצגים ליד המניות ולא משפיעים על הציון. הביקורת העצמית בודקת אם מניות שהוזכרו הצליחו יותר או פחות.</p>
      </div>`;
  }
  // ------------------------------------------------------------------ my own trades on paper (no money)
  // Kept on this phone and backed up with the opinions. A trade is followed by the closing prices of the daily scan and
  // closes by the plan it was opened with: stop, target or the end of the holding time.
  const tradesGet = () => { const v = store.get('trades'); return v && Array.isArray(v.list) ? v : { list: [], dirty: false }; };
  function saveTrades(v) { v.dirty = true; v.updated = Date.now(); store.set('trades', v); scheduleNotesSync(); }
  function tradeState(tr) {
    if (tr.exit) return { open: false, ...tr.exit };
    const now = savedNow(tr.t);
    if (!now || !now.r) return { open: true, price: null, days: 0 };
    const closes = now.r.closes || [], dates = now.dates || [];
    let days = 0, last = null, date = tr.date;
    for (let k = 0; k < dates.length; k++) {
      if (!(dates[k] > tr.date) || !isNum(closes[k])) continue;
      days += 1; last = closes[k]; date = dates[k];
      const why = isNum(tr.stop) && last <= tr.stop ? 'stop' : isNum(tr.target) && last >= tr.target ? 'target' : days >= (tr.days || 63) ? 'time' : null;
      if (why) return { open: false, why, price: last, date, days };
    }
    return { open: true, price: last, date, days };
  }
  // the S&P 500 at the close of a day (or the last day before it)
  function spyOn(date) {
    const d = state.data || {}, ds = d.spark_dates || [], v = d.spy_closes || [];
    let x = null;
    for (let k = 0; k < ds.length && ds[k] <= date; k++) if (isNum(v[k])) x = v[k];
    return x;
  }
  function settleTrades() {   // a trade that reached its stop, target or last day is closed for good
    const v = tradesGet(); let n = 0;
    v.list.forEach((tr) => { if (tr.exit) return; const s = tradeState(tr); if (!s.open) { tr.exit = { why: s.why, price: s.price, date: s.date, days: s.days, spy: spyOn(s.date) }; n += 1; } });
    if (n) { saveTrades(v); toast(n === 1 ? 'עסקת נייר אחת שלך נסגרה לפי התוכנית' : `${n} עסקאות נייר שלך נסגרו לפי התוכנית`); }
  }
  // what the trade did, and what the same money did in the index on the same days
  function tradeRet(tr, s) {
    const px = isNum(s.price) ? s.price : tr.entry, spy = isNum(s.spy) ? s.spy : isNum(s.price) ? spyOn(s.date) : tr.spy;
    return { ret: px / tr.entry - 1, spy: isNum(spy) && isNum(tr.spy) && tr.spy ? spy / tr.spy - 1 : null };
  }
  const openTrade = (t) => tradesGet().list.find((x) => x.t === t && !x.exit);
  function buyPaper(t) {
    const r = findStock(t), ctx = findCtx(t);
    if (!r) return;
    const pl = sizePlan(r);
    if (!isNum(pl.stop) || !pl.shares) { toast('אפילו מניה אחת חורגת מהסיכון שהגדרת. אפשר לשנות את גודל התיק בהגדרות.'); return; }
    if (openTrade(t)) { toast(`כבר יש לך עסקת נייר פתוחה ב־${t}`); return; }
    const v = tradesGet(), dates = (state.sheet && state.sheet.ctx && state.sheet.ctx.spark_dates) || (state.data && state.data.spark_dates) || [];
    v.list.unshift({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, t, name: r.name || '', ts: new Date().toISOString(),
      date: dates[dates.length - 1] || isoDay(Date.now()), entry: r.price, stop: pl.stop, target: isNum(pl.target) ? pl.target : null, shares: pl.shares, days: pl.days || 63,
      spy: lastNum(ctx.spy_closes), pick: !!r.pick });
    saveTrades(v);
    if (!isSaved(t)) toggleSave(t);
    toast(`נקנו על הנייר ${pl.shares} מניות ${t}. המעקב בלשונית אימון.`);
    if (state.sheet) renderSheet(true);
    render();
  }
  function closePaper(id) {
    const v = tradesGet(), tr = v.list.find((x) => x.id === id);
    state.tradeAsk = null;
    if (!tr) { render(); return; }
    const s = tradeState(tr);
    if (isNum(s.price)) tr.exit = { why: 'me', price: s.price, date: s.date, days: s.days, spy: spyOn(s.date) };
    else v.list = v.list.filter((x) => x.id !== id);   // bought and cancelled before any new price
    saveTrades(v); render();
  }
  const EXIT_HE = { stop: 'נסגרה בסטופ', target: 'הגיעה ליעד', time: 'נסגרה בסוף הזמן', me: 'סגרת בעצמך', gap: 'נפתחה מתחת לסטופ' };
  function myTrades() {
    const list = tradesGet().list;
    const rows = list.map((tr) => [tr, tradeState(tr)]);
    const open = rows.filter(([, s]) => s.open), done = rows.filter(([, s]) => !s.open);
    const diffs = done.map(([tr, s]) => tradeRet(tr, s)).filter((x) => isNum(x.spy)).map((x) => x.ret - x.spy);
    const avg = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : null;
    const P = (x) => `<b class="num ${x >= 0 ? 'up' : 'down'}">${pct(x, 1, true)}</b>`;
    const row = ([tr, s]) => {
      if (state.tradeAsk === tr.id) {
        return `<div class="pos"><b>${isNum(s.price) ? `לסגור את ${esc(tr.t)} במחיר ${N(price(s.price))}?` : `לבטל את העסקה ב־${esc(tr.t)}?`}</b><div class="s-actions"><button class="btn small" data-act="trade-close" data-id="${esc(tr.id)}">${isNum(s.price) ? 'סגור' : 'בטל עסקה'}</button><button class="btn small ghost" data-act="trade-no">השאר פתוחה</button></div></div>`;
      }
      const px = isNum(s.price) ? s.price : tr.entry, q = tradeRet(tr, s);
      return `<div class="pos"><div class="pos-top"><span class="tk">${esc(tr.t)}</span><span class="nm">${s.open ? (s.days ? `יום ${N(s.days)} מתוך ${N(tr.days || 63)}` : 'מתחילה מיום המסחר הבא') : `${EXIT_HE[s.why] || ''} ב־${N(dm(s.date))}`}${isNum(q.spy) && isNum(s.price) ? `, המדד ${N(pct(q.spy, 1, true))}` : ''}</span>${isNum(s.price) ? P(q.ret) : ''}</div>
        ${planBar({ stop: tr.stop, target: tr.target, days: tr.days }, tr.entry, px)}
        ${s.open ? `<div class="s-actions"><button class="linkish small" data-act="trade-ask" data-id="${esc(tr.id)}">${isNum(s.price) ? 'סגור עכשיו' : 'בטל'}</button></div>` : ''}</div>`;
    };
    return `<section class="card"><h3>העסקאות שלי על הנייר</h3>
      ${!list.length ? '<p class="muted small" style="margin:4px 0 0">עוד אין. במסך של מניה לוחצים "קנייה על הנייר", והאפליקציה עוקבת אחריה לפי התוכנית, בלי כסף.</p>'
        : `<p class="muted small" style="margin:4px 0 6px">${open.length ? (open.length === 1 ? 'אחת פתוחה. ' : `${N(open.length)} פתוחות. `) : ''}${done.length ? `${done.length === 1 ? 'אחת נסגרה' : `${N(done.length)} נסגרו`}${avg === null ? '' : `, ${P(avg)} בממוצע מול המדד`}. ` : ''}</p>
        <div>${open.concat(done.slice(0, 8)).map(row).join('')}</div>`}</section>`;
  }

  // ------------------------------------------------------------------ one stock
  function calcCard(r) {
    const pl = sizePlan(r), z = mySizing();
    if (!isNum(pl.stop) || pl.stop >= r.price) return '';
    const win = isNum(pl.target) ? pl.shares * (pl.target - r.price) : null;
    const capped = pl.shares && pl.shares * (r.price - pl.stop) < (z.account * z.risk / 100) * 0.97 && pl.value > (z.account * z.maxPos / 100) * 0.9;
    const mine = openTrade(r.ticker);
    return `<section class="card calc"><h3>כמה לקנות</h3>
      ${pl.shares ? `<div class="calc-out"><div><span>כמות</span><b>${N(pl.shares.toLocaleString('en-US'))}</b></div><div><span>עולה</span><b>${N(`${Math.round(pl.value).toLocaleString('en-US')}$`)}</b></div>
        <div><span>אם הסטופ נפגע</span><b class="down">${N(`-${Math.round(pl.risk_amount).toLocaleString('en-US')}$`)}</b></div>
        <div><span>${win === null ? 'מוכרים לכל המאוחר' : 'אם הגיעה ליעד'}</span><b class="${win === null ? '' : 'up'}">${win === null ? N(dmy(plusDays(isoDay(Date.now()), pl.days || 63))) : N(`+${Math.round(win).toLocaleString('en-US')}$`)}</b></div></div>`
        : '<p class="small" style="margin:0">מניה אחת כבר חורגת מההפסד שהגדרת לעסקה. עם התיק הזה, המניה הזו לא מתאימה.</p>'}
      <div class="calc-row"><span>מוכן להפסיד בעסקה</span><div class="seg" role="group" aria-label="אחוז מהתיק">${[0.25, 0.5, 1].map((x) => `<button data-act="risk" data-v="${x}" aria-pressed="${Math.abs(z.risk - x) < 1e-9}">${x}%</button>`).join('')}</div></div>
      <p class="muted small" style="margin:0">לפי תיק של ${N(`${Math.round(z.account).toLocaleString('en-US')}$`)}. ${capped ? `הכמות הוקטנה כדי שמניה אחת לא תעבור ${N(`${z.maxPos}%`)} מהתיק. ` : ''}<button class="linkish" data-act="settings-sizing">שינוי</button></p>
      ${mine ? `<div class="verdict good">יש לך עסקת נייר פתוחה במניה הזו מ־${N(dm(mine.date))}</div>` : pl.shares && !r.exclude ? `<button class="btn" data-act="buy-paper" data-t="${esc(r.ticker)}">קנייה על הנייר</button>` : ''}</section>`;
  }
  function verdictOf(r, ctx) {
    if (r.exclude) return ['bad', `לא לקנייה: ${r.deal ? r.deal.short : r.exclude}.`];
    const bad = checklist(r, ctx.date).filter((x) => x.st === 'bad').length;
    const g = !ctx.demo && state.review ? gateState(state.data) : null;
    const base = bad ? `${bad === 1 ? 'יש דבר אחד' : `יש ${bad} דברים`} לבדוק לפני החלטה.` : 'עברה את הבדיקה האוטומטית.';
    return [bad ? 'warn' : 'good', `${base}${g && !g.ok ? ' לתרגול ולתיק הנייר בלבד, עד שהשיטה תוכיח את עצמה.' : ' להיכנס רק עם סטופ כפקודה אצל הברוקר.'}`];
  }
  function checklistFold(r, ctx) {
    const items = checklist(r, ctx.date), bad = items.filter((x) => x.st === 'bad').length;
    const mark = { good: ['✓', 'תקין'], bad: ['!', 'לבדוק'], unk: ['?', 'לא ידוע'] };
    const li = (st, html) => `<li class="${st}"><i aria-hidden="true">${mark[st][0]}</i><span><span class="sr-only">${mark[st][1]}: </span>${html}</span></li>`;
    const order = { bad: 0, unk: 1, good: 2 };
    const news = !ctx.demo && /^[A-Z][A-Z0-9.\-]*$/.test(r.ticker) ? `<div><a class="btn small ghost" href="https://finance.yahoo.com/quote/${encodeURIComponent(r.ticker)}/news" target="_blank" rel="noopener">לחדשות של ${esc(r.ticker)}</a></div>` : '';
    return `<details class="fold" ${bad ? 'open' : ''}><summary>בדיקה לפני כניסה<span class="note">${bad ? nBad(bad) : 'תקין'}</span></summary><div class="fold-in">
      <ul class="checks" style="margin:0">${items.slice().sort((a, b) => order[a.st] - order[b.st]).map((x) => li(x.st, x.html)).join('')}${li('unk', 'לקרוא לבד: מה קרה בחדשות בשבוע האחרון')}</ul>${news}</div></details>`;
  }
  const scoreLine = (label, v, max, tone, note) => `<div class="hist-row"><span>${label}<span class="muted small"> ${note}</span></span><b class="${tone}">${Math.round(v)}</b></div>`;
  function viewDetail() {
    const { r, ctx, period } = state.sheet;
    const dates = ctx.spark_dates || [], closes = r.closes || [];
    const n = Math.min(period, closes.length), v = closes.slice(-n), dts = dates.slice(-n);
    const chg = changeOver(closes, n - 1), day = changeOver(closes, 1);
    const pl = r.plan || {}, [vt, vtext] = verdictOf(r, ctx);
    const [rc, rl] = riskLevel(r.risk);
    const facts = [
      isNum(r.move_3m) ? ['תנודה רגילה ב־3 חודשים', `±${pct(r.move_3m)}`] : null,
      isNum(r.market_cap) ? ['שווי שוק', money(r.market_cap)] : null,
      r.earnings_date ? ['הדוח הבא', dmy(r.earnings_date)] : null,
      isNum(r.target_mean) ? ['יעד האנליסטים', price(r.target_mean)] : null,
      isNum(r.model_pct) ? ['דירוג המודל', `${pct(Math.max(0.001, 1 - r.model_pct), 1)} העליונים`] : null,
      [ctx.single ? 'עודכנה' : 'נותחה', ctx.single && ctx.generated ? hm(ctx.generated) : dmy(ctx.date)],
    ].filter(Boolean);
    const links = !ctx.demo && /^[A-Z][A-Z0-9.\-]*$/.test(r.ticker) ? `<div class="links">
      <a class="btn small ghost" href="https://finance.yahoo.com/quote/${encodeURIComponent(r.ticker)}" target="_blank" rel="noopener"><span class="num">Yahoo</span></a>
      <a class="btn small ghost" href="https://www.tradingview.com/symbols/${encodeURIComponent(r.ticker)}/" target="_blank" rel="noopener"><span class="num">TradingView</span></a>
      <a class="btn small ghost" href="https://finviz.com/quote.ashx?t=${encodeURIComponent(r.ticker)}" target="_blank" rel="noopener"><span class="num">Finviz</span></a></div>` : '';
    return `<div class="sheet-bar"><div class="topbar-in">
        <button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button>
        <div class="brand"><h1 class="tk">${esc(r.ticker)}</h1></div>${saveBtn(r, true)}</div></div>
      <section class="glass">
        <div class="s-title"><div class="grow"><div class="nm"><bdi>${esc(r.name)}</bdi></div><div class="muted small">${esc(r.industry || r.sector || '')}</div></div>
          <div class="px">${price(r.price)}<small class="${day >= 0 ? 'up' : 'down'}">${pct(day, 1, true)}</small></div></div>
        ${chartSlot('tchart', { trade: true, past: v, entry: r.price, stop: pl.stop, target: pl.target, height: 262,
          targetText: isNum(pl.target) ? `${price(pl.target)}  ${pct(pl.target / r.price - 1, 0, true)}` : '', openText: 'בלי תקרה', stopText: isNum(pl.stop) ? `${price(pl.stop)}  ${pct(pl.stop / r.price - 1, 0)}` : '',
          xl: [dm(dts[0] || ''), 'עכשיו', `עוד ${months(pl.days)}`], fmtY: (t) => (t >= 100 ? t.toFixed(0) : t.toFixed(t >= 10 ? 1 : 2)),
          tip: (i, x) => `${esc(dmy(dts[i]))} <b class="num">${price(x)}</b>`, label: `גרף ${r.ticker}: מחיר, סטופ ויעד` })}
        <div class="chart-foot"><div class="seg" role="group" aria-label="תקופה">${[[21, 'חודש'], [63, '3 חודשים'], [130, 'חצי שנה']].map(([p, l]) => `<button data-period="${p}" aria-pressed="${p === period}">${l}</button>`).join('')}</div>
          <span>בתקופה <b class="num ${chg >= 0 ? 'up' : 'down'}">${pct(chg, 1, true)}</b></span></div>
      </section>
      <div class="sheet-in">
        ${ctx.demo ? banner('info', 'מניה בדויה (דמו)', 'כל הנתונים כאן לדוגמה בלבד.') : ''}
        ${freshBanner()}
        ${r.deal ? banner(r.exclude ? 'bad' : 'warn', r.exclude ? `${r.deal.short}: לא נבחרת` : r.deal.short, dealBody(r.deal)) : r.exclude ? banner('bad', `${r.exclude}: לא נבחרת`, '') : ''}
        ${r.lesson ? banner('warn', 'לא נבחרה בגלל לקח שנלמד', `${r.lesson.text}: בבדיקה העצמית נמצא שמניות כאלה מפסידות.`) : ''}
        ${!ctx.single && !r.pick && !r.lesson && !r.exclude && WHY_NOT[r.why_not] ? `<p class="muted small" style="margin:0">לא נבחרה: ${esc(WHY_NOT[r.why_not])}.</p>` : ''}
        <div class="verdict ${vt}">${esc(vtext)}</div>
        ${calcCard(r)}
        <section><h3 class="h2" style="margin-bottom:8px">מה בעד ומה נגד</h3><ul class="why">${(r.pros || []).map((p) => `<li>${esc(p)}</li>`).join('')}${(r.cons || []).map((p) => `<li class="no">${esc(p)}</li>`).join('')}</ul></section>
        ${refreshBlock(r, ctx)}
        ${notesCard(r, ctx)}
        ${tgCard(r)}
        <div>${checklistFold(r, ctx)}
          <details class="fold"><summary>התוכנית במילים</summary><div class="fold-in"><p class="small" style="margin:0">${esc(planText(pl))}</p><div class="facts">${facts.map(([k, x]) => `<div class="fact"><div class="k">${esc(k)}</div><div class="v">${esc(x)}</div></div>`).join('')}</div></div></details>
          <details class="fold"><summary>ציונים ואותות<span class="note">פוטנציאל ${N(Math.round(r.upside))}, סיכון ${N(Math.round(r.risk))}</span></summary><div class="fold-in">
            <div>${scoreLine('פוטנציאל', r.upside, 100, '', '50 = ניטרלי')}${scoreLine('סיכון', r.risk, 100, rc === 'bad' ? 'down' : '', rl)}</div>
            <div>${divHead('שלילי', 'חיובי')}${(r.signals || []).map((s) => divRow(s.label, s.score, LRM + (s.score >= 0 ? '+' : '') + s.score.toFixed(2))).join('')}</div>
            <p class="muted small" style="margin:0">אותות בלי נתונים לא מוצגים. כיסוי הנתונים ${N(pct(r.coverage))}.</p>
            ${isNum(r.prob) && r.prob_base ? `<div><h3>מודל הסיכוי</h3>${probLine(r)}${probExplain(r)}</div>` : ''}</div></details>
          ${(r.news || []).length ? `<details class="fold"><summary>כותרות אחרונות<span class="note">באנגלית</span></summary><div class="fold-in"><div class="news">
            ${r.news.map((x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><span class="lbl">${esc(x.label || '')}</span>${esc(x.title)}</a>` : `<a><span class="lbl">${esc(x.label || '')}</span>${esc(x.title)}</a>`)).join('')}</div></div></details>` : ''}</div>
        ${links}
      </div>`;
  }
  // ------------------------------------------------------------------ results: does it beat the S&P 500?
  // An analogue panel meter: the share of picks that did better than the S&P 500. A stock picked at random beats it 46
  // times out of 100 and the best method of the study 48 times, so the green zone starts at 50, not at 100.
  const studyHit = (days) => { const s = state.study, x = s && s.picks && s.picks[days]; return x ? { any: x.any, hit: x.hit } : { any: 0.46, hit: 0.48 }; };
  function analogMeter(v, label, any) {
    const has = isNum(v), x = has ? Math.max(0, Math.min(1, v)) : 0;
    const A = (t) => (-60 + 120 * t) * Math.PI / 180, P = (t, r) => `${(150 + r * Math.sin(A(t))).toFixed(1)},${(150 - r * Math.cos(A(t))).toFixed(1)}`;
    const arc = (a, b, r, col, w) => `<path d="M${P(a, r)}A${r},${r} 0 0 1 ${P(b, r)}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
    let ticks = '';
    for (let i = 0; i <= 20; i++) { const t = i / 20, big = i % 5 === 0; ticks += `<path d="M${P(t, 112)}L${P(t, big ? 100 : 106)}" stroke="#e6f3f7" stroke-width="${big ? 2 : 1}"/>`; if (big) ticks += `<text x="${P(t, 87).split(',')[0]}" y="${(+P(t, 87).split(',')[1] + 4).toFixed(1)}" font-size="11.5">${i * 5}</text>`; }
    return `<svg class="ameter" viewBox="0 0 300 206" role="img" aria-label="${esc(label)}: ${has ? pct(v) : 'אין עדיין תוצאות'}">
      ${arc(0, 0.42, 120, '#ff8675', 7)}${arc(0.42, 0.5, 120, '#ffc44d', 7)}${arc(0.5, 1, 120, '#4fd39a', 7)}${ticks}
      <path d="M${P(any, 125)}L${P(any - 0.022, 136)}L${P(any + 0.022, 136)}z" fill="#e6f3f7"/>
      <g class="needle" data-rot="${(-60 + 120 * x).toFixed(1)}" style="transform:rotate(-60deg)"><path d="M147.6 150L150 42L152.4 150z" fill="${has ? '#ffc44d' : '#47606b'}"/></g>
      <circle cx="150" cy="150" r="13" fill="#17343f" stroke="#86d4eb" stroke-width="1.5"/><path d="M144 144l12 12" stroke="#86d4eb" stroke-width="2"/>
      <text x="150" y="196" font-size="27" font-weight="700">${has ? Math.round(v * 100) + '%' : '–'}</text></svg>`;
  }
  function turnNeedles(root) { requestAnimationFrame(() => requestAnimationFrame(() => (root || document).querySelectorAll('.needle').forEach((n) => { n.style.transform = `rotate(${n.dataset.rot}deg)`; }))); }

  function meterPanel(d) {
    const rv = state.review, sc = rv && rv.score;
    if (rv === undefined) return '<section class="glass bleed meters"><p class="muted">טוען…</p></section>';
    const m = currentMethod(d), cur = m && (m.graded63 || 0) >= 10;       // from 10 results on: the method that picks today
    const val = cur ? m.beat63 : sc && isNum(sc.pick_beat) ? sc.pick_beat : null, base = studyHit(cur ? '63' : '21');
    const cap = cur ? `מהבחירות של השיטה הנוכחית הקדימו את S&P 500 אחרי 3 חודשים (${N(m.graded63)} בחירות).`
      : sc && sc.n ? `מכל הבחירות עד היום הקדימו את S&P 500 אחרי חודש (${N(sc.n)} בחירות, כולן משיטות קודמות).` : 'הבחירות הראשונות עוד לא עברו חודש.';
    return `<section class="glass bleed meters" aria-label="מד ההצלחה"><h2 class="h2">מד ההצלחה</h2>${analogMeter(val, 'מד ההצלחה', base.any)}
      <div class="meter-cap">${cap}</div><div class="meter-cap muted small">החץ הלבן: מניה אקראית, ${N(pct(base.any))}. גם השיטה הטובה ביותר ב־14 שנים הגיעה רק ל־${N(pct(base.hit))}. הרווח לא בא מלצדוק הרבה, אלא מזכיות גדולות יותר מההפסדים.</div></section>`;
  }
  const dollars = (x) => `${Math.round(x).toLocaleString('en-US')}$`;
  function accountChart(a, title, sub) {
    const ahead = a.ret - a.spy_ret;
    return `<section class="glass bleed" style="padding:14px 0 10px"><div class="gl-row" style="align-items:flex-end"><div><h2 class="h2">${title}</h2><span class="muted">${sub}</span></div>
        <div class="px" style="font:700 22px/1.15 var(--font-data);direction:ltr;text-align:left">${dollars(a.value)}<small class="${a.ret >= 0 ? 'up' : 'down'}" style="display:block;font-size:13px">${pct(a.ret, 1, true)}</small></div></div>
      ${chartSlot('chart', { glass: true, series: [{ v: a.curve, color: '#46cfe8', name: 'החשבון', width: 2.4 }, { v: a.spy, color: '#c9d9df', name: 'S&P 500', dash: true, width: 1.7 }], height: 190, tip: true,
        fmtY: (t) => `${(t / 1000).toFixed(t % 1000 ? 1 : 0)}K`, fmtTip: dollars, fmtX: (i, full) => (full ? dmy(a.dates[i]) : dm(a.dates[i] || '')), label: 'שווי חשבון הנייר מול אותו כסף במדד' })}
      <div class="gl-row" style="padding-top:6px"><div class="legend"><span><i></i>החשבון</span><span><i class="dash"></i><span>אותו כסף ב־S&P 500: ${N(pct(a.spy_ret, 1, true))}</span></span></div></div>
      <div class="gl-row"><span class="muted">${ahead >= 0 ? 'לפני' : 'מאחורי'} המדד ב־${N(pct(Math.abs(ahead), 1))}. הירידה הגדולה ביותר: החשבון ${N(pct(a.max_dd, 0))}, המדד ${N(pct(a.spy_max_dd, 0))}.</span></div></section>`;
  }
  function accountCard(d) {
    const p = d.paper || { n: 0 }, a = paperNow(d);
    const start = (x) => `מ־${N(dm(x.since))}, התחיל ב־${N(dollars(x.start))}`;
    if (a) return accountChart(a, 'חשבון הנייר של המערכת', start(a));
    if (p.mode || (d.method && d.method.pinned)) {
      return `<section class="card"><h3>חשבון הנייר של השיטה החדשה</h3><p class="small" style="margin:4px 0 0">נפתח ביום המסחר הבא עם ${N('50,000$')} על הנייר: עד 20 מניות, 5% בכל אחת. כאן יופיע הגרף שלו מול אותו כסף במדד.</p></section>`;
    }
    if (!p.n) return '<section class="card"><h3>חשבון הנייר של המערכת</h3><p class="muted small">המערכת "קונה" את הבחירות שלה בלי כסף ועוקבת. התוצאות יופיעו אחרי כמה ימי מסחר.</p></section>';
    return p.all_time ? accountChart(p.all_time, 'חשבון הנייר של המערכת', start(p.all_time))
      : `<section class="card"><h3>תיק הנייר של המערכת</h3><div class="duo" style="margin-top:8px"><div><div class="eyebrow">התיק</div><span class="big ${p.return_on_invested >= 0 ? 'up' : 'down'}">${pct(p.return_on_invested, 1, true)}</span></div>
        <div><div class="eyebrow">S&P 500</div><span class="big">${pct(p.spy_ret, 1, true)}</span></div></div></section>`;
  }
  // the account since the first day, all methods together (when the current method has its own)
  function oldAccountFold(d) {
    const p = d.paper || {}, x = p.all_time;
    if (!x || (!paperNow(d) && !(p.mode || (d.method && d.method.pinned)))) return '';
    return `<details class="fold"><summary>החשבון מאז היום הראשון<span class="note">כולל שיטות קודמות</span></summary><div class="fold-in">${accountChart(x, 'כל השיטות יחד', `מ־${N(dm(x.since))}, התחיל ב־${N(dollars(x.start))}`)}</div></details>`;
  }
  function positionsCard(d) {
    const p = d.paper || {}, open = p.open_positions || [], closed = p.closed_positions || [], key = pickKey(d);
    if (!open.length && !closed.length) return '';
    const row = (x) => (x.status === 'pending'
      ? `<div class="pos"><div class="pos-top"><span class="tk">${esc(x.ticker)}</span><span class="nm">נקנית ביום המסחר הבא</span></div></div>`
      : `<div class="pos"><div class="pos-top"><span class="tk">${esc(x.ticker)}</span><span class="nm">מ־${N(dm(x.since))}, עכשיו ${N(price(x.last))}</span><b class="num ${x.ret >= 0 ? 'up' : 'down'}">${pct(x.ret, 1, true)}</b></div>${planBar({ stop: x.stop, target: x.target, days: x.days }, x.entry, x.last)}</div>`);
    const mine = open.filter((x) => !x.mode || x.mode === key), old = open.filter((x) => x.mode && x.mode !== key || (!x.mode && p.mode));
    const cur = p.mode ? open.filter((x) => x.mode === key) : mine, prev = p.mode ? open.filter((x) => x.mode !== key) : old;
    const fold = (title, list) => (list.length ? `<details class="fold"><summary>${title}<span class="note">${N(list.length)}</span></summary><div class="fold-in" style="gap:0">${list.map(row).join('')}</div></details>` : '');
    const c = closed.slice(0, 20).map((x) => `<div class="row" style="cursor:default"><span class="grow"><span class="tk">${esc(x.ticker)}</span><span class="nm">${EXIT_HE[x.reason] || ''}, ${N(dm(x.since))} עד ${N(dm(x.until))}</span></span><b class="num ${x.ret >= 0 ? 'up' : 'down'}">${pct(x.ret, 1, true)}</b></div>`).join('');
    return `${fold('עסקאות פתוחות', cur)}${fold('פתוחות משיטות קודמות', prev)}
      ${c ? `<details class="fold"><summary>${p.mode && closed.every((x) => x.mode !== p.mode) ? 'נסגרו, משיטות קודמות' : 'עסקאות שנסגרו'}<span class="note">${N(p.closed || closed.length)}, ${N(pct(p.win_rate))} ברווח</span></summary><div class="fold-in"><p class="muted small" style="margin:0">רווח ממוצע ${N(pct(p.avg_win, 1, true))}, הפסד ממוצע ${N(pct(p.avg_loss, 1, true))}. האחרונות:</p><div class="rows">${c}</div></div></details>` : ''}`;
  }
  // every way of choosing the system used so far, so old methods are not mixed with today's
  function methodsCard(d) {
    const l = (state.review && state.review.methods) || [], cur = pickKey(d);
    const known = l.some((m) => m.key === cur), name = d.method && d.method.label;
    const fresh = !known && d.method && d.method.pinned ? `<div class="pos"><div class="pos-top"><b>${esc(name)}</b><span class="nm">בוחרת עכשיו</span></div><span class="small">מתחילה עכשיו. התוצאות הראשונות בעוד 3 חודשים.</span></div>` : '';
    if (!l.length && !fresh) return '';
    return `<details class="fold" open><summary>כל שיטה לחוד</summary><div class="fold-in" style="gap:0">${fresh}${l.map((m) => {
      const q = m.graded63 >= 5, n = q ? m.graded63 : m.graded, r = q ? m.ret63 : m.ret21, sp = q ? m.spy63 : m.spy21;
      return `<div class="pos"><div class="pos-top"><b>${esc(m.name)}</b><span class="nm">${m.key === cur ? 'בוחרת עכשיו' : `עד ${N(dm(m.last))}`}</span>${n ? `<b class="num ${r >= sp ? 'up' : 'down'}">${pct(r - sp, 1, true)}</b>` : ''}</div>
      <span class="small">${n ? `אחרי ${q ? '3 חודשים' : 'חודש'}: ${N(n)} בחירות, ${N(pct(r, 1, true))} בממוצע מול ${N(pct(sp, 1, true))} במדד.` : `${N(m.n)} בחירות, אף אחת עוד לא עברה חודש.`}</span>
      ${m.now_n && m.graded < m.n ? `<span class="muted small">כל הבחירות עד היום: ${N(pct(m.now_ret, 1, true))} מול ${N(pct(m.now_spy, 1, true))} במדד באותם ימים.</span>` : ''}</div>`;
    }).join('')}</div></details>`;
  }
  function viewResults() {
    const d = state.data;
    if (!d) return state.loading ? loader() : '<div class="stack"><div class="card empty">אין עדיין נתונים.</div></div>';
    if (state.review === undefined) loadReview();
    const rv = state.review, concl = rv ? (rv.conclusions || []).slice(0, 4) : [];
    return `${meterPanel(d)}<div class="stack">
      ${gateCard(d, false)}
      ${accountCard(d)}
      <div>${methodsCard(d)}${positionsCard(d)}${oldAccountFold(d)}</div>
      <section class="card"><h3>מה המערכת למדה</h3>${concl.length ? `<ul class="concl" style="margin-top:4px">${concl.map((x) => `<li class="${esc(x.tone)}">${esc(x.text)}</li>`).join('')}</ul>` : `<p class="muted">${rv === undefined ? 'טוען…' : 'עוד אין מסקנות.'}</p>`}
        <div class="s-actions" style="margin-top:10px"><button class="btn small ghost" data-act="page" data-p="learn">כל הבדיקות העצמיות</button><button class="btn small ghost" data-act="page" data-p="tests">הבדיקות על ההיסטוריה</button></div></section>
    </div>`;
  }

  // ------------------------------------------------------------------ everything else
  const PAGES = { market: ['שוק ועולם', () => viewMarket()], learn: ['מה המערכת למדה', () => viewLearn()], tests: ['הבדיקות על ההיסטוריה', () => viewTests()],
    search: ['ניתוח של מניה', () => viewSearch()], guide: ['איך קוראים את המכ״ם', () => viewGuide()] };
  function openPage(p) {
    if (!PAGES[p]) return;
    const had = !!state.sheet;
    state.sheet = { kind: 'page', page: p };
    renderSheet(); pushSheet(had);
  }
  function viewPage() {
    const [title, fn] = PAGES[state.sheet.page];
    return `<div class="sheet-bar"><div class="topbar-in"><button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button><div class="brand"><h1>${title}</h1></div></div></div><div class="sheet-in">${fn()}</div>`;
  }
  function viewMore() {
    const row = (icon, act, title, sub, attr = '') => `<button class="row" data-act="${act}" ${attr}>${ICON[icon]}<span class="grow"><b>${title}</b><span class="nm">${sub}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
    if (state.tg === undefined && state.data) loadTg();
    const tg = tgInfo(), [tone, head] = tgState(tg), m = (state.data || {}).market || {};
    return `<div class="stack"><div class="menu">
      ${row('search', 'page', 'ניתוח של מניה', 'כל מניה אמריקאית, לפי סימול', 'data-p="search"')}
      ${row('market', 'page', 'שוק ועולם', esc(m.label ? `השוק עכשיו: ${m.label}` : 'מאקרו, מלחמות ומתיחות, מדינות'), 'data-p="market"')}
      ${row('telegram', 'open-tgs', 'טלגרם', `<i class="sdot ${tone}" style="display:inline-block;margin-inline-end:5px"></i>${esc(head)}${tg && tg.at ? `, נקרא ${ago(tg.at)}` : ''}`)}
      ${row('history', 'days', 'סריקות קודמות', 'כל הימים שנסרקו')}</div>
      <div class="menu">
      ${row('learn', 'page', 'מה המערכת למדה', 'איפה צדקה, איפה טעתה ומה השתנה', 'data-p="learn"')}
      ${row('tests', 'page', 'הבדיקות על ההיסטוריה', 'השיטה מול המדד ב־14 שנים', 'data-p="tests"')}</div>
      <div class="menu">
      ${row('help', 'guide', 'איך קוראים את המכ״ם', 'הסבר קצר ומילון')}
      ${row('gear', 'settings', 'הגדרות', 'חיבור לענן, התיק שלי, תצוגה, התקנה')}</div>
      <p class="muted small" style="text-align:center;margin:4px 0 0">${esc(versionLine())}<br>כלי עזר לסינון ולמחקר. אף מערכת לא יודעת לחזות מניות בוודאות.</p></div>`;
  }
  function viewTests() {
    const d = state.data;
    if (!d) return '<div class="card empty">אין עדיין נתונים.</div>';
    const old = `${rulesCard(d)}${viewModel()}${learningCard(d)}${viewBacktest()}`;
    return `${researchCard(d)}<details class="fold"><summary>בדיקות קודמות: 5 כללים, מודל ואותות</summary><div class="fold-in">${old}</div></details>`;
  }

  // a page of the "more" menu got its data after it was opened
  function refreshPage(p) { if (state.sheet && state.sheet.kind === 'page' && state.sheet.page === p) renderSheet(true); }
  // the long research behind the method (results of 2010-2026, written once by the research run)
  function researchCard(d) { return RESEARCH(d); }
  // ------------------------------------------------------------------ the study behind the method (docs/data/research.json)
  // 2012-2026, all the stocks that trade today, after costs. Written once by the research run, not by the daily scan.
  function yearBars(a, b) {
    const ys = Object.keys(a), v = ys.map((y) => a[y] - b[y]), top = Math.max(...v.map(Math.abs)), W = 330, H = 122, w = W / ys.length, mid = 54, k = 40 / top;
    const T = (x, y, s, c) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="9.5" direction="ltr" style="fill:${c};font-family:var(--font-data);unicode-bidi:bidi-override">${s}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" style="width:100%;height:auto;display:block" aria-label="ההפרש מול המדד בכל שנה">
      <path d="M0 ${mid}H${W}" stroke="#6fbed6" stroke-width="1"/>${v.map((x, i) => {
        const h = Math.max(1.5, Math.abs(x) * k), X = i * w + w / 2, up = x >= 0;
        return `<rect x="${(X - w * 0.36).toFixed(1)}" y="${(up ? mid - h : mid).toFixed(1)}" width="${(w * 0.72).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${up ? '#4fd39a' : '#ff8675'}"/>
          ${T(X, up ? mid - h - 4 : mid + h + 10, `${up ? '+' : '-'}${Math.abs(x * 100).toFixed(0)}`, '#e6f3f7')}${T(X, H - 4, `'${ys[i].slice(2)}`, '#a9c6d0')}`;
      }).join('')}</svg>`;
  }
  const hbars = (rows) => { const top = Math.max(...rows.map((r) => r[1])); return `<div class="hbars">${rows.map(([l, v, on]) => `<div class="hbar${on ? ' on' : ''}"><span>${l}</span><i style="width:${(v / top * 100).toFixed(1)}%"></i><b class="num">${pct(v, 1)}</b></div>`).join('')}</div>`; };
  function studyGlass() {
    const s = state.study;
    if (!s || !s.curve || !s.method) return '';
    const p1 = (x) => N(pct(x, 1)), money = (a) => a.map((v) => v * 10000), n = Object.keys(s.method.years).length;
    const won = Object.keys(s.method.years).filter((y) => s.method.years[y] > s.spy.years[y]).length;
    return `<section class="glass study"><div class="gl-row"><div><h2 class="h2">השיטה מול המדד, ${N(s.first.slice(0, 4))} עד ${N(s.last.slice(0, 4))}</h2><span class="muted">מה קרה ל־${N('10,000$')}. ${N(s.stocks.toLocaleString('en-US'))} מניות, אחרי עמלות, לפני מס.</span></div></div>
      ${chartSlot('chart', { glass: true, height: 200, tip: true, series: [{ v: money(s.curve.method), color: '#46cfe8', name: 'השיטה', width: 2.4 }, { v: money(s.curve.spy), color: '#c9d9df', name: 'S&P 500', dash: true, width: 1.8 }, { v: money(s.curve.random), color: '#5f8896', name: 'אקראי', width: 1.4 }],
        fmtY: (t) => `${Math.round(t / 1000)}K`, fmtTip: dollars, fmtX: (i, full) => { const d = s.curve.dates[i] || ''; return full ? d.slice(0, 7).split('-').reverse().join('/') : d.slice(0, 4); }, label: 'צמיחה של 10,000 דולר: השיטה, המדד ומניות אקראיות' })}
      <div class="duo3"><div><i style="background:#46cfe8"></i><b class="num">${pct(s.method.cagr, 1)}</b><span>השיטה, בשנה</span></div><div><i style="background:#c9d9df"></i><b class="num">${pct(s.spy.cagr, 1)}</b><span>S&P 500</span></div><div><i style="background:#5f8896"></i><b class="num">${pct(s.random.cagr, 1)}</b><span>מניות אקראיות</span></div></div>
      <div class="gl-pad"><div class="muted" style="font-size:13px;margin-bottom:2px">ההפרש מול המדד בכל שנה, באחוזים</div>${yearBars(s.method.years, s.spy.years)}
        <p style="margin:8px 0 0;font-size:14px">השיטה ניצחה ב־${N(won)} מתוך ${N(n)} שנים. פעם אחת היא הייתה מאחורי המדד ${N(s.behind_longest_months)} חודשים ברצף. הירידה הגדולה ביותר: ${N(pct(s.method.mdd, 0))}, כמו במדד (${N(pct(s.spy.mdd, 0))}).</p></div></section>`;
  }
  function RESEARCH() {
    const s = state.study;
    if (!s || !s.curve) return '';
    const p1 = (x) => N(pct(x, 1)), p0 = (x) => N(pct(x, 0)), t = s.tested, x = s.after_tax, m = s.method, h = s.picks && s.picks['63'];
    return `${studyGlass()}
      <section class="card"><h3>למה לא להתלהב מהגרף</h3><ul class="concl" style="margin-top:4px">
        ${x ? `<li class="bad">אחרי מס של ${p0(x.rate)} היתרון נעלם: השיטה משלמת מס בכל מכירה ונשארת עם ${p1(x.method)} בשנה. מי שהחזיק קרן מדד ושילם מס רק בסוף נשאר עם ${p1(x.spy)}. זו הערכה.</li>` : ''}
        ${t ? `<li class="warn">נבדקו ${N(t.n)} שילובים של שיטה, סוג מניות ויציאה. ${N(t.beat_cagr)} הרוויחו יותר מהמדד, ואף אחד לא ניצח אותו ביחס לתנודות בדרך.</li>` : ''}
        <li class="warn">השיטה נבחרה אחרי שראינו את אותן שנים, ונבדקו רק חברות שנסחרות גם היום. חברות שנמחקו לא נמצאות בחשבון. לכן כדאי לצפות לפחות מזה.</li>
        ${h ? `<li class="warn">מתוך 100 בחירות, ${N(Math.round(h.hit * 100))} הקדימו את המדד אחרי 3 חודשים. מניה אקראית: ${N(Math.round(h.any * 100))}.</li>` : ''}</ul>
        <p class="small" style="margin:8px 0 0"><b>המסקנה:</b> קרן מדד היא הבסיס. הרדאר הוא חלק קטן, ללימוד ולרעיונות.</p></section>
      ${t ? `<section class="card stack" style="gap:14px"><h3>מה נמצא, ומה השתנה בגלל זה</h3>
        <div><b>סטופ קרוב הוא מא״ז קטן מדי</b><p class="small" style="margin:2px 0 6px">התוכנית הקודמת, עם סטופ קרוב ויעד, הייתה הגרועה ביותר בכל השיטות. עכשיו הסטופ רחוק ומחזיקים 6 חודשים.</p>${hbars([['סטופ רחוק, 6 חודשים', t.exit.months6, 1], ['סטופ רחוק, 3 חודשים', t.exit.months3], ['סטופ קרוב ויעד', t.exit.near]])}</div>
        <div><b>מניות שנסחרות הרבה עדיפות</b><p class="small" style="margin:2px 0 6px">לכן הרדאר בוחר רק מהחצי הנסחר יותר.</p>${hbars([['החצי הנסחר יותר', t.stocks.liquid, 1], ['כל המניות', t.stocks.all], ['חברות גדולות בלבד', t.stocks.big]])}</div>
        <div><b>לברוח מהשוק כשהוא יורד עלה כסף</b><p class="small" style="margin:2px 0 6px">לכן הרדאר ממשיך לבחור גם כשהמדד חלש.</p>${hbars([['תמיד בשוק', t.market.always, 1], ['רק כשהמדד מעל הממוצע', t.market.above_average]])}</div>
        <p class="muted small" style="margin:0">ממוצע שנתי של כל השיטות שנבדקו, לפני מס.</p></section>` : ''}
      <details class="fold"><summary>העסקאות של השיטה במספרים</summary><div class="fold-in"><div class="facts">
        ${[['עסקאות בשנה', N(Math.round(m.trades / (s.curve.dates.length / 12)))], ['נגמרו ברווח', p0(m.win)], ['זכייה ממוצעת', N(pct(m.avg_win, 0, true))], ['הפסד ממוצע', N(pct(m.avg_loss, 0))], ['נעצרו בסטופ', p0(m.stops)], ['החזקה ממוצעת', `${N(Math.round(m.hold / 21))} חודשים`]].map(([k, v]) => `<div class="fact"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div></div></details>`;
  }
  // ------------------------------------------------------------------ views: market
  function viewMarket() {
    const d = state.data;
    if (!d) return state.loading ? loader() : '<div class="card empty">אין עדיין נתוני שוק.</div>';
    const m = d.market || {};
    const tone = m.score > 0.25 ? 'up' : m.score < -0.25 ? 'down' : '';
    const themes = d.themes || [];
    const themeRows = themes.map((t) => {
      const w = Math.min(100, (t.ratio / 2.5) * 100);
      const col = t.ratio >= 1.25 ? 'var(--warn)' : t.ratio <= 0.8 ? 'var(--accent)' : 'var(--muted)';
      const word = t.ratio >= 1.25 ? 'עלייה' : t.ratio <= 0.8 ? 'רגיעה' : 'יציב';
      const eff = (t.sectors || []).map((s) => ({ g: s.group, e: t.escalation * s.tilt })).filter((x) => Math.abs(x.e) >= 0.1)
        .sort((a, b) => Math.abs(b.e) - Math.abs(a.e)).slice(0, 4);
      return `<div style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
        <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(t.he)}</b><span class="small" style="color:${col};font-weight:700">${word}, פי ${t.ratio.toFixed(1)}</span></div>
        <div class="track" style="position:relative" role="img" aria-label="פי ${t.ratio.toFixed(1)} מהרגיל"><i style="width:${w}%;background:${col}"></i>
          <span style="position:absolute;top:-3px;bottom:-3px;inset-inline-start:40%;width:2px;background:var(--ink-2)"></span></div>
        ${eff.length ? `<div class="chips">${eff.map((x) => `<span class="chip ${x.e > 0 ? 'good' : 'bad'}">${GROUP_HE[x.g] || x.g} ${x.e > 0 ? '↑' : '↓'}</span>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    return `<div class="stack">
      <div class="card"><div class="eyebrow">מצב השוק</div><h2 class="${tone}" style="font-size:24px;margin:4px 0 6px">${esc(m.label || '–')}</h2>
        <ul class="list">${(m.notes || []).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
        ${m.risk_off ? '<p class="small" style="color:var(--bad);margin:8px 0 0">במצב בריחה מסיכון המערכת בוחרת פחות מניות ומחמירה בסף.</p>' : ''}</div>
      <div class="card"><h3>מלחמות ומתיחות</h3>
        <p class="muted small" style="margin:2px 0 4px">היקף הסיקור העולמי בשבוע האחרון לעומת החודשיים שלפניו. הקו האנכי = רמה רגילה. החיצים מראים לאילו ענפים זה בדרך כלל טוב (↑) או רע (↓).</p>
        ${themeRows || '<div class="empty">אין נתונים כרגע</div>'}</div>
      ${(d.countries || []).length ? `<div class="card"><h3>מדינות</h3><p class="muted small" style="margin:2px 0 6px">לחברות זרות שנסחרות בארה"ב ונבדקו היום</p>
        <ul class="list">${d.countries.map((c) => `<li>${esc(c.text[0])}${c.text[1] ? `<br><span style="color:var(--warn)">${esc(c.text[1])}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
      <p class="muted small">מקורות: FRED למאקרו, GDELT למלחמות ומתיחות, IMF והבנק העולמי למדינות.</p>
    </div>`;
  }
  // ------------------------------------------------------------------ views: performance
  // the simple rules checked on 5 years of history (8.15): each one's 10 top stocks of every week, against all stocks
  function rulesCard(d) {
    const mt = d && d.method;
    if (!mt || !mt.tried || !mt.tried.length) return '';
    const all = isNum(mt.all_ret) ? mt.all_ret : null;
    const rows = mt.tried.map((x) => {
      const on = mt.passed && !mt.pinned && x.key === mt.key;
      const tone = isNum(x.edge_sel) && isNum(x.edge_fin) && x.edge_sel > 0 && x.edge_fin > 0 ? 'good' : 'bad';
      return `<li class="${on ? 'on' : ''}"><b>${esc(x.he)}</b>${on ? ' <span class="chip good">בוחר עכשיו</span>' : ''}<br>
        <span class="small">תקופה ראשונה ${N(pct(x.sel_ret, 1, true))}, תקופה שנייה <span class="${tone === 'good' ? 'up' : 'down'}">${N(pct(x.fin_ret, 1, true))}</span> לעסקה</span></li>`;
    }).join('');
    return `<section class="card"><h3>5 כללים פשוטים, נבדקו על 5 שנים</h3>
      <p class="muted small" style="margin:2px 0 8px">כל שבוע נקנו 10 המובילות של כל כלל, באותה תוכנית יציאה. כלל נבחר רק אם ניצח את המניה הממוצעת בשתי התקופות${all !== null ? ` (בתקופה השנייה מניה ממוצעת: ${N(pct(all, 1, true))} לעסקה)` : ''}.</p>
      <ul class="list rules-list">${rows}</ul>
      ${mt.pinned ? '' : `<p class="small" style="margin:8px 0 0">${mt.passed ? `נבחר: "${esc(mt.label)}".` : 'אף כלל לא עבר את שתי התקופות, ולכן אף אחד לא בוחר מניות.'}</p>`}</section>`;
  }
  // the model tournament: each candidate on period A (used to choose) and period B (the final, untouched check)
  function tournament(md) {
    const v = md.validation || {};
    const cands = v.candidates || [];
    if (!cands.length) return '';
    const all = (v.money && v.money.all) || {}, allA = (v.money_sel && v.money_sel.all) || {};
    const best = Math.max(0.005, ...cands.flatMap((c) => [Math.abs(c.sel.ret || 0), Math.abs(c.fin.ret || 0)]), Math.abs(all.ret || 0), Math.abs(allA.ret || 0));
    const row = (label, a, b, chosen) => `<div class="tour-row${chosen ? ' chosen' : ''}"><div class="tour-name">${esc(label)}${chosen ? ' <span class="chip good">נבחר</span>' : ''}</div>
      <div class="tour-vals"><span>תקופה א׳ <b class="${a > 0 ? 'up' : 'down'}">${pct(a, 1, true)}</b></span><span>בדיקה סופית <b class="${b > 0 ? 'up' : 'down'}">${pct(b, 1, true)}</b></span></div>
      <div class="tour-bar"><i style="width:${Math.min(100, Math.abs(b || 0) / best * 100).toFixed(0)}%;background:${(b || 0) >= (all.ret || 0) ? 'var(--good)' : 'var(--bad)'}"></i></div></div>`;
    return `<div class="tour"><div class="eyebrow" style="margin:0 0 6px">התחרות בין המודלים – עסקה ממוצעת של ${v.top_n || 10} המובילות</div>
      ${cands.map((c) => row(c.label, c.sel.ret, c.fin.ret, c.kind === v.kind)).join('')}
      ${row('כל המניות (לשם השוואה)', allA.ret, all.ret, false)}
      <p class="muted small" style="margin:6px 0 0">תקופה א׳ (${dmy(v.sel_start)}–${dmy(v.sel_end)}) שימשה רק לבחירת המודל. הבדיקה הסופית (${dmy(v.test_start)}–${dmy(v.test_end)}) לא שימשה לשום החלטה – לכן היא המדד האמיתי. עובר רק מודל שמנצח את כל המניות בשתיהן.</p></div>`;
  }

  // exit plans: the model's same top picks under each plan (period A chooses, the final check confirms)
  function exitPlans(md) {
    const v = md.validation || {};
    const ps = v.exit_plans || [];
    if (!ps.length) return '';
    const best = Math.max(0.002, ...ps.flatMap((x) => [Math.abs(x.sel_month || 0), Math.abs(x.fin_month || 0)]));
    const row = (x) => `<div class="tour-row${x.chosen ? ' chosen' : ''}"><div class="tour-name">${esc(x.he)}${x.chosen ? ' <span class="chip good">בשימוש</span>' : ''}</div>
      <div class="tour-vals"><span>תקופה א׳ <b class="${(x.sel_month || 0) > 0 ? 'up' : 'down'}">${pct(x.sel_month, 1, true)}</b></span><span>בדיקה סופית <b class="${(x.fin_month || 0) > 0 ? 'up' : 'down'}">${pct(x.fin_month, 1, true)}</b></span></div>
      <div class="tour-bar"><i style="width:${Math.min(100, Math.abs(x.fin_month || 0) / best * 100).toFixed(0)}%;background:${(x.fin_month || 0) > 0 ? 'var(--good)' : 'var(--bad)'}"></i></div>
      ${x.fin ? `<div class="muted small">בבדיקה הסופית: עסקה ממוצעת ${pct(x.fin.ret, 1, true)}, ברווח ${pct(x.fin.win)}, החזקה ${Math.round(x.fin.days || 0)} ימי מסחר</div>` : ''}</div>`;
    return `<div class="tour"><div class="eyebrow" style="margin:0 0 6px">תוכניות יציאה – רווח לחודש של כסף מושקע, על אותן מניות שהמודל בחר</div>
      ${ps.map(row).join('')}
      <p class="muted small" style="margin:6px 0 0">הבחירה נעשית בתקופה א׳ בלבד. תוכנית חדשה מחליפה את הקודמת רק אם ניצחה אותה גם בבדיקה הסופית, ב־0.2% לחודש לפחות. רווח לחודש = העסקה הממוצעת חלקי ימי ההחזקה, כי כסף שמשתחרר מוקדם עובד שוב.</p></div>`;
  }
  function viewModel() {
    if (state.model === undefined) { loadModel(); return `<div class="card"><h3>מודל הסיכוי</h3><p class="muted">טוען…</p></div>`; }
    const run = cloudReady() ? '<button class="btn small ghost" data-run="train">אמן מחדש</button>' : '';
    const md = state.model;
    if (!md) {
      return `<div class="card"><h3>מודל הסיכוי</h3><p class="muted">המודל לומד מ־5 שנות היסטוריה אמיתית אילו מניות הגיעו ליעד לפני הסטופ, ונבדק על שנים שלא ראה – גם בכסף. האימון מתחיל לבד אחרי עדכון האפליקציה ולוקח 15 עד 40 דקות. אחריו יופיע כאן איך הוא הצליח בבדיקה.</p>${run}</div>`;
    }
    const v = md.validation || {};
    const money = v.money || {};
    const mm = money.model || {}, ma = money.all || {}, mt = money.tech || {};
    const cov = md.coverage || {};
    const isR = md.target_mode ? md.target_mode !== 'pct' : false;
    const passed = typeof v.passed === 'boolean' ? v.passed : (isNum(v.auc) && v.auc > 0.52 && (v.top_lift || 0) >= 1.1);
    const outdated = state.data && state.data.model == null && !state.demo;
    const question = isR
      ? `השאלה: קונים במחיר הפתיחה של היום שאחרי. הסטופ במרחק ${md.stop_atr || 2.5} תנודות יומיות ממוצעות, והיעד פי ${md.target_r || 3} מהמרחק הזה (למשל סטופ 8% מתחת ויעד 24% מעל). האם המניה תגיע ליעד לפני הסטופ, תוך 3 חודשים? ככה מניה סוערת לא מקבלת יתרון רק בגלל שהיא זזה הרבה.`
      : `השאלה: מניה נקנית במחיר הפתיחה של היום שאחרי, עם סטופ לפי התנודה שלה. האם היא תעלה ${pct(md.target || 0.3)} תוך 3 חודשים, לפני שתרד לסטופ?`;
    // average trade result: model picks vs the old screen vs all stocks vs the S&P 500 over the same days
    const rows = [['10 המובילות של המודל בכל שבוע', mm.ret], ['הסינון הטכני הישן', mt.ret], ['כל המניות', ma.ret], ['S&P 500 באותם ימים', isNum(ma.spy) ? ma.spy : mm.spy]]
      .filter(([, x]) => isNum(x));
    const maxAbs = Math.max(0.01, ...rows.map(([, x]) => Math.abs(x)));
    const moneyRows = rows.map(([l, x]) => divRow(l, x / maxAbs, pct(x, 1, true))).join('');
    const byRank = (v.rank_deciles || []).length === 10;
    const dec = byRank ? v.rank_deciles : (v.deciles || []);
    const rets = dec.map((d) => (isNum(d.ret) ? d.ret : 0));
    const maxPos = Math.max(0, ...rets), maxNeg = Math.max(0, ...rets.map((x) => -x));
    const posShare = maxPos + maxNeg > 0 ? (100 * maxPos) / (maxPos + maxNeg) : 100;
    const lbl = (x) => LRM + (x > 0 ? '+' : '') + (x * 100).toFixed(1);
    const decBars = dec.map((d, i) => {
      const x = rets[i];
      const up = x > 0 && maxPos ? Math.max(2, (x / maxPos) * 82) : 0, dn = x < 0 && maxNeg ? Math.max(2, (-x / maxNeg) * 82) : 0;
      return `<div class="dec2-col" title="קבוצה ${i + 1}: עסקה ממוצעת ${pct(x, 1, true)}, הגיעו ליעד ${pct(d.rate)}">
        <div class="dec2-up" style="height:${posShare.toFixed(1)}%">${x > 0 ? `<span class="dec-v">${lbl(x)}</span><i style="height:${up.toFixed(0)}%"></i>` : ''}</div>
        <div class="dec2-dn" style="height:${(100 - posShare).toFixed(1)}%">${x < 0 ? `<i style="height:${dn.toFixed(0)}%"></i><span class="dec-v">${lbl(x)}</span>` : ''}</div></div>`;
    }).join('');
    const ww = md.what_worked || [];
    const good = ww.filter((x) => x.lift >= 1.1).slice(0, 6);
    const bad = ww.filter((x) => x.lift <= 0.9).slice(-4).reverse();
    const wwRow = (x) => divRow(x.text, Math.max(-1, Math.min(1, (x.lift - 1) / 0.75)), pct(x.rate, 1),
      `פי ${x.lift.toFixed(1)} מהממוצע${isNum(x.ret) ? `, עסקה ממוצעת ${pct(x.ret, 1, true)}` : ''}`);
    const years = (v.by_year || []).filter((y) => isNum(y.top));
    const yearChip = (y) => isNum(y.top_ret)
      ? `<span class="chip ${y.top_ret > y.base_ret ? 'good' : 'bad'}">${y.year}: <b>${pct(y.top_ret, 1, true)}</b> מול ${pct(y.base_ret, 1, true)}</span>`
      : `<span class="chip ${y.top > y.base ? 'good' : 'bad'}">${y.year}: <b>${pct(y.top)}</b> מול ${pct(y.base)}</span>`;
    return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3>מודל הסיכוי</h3>${run}</div>
      <p class="muted small" style="margin:2px 0 10px">אומן ב־${dmy(md.trained)}${md.demo ? ', דמו' : ''}: ${md.n_tickers} מניות, ${md.years} שנים, ${Number(md.n_rows || 0).toLocaleString('en-US')} תצפיות</p>
      ${outdated ? banner('info', 'מודל חדש בדרך', 'המודל השמור עונה על השאלה הקודמת, ולכן הוא לא בשימוש עד שהאימון החדש יסתיים.') : ''}
      ${passed ? '' : banner('warn', 'המודל לא עבר את הבדיקה', v.candidates ? 'כדי לעבור, המניות שהמודל בוחר צריכות להרוויח יותר מכל המניות גם בתקופת הבחירה וגם בבדיקה הסופית. זה לא קרה, ולכן הוא לא משפיע כרגע על הציונים. הוא יאומן מחדש לבד בעוד חודש.' : 'בשנים שהוא לא ראה, העסקאות שהוא בחר לא היו טובות מהממוצע (בכסף או באחוז ההצלחה), ולכן הוא לא משפיע כרגע על הציונים. הוא יאומן מחדש לבד בעוד חודש.')}
      ${tournament(md)}
      ${exitPlans(md)}
      <p class="small" style="margin:0 0 8px">${question}</p>
      <p class="small" style="margin:0 0 10px">${v.candidates ? `הבדיקה הסופית: ${dmy(v.test_start)} עד ${dmy(v.test_end)} – תקופה שהמודל לא ראה ושלא שימשה גם לבחירה בין המודלים.` : `הבדיקה ההוגנת: המודל למד רק משנים מוקדמות, ונבדק על ${dmy(v.test_start)} עד ${dmy(v.test_end)} – תקופה שלא ראה.`} כל עסקה מדומה כמו שהיא הייתה קורה באמת: יעד, סטופ או יציאה אחרי 3 חודשים, כולל קפיצות במחיר, עמלות ומרווח קנייה־מכירה שגדל ככל שהמניה פחות נזילה.</p>
      ${rows.length ? `<div class="eyebrow" style="margin:4px 0 4px">עסקה ממוצעת לפי התוכנית${v.candidates ? ' – בדיקה סופית' : ''}</div>${divHead('הפסד', 'רווח')}${moneyRows}` : ''}
      <div class="chips" style="margin:10px 0">
        ${isNum(v.top_rate) ? `<span class="chip ${passed ? 'good' : ''}">הגיעו ליעד <b>${pct(v.top_rate)}</b> מול ${pct(v.base)} בממוצע</span>` : ''}
        ${isNum(mm.win) ? `<span class="chip">עסקאות ברווח <b>${pct(mm.win)}</b></span>` : ''}
        ${isNum(mm.stop) ? `<span class="chip">נעצרו בסטופ <b>${pct(mm.stop)}</b></span>` : ''}
        ${isNum(mm.days) ? `<span class="chip">החזקה ממוצעת <b>${Math.round(mm.days)}</b> ימי מסחר</span>` : ''}
        ${isNum(mm.ret_2x_cost) ? `<span class="chip ${mm.ret_2x_cost > 0 ? '' : 'bad'}">גם עם עלויות כפולות: <b>${pct(mm.ret_2x_cost, 1, true)}</b></span>` : ''}
        ${isNum(v.auc) ? `<span class="chip">AUC <b class="num">${v.auc.toFixed(2)}</b></span>` : ''}</div>
      ${years.length ? `<div class="eyebrow" style="margin:4px 0 4px">שנה אחרי שנה: ${isNum(years[0].top_ret) ? 'עסקה ממוצעת של המובילות מול כל המניות' : 'המובילות מול הממוצע'}</div><div class="chips">${years.map(yearChip).join('')}</div>` : ''}
      ${dec.length && dec.some((d) => isNum(d.ret)) ? `<div class="eyebrow" style="margin:14px 0 4px">10 קבוצות לפי ${byRank ? 'המקום בדירוג היומי של המודל' : 'הדירוג של המודל'} – עסקה ממוצעת בכל קבוצה (%)</div>
        <div class="dec2">${decBars}</div><div class="dec-axis"><span>דירוג נמוך</span><span>דירוג גבוה</span></div>
        <p class="muted small" style="margin:4px 0 0">אם המודל טוב, העמודות עולות מקבוצה לקבוצה. מניה שנופלת בקבוצה שהפסידה בממוצע לא נבחרת.</p>` : ''}
      ${good.length || bad.length ? `<div class="eyebrow" style="margin:14px 0 4px">מה עבד ב־5 השנים האחרונות (כל אחד לבד)</div>
        ${divHead('פחות מהממוצע', 'יותר מהממוצע')}${good.map(wwRow).join('')}${bad.map(wwRow).join('')}
        <p class="muted small" style="margin:6px 0 0">המספר = כמה מהמניות במצב הזה הגיעו ליעד לפני הסטופ.</p>` : ''}
      <p class="muted small" style="margin:10px 0 0">AUC מודד כמה טוב המודל מדרג: 0.5 = ניחוש, 0.6 ומעלה = כוח ניבוי שימושי בשוק ההון. הבדיקה כוללת רק מניות שנסחרות היום (מניות שנמחקו חסרות), ולכן קצת אופטימית.${cov.insider === false ? ' באימון הזה נתוני המנהלים ההיסטוריים לא היו זמינים.' : ''} עסקאות של שבועות סמוכים חופפות בזמן, ולכן זה ממוצע לעסקה ולא תשואה של תיק. המודל מתאמן מחדש לבד כל חודש.</p></div>`;
  }
  async function loadModel() {
    const md = await getJSON(state.demo ? 'demo/model.json' : 'model.json');
    state.model = md || null;
    refreshPage('tests');
  }
  function viewBacktest() {
    if (state.backtest === undefined) { loadBacktest(); return `<div class="card"><h3>בדיקה לאחור</h3><p class="muted">טוען…</p></div>`; }
    const run = cloudReady() ? '<button class="btn small ghost" data-run="backtest">הרץ בדיקה לאחור</button>' : '';
    const bt = state.backtest;
    if (!bt) return `<div class="card"><h3>בדיקה לאחור</h3><p class="muted">עדיין לא הורצה בדיקה לאחור. היא בודקת איך אותות המחיר היו מצליחים ב־5 השנים האחרונות.</p>${run}</div>`;
    const m = bt.metrics || {};
    const eq = (m.eq || []).map((x) => x - 1), sp = (m.spy_eq || []).map((x) => x - 1);
    const good = m.ic_mean > 0.02 && (m.ic_t || 0) > 2;
    return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3>בדיקה לאחור</h3>${run}</div>
      <p class="muted small" style="margin:2px 0 10px">${dmy(bt.date)}${bt.demo ? ', דמו' : ''}: ${bt.n_tickers} מניות, ${(m.years || 0).toFixed(1)} שנים, ${m.trades} עסקאות</p>
      <div class="duo"><div><div class="eyebrow">תשואה שנתית</div><span class="big sm ${m.cagr >= m.spy_cagr ? 'up' : 'down'}">${pct(m.cagr, 1, true)}</span></div>
      <div><div class="eyebrow">S&P 500</div><span class="big sm" style="color:var(--ink-2)">${pct(m.spy_cagr, 1, true)}</span></div></div>
      <div class="legend" style="margin:10px 0 4px"><span><i></i>האסטרטגיה</span><span><i class="dash"></i>S&P 500</span></div>
      ${chartSlot('chart', { series: [{ v: eq, color: 'var(--accent)', name: 'אסטרטגיה' }, { v: sp, color: 'var(--muted)', name: 'S&P', dash: true, width: 1.6 }], height: 190, tip: true,
        fmtY: (t) => pct(t, 0, true), fmtTip: (v) => pct(v, 1, true), fmtX: (i) => (m.dates || [])[i] || '', label: 'עקומת הון של האסטרטגיה מול S&P 500' })}
      <div class="chips" style="margin-top:10px"><span class="chip">ירידה מקסימלית <b>${pct(m.max_dd)}</b></span><span class="chip">עלו 30%+ <b>${pct(m.explosive)}</b> לעומת ${pct(m.base_explosive)}</span><span class="chip">עסקאות ברווח <b>${pct(m.win_rate)}</b></span></div>
      <p class="small" style="margin:10px 0 0">${good ? 'לציון המחיר היה כוח ניבוי מובהק סטטיסטית בתקופה שנבדקה.' : 'כוח הניבוי של ציון המחיר לבדו היה חלש או לא מובהק – לכן המערכת משלבת אותו עם שאר האותות.'}</p>
      <p class="muted small" style="margin:6px 0 0">הבדיקה כוללת רק מניות שנסחרות היום ובודקת רק אותות מחיר, ולכן אופטימית מהמציאות.</p></div>`;
  }
  async function loadBacktest() {
    const bt = state.demo ? await getJSON('demo/backtest.json') : (await getJSON('backtest.json'));
    state.backtest = bt || null;
    refreshPage('tests');
  }
  // ------------------------------------------------------------------ views: self-review (what it learned)
  const WHY_NOT = {
    upside: 'ציון הפוטנציאל נמוך מהסף', risk: 'ציון הסיכון גבוה מהסף', edge: 'ברמת הסיכוי שלה עסקאות הפסידו בבדיקה',
    deal: 'בתהליך רכישה או פשיטת רגל', rank: 'לא נכנסה לרשימת המובילות',
    band: 'לא בין המובילות בדירוג של היום', sector: 'כבר נבחרו 3 מניות מאותו ענף',
    filters: 'לא עוברת את מסנני הנזילות והמחיר (נבדקת כי שמרת אותה)', fund: 'קרן או תעודת סל, לא חברה',
  };
  const LESSON_ST = {
    adopted: ['good', 'אומץ'], adopted_live: ['good', 'אומץ לפי התוצאות בפועל'], pending: ['warn', 'ממתין לבדיקה בהיסטוריה'],
    rejected: ['', 'נדחה: לא החזיק בהיסטוריה'], watch: ['', 'תצפית'], revoked: ['', 'בוטל'], strength: ['good', 'כאן צדקתי'],
  };
  const VERDICT = { right: ['good', 'צדקתי'], partial: ['warn', 'חצי הצלחה'], wrong: ['bad', 'טעיתי'] };
  const CAUSE = {
    market: 'ירידה של השוק כולו', earnings: 'דוח רבעוני באמצע העסקה', reversal: 'היו ברווח והתהפכו',
    fast: 'נעצרו בסטופ תוך שבוע', entry: 'נקודת כניסה בעייתית', stock: 'המניה עצמה חלשה',
  };
  async function loadReview() {
    const rv = await getJSON(state.demo ? 'demo/review.json' : 'review.json');
    state.review = rv || null;
    if (state.tab === 'results' || state.tab === 'radar') { if (!state.sheet) render(); else state.stale = true; }
    if (state.sheet && (state.sheet.kind === 'detail' || (state.sheet.kind === 'page' && state.sheet.page === 'learn'))) renderSheet(true);
  }
  function reviewHow() {
    return `<div class="card"><h3>איך המערכת בודקת את עצמה</h3><ul class="list">
      <li>כל מניה שנבדקה לעומק נשמרת עם מה שחזיתי עליה: סטופ, יעד, הסיכוי שהראיתי, הסיבות, ולמה נבחרה או לא.</li>
      <li>אחרי 21 ימי מסחר (כחודש) כל המלצה נבדקת מול מה שקרה באמת, בהשוואה למניות שבדקתי ולא בחרתי באותו יום. כך ירידה של השוק כולו לא נחשבת טעות בבחירה.</li>
      <li>כל עסקה שנסגרת (יעד, סטופ או 3 חודשים) מקבלת ניתוח: מה אמרתי, מה קרה ולמה.</li>
      <li>אות שעוזר לבחור מקבל משקל גבוה יותר בציון, ואות שמטעה מקבל משקל נמוך יותר.</li>
      <li>דפוס הפסד שחוזר הופך ללקח רק אם גם 5 שנות היסטוריה מאשרות אותו. כך המערכת לא "לומדת" ממזל רע. לקח שמתברר כשגוי מבוטל לבד.</li>
      <li>הסיכוי שמוצג מתוקן לפי מה שקרה בפועל להמלצות ברמת סיכוי דומה.</li>
      <li>אם המודל מצליח בפועל פחות מבבדיקה, המשקל שלו יורד והוא מאומן מחדש מוקדם.</li></ul></div>`;
  }
  function pmItem(p) {
    const [tone, lbl] = VERDICT[p.verdict] || ['', ''];
    const list = (title, xs) => (xs || []).length ? `<span class="eyebrow">${title}</span><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    return `<div class="pm"><div class="pm-top"><span class="tk">${esc(p.ticker)}</span><span class="chip ${tone}">${lbl}</span><b class="${p.ret >= 0 ? 'up' : 'down'}">${pct(p.ret, 1, true)}</b></div>
      <div class="pm-head">${esc(p.head)}</div>
      <div class="muted small">${dm(p.entry_date)} עד ${dm(p.exit_date)}${isNum(p.spy) ? `, S&P 500 באותם ימים ${pct(p.spy, 1, true)}` : ''}${isNum(p.prob) ? `, הסיכוי שהראיתי ${pct(p.prob)}` : ''}</div>
      ${list('מה אמרתי', p.said)}${list(p.verdict === 'wrong' ? 'למה טעיתי' : 'הערה', p.causes)}</div>`;
  }
  function lessonItem(x) {
    const [tone, lbl] = LESSON_ST[x.status] || ['', x.status];
    const t = x.test || {};
    const hist = t.sel && t.fin && isNum(t.sel.delta) && isNum(t.fin.delta)
      ? `<p class="muted small" style="margin:4px 0 0">ב־5 שנות היסטוריה: דילוג עליהן היה משנה את העסקה הממוצעת של המובילות ב־${N(pct(t.sel.delta, 2, true))} בתקופה א׳ וב־${N(pct(t.fin.delta, 2, true))} בבדיקה הסופית.</p>` : '';
    return `<div class="lesson"><div class="lesson-top"><b>${esc(x.text)}</b><span class="chip ${tone}">${esc(lbl)}</span></div>
      <p class="small" style="margin:4px 0 0">אצלי בפועל, חודש אחרי: ${N(pct(x.with, 1, true))} לעומת ${N(pct(x.rest, 1, true))} בשאר המניות (${N(x.n)} מניות).</p>${hist}</div>`;
  }
  function viewLearn() {
    const d = state.data;
    if (!d) return state.loading ? loader() : '<div class="card empty">אין עדיין נתונים.</div>';
    if (state.review === undefined) { loadReview(); return `<div class="card"><h3>מה למדתי</h3><p class="muted">טוען…</p></div>`; }
    const rv = state.review;
    const demo = state.demo ? banner('info', 'נתוני דמו', 'הביקורת במסך הזה מחושבת על שוק מדומה ואינה אומרת דבר על השוק האמיתי.') : '';
    if (!rv) {
      return `<div class="stack">${banner('info', 'הביקורת העצמית מתחילה מהסריקה הבאה', 'מהסריקה הראשונה אחרי העדכון כל המלצה נשמרת עם מה שחזיתי עליה, ונבדקת אחרי כחודש מול מה שקרה באמת.')}${reviewHow()}</div>`;
    }
    const c = rv.counts || {}, s = rv.score || {}, fin = rv.final || {}, cal = rv.calibration || {};
    const head = `<div class="card"><h3>מה למדתי</h3><p class="muted small" style="margin:2px 0 10px">נכון ל־${dmy(rv.date)}: ${N(c.ideas || 0)} מניות נשמרו מאז ${N(dm(c.first || rv.date))}, ${N(c.graded || 0)} מהן כבר נבדקו מול התוצאה</p>
      <ul class="concl">${(rv.conclusions || []).map((x) => `<li class="${esc(x.tone)}">${esc(x.text)}</li>`).join('')}</ul></div>`;
    let score = '';
    if (s.n) {
      const rows = [['המניות שבחרתי', s.pick_ret], ['מניות שבדקתי ולא בחרתי', s.other_ret], ['S&P 500 באותם ימים', s.pick_spy]].filter(([, x]) => isNum(x));
      const mx = Math.max(0.01, ...rows.map(([, x]) => Math.abs(x)));
      const vtxt = { good: ['good', 'הבחירה מוסיפה ערך'], bad: ['bad', 'הבחירה גרועה מהמניות שדחיתי'], unclear: ['', 'עוד לא ברור'], none: ['', 'עוד מעט מדי נתונים'] }[s.verdict] || ['', ''];
      score = `<div class="card"><h3>חודש אחרי ההמלצה</h3><p class="muted small" style="margin:2px 0 10px">כל מניה פעם אחת לכל רעיון (גם אם הומלצה כמה ימים ברצף), לפי תוכנית המסחר: סטופ, יעד, עמלות.</p>
        ${divHead('הפסד', 'רווח')}${rows.map(([l, x]) => divRow(l, x / mx, pct(x, 1, true))).join('')}
        <div class="chips" style="margin-top:10px"><span class="chip ${vtxt[0]}">${vtxt[1]}</span>
          ${isNum(s.edge) ? `<span class="chip">יתרון על המניות שלא בחרתי <b>${pct(s.edge, 1, true)}</b></span>` : ''}
          ${isNum(s.pick_win) ? `<span class="chip">בחירות ברווח <b>${pct(s.pick_win)}</b></span>` : ''}
          <span class="chip">בחירות שנבדקו <b>${s.n}</b></span></div>
        ${fin.n ? `<div class="eyebrow" style="margin:14px 0 6px">עסקאות שנסגרו לפי התוכנית</div><div class="chips">
          <span class="chip good">ביעד <b>${fin.target}</b></span><span class="chip bad">בסטופ <b>${fin.stop}</b></span><span class="chip">בסוף 3 חודשים <b>${fin.time}</b></span>
          ${isNum(fin.ret) ? `<span class="chip ${fin.ret > 0 ? 'good' : 'bad'}">עסקה ממוצעת <b>${pct(fin.ret, 1, true)}</b></span>` : ''}
          ${fin.open ? `<span class="chip">עוד פתוחות <b>${fin.open}</b></span>` : ''}</div>` : ''}</div>`;
    }
    let calib = '';
    if ((cal.groups || []).length) {
      const mx = Math.max(0.05, ...cal.groups.flatMap((g) => [g.prob, g.actual]));
      calib = `<div class="card"><h3>הסיכוי שהראיתי מול מה שקרה</h3><p class="muted small" style="margin:2px 0 8px">מניות שעברו כבר 3 חודשים, בשלוש קבוצות לפי הסיכוי שהראיתי.</p>
        ${cal.groups.map((g) => `<div class="cal-row"><div class="cal-lbl"><span>אמרתי ${N(pct(g.prob))}</span><span>בפועל ${N(pct(g.actual))} <span class="muted">(${N(g.n)})</span></span></div>
          <div class="cal-bars"><i class="said" style="width:${(g.prob / mx * 100).toFixed(0)}%"></i><i class="real" style="width:${(g.actual / mx * 100).toFixed(0)}%"></i></div></div>`).join('')}
        <div class="legend" style="margin-top:6px"><span><i style="border-top-color:var(--ink-2);opacity:.5"></i>מה שהראיתי</span><span><i></i>מה שקרה</span></div></div>`;
    }
    const pms = rv.post_mortems || [];
    const lc = rv.loss_causes || {};
    const causeRows = lc.n ? Object.entries(lc.by || {}).map(([k, v]) => divRow(CAUSE[k] || k, -v / lc.n, `${v}`)).join('') : '';
    const shown = pms.filter((p) => state.pmShow === 'all' || (state.pmShow === 'wrong' ? p.verdict === 'wrong' : p.verdict !== 'wrong'));
    const seg = [['all', 'הכול'], ['wrong', 'טעיתי'], ['right', 'צדקתי']].map(([k, l]) => `<button data-act="pm-show" data-k="${k}" aria-pressed="${state.pmShow === k}">${l}</button>`).join('');
    const pmCard = pms.length ? `<div class="card"><h3>ניתוח כל עסקה שנסגרה</h3>
      ${causeRows ? `<div class="eyebrow" style="margin:4px 0 4px">הסיבה העיקרית ב־${lc.n} העסקאות שהפסידו</div>${causeRows}` : ''}
      <div class="seg" role="group" aria-label="אילו עסקאות להציג" style="margin-top:12px">${seg}</div>
      <div class="pms">${shown.slice(0, state.pmAll ? 30 : 6).map(pmItem).join('') || '<p class="muted small">אין עסקאות כאלה ברשימה.</p>'}</div>
      ${shown.length > 6 && !state.pmAll ? `<button class="btn small ghost" data-act="pm-all">הצג עוד ${shown.length - 6}</button>` : ''}</div>` : '';
    const sigs = rv.signals || [];
    const fac = rv.factors || {};
    const sigCard = sigs.length ? `<div class="card"><h3>אילו אותות עזרו ואילו הטעו</h3><p class="muted small" style="margin:2px 0 8px">מתאם בין ציון האות לתוצאה אחרי חודש, בין המניות שבדקתי באותו יום. 0 = לא עוזר.</p>
      ${divHead('הטעה', 'עזר')}${sigs.map((x) => divRow(x.label, Math.max(-1, Math.min(1, x.ic / 0.2)), (x.ic >= 0 ? '+' : '') + x.ic.toFixed(2),
        `${x.n} מניות${isNum(fac[x.key]) ? `, משקל ×${fac[x.key].toFixed(2)}` : ''}${x.verdict === 'helped' ? ', עוזר' : x.verdict === 'misled' ? ', מטעה' : ''}`)).join('')}</div>` : '';
    const les = rv.lessons || [];
    const conds = (rv.conditions || []).filter((x) => isNum(x.diff) && x.n >= 10);
    const condCard = les.length || conds.length ? `<div class="card"><h3>לקחים</h3>
      ${les.length ? les.map(lessonItem).join('') : '<p class="muted small">עוד לא נמצא דפוס הפסד חזק מספיק כדי לשנות משהו.</p>'}
      ${conds.length ? `<div class="eyebrow" style="margin:14px 0 4px">כל המצבים שנבדקו: המניות במצב הזה מול שאר המניות, חודש אחרי</div>${divHead('גרוע יותר', 'טוב יותר')}
        ${conds.map((x) => divRow(x.text, Math.max(-1, Math.min(1, x.diff / 0.05)), pct(x.diff, 1, true), `${x.n} מניות`)).join('')}` : ''}</div>` : '';
    const filt = rv.filters || [];
    const filtCard = filt.length ? `<div class="card"><h3>האם המסננים צדקו</h3><p class="muted small" style="margin:2px 0 8px">מניות שלא בחרתי, לפי הסיבה, מול המניות שבחרתי – חודש אחרי.</p>
      ${divHead('צדק', 'החמיץ')}${filt.map((x) => divRow(x.text, Math.max(-1, Math.min(1, (x.diff || 0) / 0.05)), pct(x.diff, 1, true), `${x.n} מניות`)).join('')}</div>` : '';
    const log = rv.log || [];
    const logCard = log.length ? `<div class="card"><h3>מה שיניתי ומתי</h3><ul class="log">${log.slice(0, 20).map((x) => `<li><span class="when">${dm(x.date)}</span><span>${esc(x.text)}</span></li>`).join('')}</ul></div>` : '';
    return `<div class="stack">${demo}${head}${score}${calib}${pmCard}${sigCard}${condCard}${filtCard}${logCard}${reviewHow()}</div>`;
  }
  // the check of every signal 30 days after
  function learningCard(d) {
    const lr = d.learning || {};
    if (!lr.n) {
      return '<div class="card"><h3>מה עובד?</h3><p class="muted">אחרי 30 יום המערכת בודקת כל המלצה מול מה שקרה בפועל, ומכיילת לבד את המשקל של כל אות. התוצאות יופיעו כאן.</p></div>';
    } else {
      const pk = lr.picks || {}, al = lr.all || {};
      return `<div class="card"><h3>מה עובד?</h3><p class="muted small" style="margin:2px 0 10px">${lr.n} המלצות נבדקו מול התוצאה ${lr.horizon || 30} יום אחרי. ביצועים עודפים = מעבר ל־S&P 500.</p>
        <div class="duo"><div><div class="eyebrow">המניות שנבחרו</div><span class="big sm ${pk.avg_excess >= 0 ? 'up' : 'down'}">${pct(pk.avg_excess, 1, true)}</span><span class="muted small">ניצחו את המדד ב־${pct(pk.hit_rate)} מהמקרים</span></div>
        <div><div class="eyebrow">כל המניות שנבדקו</div><span class="big sm" style="color:var(--ink-2)">${pct(al.avg_excess, 1, true)}</span><span class="muted small">לשם השוואה</span></div></div>
        <div class="chips" style="margin:10px 0"><span class="chip">עלו 30%+ בשלב כלשהו: <b>${pct(pk.explosive_rate)}</b> מהבחירות</span><span class="chip">לעומת <b>${pct(al.explosive_rate)}</b> מכל המניות</span></div>
        <div class="eyebrow" style="margin:6px 0 4px">כמה כל אות הקדים את התוצאה (מתאם)</div>
        ${divHead('הטעה', 'עזר')}
        ${(lr.signals || []).map((s) => divRow(s.label, Math.max(-1, Math.min(1, s.ic / 0.2)), (s.ic >= 0 ? '+' : '') + s.ic.toFixed(2), s.factor ? `משקל ×${s.factor.toFixed(2)}` : '')).join('')}
        <p class="muted small" style="margin:8px 0 0">אות שעזר מקבל משקל גבוה יותר בציון, אות שהטעה מקבל משקל נמוך יותר. הבדיקה המלאה, לפי תוכנית המסחר עצמה – בלשונית למידה.</p>
        </div>`;
    }
  }
  // ------------------------------------------------------------------ views: search
  function viewSearch() {
    const d = state.data || { results: [] };
    if (state.tickers === undefined) loadTickerIndex();
    const prev = (state.tickers || []).slice(0, 12);
    const msg = state.searchMsg;
    let msgHtml = '';
    if (msg) {
      if (msg.kind === 'missing') {
        msgHtml = `<div class="card"><h3><span class="tk">${esc(msg.sym)}</span> עוד לא נבדקה</h3>
          ${cloudReady() ? `<p class="muted">אפשר לנתח אותה עכשיו בענן. זה לוקח בדרך כלל 2 עד 5 דקות, והתוצאה תיפתח כאן לבד.</p><button class="btn" data-run="ticker" data-sym="${esc(msg.sym)}">נתח את ${esc(msg.sym)} עכשיו</button>`
          : `<p class="muted">${PREVIEW ? 'בתצוגה המקדימה אפשר לחפש רק מניות מהדמו (למשל DMO005). אחרי ההתקנה תוכל לנתח כל מניה אמריקאית.' : 'כדי לנתח מניה חדשה מהטלפון, חבר את האפליקציה לענן בהגדרות (פעם אחת).'}</p>
             ${PREVIEW ? '' : '<button class="btn ghost" data-act="settings">פתח הגדרות</button>'}`}</div>`;
      } else if (msg.kind === 'bad') msgHtml = `<div class="banner warn"><span class="dot"></span><div class="grow">${esc(msg.text)}</div></div>`;
    }
    const picks = (d.results || []).filter((r) => r.pick);
    return `<div class="stack">
      <form class="card stack" data-form="search" style="gap:10px">
        <div class="field"><label for="sym">סימול מניה בבורסה האמריקאית</label>
        <div class="search-row"><input class="input" id="sym" name="sym" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="NVDA" value="${esc(state.search)}" maxlength="12">
        <button class="btn" type="submit">נתח</button></div></div>
        <p class="muted small" style="margin:0">לדוגמה: ESLT (אלביט), TEVA (טבע), NVDA (אנבידיה). מניות שנבדקו בסריקה האחרונה נפתחות מיד.</p>
      </form>
      ${msgHtml}
      ${picks.length ? `<div class="section-title"><h2>מהסריקה האחרונה</h2></div><div class="chips">${picks.map((r) => `<button class="btn small ghost" data-sym="${esc(r.ticker)}" data-act="find"><b class="tk">${esc(r.ticker)}</b></button>`).join('')}</div>` : ''}
      ${prev.length ? `<div class="section-title"><h2>ניתוחים קודמים</h2></div><div class="card rows">${prev.map((t) => `<button class="row" data-act="find" data-sym="${esc(t.ticker)}">
        <span class="grow"><span class="tk">${esc(t.ticker)}</span><span class="nm"><bdi>${esc(t.name)}</bdi></span></span><span class="muted small">${dmy(t.date)}</span></button>`).join('')}</div>` : ''}
    </div>`;
  }
  async function loadTickerIndex() {
    const idx = await getJSON(state.demo ? 'demo/tickers/index.json' : 'tickers/index.json');
    state.tickers = (idx && idx.tickers) || [];
    refreshPage('search');
  }
  async function findTicker(sym) {
    sym = String(sym || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    state.search = sym;
    state.searchMsg = null;
    if (!sym) return;
    const res = (state.data && state.data.results) || [];
    const i = res.findIndex((r) => r.ticker === sym);
    if (i >= 0) { openDetail(res[i], scanCtx(), !!state.sheet); upgradeToFresh(res[i]); return; }
    const f = await loadFresh(sym);
    if (f) { openDetail(f.result, tickerCtx(f), !!state.sheet); return; }
    state.searchMsg = { kind: 'missing', sym };
    if (state.sheet && state.sheet.kind === 'page' && state.sheet.page === 'search') renderSheet(true); else openPage('search');
  }
  // ------------------------------------------------------------------ detail sheet
  function openDetail(r, ctx, replace) {
    state.sheet = { kind: 'detail', r, ctx, period: 63 };
    renderSheet();
    pushSheet(replace);
  }
  function probExplain(r) {
    const h = r.prob_hist;
    const plan = r.plan || {};
    const what = isPctRule(r)
      ? `עלו ${pct(rulePct(r))} תוך 3 חודשים לפני שירדו לסטופ`
      : `הגיעו ליעד${isNum(plan.target_pct) ? ` (${pct(plan.target_pct, 0, true)})` : ''} תוך 3 חודשים לפני שירדו לסטופ${isNum(plan.stop_pct) ? ` (${pct(plan.stop_pct)})` : ''}`;
    let out = `<p class="small" style="margin:10px 0 0">מתוך מניות שנראו כמו המניה הזו ב־5 השנים האחרונות (מחיר ומגמה, קניות מנהלים, תגובה לדוחות ומצב השוק), ${pct(r.prob)} ${what}. הממוצע של כל המניות: ${pct(r.prob_base)}.</p>`;
    if (h && isNum(h.ret)) {
      const tone = h.ret > 0 ? 'up' : 'down';
      out += `<div class="hist"><div class="eyebrow">מה קרה בעבר לעסקאות עם סיכוי דומה</div>
        <div class="hist-row"><span>עסקה ממוצעת</span><b class="${tone}">${pct(h.ret, 1, true)}</b></div>
        ${isNum(h.win) ? `<div class="hist-row"><span>עסקאות ברווח</span><b>${pct(h.win)}</b></div>` : ''}
        ${isNum(h.stop) ? `<div class="hist-row"><span>נעצרו בסטופ</span><b>${pct(h.stop)}</b></div>` : ''}
        <p class="muted small" style="margin:6px 0 0">לפי ${Number(h.n || 0).toLocaleString('en-US')} עסקאות מדומות בשנים שהמודל לא ראה, כולל עמלות ומרווח. ${h.ret > 0 ? '' : 'בממוצע הן הפסידו, ולכן מניה כזו לא נבחרת. '}</p></div>`;
    }
    const lv = r.prob_live;
    if (lv && isNum(lv.rate)) {
      const fixed = isNum(r.prob_model) && Math.abs(r.prob - r.prob_model) >= 0.005;
      out += `<div class="hist"><div class="eyebrow">מה קרה בפועל להמלצות שלי ברמת סיכוי הזו</div>
        <div class="hist-row"><span>הגיעו ליעד</span><b>${pct(lv.rate)}</b></div>
        ${isNum(lv.ret) ? `<div class="hist-row"><span>עסקה ממוצעת</span><b class="${lv.ret > 0 ? 'up' : 'down'}">${pct(lv.ret, 1, true)}</b></div>` : ''}
        <p class="muted small" style="margin:6px 0 0">לפי ${N(lv.n)} המלצות שלי שכבר הסתיימו.${fixed ? ` הסיכוי למעלה תוקן לפי זה (המודל לבדו אמר ${N(pct(r.prob_model))}).` : ''}</p></div>`;
    }
    out += `<p class="muted small" style="margin:8px 0 0">זה סיכוי, לא הבטחה. גם כשהסיכוי טוב, לרוב המניה לא תגיע ליעד, ולכן הסטופ וגודל הפוזיציה חשובים. הסטופ והיעד מחושבים ממחיר הסגירה האחרון. אם קונים במחיר אחר, שמור על אותו מרחק. איך המודל נבדק: במסך "הבדיקות על ההיסטוריה".</p>`;
    return out;
  }

  function planText(pl) {
    pl = pl || {};
    const days = pl.days || 63;
    const span = months(days);
    const size = 'הכמות נקבעת כך שפגיעה בסטופ תעלה אחוז קבוע מהתיק.';
    const chosen = state.data && state.data.plan && state.data.plan.key && state.data.plan.key !== 'base' ? ' התוכנית הזו נבחרה כי ניצחה את התוכנית הקודמת גם בבדיקה על היסטוריה.' : '';
    if (pl.trail_atr) {
      return `הסטופ מתחיל לפי התנודה הרגילה של המניה ועולה יחד עם המחיר: תמיד ${pl.trail_atr} תנודות יומיות מתחת למחיר הסגירה הגבוה ביותר מאז הכניסה. ${pl.target ? 'יש גם יעד.' : 'אין יעד: נותנים לרווח לרוץ.'} ${size} אם הסטופ לא נפגע תוך ${span}, יוצאים.${chosen}`;
    }
    if (!pl.target) {
      return `קונים ומחזיקים ${span}. הסטופ רחוק (${pl.stop_atr || 5} תנודות יומיות מתחת למחיר) ונועד לחירום בלבד: תנודה רגילה לא מפעילה אותו. אין יעד, כי הרווח מגיע מהמעטות שעולות הרבה. ${size}`;
    }
    const rr = isNum(pl.target_pct) && isNum(pl.stop_pct) && pl.stop_pct ? Math.round(-pl.target_pct / pl.stop_pct * 10) / 10 : 3;
    return `הסטופ נקבע לפי התנודה הרגילה של המניה (${pl.stop_atr || 2.5} תנודות יומיות ממוצעות), והיעד פי ${rr} מהמרחק לסטופ. ${size} אם לא הגיעה לאף אחד מהם תוך ${span}, יוצאים.${chosen}`;
  }
  // the deal text starts with its own label ("בתהליך רכישה: ..."), which the banner title already shows
  const dealBody = (deal) => String(deal.text || '').replace(new RegExp('^' + String(deal.short || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*'), '');
  // ------------------------------------------------------------------ guide: how to read the scope and how to work with it
  function openGuide() { store.set('seen', APP_VERSION); openPage('guide'); if (state.tab === 'radar') { const s = state.sheet; state.sheet = null; render(); state.sheet = s; } }
  function viewGuide() {
    const li = (b, t) => `<li><b>${esc(b)}</b> ${esc(t)}</li>`;
    return `<div class="guide stack">
      <section class="card"><h3>המכ״ם</h3><ul class="list">
        ${li('כל נקודה', 'היא מניה שנבדקה לעומק. ההדים הצהובים הם הבחירות.')}
        ${li('הכיוון', 'הוא הענף, תמיד באותו מקום. כמה הדים באותו כיוון = אותו סיכון פעמיים.')}
        ${li('המרחק מהמרכז', 'הוא הסיכון. קרוב למרכז = מניה רגועה, בלי אירועים קרובים. במרכז עומד S&P 500.')}
        ${li('אורך ההד', 'הוא המקום בדירוג של היום.')}
        ${li('לחיצה על הד', 'מציגה את העסקה מתחת. אפשר גם להחליק ימינה ושמאלה בין הבחירות.')}</ul></section>
      <section class="card"><h3>הפס של כל עסקה</h3><div style="margin:8px 0 10px">${planBar({ stop: 88, days: 126 }, 100, 109)}</div><ul class="list">
        ${li('אדום:', 'מהמחיר עד הסטופ. זה מה שמסכנים.')}
        ${li('ירוק:', 'אין יעד. מחזיקים עד חצי שנה ונותנים לזכיות הגדולות לרוץ.')}
        ${li('הסמן:', 'איפה המחיר נמצא עכשיו.')}</ul></section>
      <section class="card"><h3>איך עובדים עם זה</h3><ol class="steps">
        <li><b>פעם בשבוע מספיקה.</b> גם בבדיקה של 14 השנים קנו פעם בשבוע. אין סיבה לפתוח את זה כל יום.</li>
        <li>בוחרים מניה אחת או שתיים, לא את כל הרשימה. עוברים על "בדיקה לפני כניסה". עסקת רכישה, הנפקה או דוח בעוד פחות מ־10 ימים: מוותרים.</li>
        <li>קונים על הנייר, עד 5% מהתיק במניה. האפליקציה עוקבת אחרי הסטופ והזמן.</li>
        <li>כותבים בשורה אחת למה. אחרי חודש רואים מי צדק.</li>
        <li>פעם בחודש פותחים את התוצאות. השאלה היחידה שם: האם זה מנצח את המדד.</li></ol></section>
      <section class="card"><h3>שלוש הנורות</h3><p style="margin:4px 0 0">הן אומרות אם השיטה שבוחרת היום עומדת במבחן בזמן אמת: חצי שנה של מעקב (זה הזמן שהיא מחזיקה מניה), בחירה ממוצעת שעשתה יותר מהמדד, וחשבון נייר שנמצא לפני המדד. עד ששלושתן ירוקות זו מערכת לתרגול. גם כשהן ירוקות, רוב הכסף נשאר בקרן מדד, ולרדאר הולכת עשירית לכל היותר.</p></section>
      <section class="card"><h3>כסף שלא נכנס לכאן</h3><p style="margin:4px 0 0">כסף לשכר דירה, לעסק, למיסים או לחירום. וגם לא הלוואה ולא מסחר ממונף. מניה יכולה לרדת 20% ביום אחד, והירידה הגדולה בבדיקה הייתה 33%.</p></section>
      <section class="card"><h3>מונחים</h3><ul class="list">
        ${li('S&P 500:', 'מדד של 500 החברות הגדולות בארצות הברית. אפשר לקנות את כולו בקרן אחת.')}
        ${li('סטופ:', 'המחיר שבו יוצאים בהפסד. נקבע לפי התנודה הרגילה של המניה.')}
        ${li('פוטנציאל:', 'כמה מהאותות מצביעים לעלייה. 50 = ניטרלי. זה לא אחוז סיכוי, והוא לא קובע את הבחירות.')}
        ${li('סיכון:', 'תנודתיות, אירועים קרובים ומחיר מתוח. עד 35 נמוך, מ־60 גבוה.')}
        ${li('עסקת רכישה:', 'חברה אחרת קונה את כל המניות במחיר קבוע. המחיר נתקע שם, ולכן אין מה להרוויח.')}
        ${li('דוח רבעוני:', 'פעם ברבעון החברה מפרסמת תוצאות, והמניה יכולה לזוז 10% עד 20% ביום.')}
        ${li('הנפקה:', 'החברה מוכרת מניות חדשות. יש יותר מניות, ולרוב המחיר יורד.')}
        ${li('RSI:', 'קצב העלייה בשבועיים האחרונים, 0 עד 100. מעל 75 = עלתה מהר מדי.')}
        ${li('שורט סקוויז:', 'מי שהימר על ירידה נאלץ לקנות, וזה מקפיץ את המחיר. עובד גם הפוך.')}</ul></section>
      <section class="card"><h3>מה המערכת לא יודעת</h3><ul class="list">
        <li>אף מערכת לא חוזה מניה בודדת. היתרון, אם יש, מופיע רק על פני עשרות עסקאות ושנים.</li>
        <li>המחירים והחדשות מגיעים מ־Yahoo Finance ולפעמים חסרים. כשחסר משהו חשוב, זה כתוב ב"איך הן נבחרו".</li></ul></section></div>`;
  }
  // ------------------------------------------------------------------ settings sheet
  function openSettings(anchor) {
    state.sheet = { kind: 'settings', anchor };
    renderSheet();
    pushSheet();
    if (anchor) setTimeout(() => { const el = document.getElementById(anchor); if (el) el.scrollIntoView({ block: 'start' }); }, 30);
  }
  function viewSettings() {
    const repo = ghRepo();
    const tok = store.get('token', '');
    const conn = store.get('conn');
    const install = state.installEvt ? '<button class="btn" data-act="install">התקן את האפליקציה</button>' : '';
    return `<div class="sheet-bar"><div class="topbar-in"><button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button>
        <div class="brand"><h1>הגדרות</h1></div></div></div>
      <div class="sheet-in">
        <div class="card stack" style="gap:10px"><h3>חיבור לענן</h3>
          ${PREVIEW ? '<p class="muted" style="margin:0">בתצוגה המקדימה אין חיבור לענן. אחרי ההתקנה תוכל להפעיל מכאן סריקה וניתוח של כל מניה.</p>' : `
          <p class="muted small" style="margin:0">הסריקה היומית רצה לבד. החיבור נותן לטלפון להפעיל ניתוח של מניה, להשלים סריקה שמאחרת ולגבות את השמורות והדעות. ההוראות ליצירת המפתח: מדריך ההקמה, שלב 9.</p>
          <div class="field"><label for="repo">מאגר ב־GitHub</label><input class="input mono" id="repo" value="${esc(repo ? repo.owner + '/' + repo.repo : '')}" placeholder="username/stock-radar" style="text-align:left"></div>
          <div class="field"><label for="tok">מפתח גישה (Token)</label><input class="input mono" id="tok" type="password" value="${esc(tok)}" placeholder="github_pat_..." style="text-align:left" autocomplete="off"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="save-conn">שמור ובדוק</button>${tok ? '<button class="btn ghost" data-act="forget">מחק מפתח</button>' : ''}</div>
          ${conn ? `<div class="banner ${conn.ok ? 'good' : 'bad'}"><span class="dot"></span><div class="grow">${esc(conn.text)}</div></div>` : ''}
          <p class="muted small" style="margin:0">המפתח נשמר רק בטלפון הזה.</p>`}
        </div>
        <div class="card stack" style="gap:10px"><h3>תצוגה</h3>
          <div class="seg" role="group" aria-label="צבעים">${THEMES.map(([k, l]) => `<button data-act="theme" data-v="${k}" aria-pressed="${store.get('theme', 'auto') === k}">${l}</button>`).join('')}</div></div>
        <div class="card stack" style="gap:10px" id="sizing"><h3>התיק שלי</h3>
          <p class="muted small" style="margin:0">לפי זה מחושבת הכמות בכל מניה: אם הסטופ נפגע, ההפסד הוא האחוז שבחרת מהתיק. נשמר רק בטלפון הזה, ולא נשלח לשום מקום.</p>
          <div class="field"><label for="acct">גודל התיק לחישוב (בדולרים)</label><input class="input mono" id="acct" inputmode="decimal" value="${mySizing().account}" style="text-align:left"></div>
          <div class="field"><label for="riskp">הפסד מקסימלי לעסקה (אחוז מהתיק)</label><input class="input mono" id="riskp" inputmode="decimal" value="${mySizing().risk}" style="text-align:left"></div>
          <div class="field"><label for="maxp">הכי הרבה במניה אחת (אחוז מהתיק)</label><input class="input mono" id="maxp" inputmode="decimal" value="${mySizing().maxPos}" style="text-align:left"></div>
          <div><button class="btn" data-act="save-sizing">שמור</button></div>
          <div class="muted small" id="sizing-msg" aria-live="polite"></div>
          <p class="muted small" style="margin:0">ברירת המחדל: 50,000$, 1% ו־5%, כמו בבדיקה של 14 השנים. חשבון הנייר של המערכת לא מושפע מזה.</p></div>
        ${cloudReady() ? `<div class="card stack" style="gap:10px"><h3>הפעלה ידנית</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small ghost" data-run="scan">סריקה מלאה</button><button class="btn small ghost" data-run="telegram">משיכה מהטלגרם</button><button class="btn small ghost" data-run="train">אימון המודל</button><button class="btn small ghost" data-run="backtest">בדיקה לאחור</button><button class="btn small ghost" data-run="test-alert">הודעת בדיקה</button></div>
          <p class="muted small" style="margin:0">סריקה מלאה או אימון לוקחים 15 עד 40 דקות. אפשר לסגור את האפליקציה בינתיים.</p></div>` : ''}
        <div class="card stack" style="gap:8px"><h3>התקנה על מסך הבית</h3>${install}
          <p style="margin:0"><b>אנדרואיד (Chrome):</b> תפריט ⋮ למעלה, ואז "התקנת אפליקציה" או "הוספה למסך הבית".</p>
          <p style="margin:0"><b>אייפון (Safari):</b> כפתור השיתוף (ריבוע עם חץ), ואז "הוסף למסך הבית".</p></div>
        <details class="card" id="setup"><summary style="min-height:32px;display:flex;align-items:center"><b>מדריך הקמה, פעם אחת מהטלפון</b></summary><div class="stack" style="gap:10px;margin-top:10px">
          <p class="muted small" style="margin:0">הסריקה רצה כל יום בחינם בשרתים של GitHub, והאפליקציה מתארחת שם. לא צריך מחשב.</p>
          <ol class="steps">
            <li>פתח חשבון חינמי ב־<span class="kbd">github.com</span> והתחבר.</li>
            <li>צור מאגר חדש: כפתור <span class="kbd">+</span> ואז <span class="kbd">New repository</span>. בשם כתוב <span class="kbd">stock-radar</span>, בחר <span class="kbd">Public</span>, סמן <span class="kbd">Add a README file</span> ולחץ <span class="kbd">Create repository</span>.</li>
            <li>במאגר: <span class="kbd">Settings</span> ואז <span class="kbd">Pages</span>. תחת Source בחר <span class="kbd">GitHub Actions</span>.</li>
            <li>עדיין ב־Settings: <span class="kbd">Secrets and variables</span>, <span class="kbd">Actions</span>, <span class="kbd">New repository secret</span>. בשם כתוב <span class="kbd">SEC_EMAIL</span> ובערך את האימייל שלך (דרישה של רשות ניירות הערך האמריקאית).</li>
            <li>חזור לדף הראשי של המאגר: <span class="kbd">Add file</span> ואז <span class="kbd">Create new file</span>. בשם הקובץ כתוב בדיוק <span class="kbd">.github/workflows/radar.yml</span>, הדבק את התוכן שלמטה ולחץ <span class="kbd">Commit changes</span>.
              <div style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap"><button class="btn small ghost" data-act="copy-name">העתק את שם הקובץ</button><button class="btn small" data-act="copy-wf">העתק את התוכן</button></div>
              <div class="muted small" id="copy-msg" aria-live="polite"></div>
              <pre class="code" id="wf">${esc(WORKFLOW)}</pre></li>
            <li><span class="kbd">Add file</span> ואז <span class="kbd">Upload files</span>. בחר את קובץ ה־zip של רדאר המניות שהורדת לטלפון ולחץ <span class="kbd">Commit changes</span>. זה מפעיל את ההתקנה.</li>
            <li>חכה כ־5 דקות. בלשונית <span class="kbd">Actions</span> תופיע ריצה עם וי ירוק. פתח בדפדפן <span class="kbd">https://שם-המשתמש.github.io/stock-radar</span>. בהתחלה תופיע הודעה שהסריקה הראשונה רצה, ואחרי כשעה יופיעו המניות. אם לא הופיעה ריצה, או שהיא נכשלה: ודא את שלב 3, ואז <span class="kbd">Actions</span>, <span class="kbd">radar</span>, <span class="kbd">Run workflow</span>.</li>
            <li>התקן את האפליקציה על מסך הבית (ההוראות למעלה).</li>
            <li>לא חובה: כדי להפעיל ניתוחים מהטלפון, צור מפתח: בתמונת הפרופיל ב־GitHub <span class="kbd">Settings</span>, <span class="kbd">Developer settings</span>, <span class="kbd">Personal access tokens</span>, <span class="kbd">Fine-grained tokens</span>, <span class="kbd">Generate new token</span>. ב־Repository access בחר רק את <span class="kbd">stock-radar</span>, ובהרשאות תן ל־<span class="kbd">Actions</span> את <span class="kbd">Read and write</span>. העתק את המפתח והדבק אותו למעלה בחיבור לענן.</li>
          </ol></div></details>
        <details class="card"><summary style="min-height:32px;display:flex;align-items:center"><b>התראות לטלגרם</b></summary><div class="stack" style="gap:8px;margin-top:10px">
          <p style="margin:0">בטלגרם פתח שיחה עם <span class="kbd">@BotFather</span>, שלח <span class="kbd">/newbot</span> ובחר שם. תקבל טוקן. שלח הודעה כלשהי לבוט החדש, ואז פתח בדפדפן <span class="kbd">api.telegram.org/bot&lt;הטוקן&gt;/getUpdates</span> והעתק את המספר שמופיע אחרי <span class="kbd">"chat":{"id":</span>.</p>
          <p style="margin:0">ב־GitHub הוסף שני Secrets כמו בשלב 4: <span class="kbd">TELEGRAM_BOT_TOKEN</span> ו־<span class="kbd">TELEGRAM_CHAT_ID</span>. מעכשיו תקבל אחרי כל סריקה סיכום של הבחירות. בלילה ובשישי־שבת ההודעה מגיעה בלי צליל.</p></div></details>
        <div class="card stack" style="gap:6px"><h3>על המערכת</h3>
          <p style="margin:0" class="small">המקורות: Yahoo Finance למחירים, אנליסטים, שורט, אופציות וחדשות. SEC לקניות מנהלים ולדוחות. FRED למאקרו, GDELT למלחמות ומתיחות, IMF והבנק העולמי למדינות, USASpending.gov לחוזים ממשלתיים.</p>
          <p style="margin:0" class="small muted">ציון גבוה פירושו יותר סימנים חיוביים מהממוצע, לא הבטחה.</p></div>
      </div>`;
  }
  // ------------------------------------------------------------------ GitHub cloud runs
  function ghRepo() {
    const saved = store.get('repo');
    if (saved && saved.owner) return saved;
    if (/\.github\.io$/i.test(location.hostname)) {
      const owner = location.hostname.split('.')[0];
      const seg = location.pathname.split('/').filter(Boolean)[0];
      return { owner, repo: seg || `${owner}.github.io` };
    }
    return null;
  }
  const cloudReady = () => !PREVIEW && !!store.get('token') && !!ghRepo();
  async function gh(path, opts = {}) {
    const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + store.get('token', ''), 'X-GitHub-Api-Version': '2022-11-28' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    let r;
    try { r = await fetch('https://api.github.com' + path, { ...opts, headers }); }
    catch (e) { throw new Error('אין חיבור לאינטרנט'); }
    if (r.status === 204) return null;
    if (!r.ok) {
      const map = { 401: 'המפתח לא תקין או שפג תוקפו', 403: 'למפתח אין הרשאה מתאימה (צריך Actions: Read and write)', 404: 'המאגר או קובץ ההרצה לא נמצאו. בדוק את שם המאגר ושהמפתח מורשה עליו', 422: 'GitHub דחה את הבקשה. ודא שקובץ radar.yml הועתק כמו שהוא' };
      throw new Error(map[r.status] || `GitHub החזיר שגיאה ${r.status}`);
    }
    return r.json();
  }
  async function saveConnection() {
    const repoTxt = (document.getElementById('repo').value || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
    const tok = (document.getElementById('tok').value || '').trim();
    const m = repoTxt.match(/^([\w.-]+)\/([\w.-]+)$/);
    if (m) store.set('repo', { owner: m[1], repo: m[2] }); else store.del('repo');
    if (tok) store.set('token', tok); else store.del('token');
    const repo = ghRepo();
    if (!repo || !tok) { store.set('conn', { ok: false, text: 'מלא את שם המאגר ואת המפתח' }); renderSheet(); return; }
    try {
      const info = await gh(`/repos/${repo.owner}/${repo.repo}`);
      store.set('branch', info.default_branch || 'main');
      await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml`);
      store.set('conn', { ok: true, text: `מחובר ל־${repo.owner}/${repo.repo}` });
    } catch (e) { store.set('conn', { ok: false, text: e.message }); }
    renderSheet();
    render();
  }
  async function startRun(mode, symbols) {
    if (!cloudReady()) { settingsAt(); return; }
    if (state.job) { toast('כבר רצה פעולה בענן. חכה שתסתיים.'); return; }
    const repo = ghRepo();
    try {
      await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml/dispatches`, {
        method: 'POST', body: JSON.stringify({ ref: store.get('branch', 'main'), inputs: { mode, symbols: symbols || '' } }),
      });
    } catch (e) { toast(e.message); return; }
    state.job = { mode, symbols: symbols || '', since: Date.now(), state: 'queued' };
    store.set('job', state.job);
    toast(mode === 'ticker' ? `הניתוח של ${symbols} התחיל. זה לוקח כמה דקות.` : mode === 'telegram' ? 'המשיכה מהטלגרם התחילה בענן. 3 עד 5 דקות.' : 'ההרצה התחילה בענן.');
    render();
    pollJob();
  }
  let pollT = null;
  async function pollJob() {
    clearTimeout(pollT);
    const job = state.job;
    if (!job || PREVIEW) return;
    const repo = ghRepo();
    if (!repo || !store.get('token')) return;
    if (Date.now() - job.since > 3 * 3600e3) { finishJob(false, 'ההרצה לא הסתיימה אחרי 3 שעות'); return; }
    try {
      const data = await gh(`/repos/${repo.owner}/${repo.repo}/actions/workflows/radar.yml/runs?event=workflow_dispatch&per_page=5`);
      const run = (data.workflow_runs || []).find((x) => new Date(x.created_at).getTime() >= job.since - 90e3);
      if (run) {
        job.run = run.id; job.url = run.html_url; job.state = run.status;
        store.set('job', job);
        if (run.status === 'completed') { finishJob(run.conclusion === 'success', null, run.conclusion); return; }
      }
    } catch (e) { /* try again later */ }
    if ((state.tab === 'radar' || state.tab === 'more') && !state.sheet) render();
    else if (state.sheet && (state.sheet.kind === 'telegram' || state.sheet.kind === 'detail') && !(document.activeElement && document.activeElement.tagName === 'TEXTAREA')) renderSheet(true);
    pollT = setTimeout(pollJob, 15000);
  }
  async function finishJob(ok, reason, conclusion) {
    const job = state.job;
    state.job = null;
    store.del('job');
    if (savedGet().dirty) scheduleSync();
    await loadAll();
    if (!ok && conclusion === 'cancelled') { toast('ההרצה בוטלה ב־GitHub (ריצה אחרת תפסה את מקומה בתור). אפשר להפעיל שוב.'); return; }
    if (!ok) { toast(reason || (state.status && state.status.message) || 'ההרצה בענן נכשלה'); return; }
    if (job.mode === 'ticker') {
      const sym = (job.symbols || '').split(/\s+/)[0];
      const f = await loadFresh(sym);
      const ran = f && f.generated && new Date(f.generated).getTime() >= job.since - 120e3;
      if (!ran) { toast(`העדכון של ${sym} לא רץ: ריצה אחרת בענן תפסה את מקומו בתור. אפשר ללחוץ שוב.`); return; }
      toast(`העדכון של ${sym} מוכן`);
      const res = (state.data && state.data.results) || [];
      const morning = res.find((x) => x.ticker === sym);
      openDetail(f.result, tickerCtx(f), !!state.sheet);
      if (morning && isNewer(f)) state.sheet.morning = { r: morning, ctx: scanCtx() };
      renderSheet(true);
    } else if (job.mode === 'train') {
      toast('המודל אומן. סריקה חדשה עם הסיכויים מתחילה לבד ותסתיים בעוד כשעה.');
      openPage('tests');
    } else if (job.mode === 'telegram') {
      await loadTg();
      const t = state.tg;
      const ran = t && t.mode === 'manual' && new Date(t.updated).getTime() >= job.since - 120e3;
      toast(ran ? `המשיכה מהטלגרם הסתיימה: ${t.posts} הודעות`
        : 'המשיכה לא רצה: ריצה אחרת בענן תפסה את מקומה בתור. הנתונים עודכנו מהריצה האחרונה – אפשר ללחוץ שוב.');
      openTelegram();
    } else toast(job.mode === 'test-alert' ? 'הודעת הבדיקה נשלחה' : 'ההרצה הסתיימה והנתונים עודכנו');
  }
  // ------------------------------------------------------------------ shell
  const Train = window.RadarTrain ? window.RadarTrain({ esc, isNum, pct, N, LRM, store, dmy, chartSlot, toast: (x) => toast(x), getJSON, render: () => render(), renderSheet: (k) => renderSheet(k), pushSheet: (r) => pushSheet(r), state, mySizing, myTrades, ICON }) : null;
  function loader() { return '<div class="loader"><div class="sweep"></div><span>טוען את הסריקה…</span></div>'; }
  const NAV = [['radar', 'מכ״ם'], ['saved', 'שמורות'], ['train', 'אימון'], ['results', 'תוצאות'], ['more', 'עוד']];
  const TABS = NAV.map(([k]) => k);
  const VIEWS = { radar: viewRadar, saved: viewSaved, train: () => (Train ? Train.view() : ''), results: viewResults, more: viewMore };
  function shell() {
    app.innerHTML = `
      <header class="topbar"><div class="topbar-in">
        <div class="brand">${RADAR_MARK}<div class="brand-t"><h1>רדאר מניות</h1><span class="ver" id="ver-lbl">גרסה ${SYSTEM_VERSION}</span></div></div>
        <button class="icon-btn" data-act="page" data-p="search" aria-label="ניתוח של מניה">${ICON.search}</button>
        <button class="icon-btn" data-act="settings" aria-label="הגדרות">${ICON.gear}</button>
      </div></header>
      <main id="main"></main>
      <nav class="nav" aria-label="ניווט"><div class="nav-in">
        ${NAV.map(([k, l]) => `<button data-tab="${k}">${ICON[k]}<span>${l}</span>${k === 'saved' ? '<b class="nav-badge" hidden></b>' : ''}</button>`).join('')}
      </div></nav>
      <section class="sheet" id="sheet" hidden></section>
      <div id="modal-root"></div>
      <div class="toast" id="toast" role="status" hidden></div>`;
  }
  function render() {
    charts.clear();
    const main = document.getElementById('main');
    main.innerHTML = (VIEWS[state.tab] || viewRadar)();
    const ver = document.getElementById('ver-lbl');
    if (ver) ver.textContent = versionLine();
    const badge = document.querySelector('.nav-badge');
    if (badge) { const n = savedGet().list.length; badge.textContent = n; badge.hidden = !n; }
    document.querySelectorAll('.nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === state.tab ? 'page' : 'false'));
    drawCharts(main); turnNeedles(main);
    if (state.tab === 'radar') mountScope(); else if (scope) { scope.stop(); scope = null; }
    if (state.sheet) renderSheet(true);
  }
  function renderSheet(keepScroll) {
    const el = document.getElementById('sheet');
    if (!state.sheet) { el.hidden = true; el.innerHTML = ''; document.body.style.overflow = ''; return; }
    const top = el.scrollTop, k = state.sheet.kind;
    const open = keepScroll ? [...el.querySelectorAll('details')].map((d) => d.open) : null;   // folds stay as they were
    el.innerHTML = k === 'detail' ? viewDetail() : k === 'page' ? viewPage() : k === 'telegram' ? viewTelegram()
      : k === 'case' ? Train.viewCase() : k === 'lesson' ? Train.viewLesson() : viewSettings();
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    if (open && k !== 'case' && k !== 'lesson') { const now = [...el.querySelectorAll('details')]; if (now.length === open.length) now.forEach((d, i) => { d.open = open[i]; }); }
    drawCharts(el); turnNeedles(el);
    el.scrollTop = keepScroll ? top : 0;
  }
  let sheetPushed = false;
  function pushSheet(replace) {
    try {
      if (replace && sheetPushed) history.replaceState({ sheet: 1 }, '');
      else { history.pushState({ sheet: 1 }, ''); sheetPushed = true; }
    } catch (e) { sheetPushed = false; }
  }
  function closeSheet() {
    if (sheetPushed) { try { history.back(); return; } catch (e) { /* fall through */ } }
    state.sheet = null; renderSheet(); render();
  }
  window.addEventListener('popstate', () => { sheetPushed = false; if (state.sheet) { state.sheet = null; renderSheet(); render(); } });

  let toastT;
  function toast(text) {
    const el = document.getElementById('toast');
    el.textContent = text; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 4500);
  }

  function openDays() {
    const days = (state.index && state.index.days) || [];
    const root = document.getElementById('modal-root');
    const body = state.demo || !days.length
      ? '<p class="muted">היסטוריית הסריקות תופיע כאן אחרי כמה ימי מסחר.</p>'
      : `<div class="rows">${days.slice(0, 60).map((d) => `<button class="row" data-day="${esc(d.date)}"><span class="grow"><b>${dmy(d.date)}</b>
          <span class="nm num" style="text-align:right">${d.picks.length ? esc(d.picks.join('  ')) : 'אין בחירות'}</span></span><span class="muted small">${esc(String(d.label || '').replace(/\s*\(.*\)/, ''))}</span></button>`).join('')}</div>`;
    root.innerHTML = `<div class="modal" data-act="modal-bg"><div class="modal-card" role="dialog" aria-label="סריקות קודמות"><h3 class="h2" style="margin-bottom:8px">סריקות קודמות</h3>${body}</div></div>`;
  }
  async function loadDay(day) {
    document.getElementById('modal-root').innerHTML = '';
    const latest = state.data && !state.viewing ? state.data.date : null;
    if (day === latest) return;
    const d = await getJSON(`history/${day}.json`);
    if (!d) { toast('לא הצלחתי לטעון את הסריקה מהתאריך הזה'); return; }
    state.data = d; state.viewing = day; state.tab = 'radar'; state.sel = null; state.swept = false;
    if (state.sheet) closeSheet();
    render();
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ events
  const settingsAt = (anchor) => {
    const had = !!state.sheet;
    state.sheet = { kind: 'settings', anchor }; renderSheet(); pushSheet(had);
    if (anchor) setTimeout(() => { const el = document.getElementById(anchor); if (el) { if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView({ block: 'start' }); } }, 30);
  };
  const ACTS = {
    close: () => closeSheet(), page: (t) => openPage(t.dataset.p), settings: () => settingsAt(), 'settings-sizing': () => settingsAt('sizing'), guide: () => openGuide(),
    days: () => openDays(), seen: () => { store.set('seen', APP_VERSION); render(); }, 'today-latest': () => loadAll(),
    theme: (t) => { store.set('theme', t.dataset.v); applyTheme(); renderSheet(true); render(); },
    risk: (t) => { const z = mySizing(); store.set('sizing', { account: z.account, risk: +t.dataset.v, maxPos: z.maxPos }); renderSheet(true); },
    'buy-paper': (t) => buyPaper(t.dataset.t), 'trade-ask': (t) => { state.tradeAsk = t.dataset.id; render(); }, 'trade-no': () => { state.tradeAsk = null; render(); }, 'trade-close': (t) => closePaper(t.dataset.id),
    'pm-all': () => { state.pmAll = true; renderSheet(true); }, 'pm-show': (t) => { state.pmShow = t.dataset.k || 'all'; state.pmAll = false; renderSheet(true); },
    'open-tgs': () => openTelegram(), 'tg-howto': () => { state.sheet.howto = true; renderSheet(true); }, 'tg-all': () => { state.sheet.allTg = true; renderSheet(true); },
    'show-morning': () => { const sh = state.sheet; sh.fresh = { r: sh.r, ctx: sh.ctx }; sh.r = sh.morning.r; sh.ctx = sh.morning.ctx; renderSheet(true); },
    'show-fresh': () => { const sh = state.sheet; sh.r = sh.fresh.r; sh.ctx = sh.fresh.ctx; sh.fresh = null; renderSheet(true); },
    'note-stance': (t) => { const k = t.dataset.t; state.noteStance[k] = state.noteStance[k] === t.dataset.st ? null : t.dataset.st; renderSheet(true); },
    'note-save': (t) => addNote(t.dataset.t), 'note-ask': (t) => { state.noteAsk = t.dataset.id; renderSheet(true); }, 'note-del': (t) => delNote(t.dataset.id), 'note-del-no': () => { state.noteAsk = null; renderSheet(true); },
    save: (t) => toggleSave(t.dataset.t), unsave: (t) => toggleSave(t.dataset.t), 'unsave-ask': (t) => { state.unsaveAsk = t.dataset.t; render(); }, 'unsave-no': () => { state.unsaveAsk = null; render(); },
    'open-saved': (t) => { const i = state.savedInfo[t.dataset.t]; if (i) openDetail(i.r, { spark_dates: i.spark_dates, date: i.date, demo: i.demo, spy_closes: i.spy_closes, single: true, generated: i.generated }); },
    'save-sizing': () => saveSizing(), find: (t) => findTicker(t.dataset.sym), 'save-conn': () => saveConnection(),
    forget: () => { store.del('token'); store.del('conn'); renderSheet(true); render(); },
    install: () => { if (state.installEvt) { state.installEvt.prompt(); state.installEvt = null; renderSheet(true); } },
  };
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab],[data-open],[data-act],[data-run],[data-period],[data-day]');
    if (!t) return;
    // the star on a row that opens the stock must not open it too
    if (t.dataset.act !== undefined) {
      const act = t.dataset.act;
      if (act === 'modal-bg') { if (e.target === t) document.getElementById('modal-root').innerHTML = ''; return; }
      if (Train && Train.act(act, t)) return;
      if (act === 'copy-wf' || act === 'copy-name') {
        const msg = document.getElementById('copy-msg'), text = act === 'copy-wf' ? WORKFLOW : '.github/workflows/radar.yml';
        try { await navigator.clipboard.writeText(text); msg.textContent = act === 'copy-wf' ? 'התוכן הועתק. עכשיו הדבק אותו ב־GitHub.' : 'שם הקובץ הועתק.'; }
        catch (err) {
          if (act === 'copy-wf') {
            const pre = document.getElementById('wf'), range = document.createRange(); range.selectNodeContents(pre);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
            msg.textContent = 'הטקסט סומן. לחץ "העתק" בתפריט של הטלפון.';
          } else msg.textContent = 'לא הצלחתי להעתיק. הקלד את השם ידנית.';
        }
        return;
      }
      if (ACTS[act]) ACTS[act](t);
      return;
    }
    if (t.dataset.tab) {
      if (state.sheet) { state.sheet = null; renderSheet(); }
      state.tab = t.dataset.tab; state.searchMsg = null;
      render(); window.scrollTo(0, 0);
      try { history.replaceState(history.state, '', '#' + state.tab); } catch (err) { /* ignore */ }
      return;
    }
    if (t.dataset.open != null && state.data) {
      const r = state.data.results[+t.dataset.open];
      openDetail(r, scanCtx(), !!state.sheet);
      upgradeToFresh(r);
      return;
    }
    if (t.dataset.period) { state.sheet.period = +t.dataset.period; renderSheet(true); return; }
    if (t.dataset.day) { loadDay(t.dataset.day); return; }
    if (t.dataset.run) startRun(t.dataset.run, t.dataset.sym);
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el && el.dataset && el.dataset.note) state.noteDraft[el.dataset.note] = el.value;
    else if (Train) Train.input(el);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('article[data-open]')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape') { if (document.getElementById('modal-root').innerHTML) document.getElementById('modal-root').innerHTML = ''; else if (state.sheet) closeSheet(); }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.dataset.form === 'search') { e.preventDefault(); findTicker(e.target.sym.value); }
  });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installEvt = e; });
  // old links (#today, #perf, #learn...) keep working
  const GO = { today: 'radar', perf: 'results' };
  function goHash() {
    const h = (location.hash || '').slice(1), k = GO[h] || h;
    if (k === 'setup' || k === 'settings') settingsAt(k === 'setup' ? 'setup' : null);
    else if (PAGES[k]) openPage(k);
    else if (TABS.includes(k) && k !== state.tab) { state.tab = k; render(); }
  }
  window.addEventListener('hashchange', goHash);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.job) pollJob(); });

  // ------------------------------------------------------------------ start
  shell();
  { const h = (location.hash || '').slice(1), k = GO[h] || h; if (TABS.includes(k)) state.tab = k; }
  render();
  loadAll().then(() => {
    if (!TABS.includes(GO[(location.hash || '').slice(1)] || (location.hash || '').slice(1))) goHash();
    settleTrades();
    if (state.job) pollJob();
    else maybeAutoScan();
  });
  if (!PREVIEW && 'serviceWorker' in navigator && location.protocol === 'https:') {
    // when an updated version of the app takes over, reload once so the new screens show right away
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !state.sheet) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  }
})();
