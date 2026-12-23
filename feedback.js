// Leaderboard run ticket (anticheat, 2026-11-22): the first visit of a page on a device gets a signed ticket from the Worker and
// keeps it; every score post gets it added, and the Worker only accepts scores that fit the time since that ticket.
(() => {
  'use strict';
  const LB = 'https://rooftop-leaderboard.rooftop-b71afd.workers.dev', KEY = 'lb-ticket:' + location.pathname, plain = window.fetch.bind(window);
  if (location.hostname !== 'lennify44.github.io') return;
  // the games lived under /rooftop-roulette/ until 2026-12-18: a ticket from there is still good
  const OLD = 'lb-ticket:' + location.pathname.replace('/arcade/rooftop-roulette/', '/rooftop-roulette/').replace('/arcade/', '/rooftop-roulette/');
  const stored = () => { try { return localStorage.getItem(KEY) || localStorage.getItem(OLD) || ''; } catch (e) { return ''; } };
  const load = async () => {
    const t = stored(); if (t) return t;
    try {
      const d = await (await plain(LB + '/ticket', { method: 'POST' })).json();
      if (d.ticket) { const other = stored(); if (other) return other; try { localStorage.setItem(KEY, d.ticket); } catch (e) { /* storage blocked */ } return d.ticket; }
    } catch (e) { /* offline */ }
    return '';
  };
  let ready = load();
  const ticket = async () => { const t = await ready; return t || (ready = load()); };   // the page was opened offline: ask again
  // The public board shows a hash instead of the device id. This puts the real id back into the player's own rows, so every
  // game keeps marking "my row" with r.id === profile.deviceId. The id itself never leaves the device for this.
  const ids = new Set();
  const myIds = () => {
    try { for (const k of Object.keys(localStorage)) for (const m of (localStorage.getItem(k) || '').matchAll(/"deviceId":"([a-z0-9]{8,32})"/g)) ids.add(m[1]); } catch (e) { /* storage blocked */ }
    return [...ids];
  };
  const tagOf = async (game, id) => 'p_' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lb-tag|${game}|${id}`)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
  async function mark(url, res) {
    if (!res.ok) return res;
    try {
      const d = await res.clone().json(), game = new URL(url).searchParams.get('game') || 'rooftop', mine = new Map();
      for (const id of myIds()) mine.set(await tagOf(game, id), id);
      for (const r of [...(d.alltime || []), ...(d.daily || [])]) if (mine.has(r.id)) r.id = mine.get(r.id);
      return new Response(JSON.stringify(d), { status: res.status, headers: { 'Content-Type': 'application/json' } });
    } catch (e) { return res; }
  }
  window.fetch = async (url, opt) => {
    if (typeof url !== 'string' || !url.startsWith(LB + '/scores')) return plain(url, opt);
    if (!opt || !opt.method || opt.method === 'GET') return mark(url, await plain(url, opt));
    if (opt.method !== 'POST' || typeof opt.body !== 'string') return plain(url, opt);
    try { const b = JSON.parse(opt.body); if (b.id) ids.add(b.id); b.ticket = await ticket(); opt = Object.assign({}, opt, { body: JSON.stringify(b) }); } catch (e) { /* not JSON: send as is */ }
    const res = await plain(url, opt);
    if (res.status === 403 && /ticket/.test(await res.clone().text().catch(() => ''))) { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD); } catch (e) { /* storage blocked */ } ready = load(); }   // ticket refused: get a new one for the next run
    return res;
  };
})();
// Feedback for every Lennify game: adds a "Feedback" button next to the "All games" link and on the end screen
// (a floating one where neither exists) and sends a rating plus a short text to the leaderboard Worker.
// Added to every page by build-site.py; works only on the public site (the Worker accepts only that origin).
(() => {
  'use strict';
  const URL_FB = 'https://rooftop-leaderboard.rooftop-b71afd.workers.dev/feedback';
  const PUBLIC = location.hostname === 'lennify44.github.io';
  const parts = location.pathname.split('/').filter(Boolean);
  // path is /arcade/<game>/ (the Arcade itself is /arcade/)
  const game = (parts[1] || 'arcade').replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'arcade';
  const de = /lang=de/.test(location.search) || /^de\b/i.test(navigator.language || '');
  const T = de ? {
    btn: 'Feedback', title: 'Wie findest du', sub: 'Ehrlich sein hilft. Was nervt, was fehlt, was macht Spaß?',
    rates: ['Langweilig', 'Naja', 'Okay', 'Gut', 'Mega'], ph: 'Was soll besser werden? (keine Namen oder Daten)',
    send: 'Senden', cancel: 'Schließen', thanks: 'Danke! Das landet direkt beim Entwickler.', pick: 'Erst eine Bewertung antippen.',
    fail: 'Hat nicht geklappt, versuch es gleich nochmal.', slow: 'Kurz warten, dann nochmal senden.', offline: 'Feedback geht nur auf der öffentlichen Seite:',
  } : {
    btn: 'Feedback', title: 'How is', sub: 'Be honest. What is boring, what is missing, what is fun?',
    rates: ['Boring', 'Meh', 'OK', 'Good', 'Awesome'], ph: 'What should be better? (no names or personal info)',
    send: 'Send', cancel: 'Close', thanks: 'Thanks! This goes straight to the developer.', pick: 'Tap a rating first.',
    fail: 'That did not work, try again in a moment.', slow: 'Wait a few seconds, then send again.', offline: 'Feedback only works on the public site:',
  };
  const FACES = ['1', '2', '3', '4', '5'];   // rating 1-5 (house style: no emoji)
  const name = (document.title || game).replace(/\s*[·|–-].*$/, '').trim();

  function best() {
    // a hint of how far the player got, read from the game's own profile (never personal data)
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(game) && !(game === 'rooftop-roulette' && k === 'rooftop-roulette-best')) continue;
        const v = JSON.parse(localStorage.getItem(k) || 'null');
        if (v && typeof v === 'object') { const b = v.best !== undefined ? v.best : v.score; if (typeof b === 'number') return String(b); if (b && typeof b === 'object') return JSON.stringify(b).slice(0, 40); }
      }
    } catch (e) { /* storage blocked */ }
    return '';
  }

  let host = null;
  function open() {
    if (host) return;
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      .bg{position:absolute;inset:0;background:rgba(8,9,12,.78);display:grid;place-items:center;padding:16px;font-family:"Saira Semi Condensed","Arial Narrow",system-ui,sans-serif}
      .card{color-scheme:dark;width:min(420px,100%);background:#15181e;color:#ebe7df;border:1px solid #2c313c;border-top:2px solid #f6c21c;border-radius:4px;padding:18px 18px 14px;box-shadow:0 18px 50px rgba(0,0,0,.6)}
      h2{margin:0 0 4px;font:400 24px/1.1 "Saira Stencil One",Impact,sans-serif;letter-spacing:.01em}
      p{margin:0 0 12px;font-size:15px;color:#8f939c}
      .rates{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:12px}
      .rates button{min-height:64px;border:1px solid #2c313c;border-radius:3px;background:#1b1f26;color:#ebe7df;cursor:pointer;font:700 24px "Spline Sans Mono",ui-monospace,monospace;display:grid;place-items:center;gap:2px;padding:6px 2px}
      .rates button span{font:600 10px "Saira Semi Condensed",sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#8f939c}
      .rates button[aria-pressed="true"]{border-color:#f6c21c;background:#2a2512;color:#f6c21c}
      textarea{background:#101217;color:#ebe7df;width:100%;box-sizing:border-box;min-height:84px;border:1px solid #2c313c;border-radius:3px;padding:10px;font:16px "Saira Semi Condensed",system-ui,sans-serif}
      .row{display:flex;gap:10px;justify-content:flex-end;align-items:center;margin-top:12px;flex-wrap:wrap}
      .row button{min-height:44px;padding:0 18px;border-radius:3px;font:700 14px "Saira Semi Condensed",sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer}
      .send{background:#f6c21c;color:#101217;border:1px solid #f6c21c}.cancel{background:transparent;color:#ebe7df;border:1px solid #484e5b}
      .msg{flex:1;font-size:13px;color:#8f939c;min-width:140px}
      a{color:#f6c21c}
      button:focus-visible,textarea:focus-visible{outline:3px solid #ff7a2f;outline-offset:2px}
    </style>
    <div class="bg"><div class="card" role="dialog" aria-modal="true" aria-label="Feedback">
      <h2></h2><p></p><div class="rates"></div>
      <textarea maxlength="500"></textarea>
      <div class="row"><span class="msg" aria-live="polite"></span><button class="cancel" type="button"></button><button class="send" type="button"></button></div>
    </div></div>`;
    const $ = (s) => root.querySelector(s);
    $('h2').textContent = `${T.title} ${name}?`; $('p').textContent = T.sub;
    $('textarea').placeholder = T.ph; $('.send').textContent = T.send; $('.cancel').textContent = T.cancel;
    let rating = 0;
    FACES.forEach((f, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('data-rate', String(i + 1));
      b.innerHTML = `${f}<span></span>`; b.querySelector('span').textContent = T.rates[i];
      b.addEventListener('click', () => { rating = i + 1; root.querySelectorAll('.rates button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
      $('.rates').appendChild(b);
    });
    if (!PUBLIC) { const m = $('.msg'); m.textContent = T.offline + ' '; const a = document.createElement('a'); a.href = 'https://lennify44.github.io/arcade/'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'lennify44.github.io'; m.appendChild(a); $('.send').disabled = true; }
    const close = () => { host.remove(); host = null; };
    $('.cancel').addEventListener('click', close);
    $('.bg').addEventListener('click', (e) => { if (e.target === $('.bg')) close(); });
    let busy = false;
    $('.send').addEventListener('click', async () => {
      const msg = $('.msg');
      if (!rating) { msg.textContent = T.pick; return; }
      if (busy) return; busy = true; msg.textContent = '…';
      try {
        const r = await fetch(URL_FB, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game, rating, text: $('textarea').value.trim().slice(0, 500), best: best(), lang: de ? 'de' : 'en' }) });
        if (r.ok) { msg.textContent = T.thanks; $('.send').disabled = true; setTimeout(close, 1600); }
        else msg.textContent = r.status === 429 ? T.slow : T.fail;
      } catch (e) { msg.textContent = T.fail; }
      busy = false;
    });
    // keep typing and taps inside the dialog away from the game's own controls
    for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchstart']) host.addEventListener(ev, (e) => e.stopPropagation());
    host.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(host);
    setTimeout(() => { const b = root.querySelector('.rates button'); if (b) b.focus(); }, 30);
  }

  function makeButton(likeEl) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = T.btn; b.setAttribute('data-feedback-btn', '');
    if (likeEl && likeEl.className) b.className = likeEl.className;
    else b.style.cssText = 'min-height:44px;border:0;background:none;padding:10px 0;cursor:pointer;color:inherit;font:inherit;font-weight:600;text-decoration:underline;text-underline-offset:4px';
    b.addEventListener('click', (e) => { e.stopPropagation(); open(); });
    return b;
  }
  function init() {
    let placed = 0;
    document.querySelectorAll('a[data-hub]').forEach((a) => { const scr = a.closest('section') || document.body; if (scr.querySelector('[data-feedback-btn]')) return; a.insertAdjacentElement('afterend', makeButton(a)); placed++; });
    for (const id of ['screenOver', 'screenDone', 'screenEnd']) {
      const s = document.getElementById(id); if (!s) continue;
      const row = s.querySelector('.cta-row'); if (!row || s.querySelector('[data-feedback-btn]')) continue;
      const like = row.querySelector('.link-btn') || row.querySelector('button:not(.btn)');
      row.appendChild(makeButton(like)); placed++;
    }
    document.querySelectorAll('[data-feedback]').forEach((el) => { el.addEventListener('click', open); placed++; });
    if (!placed) {
      const b = makeButton(null);
      b.style.cssText = 'position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:2147482000;min-height:44px;padding:0 16px;border:1px solid #484e5b;border-radius:3px;background:rgba(21,24,30,.92);color:#ebe7df;font:700 13px "Saira Semi Condensed","Arial Narrow",sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer';
      document.body.appendChild(b);
    }
  }
  window.lennifyFeedback = { open };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
