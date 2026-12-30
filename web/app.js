// The video list: sorting, selecting, sharing, deleting with undo, adding.
(function () {
  const $ = id => document.getElementById(id);
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  // ---------- views, sheets, toast (shared with the player) ----------
  const sheets = () => document.querySelectorAll('.msheet');
  window.UI = {
    // The list is always there; the player slides up over it. "done" runs when the player has slid away.
    showView(id, done) {
      const p = $('player');
      clearTimeout(leaveTimer); p.classList.remove('leaving');
      if (id === 'player') p.classList.add('on');
      else if (p.classList.contains('on')) { p.classList.add('leaving'); leaveTimer = setTimeout(() => { p.classList.remove('on', 'leaving'); if (done) done(); }, 320); }
    },
    openSheet(id) { sheets().forEach(s => { if (s.id === id) appear(s); else { clearTimeout(going.get(s)); s.classList.remove('out'); s.hidden = true; } }); appear($('dim')); },
    closeSheets() { sheets().forEach(s => leave(s, 280)); leave($('dim'), 280); }
  };
  let leaveTimer = null;
  const going = new WeakMap();                 // things that are playing their leaving animation
  function appear(el) { clearTimeout(going.get(el)); el.classList.remove('out'); el.hidden = false; }
  function leave(el, ms) {
    if (el.hidden || el.classList.contains('out')) return;
    el.classList.add('out'); going.set(el, setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, ms));
  }
  document.addEventListener('touchstart', () => {}, { passive: true });   // lets buttons show their pressed look on the iPhone
  $('dim').onclick = UI.closeSheets;
  document.querySelectorAll('[data-a=cancel]').forEach(b => { b.onclick = UI.closeSheets; });
  let toastTimer = null, undoFn = null;
  function toast(text, undo, ms) {
    $('toastText').textContent = text; undoFn = undo || null; $('toastUndo').hidden = !undo; appear($('toast'));
    clearTimeout(toastTimer); toastTimer = setTimeout(() => leave($('toast'), 250), ms || (undo ? 6000 : 2500));
  }
  $('toastUndo').onclick = () => { leave($('toast'), 250); if (undoFn) undoFn(); };

  // ---------- data ----------
  const SORTS = { new: ['Newest', (a, b) => b.added - a.added], old: ['Oldest', (a, b) => a.added - b.added], big: ['Biggest', (a, b) => b.size - a.size],
                  long: ['Longest', (a, b) => b.duration - a.duration], name: ['Name', (a, b) => a.name.localeCompare(b.name)] };
  let items = [], sort = load('sort', 'new'), selecting = false, tab = 'list';
  if (!SORTS[sort]) sort = 'new';
  const sel = new Set();
  const sorted = () => items.slice().sort(SORTS[sort][1]);

  const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e7 ? Math.round(b / 1e6) + ' MB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const dur = t => { t = Math.round(t || 0); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  function when(ts) {
    const d = new Date(ts * 1000), now = new Date(), day = 86400000;
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / day);
    if (days <= 0) return 'today'; if (days === 1) return 'yesterday';
    if (days < 7) return d.toLocaleDateString('en', { weekday: 'short' });
    return d.toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }

  // ---------- drawing ----------
  function render() {
    const list = sorted(), grid = $('grid');
    grid.innerHTML = list.map(v => '<button class="v' + (sel.has(v.id) ? ' sel' : '') + '" data-id="' + v.id + '"><div class="th"><span class="chk">' + I('check', 's') + '</span>' +
      (v.duration ? '<span class="dur">' + dur(v.duration) + '</span>' : '') + '</div><p></p><small>' + size(v.size) + ' · ' + when(v.added) + '</small></button>').join('');
    grid.querySelectorAll('.v').forEach((b, i) => {
      b.querySelector('p').textContent = list[i].name;                       // names are set as text, never as markup
      if (list[i].thumb) b.querySelector('.th').style.backgroundImage = 'url("' + list[i].thumb + '")';
    });
    const none = !items.length;
    const dl = tab === 'dl';
    $('vScroll').hidden = dl; $('dScroll').hidden = !dl;
    $('tabs').children[0].textContent = 'Videos' + (items.length ? ' ' + items.length : '');
    $('tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === tab));
    $('empty').hidden = !none; $('stor').hidden = none; $('addBtn').hidden = none || dl; $('vActions').hidden = none || selecting || dl;
    $('sActions').hidden = !selecting; $('act').hidden = !selecting;
    $('videos').classList.toggle('selecting', selecting);
    $('vTitle').textContent = selecting ? sel.size + ' selected' : 'Videos';
    $('sortBtn').innerHTML = I('sort', 's') + SORTS[sort][0];
    ['shareBtn', 'playAllBtn', 'deleteBtn'].forEach(id => { $(id).disabled = !sel.size; });
    $('allBtn').textContent = sel.size === items.length ? 'None' : 'All';
  }
  async function refresh() {
    items = await Native.call('list') || [];
    [...sel].forEach(id => { if (!items.some(v => v.id === id)) sel.delete(id); });
    render();
    const st = await Native.call('storage');
    if (st && st.used != null) { $('storText').textContent = size(st.used) + ' used'; $('storBar').style.width = Math.max(2, st.used / (st.used + st.free) * 100) + '%'; }
    const tn = st && st.trashCount || 0;
    $('trash').hidden = !tn; $('trashText').textContent = 'Trash: ' + tn + (tn === 1 ? ' video, ' : ' videos, ') + size(st && st.trashBytes || 0);
  }
  Native.on('library', refresh);
  Native.on('importing', d => toast('Adding ' + d.count + (d.count === 1 ? ' video…' : ' videos…'), null, 120000));   // big videos from Photos take a while
  $('trashEmpty').onclick = () => {
    $('cTitle').textContent = 'Empty the trash?'; $('cText').textContent = 'The deleted videos are removed for good. This can\'t be undone.'; $('cYes').textContent = 'Delete for good';
    $('cYes').onclick = async () => { UI.closeSheets(); await Native.call('emptyTrash'); await refresh(); toast('Trash emptied'); };
    UI.openSheet('confirmSheet');
  };

  // ---------- actions ----------
  $('addBtn').innerHTML = I('plus') + 'Add video'; $('emptyAdd').innerHTML = I('plus') + 'Add video';
  $('shareBtn').innerHTML = I('share') + 'Share'; $('playAllBtn').innerHTML = I('queue') + 'Play all'; $('deleteBtn').innerHTML = I('trash') + 'Delete';
  $('emptyBunny').innerHTML = Bunny.sleeping();
  const addIcons = { link: 'clip', files: 'doc', photos: 'img' };
  $('addSheet').querySelectorAll('.opt').forEach(b => { b.querySelector('em').innerHTML = I(addIcons[b.dataset.a]); b.insertAdjacentHTML('beforeend', I('chev', 's')); });

  $('grid').addEventListener('click', e => {
    const b = e.target.closest('.v'); if (!b) return;
    const id = b.dataset.id;
    if (selecting) { sel.has(id) ? sel.delete(id) : sel.add(id); render(); return; }
    const v = items.find(x => x.id === id);
    if (v) Player.open([v], 0);
  });
  const setSelecting = on => { selecting = on; sel.clear(); render(); };
  UI.setTab = t => { tab = t; if (selecting) setSelecting(false); else render(); };
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) UI.setTab(b.dataset.v); });
  UI.toast = (text, undo) => toast(text, undo);
  $('selectBtn').onclick = () => setSelecting(true);
  $('cancelBtn').onclick = () => setSelecting(false);
  $('allBtn').onclick = () => { if (sel.size === items.length) sel.clear(); else items.forEach(v => sel.add(v.id)); render(); };
  $('shareBtn').onclick = () => Native.call('share', { ids: [...sel] });
  $('playAllBtn').onclick = () => { const list = sorted().filter(v => sel.has(v.id)); setSelecting(false); Player.open(list, 0); };
  $('deleteBtn').onclick = async () => {
    const ids = [...sel], n = ids.length;
    await Native.call('trash', { ids });
    setSelecting(false); await refresh();
    toast(n + (n === 1 ? ' video' : ' videos') + ' moved to trash. Kept for 30 days.', async () => { await Native.call('restore', { ids }); refresh(); });
  };
  const openAdd = () => UI.openSheet('addSheet');
  $('addBtn').onclick = openAdd; $('emptyAdd').onclick = openAdd;
  $('addSheet').addEventListener('click', async e => {
    const b = e.target.closest('.opt'); if (!b) return;
    UI.closeSheets();
    if (b.dataset.a === 'link') { UI.setTab('dl'); Downloads.paste(); return; }
    const r = await Native.call(b.dataset.a === 'files' ? 'pickFiles' : 'pickPhotos');
    if (r && r.added) { await refresh(); toast(r.added + (r.added === 1 ? ' video added' : ' videos added')); }
    else if (r && r.error) toast(r.error);
  });
  $('sortBtn').onclick = () => {
    $('sortList').innerHTML = Object.keys(SORTS).map(k => '<button class="opt' + (k === sort ? ' on' : '') + '" data-k="' + k + '"><span class="g">' + SORTS[k][0] + '</span>' + (k === sort ? I('check', 's') : '') + '</button>').join('');
    $('sortList').querySelectorAll('.opt').forEach(b => { b.onclick = () => { sort = b.dataset.k; save('sort', sort); UI.closeSheets(); render(); }; });
    UI.openSheet('sortSheet');
  };

  // ---------- start ----------
  Native.call('info').then(i => { if (i && i.version) $('ver').textContent = 'Hiyaa ' + i.version + ' (' + i.build + ')'; });
  refresh().then(testState).then(() => { if (window.__screen) Native.call('log', { name: 'ready', text: window.__screen }); });   // tells the automatic screenshots the screen is up

  // Opens a fixed state when the app is started with a screen name. Used for the automatic screenshots.
  async function testState() {
    const h = window.__screen || location.hash.slice(1); if (!h) return;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const wide = sorted().find(v => v.width > v.height) || sorted()[0];
    if (h === 'select') { setSelecting(true); sorted().slice(0, 2).forEach(v => sel.add(v.id)); render(); }
    else if (h === 'add') openAdd();
    else if (h === 'sort') $('sortBtn').onclick();
    else if (h === 'downloads') UI.setTab('dl');
    else if (h === 'x-live') { UI.setTab('dl'); await Downloads.get(Downloads.TEST_POST); }
    else if (h === 'trash') $('trashEmpty').onclick();
    else if (h === 'deleted') { setSelecting(true); sel.add(sorted()[0].id); await $('deleteBtn').onclick(); }
    else if (h.startsWith('player') || h === 'queue' || h === 'settings') {
      if (!wide) return;
      if (h === 'queue') Player.open(sorted(), 0); else Player.open([wide], 0);
      await wait(1500);
      const T = Player._test;
      if (h === 'player-plain') return;
      T.pin(); T.show(true);
      if (h === 'player-menu') T.openMenu();
      else if (h === 'player-boost') T.openBoost();
      else if (h === 'player-checkpoints') { await T.seek(1); T.checkpoint(); await T.seek(3); T.checkpoint(); T.show(true); }
      else if (h === 'player-clean') T.setClean(true);
      else if (h === 'player-blur') T.set({ blur: 'on', fit: 'fit', rot: '0' });
      else if (h === 'player-lock') T.setLocked(true);
      else if (h === 'queue') T.openQueue();
      else if (h === 'settings') T.openSettings();
    }
    else if (h === 'selftest') {                         // checks the iPhone side and writes the result where the build can read it
      const out = [], ok = (name, pass, extra) => out.push((pass ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : ''));
      const a = await Native.call('list'); ok('list returns videos', Array.isArray(a) && a.length > 0, 'count ' + (a && a.length));
      if (a && a.length) {
        ok('video has a file address', typeof a[0].src === 'string' && a[0].src.length > 0, a[0].src);
        await Native.call('trash', { ids: [a[0].id] }); const b = await Native.call('list'); ok('trash hides a video', b.length === a.length - 1);
        const t = await Native.call('storage'); ok('trash is counted', t.trashCount === 1 && t.trashBytes > 0, JSON.stringify(t));
        await Native.call('restore', { ids: [a[0].id] }); const c = await Native.call('list'); ok('undo brings it back', c.length === a.length);
        await new Promise(r => setTimeout(r, 2500)); const d = await Native.call('list');
        ok('duration was read', d.every(v => v.duration > 0), d.map(v => v.duration).join(', '));
        ok('thumbnails were made', d.every(v => v.thumb), d.map(v => v.thumb).join(', '));
      }
      let events = 0; Native.on('library', () => events++);
      await Native.call('poke'); await new Promise(r => setTimeout(r, 500)); ok('the list hears about changes', events > 0);
      const long = (await Native.call('list')).sort((x, y) => y.duration - x.duration)[0];
      if (long) {                                          // the real player, with the boost engine in the sound path
        const T = Player._test, v = $('video');
        Player.open([long], 0); await new Promise(r => setTimeout(r, 4000));
        let played = 0; for (let i = 0; i < v.played.length; i++) played += v.played.end(i) - v.played.start(i);
        ok('player plays with boost attached', played > 1.5, played.toFixed(1) + ' s played in 4 s, sound engine ' + T.audio() + ', muted ' + v.muted);
        const lvl = await T.level(); ok('boost hears the video sound', lvl > 4, 'level ' + lvl + ' of 255');
        Player.close();
      }
      const st = await Native.call('storage'); ok('storage numbers', st && st.used > 0 && st.free > 0, JSON.stringify(st));
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = a && a[0] ? a[0].src : '';
      const played = await new Promise(r => { v.onplaying = () => r(true); v.onerror = () => r(false); setTimeout(() => r(false), 6000); v.play().catch(() => {}); });
      ok('a video actually plays', played);
      ok('boost engine available', !!(window.AudioContext || window.webkitAudioContext));
      ok('mixing with other audio available', !!(navigator.audioSession && 'type' in navigator.audioSession));
      const clip = await Native.call('clipboardHasLink'); ok('clipboard check answers', clip && typeof clip.has === 'boolean', JSON.stringify(clip));
      // the X download for real. The lookup services and X are not ours, so a problem here informs but doesn't count as a failure.
      try {
        const X = Downloads._test, post = X.parsePost(Downloads.TEST_POST), res = await X.lookUp(post), opts = res.videos[0].options;
        out.push('LIVE lookup ok — ' + res.videos.length + ' video(s) by @' + res.author + ', choices: ' + opts.map(o => o.w + 'x' + o.h + ' @' + o.bitrate + ' ~' + Math.round(o.bytes / 1e6) + 'MB').join(', '));
        const small = opts[opts.length - 1], source = 'x:' + post.id + ':0';
        const end = new Promise(r => { Native.on('download', d => { if (d.id === 'selftest' && d.state !== 'loading') r(d); }); setTimeout(() => r({ state: 'still running after 35 s' }), 35000); });
        await Native.call('download', { id: 'selftest', url: small.url, name: 'live test', source });
        const d = await end; await new Promise(r => setTimeout(r, 3000));
        const got = (await Native.call('list')).find(v => v.source === source);
        out.push('LIVE download ' + (d.state === 'done' && got && got.duration > 0 ? 'ok' : 'problem') + ' — ' + d.state + (d.reason ? ' (' + d.reason + ')' : '') +
          (got ? ', saved ' + got.size + ' bytes, ' + got.duration.toFixed(1) + ' s, ' + got.width + 'x' + got.height + ', picture ' + (got.thumb ? 'yes' : 'no') : ', not in the list'));
      } catch (e) { out.push('LIVE lookup problem — ' + e.message); }
      await Native.call('log', { text: out.join('\n') });
      document.body.innerHTML = '<pre style="padding:70px 16px;white-space:pre-wrap;font:600 13px/1.5 ui-monospace,monospace;color:#fff">' + out.join('\n').replace(/</g, '&lt;') + '</pre>';
    }
  }
})();
