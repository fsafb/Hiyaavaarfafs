// The browser: start page, the bar under websites, search, tabs, menu, history, settings.
// The website itself is drawn by the iPhone side underneath this page; here are only the things around it.
(function () {
  const $ = id => document.getElementById(id);
  const on = (key, d) => Store.get(key, d) === 'on';
  let tab = { home: true, url: '', host: '', title: '', loading: false, progress: 0, videos: [], count: 1, privateCount: 0, failed: '', adsOff: false, desktop: false, private: false, hasPage: false };
  let small = false, editing = false, kind = 'n', tabList = [];

  // ---------- fixed icons ----------
  $('gearBtn').innerHTML = I('gear'); $('crownBtn').innerHTML = I('crown'); $('contPlay').innerHTML = I('play'); $('hero').innerHTML = Bunny.winking();
  $('bBack').innerHTML = I('back'); $('bHome').innerHTML = I('home'); $('bMenu').innerHTML = I('menu'); $('bDown').innerHTML = I('down');
  $('searchLead').innerHTML = I('search'); $('tabsLead').innerHTML = I('search'); $('searchClear').innerHTML = I('x', 's'); $('tabNew').innerHTML = I('plus');
  $('werrBunny').innerHTML = Bunny.sleeping(); $('adLead').innerHTML = I('shield');
  document.querySelectorAll('[data-back]').forEach(b => { b.innerHTML = I('back'); b.onclick = () => UI.closePage(b.dataset.back); });

  // ---------- where the website shows ----------
  // The iPhone side needs to know how much room the bars take and whether the website may be touched right now.
  const pages = ['videos', 'tabsPage', 'historyPage', 'settingsPage', 'searchPage', 'premiumPage', 'trimPage'];
  function chrome() {
    const sb = parseFloat(getComputedStyle($('bbar')).paddingBottom) || 0, top = $('wtop').offsetHeight;
    const covered = UI.sheetOpen() || pages.some(p => $(p) && $(p).classList.contains('on')) || $('player').classList.contains('on') || !$('intro').hidden;
    const fab = $('vidFab'), solid = [];
    if (!fab.hidden) { const r = fab.getBoundingClientRect(); solid.push({ x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 }); }
    Native.call('chrome', { top, mini: 30 + sb, bar: (small ? 30 : 114) + sb, pass: !tab.home && !tab.failed && !covered, solid });
  }
  let startTimer = null;
  UI.onLayers = () => { chrome(); clearTimeout(startTimer); startTimer = setTimeout(() => { if (tab.home) drawStart(); }, 150); };   // coming back to the start page: its cards may have changed
  addEventListener('resize', chrome);

  function setSmall(v) {
    v = v && !tab.home;
    if (v === small) return;
    small = v; $('bbar').classList.toggle('small', small); $('vidFab').classList.toggle('low', small);
    chrome(); setTimeout(chrome, 360);            // again when the button has finished moving
  }
  Native.on('scroll', d => setSmall(!!d.down));
  $('bMini').onclick = () => setSmall(false);

  // ---------- the current tab ----------
  function draw() {
    $('start').classList.toggle('on', tab.home); $('web').hidden = tab.home;
    const adsOn = on('adblock', 'on') && !tab.adsOff;
    $('addrLead').innerHTML = I(tab.home ? 'search' : tab.private ? 'mask' : 'shield'); $('addrLead').classList.toggle('on', !tab.home && adsOn && !tab.private);
    $('addrText').textContent = tab.home ? 'Search or type a link' : (tab.host || tab.url); $('addrText').classList.toggle('ph', tab.home);
    $('addrBtn').hidden = tab.home; $('addrBtn').innerHTML = I(tab.loading ? 'x' : 'reload'); $('addrBtn').setAttribute('aria-label', tab.loading ? 'Stop' : 'Reload');
    $('bBack').disabled = tab.home && !tab.hasPage; $('bHome').classList.toggle('on', tab.home);
    $('tabCount').textContent = tab.private ? tab.privateCount : tab.count;
    $('bMini').textContent = tab.host;
    $('wprog').style.width = (tab.loading ? Math.max(8, tab.progress * 100) : 100) + '%'; $('wprog').style.opacity = tab.loading ? 1 : 0;
    $('werr').hidden = !tab.failed; $('werrText').textContent = tab.failed ? tab.failed + ' Check the address and your internet.' : '';
    const vids = tab.videos || [], best = vids.reduce((m, v) => Math.max(m, Math.min(v.w || 0, v.h || 0)), 0);
    $('vidFab').hidden = tab.home || !vids.length || !!tab.failed;
    $('vidFab').innerHTML = I('down') + (vids.length > 1 ? vids.length + ' videos' : 'Video' + (best ? ' · ' + best + 'p' : ''));
    if (tab.home) { if (small) setSmall(false); drawStart(); }
    chrome();
  }
  Native.on('tab', st => { tab = st; draw(); });
  Native.on('note', d => UI.toast(d.text));
  $('werrRetry').onclick = () => Native.call('nav', { a: 'reload' });
  $('addrBtn').onclick = () => Native.call('nav', { a: tab.loading ? 'stop' : 'reload' });
  $('bBack').onclick = () => Native.call('nav', { a: tab.home ? 'page' : 'back' });
  $('bHome').onclick = () => Native.call('nav', { a: 'home' });
  $('bDown').onclick = () => { UI.openPage('videos'); if (Downloads.active()) UI.setTab('dl'); };
  $('vidFab').onclick = () => Downloads.fromSite(tab.videos || [], tab);
  const go = text => { UI.closePage('searchPage'); UI.closePage('historyPage'); UI.closePage('tabsPage'); UI.closePage('videos'); return Native.call('go', { text }); };
  UI.openUrl = async url => { await Native.call('tabOpen', { url }); UI.closePage('videos'); UI.closePage('settingsPage'); };

  // ---------- search: typing happens at the top of the screen ----------
  let searchTimer = null;
  const firstRow = text => /^\S+\.\S+$/.test(text) && !/\s/.test(text) ? ['globe', 'Open ' + text] : ['search', 'Search for "' + text + '"'];
  async function suggest() {
    const text = $('searchInput').value.trim(), list = $('searchList');
    $('searchClear').hidden = !$('searchInput').value;
    const hits = text ? await Native.call('history', { q: text, limit: 6 }) || [] : [];
    if ($('searchInput').value.trim() !== text) return;          // typed on meanwhile
    list.innerHTML = ''; list.hidden = !text;
    if (!text) return;
    const [icon, label] = firstRow(text);
    row(list, icon, label, '', () => go(text));
    const seen = new Set();
    hits.forEach(h => { if (seen.has(h.url)) return; seen.add(h.url); row(list, 'clock', h.title || h.url, short(h.url), () => go(h.url)); });
  }
  function row(list, icon, label, small, onTap, cls) {
    const b = document.createElement('button'); b.className = 'opt' + (cls ? ' ' + cls : '');
    b.innerHTML = '<em>' + I(icon) + '</em><span class="g"><span></span><small></small></span>';
    b.querySelector('.g span').textContent = label; b.querySelector('small').textContent = small || ''; b.querySelector('small').hidden = !small;
    b.onclick = onTap; list.appendChild(b); return b;
  }
  const short = url => { try { const u = new URL(url); return u.host.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''); } catch (e) { return url; } };
  $('addr').onclick = () => {
    const input = $('searchInput');
    input.value = tab.home ? '' : tab.url;
    UI.openPage('searchPage'); input.focus(); input.select();        // focus inside the tap, or the iPhone keeps the keyboard down
    suggest();
  };
  $('searchInput').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(suggest, 120); });
  $('searchInput').addEventListener('keydown', e => { if (e.key === 'Enter') { const t = $('searchInput').value.trim(); $('searchInput').blur(); if (t) go(t); } });
  $('searchClear').onclick = () => { $('searchInput').value = ''; $('searchInput').focus(); suggest(); };
  $('searchCancel').onclick = () => { $('searchInput').blur(); UI.closePage('searchPage'); };

  // ---------- start page ----------
  const letter = s => (s.replace(/^(https?:\/\/)?(www\.)?/, '')[0] || '?').toUpperCase();
  const hostOf = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch (e) { return url; } };
  const nameOf = host => { const p = host.split('.'); const n = p.length > 1 ? p[p.length - 2] : p[0]; return n.charAt(0).toUpperCase() + n.slice(1); };
  async function drawStart() {
    const v = on('contCard', 'on') && window.Videos ? Videos.last() : null;
    $('cont').hidden = !v;
    if (v) { $('contName').textContent = v.name; $('contTh').style.backgroundImage = v.thumb ? 'url("' + v.thumb + '")' : ''; $('contInfo').textContent = v.duration ? Math.max(1, Math.round(v.duration / 60)) + ' min' : ''; }
    const pinned = Store.get('sites', []), hidden = Store.get('sitesHidden', []), taken = new Set(pinned.map(s => hostOf(s.url)));
    const seen = {}; (await Native.call('history', { limit: 1500 }) || []).forEach(h => { const k = hostOf(h.url); if (!taken.has(k) && !hidden.includes(k)) seen[k] = (seen[k] || 0) + 1; });
    const top = Object.keys(seen).sort((a, b) => seen[b] - seen[a]).slice(0, Math.max(0, 7 - pinned.length)).map(h => ({ url: 'https://' + h, title: nameOf(h), top: true }));
    const all = pinned.slice(0, 7).concat(top), box = $('sites');
    box.innerHTML = all.map(s => '<button class="tile"><i class="' + (s.top ? '' : 'p') + '"></i><span></span><em class="rm">' + I('x', 's') + '</em></button>').join('') +
      '<button class="tile" id="siteAdd"><i class="add">' + I('plus') + '</i><span>Add</span></button>';
    box.classList.toggle('editing', editing); $('sitesEdit').textContent = editing ? 'Done' : 'Edit'; $('sitesEdit').hidden = !all.length;
    box.querySelectorAll('.tile').forEach((el, i) => {
      const s = all[i]; if (!s) return;
      el.querySelector('i').textContent = letter(s.title || s.url); el.querySelector('span').textContent = s.title || hostOf(s.url);
      el.onclick = () => {
        if (!editing) { go(s.url); return; }
        if (s.top) Store.set('sitesHidden', hidden.concat(hostOf(s.url))); else Store.set('sites', pinned.filter(p => p.url !== s.url));
        drawStart();
      };
    });
    $('siteAdd').onclick = async () => {
      if (editing) return;
      const text = await UI.ask('Add a site', '', 'Add'); if (!text) return;
      const url = /^https?:\/\//i.test(text) ? text : 'https://' + text;
      if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) { UI.toast('That doesn\'t look like a website address.'); return; }
      pin(url, nameOf(hostOf(url)));
    };
  }
  function pin(url, title) {
    const sites = Store.get('sites', []).filter(s => hostOf(s.url) !== hostOf(url));
    if (sites.length >= 7) { UI.toast('The start page holds 7 sites. Remove one with Edit first.'); return; }
    sites.push({ url, title }); Store.set('sites', sites); UI.toast(title + ' is on your start page'); drawStart();
  }
  $('sitesEdit').onclick = () => { editing = !editing; drawStart(); };
  $('cont').onclick = () => { const v = Videos.last(); if (v) Player.open([v], 0, { loop: true }); };
  $('gearBtn').onclick = openSettings;
  Native.on('library', () => { if (tab.home) drawStart(); });

  // ---------- menu ----------
  function openMenu() {
    const web = !tab.home, grid = $('menuGrid'), list = $('menuList');
    $('adRow').hidden = !web || !on('adblock', 'on');
    $('adText').textContent = (tab.adsOff ? 'Off for ' : 'On for ') + tab.host; $('adSw').classList.toggle('on', !tab.adsOff);
    grid.innerHTML = ''; list.innerHTML = '';
    const cell = (icon, label, tap, opt) => {
      const b = document.createElement('button'); b.className = 'mg' + (opt && opt.on ? ' on' : ''); b.disabled = !!(opt && opt.off);
      b.innerHTML = I(icon) + '<span></span>'; b.querySelector('span').textContent = label; b.onclick = tap; grid.appendChild(b);
    };
    const act = a => () => { UI.closeSheets(); Native.call('page', { a }); };
    cell('desk', 'Desktop site', act('desktop'), { off: !web, on: web && tab.desktop });
    cell('search', 'Find on page', act('find'), { off: !web });
    cell('stopplay', 'Stop autoplay', () => { flip('autoplay', 'off'); UI.closeSheets(); UI.toast(on('autoplay', 'off') ? 'Videos on websites wait for your tap. This holds for tabs you open from now on.' : 'Websites may start videos by themselves again, in tabs you open from now on.'); }, { on: on('autoplay', 'off') });
    cell('share', 'Share', act('share'), { off: !web });
    cell('clock', 'History', () => { UI.closeSheets(); openHistory(); });
    cell('cam', 'Videos', () => { UI.closeSheets(); UI.openPage('videos'); });
    cell('mask', 'Private tab', () => { UI.closeSheets(); Native.call('tabOpen', { private: true }); });
    cell('gear', 'Settings', () => { UI.closeSheets(); openSettings(); });
    row(list, 'home', 'Add to start page', '', () => { UI.closeSheets(); let o = tab.url; try { o = new URL(tab.url).origin; } catch (e) {} pin(o, nameOf(tab.host)); }).disabled = !web;
    row(list, 'doc', 'Save as PDF', '', act('pdf')).disabled = !web;
    row(list, 'trash', 'Clear history', '', clearHistory, 'red');
    UI.openSheet('menuSheet');
  }
  const flip = (key, d) => Store.set(key, on(key, d) ? 'off' : 'on');
  $('bMenu').onclick = openMenu;
  $('adRow').onclick = async () => {
    const off = Store.get('adsOff', []).filter(h => h !== tab.host);
    if (!tab.adsOff) off.push(tab.host);
    Store.set('adsOff', off); tab.adsOff = !tab.adsOff;
    UI.closeSheets(); await Native.call('rulesChanged');
    UI.toast('Ad block is ' + (tab.adsOff ? 'off' : 'on') + ' for ' + tab.host);
  };
  async function clearHistory() {
    if (!await UI.confirm('Clear the history?', 'The list of visited pages and the recently closed tabs are removed. Your open tabs and your videos stay.', 'Clear history')) return;
    await Native.call('historyClear'); UI.toast('History cleared'); if (UI.pageOpen('historyPage')) openHistory(); if (tab.home) drawStart();
  }

  // ---------- history ----------
  function ago(ts) {
    const m = Math.floor((Date.now() / 1000 - ts) / 60);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; if (m < 1440) return Math.floor(m / 60) + ' h ago';
    return new Date(ts * 1000).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }
  async function openHistory() {
    const items = await Native.call('history', { limit: 300 }) || [], list = $('histList');
    list.innerHTML = ''; list.hidden = !items.length; $('histNone').hidden = !!items.length; $('histClear').hidden = !items.length;
    items.forEach(h => row(list, 'clock', h.title || short(h.url), short(h.url) + ' · ' + ago(h.time), () => go(h.url)));
    UI.openPage('historyPage');
  }
  $('histClear').onclick = clearHistory;

  // ---------- tabs ----------
  async function openTabs() {
    tabList = await Native.call('tabs') || [];
    kind = tab.private ? 'p' : 'n'; $('tabSearch').value = '';
    drawTabs(); UI.openPage('tabsPage');
  }
  function drawTabs() {
    const q = $('tabSearch').value.trim().toLowerCase(), mine = tabList.filter(t => t.private === (kind === 'p'));
    const shown = mine.filter(t => !q || (t.title + ' ' + t.url).toLowerCase().includes(q)), grid = $('tabGrid');
    $('tabsTitle').textContent = mine.length ? mine.length + (kind === 'p' ? ' private' : '') + (mine.length === 1 ? ' tab' : ' tabs') : kind === 'p' ? 'No private tabs' : 'No tabs';
    $('tabKind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === kind));
    grid.innerHTML = shown.map(t => '<div class="tabc' + (t.active ? ' on' : '') + '" role="button" tabindex="0"><div class="tt"><i></i><span></span><button class="tx" aria-label="Close tab">' + I('x', 's') + '</button></div><div class="shot"></div></div>').join('');
    grid.querySelectorAll('.tabc').forEach((el, i) => {
      const t = shown[i];
      el.querySelector('i').textContent = t.home ? 'H' : letter(t.host || t.url); el.querySelector('.tt span').textContent = t.home ? 'Start page' : (t.title || t.host || t.url);
      const shot = el.querySelector('.shot'); if (t.thumb) shot.style.backgroundImage = 'url("' + t.thumb + '")'; else shot.innerHTML = I(t.home ? 'home' : 'globe');
      el.onclick = async e => {
        if (e.target.closest('.tx')) { tabList = await Native.call('tabClose', { id: t.id }) || []; drawTabs(); return; }
        await Native.call('tabSelect', { id: t.id }); UI.closePage('tabsPage');
      };
    });
    $('tabNone').hidden = shown.length > 0;
    $('tabNone').textContent = q ? 'No tab matches "' + q + '".' : kind === 'p' ? 'Private tabs leave no history and forget their logins when you close them.' : '';
    $('tabsCloseAll').disabled = !mine.length;
  }
  $('bTabs').onclick = openTabs;
  $('tabSearch').addEventListener('input', drawTabs);
  $('tabKind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { kind = b.dataset.v; drawTabs(); } });
  $('tabNew').onclick = async () => { await Native.call('tabOpen', { private: kind === 'p' }); UI.closePage('tabsPage'); };
  $('tabsDone').onclick = () => UI.closePage('tabsPage');
  $('tabsCloseAll').onclick = async () => {
    const r = await Native.call('tabsCloseAll', { private: kind === 'p' }), n = r && r.closed || 0;
    tabList = await Native.call('tabs') || []; drawTabs();
    if (kind === 'p') UI.toast('Private tabs closed');
    else UI.toast(n ? n + (n === 1 ? ' tab closed' : ' tabs closed') : 'Tabs closed', n ? async () => { await Native.call('closedOpen', { count: n }); tabList = await Native.call('tabs') || []; drawTabs(); } : null);
  };

  // ---------- settings ----------
  function openSettings() {
    const body = $('setBody'); body.innerHTML = '';
    const sec = title => { const h = document.createElement('div'); h.className = 'sec'; h.textContent = title; body.appendChild(h); const c = document.createElement('div'); c.className = 'card'; body.appendChild(c); return c; };
    const line = (card, label, small, right, tap, cls) => {
      const b = document.createElement(tap ? 'button' : 'div'); b.className = 'srw' + (cls ? ' ' + cls : '');
      b.innerHTML = '<span class="g"><span></span><small></small></span>' + (right || '');
      b.querySelector('.g span').textContent = label; b.querySelector('small').textContent = small || ''; b.querySelector('small').hidden = !small;
      if (tap) b.onclick = () => tap(b); card.appendChild(b); return b;
    };
    const sw = (card, label, key, d, small, after) => line(card, label, small, '<span class="sw' + (on(key, d) ? ' on' : '') + '"></span>', b => { flip(key, d); b.querySelector('.sw').classList.toggle('on', on(key, d)); if (after) after(); });
    const rules = () => Native.call('rulesChanged');
    if (window.Premium) Premium.settingsRow(sec('Premium'), line);
    let c = sec('Blocking');
    sw(c, 'Ad block', 'adblock', 'on', '', () => { rules(); draw(); });
    sw(c, 'Hide cookie banners', 'cookies', 'on', '', rules);
    sw(c, 'Block pop-ups', 'popups', 'on');
    sw(c, 'Block jumps into other apps', 'appjumps', 'on');
    sw(c, 'Stop autoplay on websites', 'autoplay', 'off', 'For tabs you open from now on');
    c = sec('Browsing');
    const eng = line(c, 'Search engine', '', '<div class="seg" id="engSeg"><button data-v="google">Google</button><button data-v="duckduckgo">Duck</button><button data-v="yandex">Yandex</button></div>');
    const paintEng = () => eng.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === Store.get('engine', 'google')));
    eng.querySelectorAll('button').forEach(b => { b.onclick = () => { Store.set('engine', b.dataset.v); paintEng(); }; }); paintEng();
    sw(c, 'Bring tabs back after a restart', 'restore', 'on');
    line(c, 'Recently closed tabs', '', '<span class="val">' + I('chev', 's') + '</span>', recentlyClosed);
    c = sec('Sound');
    sw(c, 'Keep music playing on websites', 'webmix', 'off', 'Website videos play together with Spotify. For tabs you open from now on.');
    c = sec('Start page');
    sw(c, 'Show the continue card', 'contCard', 'on', '', () => { if (tab.home) drawStart(); });
    sw(c, 'Offer a download for copied links', 'catchOn', 'on');
    c = sec('Data');
    line(c, 'Clear history', '', '', clearHistory, 'red');
    line(c, 'Clear website data', 'Cookies and logins of all websites', '', async () => {
      if (!await UI.confirm('Clear website data?', 'You will be signed out of every website. Your videos and settings stay.', 'Clear website data')) return;
      await Native.call('siteDataClear'); UI.toast('Website data cleared');
    }, 'red');
    c = sec('About');
    const about = line(c, 'Hiyaa', '', '');
    Native.call('info').then(i => { if (i && i.version) about.querySelector('small').textContent = 'Version ' + i.version + ' (' + i.build + ')'; about.querySelector('small').hidden = false; });
    UI.openPage('settingsPage');
  }
  async function recentlyClosed() {
    const closed = await Native.call('closedList') || [], list = $('itemList');
    if (!closed.length) { UI.toast('No recently closed tabs'); return; }
    list.innerHTML = ''; $('itemTitle').textContent = 'Recently closed';
    closed.forEach((t, i) => row(list, 'globe', t.title || short(t.url), short(t.url), async () => { UI.closeSheets(); await Native.call('closedOpen', { index: i }); UI.closePage('settingsPage'); }));
    UI.openSheet('itemSheet');
  }

  // ---------- start ----------
  Native.call('tabState').then(st => { if (st && st.id) tab = st; draw(); });
  window.Browser = { openTabs, openMenu, openSettings, openHistory, go, state: () => tab, _test: { setSmall, chrome } };
})();
