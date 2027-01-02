// Shared basics for every page of the app: saved settings, pages, sheets, toasts, the intro.
(function () {
  const $ = id => document.getElementById(id);

  // ---------- saved settings ----------
  // Kept by the iPhone side, so clearing website data never wipes them. A plain browser (testing) uses its own storage.
  const state = window.__state || null;
  window.Store = {
    get(k, d) {
      if (state) return k in state ? state[k] : d;
      try { const v = localStorage.getItem(k); return v === null ? d : v[0] === '\u0001' ? JSON.parse(v.slice(1)) : v; } catch (e) { return d; }
    },
    set(k, v) {
      if (state) { state[k] = v; Native.call('stateSet', { key: k, value: v }); return; }
      try { localStorage.setItem(k, typeof v === 'string' ? v : '\u0001' + JSON.stringify(v)); } catch (e) {}
    }
  };
  if (state && !state.moved) {                 // settings from the builds that still kept them in the page's own storage
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!(k in state)) Store.set(k, localStorage.getItem(k)); } } catch (e) {}
    Store.set('moved', true);
  }

  // ---------- things that come and go with an animation ----------
  const going = new WeakMap();
  function appear(el) { clearTimeout(going.get(el)); el.classList.remove('out'); el.hidden = false; }
  function leave(el, ms) {
    if (el.hidden || el.classList.contains('out')) return;
    el.classList.add('out'); going.set(el, setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, ms));
  }
  const sheets = () => document.querySelectorAll('.msheet');
  let leaveTimer = null, toastTimer = null, undoFn = null, answer = null, held = false, pop = null;
  function settle(value) { const f = answer; answer = null; if (f) f(value); }      // a confirm or a question that is still open

  window.UI = {
    appear, leave,
    // The player slides up over whatever is there. "done" runs when it has slid away again.
    showView(id, done) {
      const p = $('player');
      clearTimeout(leaveTimer); p.classList.remove('leaving');
      if (id === 'player') p.classList.add('on');
      else if (p.classList.contains('on')) { p.classList.add('leaving'); leaveTimer = setTimeout(() => { p.classList.remove('on', 'leaving'); UI.onLayers(); if (done) done(); }, 160); }       // as long as the leaving animation in app.css
      UI.onLayers();
    },
    // Full pages (videos, tabs, settings …) come up from below over the browser.
    openPage(id) { const el = $(id); clearTimeout(going.get(el)); el.classList.remove('out'); el.classList.add('on'); UI.onLayers(); },
    closePage(id, atOnce) {                    // atOnce: it is already out of sight (dragged away, or something grew over it)
      const el = $(id); if (!el.classList.contains('on') || el.classList.contains('out')) return;
      if (atOnce) { clearTimeout(going.get(el)); el.classList.remove('on'); UI.onLayers(); return; }
      el.classList.add('out'); going.set(el, setTimeout(() => { el.classList.remove('on', 'out'); UI.onLayers(); }, 300));
    },
    pageBack: {},                              // a page can say what "back" means for it; true = it stays (a folder went one level up)
    pageOpen: id => $(id).classList.contains('on') && !$(id).classList.contains('out'),
    onLayers() {},                             // the browser hooks in here to know when something covers the website
    openUrl(url) { Native.call('openExternal', { url }); },   // the browser replaces this with "open in a new tab"
    openSheet(id) {
      sheets().forEach(s => { if (s.id === id) appear(s); else { clearTimeout(going.get(s)); s.classList.remove('out'); s.hidden = true; } });
      const el = $(id); el.style.transform = '';
      el.classList.toggle('short', !el.classList.contains('tall') && (el.classList.contains('spring') || el.scrollHeight <= el.clientHeight + 1));   // nothing to scroll: it can be dragged down from anywhere
      appear($('dim')); UI.onLayers();
    },
    closeSheets(atOnce) {                      // atOnce: the sheet was dragged out of sight already
      sheets().forEach(s => { if (atOnce) { clearTimeout(going.get(s)); s.classList.remove('out'); s.hidden = true; } else leave(s, 280); });
      leave($('dim'), 280); settle(null); $('askInput').blur(); UI.onLayers();
    },
    sheetOpen: () => !$('dim').hidden && !$('dim').classList.contains('out'),
    hold(on) { held = on; },                   // while held, a tap beside the sheet or a drag doesn't close it (a payment is being "processed")
    // A small menu right next to what was tapped. items: [{ label, icon, lead (markup in front), on, red, tap }]
    menu(anchor, items, fromLeft) {
      UI.closeMenu(true);
      const c = document.createElement('div'), m = document.createElement('div');
      c.className = 'popc'; c.onclick = () => UI.closeMenu(); m.className = 'pop'; m.setAttribute('role', 'menu');
      items.forEach(it => {
        const b = document.createElement('button'); b.className = 'pi' + (it.red ? ' red' : '') + (it.on ? ' on' : ''); b.setAttribute('role', 'menuitem');
        b.innerHTML = (it.lead || '') + '<span class="g"></span>' + (it.icon ? I(it.icon) : ''); b.querySelector('.g').textContent = it.label;
        b.onclick = () => { UI.closeMenu(); it.tap(); }; m.appendChild(b);
      });
      m.querySelectorAll('img').forEach(i => { i.onerror = () => i.remove(); });
      document.body.append(c, m); pop = { c, m };
      const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight, below = r.bottom + 8 + h < innerHeight - 12;
      const left = Math.min(Math.max(12, fromLeft ? r.left - 6 : r.right - w), innerWidth - w - 12);
      const top = Math.max(12, Math.min(below ? r.bottom + 8 : r.top - 8 - h, innerHeight - h - 12));       // always whole on the screen
      m.style.left = left + 'px'; m.style.top = top + 'px'; m.style.transformOrigin = (r.left + r.width / 2 - left) + 'px ' + (below ? '0' : '100%');
      UI.onLayers();
    },
    closeMenu(atOnce) {
      if (!pop) return;
      const { c, m } = pop; pop = null; c.remove();
      if (atOnce) m.remove(); else { m.classList.add('out'); setTimeout(() => m.remove(), 170); }
      UI.onLayers();
    },
    menuOpen: () => !!pop,
    toast(text, undo, ms) {
      $('toastText').textContent = text; undoFn = undo || null; $('toastUndo').hidden = !undo; appear($('toast'));
      clearTimeout(toastTimer); toastTimer = setTimeout(() => leave($('toast'), 250), ms || (undo ? 6000 : 2500));
    },
    // "Are you sure?" for things that can't be undone. Resolves true only when the red button is tapped.
    confirm(title, text, yes) {
      settle(null);
      $('cTitle').textContent = title; $('cText').textContent = text; $('cYes').textContent = yes;
      UI.openSheet('confirmSheet');
      return new Promise(r => { answer = r; });
    },
    // Asks for a short text (a name). Resolves the trimmed text, or null when cancelled or left empty.
    ask(title, value, ok) {
      settle(null);
      $('askTitle').textContent = title; $('askInput').value = value || ''; $('askOk').textContent = ok;
      UI.openSheet('askSheet');
      $('askInput').focus(); $('askInput').select();           // right away, inside the tap: only then does the iPhone bring up the keyboard
      return new Promise(r => { answer = r; });
    }
  };
  $('cYes').onclick = () => { const f = answer; answer = null; UI.closeSheets(); if (f) f(true); };
  const sendAsk = () => { const f = answer, text = $('askInput').value.trim(); answer = null; UI.closeSheets(); if (f) f(text || null); };
  $('askOk').onclick = sendAsk;
  $('askInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendAsk(); });
  const userClose = () => { if (!held) UI.closeSheets(); };
  $('dim').onclick = userClose;
  document.querySelectorAll('[data-a=cancel]').forEach(b => { b.onclick = userClose; });
  $('toastUndo').onclick = () => { leave($('toast'), 250); if (undoFn) undoFn(); };
  document.addEventListener('touchstart', () => {}, { passive: true });   // lets buttons show their pressed look on the iPhone

  // ---------- taking things away with a finger ----------
  // A sheet follows the finger down; a page follows it to the right, or down by its title.
  // Past a third of the way, or with a flick, it goes; otherwise it springs back.
  let lastDrag = 0;
  function follow(el, o) {                     // o: axis 'x' or 'y', from (where the touch has to start), ok(event), keep() (true: handled, stay), done()
    let p = null;
    const size = () => o.axis === 'x' ? el.offsetWidth : el.offsetHeight;
    const put = d => { el.style.transform = d ? 'translate' + o.axis.toUpperCase() + '(' + d + 'px)' : ''; };
    (o.from || el).addEventListener('pointerdown', e => {
      if (p || e.button > 0 || e.target.closest('input') || (o.ok && !o.ok(e))) return;
      p = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, on: false, d: 0, v: 0, start: 0 };
    });
    el.addEventListener('pointermove', e => {
      if (!p || e.pointerId !== p.id) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, along = o.axis === 'x' ? dx : dy, across = Math.abs(o.axis === 'x' ? dy : dx);
      if (!p.on) {
        if (across > 12 && across > Math.abs(along)) { p = null; return; }       // going the other way: not ours
        if (along < 12 || along < across * 1.4) return;
        p.on = true; p.start = along; el.classList.remove('settle'); el.classList.add('drag');
        try { el.setPointerCapture(p.id); } catch (err) {}
      }
      const d = Math.max(0, along - p.start);
      p.v = (d - p.d) / Math.max(1, e.timeStamp - p.t); p.d = d; p.t = e.timeStamp; put(d);
    });
    const end = e => {
      if (!p || e.pointerId !== p.id) return;
      const q = p; p = null;
      if (!q.on) return;
      lastDrag = Date.now();
      const far = e.type === 'pointerup' && (q.d > size() / 3 || (q.d > 50 && q.v > 0.5)), goes = far && !(o.keep && o.keep());   // far enough, or a real flick
      el.classList.remove('drag'); el.classList.add('settle'); el.getBoundingClientRect();     // from here on the move is animated
      put(goes ? size() + 40 : 0);
      setTimeout(() => { if (goes) o.done(); el.classList.remove('settle'); el.style.transform = ''; }, 240);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  // letting go after a drag is not a tap on whatever lies under the finger
  document.addEventListener('click', e => { if (Date.now() - lastDrag < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
  const scrolls = (t, stop) => { for (; t && t !== stop; t = t.parentElement) if (t.scrollHeight > t.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(t).overflowY)) return true; return false; };
  sheets().forEach(s => {
    if (s.classList.contains('high')) return;              // the small dialog at the top has a text field and stays put
    follow(s, { axis: 'y', done: () => UI.closeSheets(true),
      ok: e => !held && (e.target.closest('.grab,.shead,.msheet>h2') ? true : s.classList.contains('short') && !scrolls(e.target, s)) });
  });
  document.querySelectorAll('.page').forEach(el => {
    if (['searchPage', 'tabsPage', 'trimPage'].includes(el.id)) return;     // typing, the tab windows and the trim handles need sideways moves themselves
    const done = () => UI.closePage(el.id, true), hd = el.querySelector('.hd');
    follow(el, { axis: 'x', keep: () => !!(UI.pageBack[el.id] && UI.pageBack[el.id]()), done });
    if (hd) follow(el, { axis: 'y', from: hd, done });
  });

  // ---------- intro: the bunny peeks up with a wink, once per app start ----------
  const screen = window.__screen || location.hash.slice(1);
  if ((!screen && !navigator.webdriver) || screen === 'intro') {            // not during the automatic tests, except the one that looks at it
    const el = $('intro'); $('introBunny').innerHTML = Bunny.winking(); el.hidden = false;
    const end = () => { clearTimeout(timer); el.classList.add('out'); setTimeout(() => { el.hidden = true; UI.onLayers(); }, 380); };
    const timer = setTimeout(end, screen ? 60000 : 1500);
    el.onclick = end;
  }
})();
