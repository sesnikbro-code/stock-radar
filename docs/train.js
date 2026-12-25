/* Practice and lessons. Practice = real past charts without the name and the date: decide in or out, then see what
   really happened by the plan the radar uses. The money that does not go into the stock stays in an S&P 500 fund, so a
   decision is worth what the stock did above the index in those days, and passing is worth zero.
   Lessons = the few rules that keep an account alive, in the language of an electrician.
   No streaks, no prizes: ten decisions are a full session. */
'use strict';
window.RadarTrain = function (api) {
  const { esc, isNum, pct, N, LRM, store, dmy, chartSlot, toast, getJSON, render, renderSheet, pushSheet, state, mySizing, myTrades, ICON } = api;
  const SET = 10;
  let bank;                          // undefined = not asked yet, null = loading, false = missing
  const fresh = () => ({ seen: {}, last: [], n: 0, inN: 0, beatN: 0, sum: 0, sys: 0, all: 0, set: 0, setSum: 0, calm: [0, 0], wild: [0, 0], done: {} });
  const mem = () => ({ ...fresh(), ...(store.get('train') || {}) });
  const keep = (m) => store.set('train', m);
  const edge = (c) => c.r - c.s;                       // above the index, same days, after costs
  const WILD = 0.04;                                   // an ordinary day of 4% or more = a stormy stock
  const P = (x, d = 1) => (isNum(x) ? pct(x, d, true) : '–');
  const tone = (x) => (x > 0.0005 ? 'up' : x < -0.0005 ? 'down' : '');

  async function load() {
    if (bank !== undefined) return;
    bank = null;
    const f = await getJSON('cases.json');
    bank = f && Array.isArray(f.cases) && f.cases.length ? f : false;
    if (state.tab === 'train' && !state.sheet) render();
  }

  // ------------------------------------------------------------------ practice
  function nextCase() {
    if (!bank) return null;
    const m = mem();
    let left = bank.cases.filter((c) => !m.seen[c.id]);
    if (!left.length) { m.seen = {}; keep(m); left = bank.cases; }
    return left[Math.floor(Math.random() * left.length)];
  }
  function openCase(first) {
    const c = nextCase();
    if (!c) { toast('המקרים עוד לא נטענו. נסה שוב בעוד רגע.'); return; }
    const m = mem();
    if (first && m.set >= SET) { m.set = 0; m.setSum = 0; m.last = []; keep(m); }
    const had = !!state.sheet;
    state.sheet = { kind: 'case', c, act: null };
    renderSheet(); pushSheet(had);
  }
  function decide(act) {
    const sh = state.sheet;
    if (!sh || sh.kind !== 'case' || sh.act) return;
    const c = sh.c, m = mem(), e = edge(c), mine = act === 'in' ? e : 0;
    sh.act = act; sh.animate = true;
    m.seen[c.id] = 1; m.n += 1; m.sum += mine; m.all += e; if (c.p) m.sys += e;
    if (act === 'in') { m.inN += 1; if (e > 0) m.beatN += 1; const k = (c.x || {}).atr >= WILD ? 'wild' : 'calm'; m[k] = [m[k][0] + 1, m[k][1] + e]; }
    m.set += 1; m.setSum += mine;
    m.last = m.last.concat([act === 'in' ? (e > 0 ? 'win' : 'loss') : 'skip']).slice(-SET);
    keep(m);
    renderSheet(true);
    sh.animate = false;
  }
  // what this one case teaches
  function note(c, act) {
    const e = edge(c);
    if (c.r > 1) return `מניה שמכפילה את עצמה בחצי שנה: ${N(bank.cases.filter((x) => x.r > 1).length)} מתוך ${N(bank.cases.length)} המקרים כאן. אי אפשר לבנות על זה, ואסור לחתוך את זה באמצע.`;
    if (act === 'in') {
      if (c.w === 'stop') return 'הסטופ עשה את העבודה: ההפסד נגמר במקום שנקבע מראש.';
      if (e > 0) return 'החזקת עד הסוף וזה השתלם. רוב הרווח של השיטה בא ממעט עסקאות כאלה.';
      if (c.r > 0) return 'הרווחת, אבל המדד הרוויח יותר. לכן מודדים מול המדד ולא מול אפס.';
      return 'חצי שנה בלי תוצאה. הכסף משתחרר ועובר הלאה.';
    }
    if (e > 0) return c.w === 'stop' ? 'הסטופ נפגע, אבל המדד ירד באותם ימים עוד יותר.' : 'פוספס רווח. זה המחיר של זהירות, ואין טעם לרדוף אחרי מה שכבר זז.';
    return c.w === 'stop' ? 'ויתור טוב: ההפסד נחסך והכסף נשאר במדד.' : 'ויתור טוב: הכסף הרוויח יותר במדד.';
  }
  function viewCase() {
    const { c, act, animate } = state.sheet, m = mem(), e = edge(c);
    const shown = act ? m.set : m.set + 1, x = c.x || {}, days = bank.days || 126;
    const dots = Array.from({ length: SET }, (_, i) => `<i class="${m.last[i] || ''}${!act && i === m.last.length ? ' cur' : ''}"></i>`).join('');
    const done = act && m.set >= SET;
    const pc = (v) => (v / c.e) * 100;                 // percent of the purchase price, so the scale is round
    const chart = chartSlot('tchart', { trade: true, wide: true, past: c.c.map(pc), future: act ? c.f.map(pc) : null, days: Math.round(days / (bank.step || 1)), entry: 100, stop: 100 * (1 - c.stop),
      stopText: LRM + pct(-c.stop, 0), openText: act ? '' : 'בלי תקרה', height: 270, animate, fmtY: (t) => (Math.abs(t - 100) < 1e-9 ? 'קנייה' : pct(t / 100 - 1, 0, true)),
      xl: ['לפני חצי שנה', 'קנייה', 'אחרי חצי שנה'], label: 'גרף של מניה אמיתית מהעבר, בלי השם' });
    const facts = [['עלתה בחצי שנה', pct(x.mom, 0, true)], ['מתחת לשיא השנתי', pct(x.dist, 0)], ['תנודה ביום רגיל', pct(x.atr, 1)], ['המדד ב־3 חודשים', pct(x.spy, 0, true)]];
    const head = act === 'in' ? `קנית: ${N(P(e))} מול המדד` : e > 0 ? `ויתרת על ${N(pct(e, 1))} מעל המדד` : `ויתרת וחסכת ${N(pct(-e, 1))} מול המדד`;
    const good = act === 'in' ? e > 0 : e <= 0;
    return `<div class="sheet-bar"><div class="topbar-in"><button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button><div class="brand"><h1>${act ? 'מה קרה באמת' : 'מניה או מדד?'}</h1></div><span class="muted small" style="color:var(--glass-muted)">${N(Math.min(SET, shown))} מתוך ${N(SET)}</span></div></div>
      <section class="glass" style="padding-bottom:12px">${chart}<div class="dots10" aria-hidden="true">${dots}</div></section>
      <div class="sheet-in">
        ${act ? `<div class="verdict ${good ? 'good' : 'bad'}">${head}</div>
          <p style="margin:0">המניה ${N(P(c.r))}, ${c.w === 'stop' ? `נעצרה בסטופ אחרי ${N(c.k)} ימי מסחר` : 'נמכרה אחרי חצי שנה'}. המדד באותם ימים ${N(P(c.s))}. ${note(c, act)}</p>
          <p class="small" style="margin:0">זו הייתה <b><bdi>${esc(c.n || c.t)}</bdi></b> (${N(c.t)}), ${N(dmy(c.d))}. ${c.p ? 'השיטה של הרדאר הייתה בוחרת בה.' : 'השיטה של הרדאר לא הייתה בוחרת בה.'}</p>
          ${done ? summary(m) : '<button class="btn" data-act="case-next">המקרה הבא</button>'}`
        : `<div class="case-facts">${facts.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
          <p class="muted small" style="margin:0">מניה אמיתית מהעבר, בלי השם. הכסף יכול להיכנס אליה לחצי שנה עם סטופ, או להישאר בקרן על המדד.</p>
          <div class="choice"><button class="btn go" data-act="case-in">קונה את המניה</button><button class="btn no" data-act="case-out">נשאר במדד</button></div>`}
      </div>`;
  }
  function board(m) {
    const cell = (x, l) => { const v = m.n ? x / m.n : 0; return `<div><b class="${tone(v)}">${P(v)}</b>${l}</div>`; };
    return `<div class="score3">${cell(m.sum, 'אתה')}${cell(m.sys, 'השיטה')}${cell(m.all, 'מי שקונה הכול')}</div>`;
  }
  // the mirror: in which kind of stocks my own choices did well
  function mirror(m) {
    const [a, b] = [m.calm, m.wild], out = [];
    if (a[0] >= 5) out.push(`קנית ${N(a[0])} מניות רגועות: ${N(P(a[1] / a[0]))} בממוצע מול המדד.`);
    if (b[0] >= 5) out.push(`קנית ${N(b[0])} מניות סוערות: ${N(P(b[1] / b[0]))} בממוצע.`);
    if (m.n >= 20 && m.inN / m.n > 0.7) out.push('אתה קונה כמעט הכול. הרווח בא מהוויתורים.');
    if (m.n >= 20 && m.inN / m.n < 0.15) out.push('אתה כמעט לא קונה. זה בסדר: רוב הכסף אמור להישאר במדד.');
    return out.length ? `<p class="small" style="margin:0">${out.join(' ')}</p>` : '';
  }
  function summary(m) {
    return `<section class="card stack" style="gap:10px"><h3>סוף הסבב: ${N(P(m.setSum / SET))} להחלטה, מול המדד</h3>
      <p class="small" style="margin:0">מתחילת התרגול, ממוצע ל־${N(m.n)} החלטות:</p>${board(m)}${mirror(m)}
      <p class="small" style="margin:0">${m.n < 100 ? 'ההפרשים כאן הם בעיקר מזל. אחרי 100 החלטות הם מתחילים להגיד משהו.' : m.sum >= m.sys ? 'הבחירות שלך לפני השיטה. בדוק אם זה מחזיק גם בסבבים הבאים.' : 'השיטה הפשוטה לפניך. ברוב המקרים הסיבה היא מניות סוערות שנראו מבטיחות.'}</p>
      <div class="s-actions"><button class="btn" data-act="close">מספיק להיום</button><button class="btn ghost" data-act="case-more">עוד סבב</button></div></section>`;
  }

  // ------------------------------------------------------------------ lessons
  const svg = (body, box = '0 0 330 150') => `<svg viewBox="${box}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const C = { line: '#86d4eb', soft: '#3d8ba3', amber: '#ffc44d', good: '#4fd39a', bad: '#ff8675', ink: '#e6f3f7' };
  const L = [
    { id: 'stop', name: 'הסטופ הוא המא״ז שלך', sub: 'הוא לא מונע תקלה, הוא מנתק בזמן',
      icon: '<rect x="13" y="6" width="22" height="36" rx="3"/><path d="M19 15h10M24 20v8"/><rect x="20" y="20" width="8" height="11" rx="1.5" fill="currentColor" stroke="none"/><path d="M18 36h12"/>',
      art: () => svg(`<path d="M12 60C40 44 58 74 84 52S126 30 150 46s28 44 52 50" stroke="${C.line}" stroke-width="3"/><path d="M12 98H318" stroke="${C.bad}" stroke-width="2" stroke-dasharray="6 6"/><rect x="190" y="78" width="26" height="40" rx="4" fill="#0a2a38" stroke="${C.amber}" stroke-width="2.4"/><path d="M203 88v18M196 97h14" stroke="${C.amber}" stroke-width="2.4"/><path d="M216 98c24 8 36 26 60 38" stroke="${C.soft}" stroke-width="2.4" stroke-dasharray="3 7"/><text x="230" y="90" fill="${C.bad}" stroke="none" font-size="14" font-family="Rubik">כאן יוצאים</text>`),
      body: `<p>מא״ז לא מונע קצר. הוא מנתק לפני שהכבל נשרף. הסטופ עושה אותו דבר לעסקה: הוא לא מונע הפסד, הוא קובע מראש כמה גדול הוא יהיה.</p>
        <p>קרוב מדי, והוא קופץ סתם, כמו מא״ז קטן על מנוע. זה לא רק משל: בבדיקה על 14 שנים סטופ קרוב היה היציאה הגרועה ביותר, בכל השיטות. לכן הסטופ של הרדאר רחוק, 5 תנודות יומיות מתחת למחיר.</p>
        <p>מכניסים אותו כפקודה אצל הברוקר ביום הקנייה, כי באמצע ירידה קשה ללחוץ ביד.</p>
        <p>מה הוא לא עושה: אם המניה נפתחת בבוקר הרבה מתחת אליו, המכירה תהיה במחיר הפתיחה. לכן יש גם גבול לכמות.</p>`,
      q: ['המניה ירדה וכמעט נוגעת בסטופ. מה עושים?', ['משאירים אותו במקום', 'מורידים אותו קצת, שיהיה לה אוויר', 'קונים עוד, עכשיו זול'], 0, 'הסטופ נקבע כשהראש היה קר. אם הרעיון נכון, הוא לא צריך עזרה.'] },
    { id: 'size', name: 'הכמות היא חתך הכבל', sub: 'בוחרים לפי העומס, לא לפי התחושה',
      icon: '<circle cx="24" cy="24" r="16"/><circle cx="18" cy="20" r="4.5"/><circle cx="30" cy="20" r="4.5"/><circle cx="24" cy="30" r="4.5"/>',
      art: () => svg(`<circle cx="80" cy="75" r="44" stroke="${C.line}" stroke-width="3"/><circle cx="80" cy="75" r="30" fill="${C.amber}" stroke="none" opacity=".9"/><circle cx="215" cy="75" r="26" stroke="${C.line}" stroke-width="3"/><circle cx="215" cy="75" r="13" fill="${C.amber}" stroke="none" opacity=".9"/><text x="80" y="142" text-anchor="middle" fill="${C.ink}" stroke="none" font-size="14" font-family="Rubik">מניה רגועה</text><text x="215" y="142" text-anchor="middle" fill="${C.ink}" stroke="none" font-size="14" font-family="Rubik">מניה סוערת</text>`),
      body: `<p>כבל בוחרים לפי הזרם. כמות מניות בוחרים לפי המרחק לסטופ: כמה כסף מוכנים להפסיד בעסקה, חלקי המרחק מהמחיר לסטופ.</p><p>ככה מניה סוערת, עם סטופ רחוק, מקבלת פחות כסף, וכל עסקה מסכנת אותו סכום. ומעל הכול יש מפסק ראשי: לא יותר מ־5% מהתיק במניה אחת. מי ששומר על זה שורד עשר טעויות ברצף.</p>`,
      demo: 'size', q: ['לאחת סטופ של 20%, לשנייה של 40%. באותו סיכון, איפה שמים יותר כסף?', ['בראשונה, פי 2', 'בשנייה, היא תעלה יותר', 'אותו סכום בשתיהן'], 0, 'אותו הפסד אפשרי, מרחק קטן פי 2, ולכן פי 2 כסף.'] },
    { id: 'ratio', name: 'מספיק לצדוק בפחות מחצי', sub: 'אם הזכיות גדולות מההפסדים',
      icon: '<path d="M24 8v32M12 40h24M10 16h28"/><path d="M10 16l-5 11h10zM38 16l-5 11h10z"/>',
      art: () => svg(`<rect x="70" y="16" width="70" height="86" fill="${C.good}" opacity=".32" stroke="none"/><rect x="190" y="102" width="70" height="39" fill="${C.bad}" opacity=".45" stroke="none"/><path d="M30 102h270" stroke="${C.ink}" stroke-width="2"/><text x="105" y="66" text-anchor="middle" fill="${C.good}" stroke="none" font-size="18" font-weight="700" font-family="B612">+28%</text><text x="225" y="128" text-anchor="middle" fill="${C.ink}" stroke="none" font-size="18" font-weight="700" font-family="B612">-13%</text><text x="105" y="122" text-anchor="middle" fill="${C.ink}" stroke="none" font-size="13" font-family="Rubik">47% זכיות</text><text x="225" y="92" text-anchor="middle" fill="${C.ink}" stroke="none" font-size="13" font-family="Rubik">53% הפסדים</text>`),
      body: `<p>בבדיקה על 14 שנים השיטה של הרדאר הפסידה ביותר ממחצית העסקאות, ובכל זאת הרוויחה: זכייה ממוצעת הייתה +28%, הפסד ממוצע −13%.</p><p>לכן אין לה יעד. יעד קרוב חותך את הזכיות הגדולות, ואז לא נשאר מה שישלם על ההפסדים. החלק הקשה הוא לא למכור מוקדם.</p>`,
      demo: 'ratio', q: ['המניה עלתה 13% בחודש הראשון. לפי התוכנית נשארו עוד 5 חודשים. מה עושים?', ['נשארים לפי התוכנית', 'מוכרים, רווח ביד', 'מוכרים ומחכים לירידה'], 0, 'אם מוכרים כל זכייה ב־13%, ב־47% הצלחה יוצאים בהפסד קטן.'] },
    { id: 'luck', name: 'רצף הפסדים הוא לא תקלה', sub: 'גם שיטה טובה נראית שבורה לפעמים',
      icon: '<rect x="8" y="8" width="32" height="32" rx="5"/><circle cx="17" cy="17" r="2.4" fill="currentColor"/><circle cx="31" cy="31" r="2.4" fill="currentColor"/><circle cx="24" cy="24" r="2.4" fill="currentColor"/><circle cx="31" cy="17" r="2.4" fill="currentColor"/><circle cx="17" cy="31" r="2.4" fill="currentColor"/>',
      art: () => svg(`<path d="M14 90l22-14 20 18 22-20 20 34 22-26 20 22 22-40 22 12 20-30 24 10 22-34 24 8 24-18" stroke="${C.line}" stroke-width="3"/><path d="M14 90l22 8 20 10 22-6 20 14 22-10 20 8 22-24 22 6 20-10 24 12 22-20 24 6 24-6" stroke="${C.soft}" stroke-width="2.4" stroke-dasharray="5 6"/>`),
      body: `<p>שיטה שמצליחה ב־47% מהעסקאות תפסיד 5 פעמים ברצף כמעט בכל 100 עסקאות. מי שלא יודע את זה מחליף שיטה בדיוק ברגע הלא נכון.</p><p>לכן שופטים שיטה רק אחרי עשרות תוצאות, ולכן הנורות במסך התוצאות מחכות חצי שנה.</p>`,
      demo: 'luck', q: ['5 הפסדים ברצף בשיטה שמצליחה ב־47%. מה עושים?', ['ממשיכים באותה כמות עד שיש מספיק תוצאות', 'מכפילים את הכמות כדי להחזיר', 'עוברים מיד לשיטה אחרת'], 0, 'להכפיל אחרי הפסד זו הדרך המהירה ביותר לאבד תיק.'] },
    { id: 'hole', name: 'ירידה של 50% צריכה עלייה של 100%', sub: 'למה קודם כול לא מפסידים הרבה',
      icon: '<path d="M6 12h12l6 24 6-14h12"/><path d="M36 16l6 6-6 6"/>',
      art: () => svg(`<path d="M16 34h84l44 88 60-60 34-24 36-14" stroke="${C.line}" stroke-width="3"/><path d="M16 34h298" stroke="${C.ink}" stroke-width="1.5" stroke-dasharray="4 6"/><text x="106" y="96" text-anchor="end" fill="${C.bad}" stroke="none" font-size="17" font-weight="700" font-family="B612">-50%</text><text x="212" y="92" fill="${C.good}" stroke="none" font-size="17" font-weight="700" font-family="B612">+100%</text>`),
      body: `<p>מי שירד מ־100 ל־50 צריך להכפיל את עצמו רק כדי לחזור לאפס. ככל שהבור עמוק יותר, הטיפוס נהיה תלול יותר.</p><p>זו הסיבה לכל הזהירות פה: אחוז אחד לעסקה, סטופ מראש, ופיזור.</p>`,
      demo: 'hole', q: ['התיק ירד 20%. כמה הוא צריך לעלות כדי לחזור?', ['25%', '20%', '40%'], 0, '80 כפול 1.25 זה 100.'] },
    { id: 'rcd', name: 'לא מגשרים על הפחת', sub: 'הטעות שמוחקת הכי הרבה תיקים',
      icon: '<rect x="8" y="10" width="32" height="28" rx="3"/><path d="M16 24h5l3-6 3 12 2-6h4"/><path d="M8 6c8-4 24-4 32 0" stroke-dasharray="3 4"/>',
      art: () => svg(`<rect x="120" y="42" width="90" height="70" rx="6" fill="#0a2a38" stroke="${C.line}" stroke-width="2.6"/><circle cx="146" cy="77" r="9" stroke="${C.amber}" stroke-width="2.6"/><path d="M172 66v24M184 66v24" stroke="${C.line}" stroke-width="2.6"/><path d="M20 77h100M210 77h100" stroke="${C.line}" stroke-width="3"/><path d="M96 77C96 8 234 8 234 77" stroke="${C.bad}" stroke-width="3" stroke-dasharray="7 6"/><path d="M152 6l26 26M178 6l-26 26" stroke="${C.bad}" stroke-width="4"/>`),
      body: `<p>כשפחת קופץ, חשמלאי מחפש את התקלה. הוא לא מגשר עליו כדי שהאור יחזור.</p><p>במסחר גישור נראה ככה: להוריד את הסטופ כי המחיר התקרב אליו, לקנות עוד בירידה כדי "למצע", או להחזיק "רק עד שתחזור". כל אחד מאלה הופך הפסד קטן ומתוכנן להפסד בלי גבול.</p>`,
      q: ['מה מאלה הוא גישור על הפחת?', ['לבטל את הסטופ כי מחר יש דוח', 'לצאת בסטופ ולהמשיך הלאה', 'לא להיכנס לפני דוח'], 0, 'אם מפחדים מהדוח, יוצאים לפניו. לא מורידים את ההגנה.'] },
    { id: 'phases', name: 'איזון פאזות', sub: 'שלוש מניות מאותו ענף הן פאזה אחת',
      icon: '<path d="M6 24c4-10 8-10 12 0s8 10 12 0 8-10 12 0"/><path d="M6 14c4-6 8-6 12 0s8 6 12 0 8-6 12 0M6 34c4-6 8-6 12 0s8 6 12 0 8-6 12 0" opacity=".55"/>',
      art: () => svg(`<path d="M14 75c26-60 50-60 76 0s50 60 76 0 50-60 76 0 50 60 74 0" stroke="${C.amber}" stroke-width="3"/><path d="M14 45c30 80 56 80 82 14s46-54 70 4 52 62 78 0 48-46 72-6" stroke="${C.line}" stroke-width="3"/><path d="M14 108c22-36 44-20 66-54s52-34 74 12 50 60 76 26 54-54 86-12" stroke="${C.good}" stroke-width="3"/>`),
      body: `<p>לוח עם כל העומס על פאזה אחת נופל ראשון. גם תיק: שלוש מניות שבבים נופלות ביחד באותו יום רע, אז זה בעצם עסקה אחת גדולה.</p><p>הרדאר בוחר עד 3 מניות מאותו ענף. לפני שקונים בודקים גם מה כבר יש בתיק.</p>`,
      q: ['יש לך כבר 3 מניות שבבים, והרדאר מציע עוד אחת. מה עושים?', ['מוותרים, או מחליפים אחת מהן', 'קונים, הענף חזק', 'קונים חצי כמות מכולן'], 0, 'עוד מניה מאותו ענף מגדילה את אותו סיכון.'] },
    { id: 'grid', name: 'המדד הוא רשת החשמל', sub: 'לפני שבונים גנרטור, בודקים כמה עולה הרשת',
      icon: '<path d="M24 6l-9 36M24 6l9 36M14 18h20M10 28h28M18 30l12 10M30 30L18 40"/>',
      art: () => svg(`<path d="M60 16L40 134M60 16l20 118M36 46h48M28 78h64M47 92l28 34M73 92l-28 34" stroke="${C.line}" stroke-width="3"/><path d="M92 46c60 26 110 26 170 8" stroke="${C.soft}" stroke-width="2.4"/><rect x="248" y="60" width="54" height="60" rx="4" stroke="${C.amber}" stroke-width="3"/><path d="M279 72l-12 20h14l-8 18" stroke="${C.amber}" stroke-width="3"/>`),
      body: `<p>S&amp;P 500 הוא הרשת: קרן אחת של 500 חברות, כמעט בלי עלות ובלי עבודה. גנרטור פרטי שווה רק אם הוא זול יותר לאורך זמן.</p><p>גם מקצוענים מתקשים: ב־2025, 79% מהקרנות המנוהלות של חברות אמריקאיות גדולות פיגרו אחרי המדד (דוח SPIVA). לכן כל המדידות פה הן מול S&amp;P 500 ולא מול אפס.</p><p>גם הגנרטור שלך נבדק: ב־14 שנים השיטה של הרדאר הרוויחה 16.2% בשנה והמדד 14.8%. אחרי מס ישראלי ההפרש נעלם. לכן הבסיס הוא הרשת, והגנרטור קטן.</p>`,
      q: ['הבחירות שלי עלו 8% השנה, והמדד עלה 14%. הצלחתי?', ['לא, הרשת הייתה עדיפה', 'כן, הרווחתי כסף', 'תלוי כמה עסקאות עשיתי'], 0, 'אותו כסף בקרן מדד היה מרוויח יותר, בלי עבודה ובלי סיכון של מניה בודדת.'] },
    { id: 'cost', name: 'עמלות הן מפל מתח', sub: 'קטן בכל מטר, גדול בסוף הקו',
      icon: '<path d="M6 14h36M6 14l36 18M42 14v18"/><path d="M14 40h20"/>',
      art: () => svg(`<path d="M16 40h298" stroke="${C.ink}" stroke-width="1.5" stroke-dasharray="4 6"/><path d="M16 40l60 8 60 14 60 12 60 18 58 20" stroke="${C.amber}" stroke-width="3"/><path d="M314 44v64" stroke="${C.bad}" stroke-width="2.4"/><path d="M308 50l6-8 6 8M308 102l6 8 6-8" stroke="${C.bad}" stroke-width="2.4"/>`),
      body: `<p>בכל קנייה ומכירה נעלם קצת: עמלה, הפרש בין מחיר הקנייה למכירה, המרת שקלים לדולרים. פעם אחת זה כלום. במאה עסקאות זה כבר תוצאה של שנה.</p><p>ויש מפל גדול יותר: בישראל משלמים בדרך כלל 25% מס על הרווח הריאלי, בכל מכירה. מי שמחזיק קרן שנים משלם רק בסוף, ובינתיים גם כסף המס עובד בשבילו. מי שמוכר כל חצי שנה משלם בדרך.</p>`,
      demo: 'cost', q: ['20 עסקאות בשנה, כל אחת 10% מהתיק, ועלות של 0.5% הלוך ושוב. כמה זה מהתיק?', ['1%', '0.5%', '10%'], 0, '20 כפול 10% כפול 0.5% זה 1% מהתיק בשנה.'] },
    { id: 'log', name: 'יומן הוא דוח בדיקה', sub: 'מודדים וכותבים לפני שסוגרים את הלוח',
      icon: '<path d="M12 6h18l8 8v28H12z"/><path d="M18 20h14M18 27h14M18 34h8"/>',
      art: () => svg(`<rect x="96" y="12" width="136" height="126" rx="5" stroke="${C.line}" stroke-width="3"/><path d="M212 40h-52M212 64h-52M212 88h-52M212 112h-30" stroke="${C.soft}" stroke-width="4"/><path d="M116 40l7 7 13-14M116 64l7 7 13-14M116 88l7 7 13-14" stroke="${C.good}" stroke-width="3.4"/>`),
      body: `<p>לפני קנייה כותבים שלוש שורות: למה, איפה הסטופ, ומה ישכנע אותי שטעיתי. אחרי חודש קוראים שוב. בלי יומן זוכרים רק את ההצלחות.</p><p>באפליקציה זה קיים: בכל מניה יש "הדעה שלך", והיא בודקת אחר כך מי צדק, אתה או הרדאר.</p>`,
      q: ['מתי כותבים את הסיבה לקנייה?', ['לפני הקנייה', 'אחרי שרואים מה קרה', 'רק אם העסקה הפסידה'], 0, 'אחרי שיודעים את התוצאה, הסיבה תמיד נראית ברורה.'] },
  ];
  const demo = { size: 30, ratio: 47, win: 28, hole: 30, trades: 56, cost: 0.4, luck: null };
  const LOSS = 12.8;                 // the average loss of the study, in percent
  // results of real trades from the practice cases, for the luck demo: 100 trades, 5% of the account in each
  const pool = () => (bank ? bank.cases.filter((c) => c.p).map((c) => c.r) : []);
  function runLuck() {
    const p = pool(); if (p.length < 20) return null;
    let x = 0, streak = 0, worst = 0, peak = 0, dd = 0; const v = [0];
    for (let i = 0; i < 100; i++) { const r = p[Math.floor(Math.random() * p.length)]; x += r * 0.05; v.push(x); streak = r <= 0 ? streak + 1 : 0; worst = Math.max(worst, streak); peak = Math.max(peak, x); dd = Math.max(dd, peak - x); }
    return { v, worst, dd, end: x };
  }
  function demoHTML(k) {
    const z = mySizing(), rng = (key, min, max, step, val, label) => `<label class="small" for="dm-${key}">${label}</label><input type="range" id="dm-${key}" data-demo="${key}" min="${min}" max="${max}" step="${step}" value="${val}">`;
    const money = (x) => N(`${Math.round(x).toLocaleString('en-US')}$`);
    if (k === 'size') {
      const lose = z.account * z.risk / 100, put = lose / (demo.size / 100), cap = z.account * z.maxPos / 100;
      return `<div class="card demo">${rng('size', 10, 50, 1, demo.size, `המרחק לסטופ: ${N(pct(demo.size / 100))}`)}<div class="demo-out">תיק של ${money(z.account)}, מוכנים להפסיד ${money(lose)}: שמים במניה <b>${money(Math.min(put, cap))}</b>${put > cap ? ` (הגבול: ${N(`${z.maxPos}%`)} מהתיק למניה אחת)` : ''}.</div></div>`;
    }
    if (k === 'ratio') {
      const p = demo.ratio / 100, ev = (p * demo.win - (1 - p) * LOSS) / 100;
      return `<div class="card demo">${rng('ratio', 20, 80, 1, demo.ratio, `מצליחות: ${N(pct(p))} מהעסקאות`)}${rng('win', 5, 40, 1, demo.win, `זכייה ממוצעת: ${N(`+${demo.win}%`)}`)}<div class="demo-out">כשהפסד ממוצע הוא ${N(`-${LOSS}%`)}: <b class="num ${ev > 0 ? 'up' : 'down'}">${P(ev)}</b> לעסקה. כדי לא להפסיד צריך להצליח ב־${N(pct(LOSS / (LOSS + demo.win)))}.</div></div>`;
    }
    if (k === 'hole') {
      const d = demo.hole / 100;
      return `<div class="card demo">${rng('hole', 5, 90, 5, demo.hole, `הירידה: ${N(pct(-d))}`)}<div class="demo-out">כדי לחזור צריך לעלות <b class="num up">${pct(1 / (1 - d) - 1, 0, true)}</b>.</div></div>`;
    }
    if (k === 'cost') {
      const y = demo.trades * (z.maxPos / 100) * (demo.cost / 100);
      return `<div class="card demo">${rng('trades', 5, 250, 5, demo.trades, `עסקאות בשנה: ${N(demo.trades)}`)}${rng('cost', 0.1, 1.5, 0.1, demo.cost, `עלות הלוך ושוב: ${N(pct(demo.cost / 100, 1))}`)}<div class="demo-out">כשכל עסקה היא ${N(`${z.maxPos}%`)} מהתיק: <b class="num down">${pct(-y, 1)}</b> מהתיק בשנה, לפני שהרווחת משהו.</div></div>`;
    }
    if (k === 'luck') {
      if (!demo.luck) demo.luck = runLuck();
      const u = demo.luck;
      if (!u) return '';
      return `<div class="card demo"><div class="small">100 עסקאות אמיתיות של השיטה בסדר אקראי, 5% מהתיק בכל אחת:</div>${chartSlot('chart', { series: [{ v: u.v, color: 'var(--accent)', area: false }], height: 150, tip: false, fmtY: (t) => pct(t, 0), fmtX: (i) => String(i), label: 'רווח מצטבר ב־100 עסקאות' })}
        <div class="demo-out">סיום: <b class="num ${u.end > 0 ? 'up' : 'down'}">${P(u.end, 0)}</b>. רצף ההפסדים הארוך: <b>${N(u.worst)}</b>. הירידה הגדולה בדרך: <b class="num down">${pct(-u.dd, 0)}</b>.</div>
        <p class="muted small" style="margin:0">במציאות מניות יורדות ביחד, ולכן הבור עמוק יותר: 33% בבדיקה של 14 שנים.</p><button class="btn small ghost" data-act="luck-again">סדר אחר</button></div>`;
    }
    return '';
  }
  function openLesson(id) {
    const had = !!state.sheet;
    state.sheet = { kind: 'lesson', id, pick: null };
    renderSheet(); pushSheet(had);
  }
  function viewLesson() {
    const sh = state.sheet, k = L.findIndex((x) => x.id === sh.id), l = L[k], nx = L[k + 1];
    const [q, opts, ok, why] = l.q;
    const order = sh.order || (sh.order = opts.map((_, i) => i).sort(() => Math.random() - 0.5));
    return `<div class="sheet-bar"><div class="topbar-in"><button class="icon-btn" data-act="close" aria-label="חזרה">${ICON.back}</button><div class="brand"><h1>${l.name}</h1></div></div></div>
      <section class="glass lesson-art">${l.art()}</section>
      <div class="sheet-in"><div class="lesson-body">${l.body}</div>${l.demo ? demoHTML(l.demo) : ''}
        <section class="quiz"><h3 class="h2">${q}</h3>${order.map((i) => `<button class="btn ghost${sh.pick === null ? '' : i === ok ? ' right' : i === sh.pick ? ' wrong' : ''}" data-act="quiz" data-i="${i}" ${sh.pick === null ? '' : 'disabled'}>${opts[i]}</button>`).join('')}
          ${sh.pick === null ? '' : `<p style="margin:2px 0 0" aria-live="polite"><b>${sh.pick === ok ? 'נכון.' : 'לא מדויק.'}</b> ${why}</p>`}</section>
        ${sh.pick !== null && nx ? `<button class="btn" data-act="lesson" data-id="${nx.id}">הבא: ${nx.name}</button>` : ''}</div>`;
  }

  // ------------------------------------------------------------------ the tab
  function view() {
    load();
    const m = mem(), left = L.filter((l) => !m.done[l.id]).length;
    const top = bank === false ? '<p class="muted" style="margin:0">המקרים לתרגול יגיעו עם העדכון הבא.</p>'
      : `${m.n ? `<div class="muted small">ממוצע להחלטה, מול המדד</div>${board(m)}` : ''}<p style="margin:0;font-size:15px">${m.n ? `אחרי ${N(m.n)} החלטות. קנית ${N(m.inN)}, ומהן ${N(m.beatN)} הקדימו את המדד.` : 'גרף של מניה אמיתית מהעבר, בלי השם. מחליטים אם לקנות או להשאיר את הכסף במדד, ואז רואים מה קרה באמת. עשר החלטות בסבב, בלי כסף.'}</p>
        <button class="btn" data-act="case-start" ${bank ? '' : 'disabled'}>${m.set > 0 && m.set < SET ? `המשך את הסבב (${m.set} מתוך ${SET})` : m.n ? 'סבב חדש' : 'התחל לתרגל'}</button>`;
    return `<section class="glass bleed" style="padding:16px 14px 18px"><div class="stack" style="gap:12px;max-width:652px;margin:0 auto"><h2 class="h2">מניה או מדד?</h2>${top}</div></section>
      <div class="stack">${myTrades()}
        <div class="section-title"><h2>עשרה כללים ששומרים על התיק</h2><span class="muted small">${left ? `נשארו ${N(left)}` : 'סיימת'}</span></div>
        <div class="lessons">${L.map((l) => `<button class="lesson-row" data-act="lesson" data-id="${l.id}"><svg viewBox="0 0 48 48" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent)" aria-hidden="true">${l.icon}</svg><span class="grow" style="flex:1;min-width:0"><b>${l.name}</b><span class="nm">${l.sub}</span></span>${m.done[l.id] ? '<span class="done">נלמד</span>' : '<span class="chev" aria-hidden="true">›</span>'}</button>`).join('')}</div></div>`;
  }
  function act(a, el) {
    if (a === 'case-start') openCase(true);
    else if (a === 'case-next' || a === 'case-more') { if (a === 'case-more') { const m = mem(); m.set = 0; m.setSum = 0; m.last = []; keep(m); } openCase(false); }
    else if (a === 'case-in') decide('in');
    else if (a === 'case-out') decide('out');
    else if (a === 'lesson') openLesson(el.dataset.id);
    else if (a === 'quiz') { const m = mem(); state.sheet.pick = +el.dataset.i; m.done[state.sheet.id] = 1; keep(m); renderSheet(true); }
    else if (a === 'luck-again') { demo.luck = runLuck(); renderSheet(true); }
    else return false;
    return true;
  }
  function input(el) {
    if (!el.dataset || !el.dataset.demo) return false;
    demo[el.dataset.demo] = +el.value;
    const box = el.closest('.demo'), l = L.find((x) => state.sheet && x.id === state.sheet.id);
    if (!box || !l) return true;
    const t = document.createElement('div'); t.innerHTML = demoHTML(l.demo);
    // only the texts change, so the finger keeps holding the slider
    box.querySelectorAll('label').forEach((x, i) => { x.innerHTML = t.querySelectorAll('label')[i].innerHTML; });
    box.querySelector('.demo-out').innerHTML = t.querySelector('.demo-out').innerHTML;
    return true;
  }
  return { view, viewCase, viewLesson, act, input, load, LESSONS: L.length, decisions: () => mem().n };
};
