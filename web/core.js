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
  let leaveTimer = null, toastTimer = null, undoFn = null, answer = null;
  function settle(value) { const f = answer; answer = null; if (f) f(value); }      // a confirm or a question that is still open

  window.UI = {
    appear, leave,
    // The player slides up over whatever is there. "done" runs when it has slid away again.
    showView(id, done) {
      const p = $('player');
      clearTimeout(leaveTimer); p.classList.remove('leaving');
      if (id === 'player') p.classList.add('on');
      else if (p.classList.contains('on')) { p.classList.add('leaving'); leaveTimer = setTimeout(() => { p.classList.remove('on', 'leaving'); UI.onLayers(); if (done) done(); }, 320); }
      UI.onLayers();
    },
    // Full pages (videos, tabs, settings …) slide in over the browser.
    openPage(id) { const el = $(id); clearTimeout(going.get(el)); el.classList.remove('out'); el.classList.add('on'); UI.onLayers(); },
    closePage(id) {
      const el = $(id); if (!el.classList.contains('on') || el.classList.contains('out')) return;
      el.classList.add('out'); going.set(el, setTimeout(() => { el.classList.remove('on', 'out'); UI.onLayers(); }, 300));
    },
    pageOpen: id => $(id).classList.contains('on') && !$(id).classList.contains('out'),
    onLayers() {},                             // the browser hooks in here to know when something covers the website
    openUrl(url) { Native.call('openExternal', { url }); },   // the browser replaces this with "open in a new tab"
    openSheet(id) {
      sheets().forEach(s => { if (s.id === id) appear(s); else { clearTimeout(going.get(s)); s.classList.remove('out'); s.hidden = true; } });
      appear($('dim')); UI.onLayers();
    },
    closeSheets() { sheets().forEach(s => leave(s, 280)); leave($('dim'), 280); settle(null); $('askInput').blur(); UI.onLayers(); },
    sheetOpen: () => !$('dim').hidden && !$('dim').classList.contains('out'),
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
  $('dim').onclick = UI.closeSheets;
  document.querySelectorAll('[data-a=cancel]').forEach(b => { b.onclick = UI.closeSheets; });
  $('toastUndo').onclick = () => { leave($('toast'), 250); if (undoFn) undoFn(); };
  document.addEventListener('touchstart', () => {}, { passive: true });   // lets buttons show their pressed look on the iPhone

  // ---------- intro: the bunny peeks up with a wink, once per app start ----------
  const screen = window.__screen || location.hash.slice(1);
  if ((!screen && !navigator.webdriver) || screen === 'intro') {            // not during the automatic tests, except the one that looks at it
    const el = $('intro'); $('introBunny').innerHTML = Bunny.winking(); el.hidden = false;
    const end = () => { clearTimeout(timer); el.classList.add('out'); setTimeout(() => { el.hidden = true; UI.onLayers(); }, 380); };
    const timer = setTimeout(end, screen ? 60000 : 1500);
    el.onclick = end;
  }
})();
