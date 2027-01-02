// The video list: folders, sorting, selecting, sharing, the three-dots menu, the trash, adding.
(function () {
  const $ = id => document.getElementById(id);
  const toast = UI.toast;

  // ---------- data ----------
  const SORTS = { new: ['Newest', (a, b) => b.added - a.added], old: ['Oldest', (a, b) => a.added - b.added], big: ['Biggest', (a, b) => b.size - a.size],
                  long: ['Longest', (a, b) => b.duration - a.duration], name: ['Name', (a, b) => a.name.localeCompare(b.name)] };
  let all = [], items = [], sort = Store.get('sort', 'new'), selecting = false, tab = 'list', folder = '';      // folder '' is the main list
  // Videos and pictures share one list, its folders and its trash; the tab decides which of the two "items" holds.
  const pics = () => tab === 'pics';
  const choose = () => { items = all.filter(v => (v.kind === 'image') === pics()); };
  if (!SORTS[sort]) sort = 'new';
  const sel = new Set();
  const inFolder = f => items.filter(v => (v.folder || '') === f);
  const sorted = () => inFolder(folder).sort(SORTS[sort][1]);
  const folders = () => { const names = Store.get('folders', []).slice(); items.forEach(v => { if (v.folder && !names.includes(v.folder)) names.push(v.folder); }); return names; };
  const saveFolders = names => Store.set('folders', names);

  const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e7 ? Math.round(b / 1e6) + ' MB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const dur = t => { t = Math.round(t || 0); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  const count = n => n + (pics() ? (n === 1 ? ' picture' : ' pictures') : (n === 1 ? ' video' : ' videos'));
  const things = n => n + (n === 1 ? ' item' : ' items');                 // where videos and pictures are counted together
  function when(ts) {
    const d = new Date(ts * 1000), now = new Date(), day = 86400000;
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / day);
    if (days <= 0) return 'today'; if (days === 1) return 'yesterday';
    if (days < 7) return d.toLocaleDateString('en', { weekday: 'short' });
    return d.toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }
  // One row of a sheet: icon, label, optional small line. Text is set as text, never as markup.
  function option(list, icon, label, small, onTap, cls) {
    const b = document.createElement('button'); b.className = 'opt' + (cls ? ' ' + cls : '');
    b.innerHTML = '<em>' + I(icon) + '</em><span class="g"><span></span><small></small></span>';
    b.querySelector('.g span').textContent = label; b.querySelector('small').textContent = small || ''; b.querySelector('small').hidden = !small;
    b.onclick = onTap; list.appendChild(b); return b;
  }

  // ---------- drawing ----------
  function render() {
    const list = sorted(), grid = $('grid'), root = folder === '', names = folders();
    grid.innerHTML = list.map(v => '<div class="v' + (sel.has(v.id) ? ' sel' : '') + '" data-id="' + v.id + '" role="button" tabindex="0"><div class="th"><span class="chk">' + I('check', 's') + '</span>' +
      '<button class="dots" aria-label="More">' + I('more', 's') + '</button>' +
      (v.duration ? '<span class="dur">' + dur(v.duration) + '</span>' : '') + '</div><p></p><small>' + size(v.size) + ' · ' + when(v.added) + '</small></div>').join('');
    grid.querySelectorAll('.v').forEach((b, i) => {
      b.querySelector('p').textContent = list[i].name;
      if (list[i].thumb) b.querySelector('.th').style.backgroundImage = 'url("' + list[i].thumb + '")';
    });
    const fg = $('folders'); fg.hidden = !root || !names.length || selecting;
    fg.innerHTML = names.map(() => '<div class="fold" role="button" tabindex="0"><em>' + I('folder') + '</em><div class="g"><b></b><small></small></div><button class="dots" aria-label="Folder options">' + I('more', 's') + '</button></div>').join('');
    fg.querySelectorAll('.fold').forEach((el, i) => {
      el.querySelector('b').textContent = names[i]; el.querySelector('small').textContent = count(inFolder(names[i]).length);
      el.onclick = e => { if (e.target.closest('.dots')) folderMenu(names[i]); else openFolder(names[i]); };
    });
    const none = !items.length, dl = tab === 'dl';
    $('vScroll').hidden = dl; $('dScroll').hidden = !dl; $('tabsWrap').hidden = !root;
    const np = all.filter(v => v.kind === 'image').length, nv = all.length - np;
    $('tabs').querySelector('[data-v=list]').textContent = 'Videos' + (nv ? ' ' + nv : ''); $('tabs').querySelector('[data-v=pics]').textContent = 'Pictures' + (np ? ' ' + np : '');
    $('empty').querySelector('h2').textContent = pics() ? 'No pictures yet' : 'No videos yet';
    $('empty').querySelector('p').textContent = pics() ? 'Hold your finger on a picture on a website, then tap “Save picture”.' : 'Add a video from your phone to start.';
    $('emptyAdd').hidden = pics(); $('playAllBtn').hidden = pics();
    $('tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === tab));
    $('empty').hidden = !none; $('folderEmpty').hidden = root || list.length > 0;
    $('stor').hidden = none || !root; $('addBtn').hidden = none || dl || selecting || pics(); $('vActions').hidden = none || selecting || dl;
    $('sActions').hidden = !selecting; $('act').hidden = !selecting;
    $('videos').classList.toggle('selecting', selecting);
    $('vTitle').textContent = selecting ? sel.size + ' selected' : root ? (pics() ? 'Pictures' : 'Videos') : folder;
    $('vBack').hidden = selecting || (root && !$('videos').classList.contains('page'));
    $('sortBtn').innerHTML = I('sort', 's') + SORTS[sort][0];
    ['shareBtn', 'playAllBtn', 'moveBtn', 'deleteBtn'].forEach(id => { $(id).disabled = !sel.size; });
    $('allBtn').textContent = list.length && sel.size === list.length ? 'None' : 'All';
  }
  async function refresh() {
    all = await Native.call('list') || []; choose();
    [...sel].forEach(id => { if (!items.some(v => v.id === id)) sel.delete(id); });
    if (folder && !folders().includes(folder)) folder = '';
    render();
    const st = await Native.call('storage');
    if (st && st.used != null) { $('storText').textContent = size(st.used) + ' used'; $('storBar').style.width = Math.max(2, st.used / (st.used + st.free) * 100) + '%'; }
    const tn = st && st.trashCount || 0;
    const accs = accounts().length; $('arch').hidden = !accs || folder !== ''; $('archText').textContent = 'Archives: ' + accs + (accs === 1 ? ' account' : ' accounts');
    if ($('archivePage').classList.contains('on')) drawArchive();
    $('trash').hidden = !tn || folder !== ''; $('trashText').textContent = 'Trash: ' + things(tn) + ', ' + size(st && st.trashBytes || 0);
  }
  Native.on('library', refresh);
  Native.on('importing', d => toast('Adding ' + count(d.count).replace(/s?$/, m => m + '…'), null, 120000));   // big videos from Photos take a while

  // ---------- one video: open it, or its three-dots menu ----------
  const setSelecting = on => { selecting = on; sel.clear(); render(); };
  $('grid').addEventListener('click', e => {
    const b = e.target.closest('.v'); if (!b) return;
    const id = b.dataset.id, v = items.find(x => x.id === id); if (!v) return;
    if (selecting) { sel.has(id) ? sel.delete(id) : sel.add(id); render(); return; }
    if (e.target.closest('.dots')) { itemMenu(v); return; }
    if (v.kind === 'image') { $('picImg').src = v.src; $('picImg').alt = v.name; $('picView').hidden = false; return; }
    const list = sorted(); Player.open(list, list.findIndex(x => x.id === id), { loop: true });   // this one repeats; double-tap moves to its neighbours
  });
  function itemMenu(v) {
    const list = $('itemList'); list.innerHTML = ''; $('itemTitle').textContent = v.name;
    const post = /^x:(\d+):/.exec(v.source || ''), from = /^web:(https?:\/\/.+)/.exec(v.source || '');      // saved from a post link / with the arrow on a website
    option(list, 'check', 'Select', '', () => { UI.closeSheets(); setSelecting(true); sel.add(v.id); render(); });
    option(list, 'pen', 'Rename', '', async () => {
      const name = await UI.ask(v.kind === 'image' ? 'Rename picture' : 'Rename video', v.name, 'Save');
      if (name && name !== v.name) { await Native.call('rename', { id: v.id, name }); refresh(); }
    });
    if (v.kind !== 'image') option(list, 'cut', 'Edit', 'Cut the start and the end' + (window.Premium && !Premium.active() ? ' · Premium' : ''), () => { if (window.Premium) Premium.trim(v); });
    option(list, 'folder', 'Move', v.folder ? 'In "' + v.folder + '"' : '', () => moveSheet([v.id]));
    option(list, 'share', 'Share', '', () => { UI.closeSheets(); Native.call('share', { ids: [v.id] }); });
    if (v.kind !== 'image') option(list, 'down', 'Make smaller', 'Converts it to HEVC · ' + size(v.size) + ' now', () => { UI.closeSheets(); shrink(v); });
    if (post) option(list, 'link', 'Open post on X', '', () => { UI.closeSheets(); UI.openUrl('https://x.com/i/status/' + post[1]); });
    if (from) option(list, 'link', /\/\/(x|twitter)\.com\/[^/]+\/status\/\d/.test(from[1]) ? 'Open post on X' : 'Open original page', from[1].replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0], () => { UI.closeSheets(); UI.openUrl(from[1]); });
    const who = aboutOf(v);
    if (who) {
      option(list, 'globe', 'Show profile', '@' + who.user, () => { UI.closeSheets(); UI.openUrl('https://x.com/' + who.user); });
      option(list, 'queue', 'Open archive', 'Everything you saved from @' + who.user, () => { UI.closeSheets(); openArchive(who.user); });
    }
    option(list, 'trash', 'Move to trash', '', () => { UI.closeSheets(); toTrash([v.id]); }, 'red');
    UI.openSheet('itemSheet');
  }
  async function toTrash(ids) {
    await Native.call('trash', { ids });
    if (selecting) setSelecting(false);
    await refresh();
    toast(count(ids.length) + ' moved to trash. Kept for 30 days.', async () => { await Native.call('restore', { ids }); refresh(); });
  }

  // ---------- "Make smaller": the iPhone writes the video again as HEVC; the old file is only replaced by a clearly smaller one ----------
  let shrinking = '';
  Native.on('shrink', d => { if (d.id === shrinking) UI.toast('Making it smaller… ' + Math.round(d.progress * 100) + '%', null, 20000); });
  async function shrink(v) {
    if (shrinking) { UI.toast('One at a time: another video is still being made smaller.'); return; }
    if (!await UI.confirm('Make “' + v.name + '” smaller?', 'It is converted to HEVC, which usually needs a third to a half less space and looks about the same. ' +
      'The smaller video replaces this one. Keep Hiyaa open until it is done.', 'Make smaller')) return;
    shrinking = v.id; UI.toast('Making it smaller… 0%', null, 20000);
    const r = await Native.call('shrink', { id: v.id }) || {};
    shrinking = '';
    UI.toast(r.ok ? 'Now ' + size(r.after) + ' instead of ' + size(r.before) + '.' : 'Left as it is: ' + (r.reason || 'the conversion stopped') + '.');
    refresh();
  }

  // ---------- the archive: what was saved from one X account, post by post, as a plain feed ----------
  const aboutOf = v => window.Downloads ? Downloads.about(v) : null;        // that part of the app loads after this one
  function accounts() {
    const by = new Map();
    all.forEach(v => {
      const a = aboutOf(v); if (!a) return;
      const k = a.user.toLowerCase(), acc = by.get(k) || { user: a.user, name: '', posts: new Map() };
      if (a.name) acc.name = a.name;
      const p = acc.posts.get(a.key) || { about: a, items: [] }; p.items.push(v); acc.posts.set(a.key, p); by.set(k, acc);
    });
    return [...by.values()].sort((x, y) => y.posts.size - x.posts.size);
  }
  const posts = n => n + (n === 1 ? ' post' : ' posts');
  let archiveOf = '';
  function openArchive(user) {
    archiveOf = user; drawArchive();
    $('archFeed').scrollTop = 0; UI.openPage('archivePage');
  }
  function drawArchive() {
    const acc = accounts().find(a => a.user.toLowerCase() === archiveOf.toLowerCase()), feed = $('archFeed');
    $('archName').textContent = acc && acc.name || '@' + archiveOf; $('archSub').textContent = '@' + archiveOf + ' · ' + posts(acc ? acc.posts.size : 0) + ' saved';
    const list = acc ? [...acc.posts.values()].sort((x, y) => (y.about.date || Math.max(...y.items.map(v => v.added))) - (x.about.date || Math.max(...x.items.map(v => v.added)))) : [];
    $('archNone').hidden = list.length > 0;
    feed.innerHTML = list.map(p => '<article class="ap"><i class="av"></i><div class="ab"><p class="ah"><b></b><span></span></p><p class="at"></p><div class="am' + (p.items.length > 1 ? ' many' : '') + '">' +
      p.items.map(v => '<button class="tile" data-id="' + v.id + '" aria-label="Open">' + (v.kind === 'image' ? '' : '<em>' + I('play', 's') + '</em>' + (v.duration ? '<span>' + dur(v.duration) + '</span>' : '')) + '</button>').join('') +
      '</div><button class="al">' + I('link', 's') + 'Open post on X</button></div></article>').join('');
    feed.querySelectorAll('.ap').forEach((el, i) => {
      const p = list[i], name = acc.name || p.about.user;
      el.querySelector('.av').textContent = name.trim().charAt(0).toUpperCase();
      el.querySelector('.ah b').textContent = name; el.querySelector('.ah span').textContent = '@' + p.about.user + (p.about.date ? ' · ' + when(p.about.date) : '');
      el.querySelector('.at').textContent = p.about.text.replace(/\s*https:\/\/t\.co\/\S+$/, ''); el.querySelector('.at').hidden = !p.about.text;
      el.querySelectorAll('.tile').forEach((b, k) => { if (p.items[k].thumb) b.style.backgroundImage = 'url("' + p.items[k].thumb + '")'; });
      el.querySelector('.al').onclick = () => UI.openUrl(p.about.url);
    });
    feed.onclick = e => {
      const b = e.target.closest('.tile'); if (!b) return;
      const v = all.find(x => x.id === b.dataset.id); if (!v) return;
      if (v.kind === 'image') { $('picImg').src = v.src; $('picImg').alt = v.name; $('picView').hidden = false; return; }
      const vids = list.flatMap(p => p.items).filter(x => x.kind !== 'image');        // double-tap in the player moves along the feed
      Player.open(vids, vids.indexOf(v), { loop: true });
    };
  }
  $('archProfile').onclick = () => UI.openUrl('https://x.com/' + archiveOf);
  $('arch').onclick = () => {
    const accs = accounts(); if (accs.length === 1) { openArchive(accs[0].user); return; }
    const list = $('itemList'); list.innerHTML = ''; $('itemTitle').textContent = 'Archives';
    accs.forEach(a => option(list, 'queue', a.name || '@' + a.user, '@' + a.user + ' · ' + posts(a.posts.size), () => { UI.closeSheets(); openArchive(a.user); }));
    UI.openSheet('itemSheet');
  };

  // ---------- folders ----------
  function openFolder(name) { folder = name; if (selecting) setSelecting(false); else render(); refresh(); $('vScroll').scrollTop = 0; }
  async function newFolder() {
    const name = await UI.ask('New folder', '', 'Create'); if (!name) return null;
    const names = folders(); if (!names.includes(name)) { names.push(name); saveFolders(names); }
    return name;
  }
  function moveSheet(ids) {
    const list = $('moveList'); list.innerHTML = '';
    const go = async target => { UI.closeSheets(); await Native.call('move', { ids, folder: target }); if (selecting) setSelecting(false); await refresh(); toast(count(ids.length) + ' moved to ' + (target ? '"' + target + '"' : 'the main list')); };
    option(list, 'queue', 'Main list', '', () => go(''));
    folders().forEach(name => option(list, 'folder', name, count(inFolder(name).length), () => go(name)));
    option(list, 'plus', 'New folder…', '', async () => { const name = await newFolder(); if (name) go(name); else moveSheet(ids); });
    UI.openSheet('moveSheet');
  }
  function folderMenu(name) {
    const list = $('itemList'); list.innerHTML = ''; $('itemTitle').textContent = name;
    option(list, 'pen', 'Rename folder', '', async () => {
      const to = await UI.ask('Rename folder', name, 'Save'); if (!to || to === name) return;
      if (folders().includes(to)) { toast('A folder with that name already exists.'); return; }
      const ids = all.filter(v => v.folder === name).map(v => v.id); if (ids.length) await Native.call('move', { ids, folder: to });
      saveFolders(folders().map(n => n === name ? to : n).filter((n, i, a) => a.indexOf(n) === i)); refresh();
    });
    option(list, 'trash', 'Delete folder', 'What is in it goes back to the main list', async () => {
      const ids = all.filter(v => v.folder === name).map(v => v.id), n = ids.length;
      if (!await UI.confirm('Delete the folder "' + name + '"?', n ? 'Its ' + things(n) + ' will not be deleted. They go back to the main list.' : 'The folder is empty.', 'Delete folder')) return; if (ids.length) await Native.call('move', { ids, folder: '' });
      saveFolders(Store.get('folders', []).filter(x => x !== name)); refresh();
    }, 'red');
    UI.openSheet('itemSheet');
  }
  $('vBack').onclick = () => { if (folder) openFolder(''); else UI.closePage('videos'); };
  UI.pageBack.videos = () => { if (!folder) return false; openFolder(''); return true; };      // a swipe to the right inside a folder goes up one level

  // ---------- trash you can look into ----------
  async function openTrash() {
    const list = $('trashList'), gone = (await Native.call('trashList') || []).sort((a, b) => b.trashedAt - a.trashedAt);
    if (!gone.length) { UI.closeSheets(); refresh(); return; }
    list.innerHTML = gone.map(() => '<div class="dl"><div class="th2"></div><div class="g"><b></b><small></small></div><button class="btn sm" data-a="back">Put back</button><button class="btn sm sq red" data-a="kill" aria-label="Delete for good">' + I('x', 's') + '</button></div>').join('');
    list.querySelectorAll('.dl').forEach((row, i) => {
      const v = gone[i], left = Math.max(0, 30 - Math.floor((Date.now() / 1000 - v.trashedAt) / 86400));
      row.querySelector('b').textContent = v.name; row.querySelector('small').textContent = size(v.size) + ' · ' + left + (left === 1 ? ' day left' : ' days left');
      if (v.thumb) row.querySelector('.th2').style.backgroundImage = 'url("' + v.thumb + '")';
      row.querySelector('[data-a=back]').onclick = async () => { await Native.call('restore', { ids: [v.id] }); await refresh(); toast('Put back: ' + v.name); openTrash(); };
      row.querySelector('[data-a=kill]').onclick = async () => {
        if (await UI.confirm('Delete "' + v.name + '" for good?', 'This can\'t be undone.', 'Delete for good')) { await Native.call('purge', { ids: [v.id] }); await refresh(); }
        openTrash();
      };
    });
    UI.openSheet('trashSheet');
  }
  $('trash').onclick = openTrash;
  $('trashEmpty').onclick = async () => {
    if (await UI.confirm('Empty the trash?', 'Everything in it is removed for good. This can\'t be undone.', 'Delete for good')) { await Native.call('emptyTrash'); await refresh(); toast('Trash emptied'); }
    else openTrash();
  };

  // ---------- buttons ----------
  $('addBtn').innerHTML = I('plus') + 'Add video'; $('emptyAdd').innerHTML = I('plus') + 'Add video'; $('vBack').innerHTML = I('back'); $('trashChev').innerHTML = I('chev', 's'); $('archChev').innerHTML = I('chev', 's');
  $('shareBtn').innerHTML = I('share') + 'Share'; $('playAllBtn').innerHTML = I('queue') + 'Play'; $('moveBtn').innerHTML = I('folder') + 'Move'; $('deleteBtn').innerHTML = I('trash') + 'Delete';
  $('emptyBunny').innerHTML = Bunny.sleeping();
  const addIcons = { link: 'clip', files: 'doc', photos: 'img' };
  $('addSheet').querySelectorAll('.opt').forEach(b => { b.querySelector('em').innerHTML = I(addIcons[b.dataset.a]); b.insertAdjacentHTML('beforeend', I('chev', 's')); });
  UI.setTab = t => { tab = t; folder = ''; choose(); if (selecting) setSelecting(false); else render(); };
  $('picView').onclick = () => { $('picView').hidden = true; $('picImg').removeAttribute('src'); };      // a tap anywhere closes the picture
  $('picClose').innerHTML = I('x');
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) UI.setTab(b.dataset.v); });
  $('selectBtn').onclick = () => setSelecting(true);
  $('cancelBtn').onclick = () => setSelecting(false);
  $('allBtn').onclick = () => { const list = sorted(); if (sel.size === list.length) sel.clear(); else list.forEach(v => sel.add(v.id)); render(); };
  $('shareBtn').onclick = () => Native.call('share', { ids: [...sel] });
  $('playAllBtn').onclick = () => { const list = sorted().filter(v => sel.has(v.id)); setSelecting(false); Player.open(list, 0); };
  $('moveBtn').onclick = () => moveSheet([...sel]);
  $('deleteBtn').onclick = () => toTrash([...sel]);
  const openAdd = () => UI.openSheet('addSheet');
  $('addBtn').onclick = openAdd; $('emptyAdd').onclick = openAdd;
  $('addSheet').addEventListener('click', async e => {
    const b = e.target.closest('.opt'); if (!b) return;
    UI.closeSheets();
    if (b.dataset.a === 'link') { UI.setTab('dl'); Downloads.paste(); return; }
    const before = new Set(items.map(v => v.id)), into = folder;
    const r = await Native.call(b.dataset.a === 'files' ? 'pickFiles' : 'pickPhotos');
    if (r && r.added) {
      await refresh();
      const fresh = items.filter(v => !before.has(v.id)).map(v => v.id);
      if (into && fresh.length) { await Native.call('move', { ids: fresh, folder: into }); await refresh(); }   // added while inside a folder: they belong there
      toast(count(r.added) + ' added');
    } else if (r && r.error) toast(r.error);
  });
  $('sortBtn').onclick = () => {
    $('sortList').innerHTML = Object.keys(SORTS).map(k => '<button class="opt' + (k === sort ? ' on' : '') + '" data-k="' + k + '"><span class="g">' + SORTS[k][0] + '</span>' + (k === sort ? I('check', 's') : '') + '</button>').join('');
    $('sortList').querySelectorAll('.opt').forEach(b => { b.onclick = () => { sort = b.dataset.k; Store.set('sort', sort); UI.closeSheets(); render(); }; });
    UI.openSheet('sortSheet');
  };
  window.Videos = { refresh, all: () => items, last: () => items.find(v => v.id === Store.get('last', '')) };

  // ---------- start ----------
  Native.call('info').then(i => { if (i && i.version) $('ver').textContent = 'Hiyaa ' + i.version + ' (' + i.build + ')'; });
  refresh().then(() => new Promise(r => setTimeout(r, 30))).then(testState).then(() => { if (window.__screen) Native.call('log', { name: 'ready', text: window.__screen }); });   // tells the automatic screenshots the screen is up

  // Opens a fixed state when the app is started with a screen name. Used for the automatic screenshots.
  async function testState() {
    const h = window.__screen || location.hash.slice(1); if (!h) return;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    if (h === 'selftest-web') {                            // the browser part on the real iPhone side; needs the test website of the build
      const lines = await SelfTestWeb(window.__site || 'http://localhost:8777/');
      await Native.call('log', { name: 'selftest-web', text: lines.join('\n') });
      document.body.innerHTML = '<pre style="padding:70px 16px;white-space:pre-wrap;font:600 12px/1.45 ui-monospace,monospace;color:#fff;background:#120d10;min-height:100vh;margin:0">' + lines.join('\n').replace(/</g, '&lt;') + '</pre>';
      return;
    }
    if (h === 'ui') return;                                // the finger tests start from the plain start page
    if (h.startsWith('p-')) {                              // pretend Premium screens
      const P = Premium._test;
      if (h !== 'p-active' && h !== 'p-done' && !h.startsWith('p-trim')) P.clear();
      if (h === 'p-offer') Premium.open();
      else if (h === 'p-pay') { Premium.open(); await P.getPremium(); }
      else if (h === 'p-paid') { Premium.open(); await P.getPremium(); await wait(1300); P.pay('paid'); }
      else if (h === 'p-fail') { Premium.open(); window.__face = 'failed'; await P.getPremium(); await wait(900); await P.buy(); }   // in the simulator Face ID is not set up, so this shows what happens then
      else if (h === 'p-done') { P.grant(); P.done(); }
      else if (h === 'p-active') { P.grant(); Premium.open(); }
      else if (h === 'p-lock') { UI.openPage('videos'); Premium.need('trim'); }
      else if (h === 'p-ended') { P.grant(300); await wait(1500); }
      else if (h.startsWith('p-trim')) { P.grant(); UI.openPage('videos'); Premium.trim(sorted()[0]); await wait(3500); }   // p-trim-2, p-trim-3: the same again, it once went wrong only now and then
      else if (h === 'p-speed') { Player.open([sorted()[0]], 0, { loop: true }); await wait(1500); Player.reveal('speed'); }
      await wait(900); return;
    }
    if (h.startsWith('b-')) {                              // browser screens
      const site = window.__site || 'https://example.com/';
      if (h === 'b-web' || h === 'b-menu' || h === 'b-small') { await Native.call('go', { text: site }); await wait(Native.isNative ? 4000 : 200); }
      if (h === 'b-menu') Browser.openMenu();
      else if (h === 'b-small') Browser._test.setSmall(true);
      else if (h === 'b-tabs') { await Native.call('go', { text: site }); await wait(Native.isNative ? 3500 : 100); await Native.call('tabOpen', {}); await Browser.openTabs(); }
      else if (h === 'b-settings') Browser.openSettings();
      else if (h === 'b-which') { await Native.call('go', { text: site }); await wait(Native.isNative ? 6000 : 300); const st = Browser.state(); Downloads.fromSite(st.videos || [], st); await wait(Native.isNative ? 7000 : 600); }
      else if (h === 'b-icon') { Browser.openSettings(); await wait(600); $('setBody').scrollTop = 99999; }
      else if (h === 'b-film') {                           // the tab animation by itself, for the build's film: page -> little window -> page, then once more in slow motion
        await Native.call('go', { text: site }); await wait(Native.isNative ? 4000 : 300);
        for (const k of [1, 1, 5]) {
          Browser._test.slow(k); await Browser.openTabs(); await wait(700);
          const card = document.querySelector('#tabGrid .tabc.on'); if (card) card.click();
          await wait(700 + 600 * k);
        }
        Browser._test.slow(1);
      }
      else if (h === 'b-history') await Browser.openHistory();
      else if (h === 'b-histmenu') { await Browser.openHistory(); await wait(700); const m = document.querySelector('#histList .more'); if (m) m.click(); }
      else if (h === 'b-engine') { await wait(700); $('engBtn').click(); }
      else if (h === 'b-search') { $('addr').onclick(); $('searchInput').value = 'exa'; $('searchInput').dispatchEvent(new Event('input')); await wait(400); }
      await wait(500); return;
    }
    if (!['intro', 'premium', 'catch'].includes(h)) UI.openPage('videos');
    const wide = sorted().find(v => v.width > v.height) || sorted()[0];
    if (h === 'select') { setSelecting(true); sorted().slice(0, 2).forEach(v => sel.add(v.id)); render(); }
    else if (h === 'add') openAdd();
    else if (h === 'sort') $('sortBtn').onclick();
    else if (h === 'downloads') UI.setTab('dl');
    else if (h === 'x-live') { UI.setTab('dl'); await Downloads.get(Downloads.TEST_POST); }
    else if (h === 'trash') { await Native.call('trash', { ids: [sorted()[0].id] }); await refresh(); await openTrash(); }
    else if (h === 'item') itemMenu(sorted()[0]);
    else if (h === 'folders') { saveFolders(['Study', 'Funny']); await Native.call('move', { ids: [sorted()[0].id], folder: 'Study' }); await refresh(); }
    else if (h === 'deleted') { setSelecting(true); sel.add(sorted()[0].id); await $('deleteBtn').onclick(); }
    else if (h.startsWith('player') || h === 'queue' || h === 'settings') {
      if (!wide) return;
      if (h === 'queue') Player.open(sorted(), 0); else Player.open([wide], 0, { loop: true });
      await wait(1500);
      const T = Player._test;
      if (h === 'player-plain') return;
      T.pin(); T.show(true);
      if (h === 'player-menu') T.openMenu();
      else if (h === 'player-boost') T.openBoost();
      else if (h === 'player-checkpoints') { await T.seek(1); T.checkpoint(); await T.seek(3); T.checkpoint(); T.show(true); }
      else if (h === 'player-clean') T.setClean(true);
      else if (h === 'player-blur') { Premium._test.grant(); T.set({ blur: 'on', fit: 'fit', rot: '0' }); }
      else if (h === 'player-lock') T.setLocked(true);
      else if (h === 'queue') T.openQueue();
      else if (h === 'settings') T.openSettings();
    }
    else if (h === 'selftest') {                         // checks the iPhone side and writes the result where the build can read it
      const out = [], ok = (name, pass, extra) => out.push((pass ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : ''));
      const vids = async () => (await Native.call('list') || []).filter(v => v.kind !== 'image');      // a saved picture has no length to check
      const a = await vids(); ok('list returns videos', Array.isArray(a) && a.length > 0, 'count ' + (a && a.length));
      if (a && a.length) {
        ok('video has a file address', typeof a[0].src === 'string' && a[0].src.length > 0, a[0].src);
        await Native.call('trash', { ids: [a[0].id] }); const b = await vids(); ok('trash hides a video', b.length === a.length - 1);
        const t = await Native.call('storage'); ok('trash is counted', t.trashCount === 1 && t.trashBytes > 0, JSON.stringify(t));
        await Native.call('restore', { ids: [a[0].id] }); const c = await vids(); ok('undo brings it back', c.length === a.length);
        await new Promise(r => setTimeout(r, 2500)); const d = await vids();
        ok('duration was read', d.every(v => v.duration > 0), d.map(v => v.duration).join(', '));
        ok('thumbnails were made', d.every(v => v.thumb), d.map(v => v.thumb).join(', '));
      }
      let events = 0; Native.on('library', () => events++);
      await Native.call('poke'); await new Promise(r => setTimeout(r, 500)); ok('the list hears about changes', events > 0);
      const long = (await vids()).sort((x, y) => y.duration - x.duration)[0];
      if (long) {                                          // the real player, with the boost engine in the sound path
        const T = Player._test, v = $('video');
        Player.open([long], 0); await new Promise(r => setTimeout(r, 4000));
        let played = 0; for (let i = 0; i < v.played.length; i++) played += v.played.end(i) - v.played.start(i);
        ok('player plays with boost attached', played > 1.5, played.toFixed(1) + ' s played in 4 s, sound engine ' + T.audio() + ', muted ' + v.muted);
        const lvl = await T.level(); ok('boost hears the video sound', lvl > 4, 'level ' + lvl + ' of 255');
        Player.close(); await new Promise(r => setTimeout(r, 700));
        Player.open([long], 0); await new Promise(r => setTimeout(r, 2500));      // the second video: the boost was switched off and on again for it
        const lvl2 = await T.level(); ok('the boost still carries the sound for the next video', lvl2 > 4 && T.audio() === 'running', 'level ' + lvl2 + ' of 255, sound engine ' + T.audio());
        Player.close();
      }
      if (long) {                                          // cutting a video shorter (the Premium feature), on the real iPhone side
        const cut = await Native.call('trim', { id: long.id, start: 1, end: 3 });
        const made = cut && cut.ok ? await (async () => { for (let i = 0; i < 20; i++) { const v = (await vids()).find(x => x.id === cut.id); if (v && v.duration > 0) return v; await new Promise(r => setTimeout(r, 400)); } return null; })() : null;
        ok('cutting saves a new, shorter clip', !!made && Math.abs(made.duration - 2) < 0.3 && made.name === long.name + ' (cut)' && !!made.thumb, made ? made.name + ', ' + made.duration.toFixed(2) + ' s of ' + long.duration + ' s' : JSON.stringify(cut));
        ok('the original is still there', (await vids()).some(x => x.id === long.id && x.duration === long.duration));
        if (made) { await Native.call('trash', { ids: [made.id] }); await Native.call('purge', { ids: [made.id] }); }   // the later screens expect the two sample clips
      }
      if (long) {                                          // the trim screen itself: is the right picture on screen?
        const tv = $('trimVideo'), shown = [], nap = ms => new Promise(r => setTimeout(r, ms));
        const watch = (now, m) => { shown.push(Math.round(m.mediaTime * 100) / 100); tv.requestVideoFrameCallback(watch); };   // every picture the video puts on screen, with its moment
        const bright = () => { try { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.drawImage(tv, 0, 0, 16, 16); return [...x.getImageData(0, 0, 16, 16).data].filter((v, k) => k % 4 < 3 && v > 40).length; } catch (e) { return -1; } };
        const last = () => shown.length ? shown[shown.length - 1] : -1;
        Premium._test.grant(); Premium.trim(long); if (tv.requestVideoFrameCallback) tv.requestVideoFrameCallback(watch);
        await nap(4000);
        ok('the trim preview shows the first picture', tv.paused && !tv.muted && tv.currentTime < 0.05 && bright() > 30,      // which pictures were reported is only noted: those reports come late and in gaps (the screenshots show the frame number)
          'position ' + tv.currentTime.toFixed(2) + ' s, paused ' + tv.paused + ', muted ' + tv.muted + ', pictures put on screen at ' + (shown.slice(-6).join(', ') || 'none seen') + ', brightness ' + bright());
        shown.length = 0;
        await new Promise(r => { tv.addEventListener('seeked', r, { once: true }); setTimeout(r, 3000); tv.currentTime = 3; }); await nap(700);
        ok('moving to another spot shows the picture of that moment', Math.abs(tv.currentTime - 3) < 0.1 && (shown.length ? Math.abs(last() - 3) < 0.1 : bright() > 30),
          'position ' + tv.currentTime.toFixed(2) + ' s, pictures put on screen at ' + (shown.slice(-4).join(', ') || 'none seen') + ', brightness ' + bright());
        $('trimX').onclick(); Premium._test.clear(); await nap(500);
        // for the record: does this iPhone show the first picture of a video that never played, without any help?
        const plain = document.createElement('video'); plain.muted = true; plain.playsInline = true; plain.preload = 'auto'; plain.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:64px;z-index:99';
        const seen = []; if (plain.requestVideoFrameCallback) plain.requestVideoFrameCallback((now, m) => seen.push(m.mediaTime));
        document.body.appendChild(plain); plain.src = long.src; await nap(2500);
        out.push('NOTE a video that never played puts its first picture on screen by itself: ' + (seen.length ? 'yes' : 'no'));
        plain.remove();
      }
      const face = await Native.call('faceID', { reason: 'Self-test' });
      ok('Face ID answers', face && typeof face.ok === 'boolean', JSON.stringify(face));
      const buzz = await Native.call('haptic', { kind: 'error' }), sound = await Native.call('paySuccess');
      ok('buzz and pay sound are accepted', buzz && buzz.ok && sound && sound.ok);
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
