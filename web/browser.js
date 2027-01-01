// The browser: start page, the bar under websites, search, tabs, menu, history, settings.
// The website itself is drawn by the iPhone side underneath this page; here are only the things around it.
(function () {
  const $ = id => document.getElementById(id);
  const on = (key, d) => Store.get(key, d) === 'on';
  let tab = { home: true, url: '', host: '', title: '', loading: false, progress: 0, videos: [], count: 1, privateCount: 0, failed: '', adsOff: false, desktop: false, private: false, hasPage: false };
  let small = false, editing = false, kind = 'n', tabList = [];
  const ENGINES = { google: ['Google', 'google.com'], duckduckgo: ['DuckDuckGo', 'duckduckgo.com'], yandex: ['Yandex', 'yandex.com'] };
  // Website icons are fetched by the iPhone side and kept as small pictures, one per site (window.__icons is their folder).
  const iconOf = host => window.__icons && /^[a-z0-9.-]+$/.test(host) ? window.__icons + host + '.png' : '';

  // ---------- fixed icons ----------
  $('gearBtn').innerHTML = I('gear'); $('crownBtn').innerHTML = I('crown'); $('contPlay').innerHTML = I('play'); $('hero').innerHTML = Bunny.winking();
  $('bBack').innerHTML = I('back'); $('bHome').innerHTML = I('home'); $('bMenu').innerHTML = I('menu'); $('bDown').innerHTML = I('down');
  $('addrGet').innerHTML = I('down'); $('bMiniGet').innerHTML = I('down'); $('tabsLead').innerHTML = I('search'); $('searchClear').innerHTML = I('x', 's'); $('tabNew').innerHTML = I('plus');
  $('werrBunny').innerHTML = Bunny.sleeping(); $('adLead').innerHTML = I('shield');
  document.querySelectorAll('[data-back]').forEach(b => { b.innerHTML = I('back'); b.onclick = () => UI.closePage(b.dataset.back); });

  // ---------- where the website shows ----------
  // The iPhone side needs to know how much room the bars take and whether the website may be touched right now.
  const pages = ['videos', 'archivePage', 'tabsPage', 'settingsPage', 'searchPage', 'premiumPage', 'trimPage'];
  const isOn = id => $(id).classList.contains('on');
  let strip = false;                                       // the "Watch in Hiyaa's player" strip is up: the bar is a row taller
  const barH = () => small ? 30 : strip ? 156 : 114;
  const safeBottom = () => parseFloat(getComputedStyle($('bbar')).paddingBottom) || 0;
  // The website's place on the screen: under the clock, above the bar. The start page also lies under the clock.
  const pageRect = home => { const top = home ? 0 : $('stProbe').offsetHeight; return { left: 0, top, width: innerWidth, height: innerHeight - top - barH() - safeBottom() }; };
  function chrome() {
    const sb = safeBottom(), top = pageRect(tab.home).top;
    const full = pages.some(isOn) || isOn('player'), covered = full || UI.sheetOpen() || UI.menuOpen() || !$('intro').hidden;
    document.documentElement.style.setProperty('--tb', (UI.sheetOpen() ? 6 : full ? 66 : barH()) + 'px');   // messages sit just above whatever is at the bottom
    // quiet: the videos list, the player or the trim screen is up, so a video on the website underneath stops playing
    Native.call('chrome', { top, mini: 30 + sb, bar: barH() + sb, pass: !tab.home && !tab.failed && !covered, quiet: isOn('videos') || isOn('player') || isOn('trimPage'), solid: [] });
  }
  let startTimer = null;
  UI.onLayers = () => { chrome(); clearTimeout(startTimer); startTimer = setTimeout(() => { if (tab.home) drawStart(); }, 150); };   // coming back to the start page: its cards may have changed
  addEventListener('resize', chrome);

  function setSmall(v) {
    v = v && !tab.home;
    if (v === small) return;
    small = v; $('bbar').classList.toggle('small', small);
    chrome();
  }
  Native.on('scroll', d => setSmall(!!d.down));
  $('bMini').onclick = () => setSmall(false);
  $('bbar').addEventListener('click', e => { if (small && e.target === $('bbar')) setSmall(false); });   // also the strip under the name, down to the screen's edge

  // ---------- the current tab ----------
  function draw() {
    $('start').classList.toggle('on', tab.home); $('web').hidden = tab.home;
    const adsOn = on('adblock', 'on') && !tab.adsOff;
    $('engBtn').hidden = !tab.home; $('addrLead').hidden = tab.home;        // start page: the search engine's icon; on a website: the shield
    $('addrLead').innerHTML = I(tab.private ? 'mask' : 'shield'); $('addrLead').classList.toggle('on', adsOn && !tab.private);
    $('bMiniLead').innerHTML = I(tab.private ? 'mask' : 'shield');
    $('addrText').textContent = tab.home ? 'Search or type a link' : (tab.host || tab.url); $('addrText').classList.toggle('ph', tab.home);
    $('addrBtn').hidden = tab.home; $('addrBtn').innerHTML = I(tab.loading ? 'x' : 'reload'); $('addrBtn').setAttribute('aria-label', tab.loading ? 'Stop' : 'Reload');
    $('bBack').disabled = tab.home && !tab.hasPage; $('bHome').classList.toggle('on', tab.home);
    $('tabCount').textContent = tab.private ? tab.privateCount : tab.count;
    $('bMiniText').textContent = tab.host;
    $('wprog').style.width = (tab.loading ? Math.max(8, tab.progress * 100) : 100) + '%'; $('wprog').style.opacity = tab.loading ? 1 : 0;
    $('werr').hidden = !tab.failed; $('werrText').textContent = tab.failed ? tab.failed + ' Check the address and your internet.' : '';
    const vids = tab.videos || [], best = vids.reduce((m, v) => Math.max(m, Math.min(v.w || 0, v.h || 0)), 0);
    // a video was found on this page: a download arrow shows in the address pill, nothing lies over the page
    $('addrGet').hidden = $('bMiniGet').hidden = tab.home || !vids.length || !!tab.failed;
    const offer = !$('addrGet').hidden && on('watch', 'on');
    if (offer !== strip) { strip = offer; $('bbar').classList.toggle('has', strip); chrome(); }
    $('addrGet').setAttribute('aria-label', vids.length > 1 ? 'Save one of the ' + vids.length + ' videos of this page' : 'Save the video of this page' + (best ? ', ' + best + 'p' : ''));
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
  $('addrGet').onclick = () => Downloads.fromSite(tab.videos || [], tab);
  // A website's video in Hiyaa's own player, without saving it. Where the website refuses that, its own player goes full screen instead.
  async function watch() {
    const page = tab, v = await Downloads.which(tab.videos || []); if (!v) return;
    const name = (v.title || page.title || page.host || 'video').replace(/\s+/g, ' ').trim().slice(0, 60) || 'video';
    Player.open([{ id: 'web:' + v.src, name, src: v.src, remote: true, save: () => Downloads.fromSite([v], page) }], 0,
      { onFail: () => { UI.toast('This website only plays its video on its own page. Opening it full screen there.'); Native.call('page', { a: 'fullscreen', src: v.src }); } });
  }
  $('bWatch').innerHTML = I('play', 's') + '<span>Watch in Hiyaa’s player</span>'; $('bWatch').onclick = watch;
  const go = text => { UI.closeSheets(); UI.closePage('searchPage'); UI.closePage('tabsPage'); UI.closePage('videos'); return Native.call('go', { text }); };

  // ---------- the search engine: its icon sits in the address pill, a tap on it changes the engine ----------
  const engine = () => ENGINES[Store.get('engine', 'google')] ? Store.get('engine', 'google') : 'google';
  const engMark = k => { const src = iconOf(ENGINES[k][1]); return (src ? '<img alt="" src="' + src + '">' : '') + ENGINES[k][0][0]; };   // its own icon once it is fetched, its first letter until then
  function paintEngine() {
    ['engBtn', 'engBtn2'].forEach(id => {
      const b = $(id); b.innerHTML = engMark(engine()); b.setAttribute('aria-label', 'Search engine: ' + ENGINES[engine()][0] + '. Tap to change.');
      const i = b.querySelector('img'); if (i) i.onerror = () => i.remove();
    });
  }
  function pickEngine(e) {
    UI.menu(e.currentTarget, Object.keys(ENGINES).map(k => ({ label: ENGINES[k][0], lead: '<span class="eng">' + engMark(k) + '</span>', icon: k === engine() ? 'check' : '', on: k === engine(),
      tap: () => { Store.set('engine', k); paintEngine(); } })), true);
  }
  $('engBtn').onclick = pickEngine; $('engBtn2').onclick = pickEngine; paintEngine();
  UI.openUrl = async url => { await Native.call('tabOpen', { url }); UI.closePage('videos'); UI.closePage('archivePage'); UI.closePage('settingsPage'); };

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
  // accounts.google.com, www.google.com and google.de/… are one site for the start page: "google.com" (or "bbc.co.uk")
  const siteOf = host => { const p = host.split('.'), n = p.length; if (n <= 2 || /^[\d.]+$/.test(host)) return host; return p.slice(/^(co|com|org|net|gov|edu|ac)$/.test(p[n - 2]) && p[n - 1].length === 2 ? -3 : -2).join('.'); };
  const signIn = host => /^(accounts?|login|signin|auth|oauth|sso|id|consent|myaccount)\./.test(host);    // pages that only sign you in are no place to go back to
  const nameOf = host => { const p = siteOf(host).split('.'); const n = p[0]; return n.charAt(0).toUpperCase() + n.slice(1); };
  async function drawStart() {
    const v = on('contCard', 'on') && window.Videos ? Videos.last() : null;
    $('cont').hidden = !v;
    if (v) { $('contName').textContent = v.name; $('contTh').style.backgroundImage = v.thumb ? 'url("' + v.thumb + '")' : ''; $('contInfo').textContent = v.duration ? Math.max(1, Math.round(v.duration / 60)) + ' min' : ''; }
    const pinned = Store.get('sites', []), hidden = Store.get('sitesHidden', []), taken = new Set(pinned.map(s => siteOf(hostOf(s.url))));
    const seen = {}; (await Native.call('history', { limit: 1500 }) || []).forEach(h => { const host = hostOf(h.url), k = siteOf(host); if (!signIn(host) && !taken.has(k) && !hidden.includes(k)) seen[k] = (seen[k] || 0) + 1; });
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
        if (s.top) Store.set('sitesHidden', hidden.concat(siteOf(hostOf(s.url)))); else Store.set('sites', pinned.filter(p => p.url !== s.url));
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
    const sites = Store.get('sites', []).filter(s => siteOf(hostOf(s.url)) !== siteOf(hostOf(url)));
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
    cell('clock', 'History', openHistory);
    cell('cam', 'Videos', () => { UI.closeSheets(); UI.openPage('videos'); });
    cell('mask', 'Private tab', () => { UI.closeSheets(); Native.call('tabOpen', { private: true }); });
    cell('gear', 'Settings', () => { UI.closeSheets(); openSettings(); });
    row(list, 'home', 'Add to start page', '', () => { UI.closeSheets(); let o = tab.url; try { o = new URL(tab.url).origin; } catch (e) {} pin(o, nameOf(tab.host)); }).disabled = !web;
    const marked = marks().some(m => m.url === tab.url);
    row(list, 'star', marked ? 'Remove bookmark' : 'Add bookmark', '', () => {
      UI.closeSheets();
      saveMarks(marked ? marks().filter(m => m.url !== tab.url) : [{ url: tab.url, title: tab.title || short(tab.url), time: Date.now() / 1000 }].concat(marks()));
      UI.toast(marked ? 'Bookmark removed' : 'Bookmark added');
    }).disabled = !web;
    row(list, 'flag', 'Bookmarks', '', () => openHistory('b'));
    if (web && /(^|\.)(x|twitter)\.com$/.test(tab.host)) row(list, 'down', 'Save everything on this page', 'Videos and pictures of the posts loaded so far', async () => {
      UI.closeSheets(); const r = await Native.call('pageLinks', { part: '/status/' }); Downloads.everything(r && r.links || []);
    });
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
    const fromList = !$('historySheet').hidden;
    if (!await UI.confirm('Clear the history?', 'The list of visited pages and the recently closed tabs are removed. Your open tabs and your videos stay.', 'Clear history')) { if (fromList) openHistory(); return; }
    await Native.call('historyClear'); UI.toast('History cleared'); if (tab.home) drawStart();
  }

  // ---------- history ----------
  function ago(ts) {
    const m = Math.floor((Date.now() / 1000 - ts) / 60);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; if (m < 1440) return Math.floor(m / 60) + ' h ago';
    return new Date(ts * 1000).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }
  // Bookmarks: pages kept by hand, newest first. They share the History sheet (the switch on top) and are never cleared with it.
  const marks = () => Store.get('bookmarks', []), saveMarks = list => Store.set('bookmarks', list);
  let histKind = 'h';                                      // 'h' history, 'b' bookmarks
  // A sheet over the lower 70% of the screen; the page you were on stays visible above it.
  async function drawHistory() {
    const saved = histKind === 'b', items = saved ? marks() : await Native.call('history', { limit: 300 }) || [], list = $('histList');
    list.innerHTML = ''; list.hidden = !items.length; $('histNone').hidden = !!items.length; $('histClear').hidden = saved || !items.length;
    $('histNone').textContent = saved ? 'No bookmarks yet. Open the menu on a page and tap “Add bookmark”.' : 'Nothing here yet. Pages you visit show up in this list.';
    $('histKind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === histKind));
    items.forEach(h => {
      let site = ''; try { site = new URL(h.url).hostname.replace(/^www\./, ''); } catch (e) {}       // the icons are kept under the plain site name
      const el = document.createElement('div'), src = iconOf(site); el.className = 'opt hrow'; el.setAttribute('role', 'button'); el.tabIndex = 0;
      el.innerHTML = '<em class="fav">' + I('globe') + (src ? '<img alt="" src="' + src + '">' : '') + '</em><span class="g"><span></span><small></small></span><button class="more" aria-label="More">' + I('more') + '</button>';
      el.querySelector('.g span').textContent = h.title || short(h.url); el.querySelector('small').textContent = short(h.url) + (saved ? '' : ' · ' + ago(h.time));
      const img = el.querySelector('img'); if (img) img.onerror = () => img.remove();          // no icon fetched for this site (yet): the globe stays
      el.onclick = e => { const more = e.target.closest('.more'); if (more) historyMenu(more, h); else go(h.url); };
      list.appendChild(el);
    });
  }
  async function openHistory(kind) { histKind = kind === 'b' ? 'b' : 'h'; await drawHistory(); UI.openSheet('historySheet'); }
  $('histKind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { histKind = b.dataset.k; drawHistory(); } });
  function historyMenu(anchor, h) {
    if (histKind === 'b') return UI.menu(anchor, [
      { label: 'Open in new tab', icon: 'plus', tap: () => { UI.closeSheets(); Native.call('tabOpen', { url: h.url }); } },
      { label: 'Open in private tab', icon: 'mask', tap: () => { UI.closeSheets(); Native.call('tabOpen', { url: h.url, private: true }); } },
      { label: 'Rename', icon: 'pen', tap: async () => {
        const name = await UI.ask('Rename bookmark', h.title, 'Save');
        if (name) saveMarks(marks().map(m => m.url === h.url ? Object.assign({}, m, { title: name }) : m));
        openHistory('b');                                  // asking closed the sheet
      } },
      { label: 'Share link', icon: 'share', tap: () => Native.call('shareLink', { url: h.url }) },
      { label: 'Delete', icon: 'trash', red: true, tap: () => { saveMarks(marks().filter(m => m.url !== h.url)); drawHistory(); } }
    ]);
    UI.menu(anchor, [
      { label: 'Open in new tab', icon: 'plus', tap: () => { UI.closeSheets(); Native.call('tabOpen', { url: h.url }); } },
      { label: 'Open in background tab', icon: 'tabs', tap: async () => { await Native.call('tabOpen', { url: h.url, background: true }); UI.toast('Opened in a background tab'); } },
      { label: 'Open in private tab', icon: 'mask', tap: () => { UI.closeSheets(); Native.call('tabOpen', { url: h.url, private: true }); } },
      { label: 'Add to start page', icon: 'home', tap: () => { let o = h.url; try { o = new URL(h.url).origin; } catch (e) {} pin(o, nameOf(hostOf(h.url))); } },
      { label: 'Share link', icon: 'share', tap: () => Native.call('shareLink', { url: h.url }) },
      { label: 'Delete', icon: 'trash', red: true, tap: async () => { await Native.call('historyDelete', { url: h.url, time: h.time }); await drawHistory(); if (tab.home) drawStart(); } }
    ]);
  }
  $('histClear').onclick = clearHistory;

  // ---------- tabs ----------
  // The page shrinks into its little window, and a little window grows back into the page. While the picture flies,
  // the bar and the overview's own bottom row fade into each other, and the website itself is never seen twice.
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cardOf = id => [...$('tabGrid').children].find(c => c.dataset.id === id);
  let slow = 1;                                             // the build films the animation once in slow motion
  // 0.3 s. The curve sets off quickly but not at full speed: the first moving picture can come a frame or two late,
  // and with a flying start it had by then covered a third of the way and seemed to jump.
  const fly = () => ({ duration: 300 * slow, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'both' });
  const frames = n => new Promise(r => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); });
  const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
  // The picture, ready to be drawn (nothing flies before that); null if there is none or it takes too long.
  const picture = src => within(new Promise(r => { const i = new Image(); i.alt = ''; i.onerror = () => r(null); i.src = src; (i.decode ? i.decode() : Promise.reject()).then(() => r(i), () => { if (i.complete && i.naturalWidth) r(i); else i.onload = () => r(i); }); }), 700).then(i => i || null);
  let flying = false;
  // box: the page's place on the screen. card: the picture's place in the little window. open: page -> window.
  // Gives the flying picture and its two movements; "run" sets them going.
  function morph(img, box, card, open) {
    const g = document.createElement('div'), c = document.createElement('div');
    const k = card.width / box.width, cut = Math.min(box.height, card.height / k), round = 24 / k;
    g.className = 'ghost'; Object.assign(g.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px' });
    c.style.height = box.height + 'px'; img.style.height = box.height + 'px'; c.appendChild(img); g.appendChild(c); document.body.appendChild(g);
    const big = { transform: 'translate(0px,0px) scale(1)' }, little = { transform: 'translate(' + (card.left - box.left) + 'px,' + (card.top - box.top) + 'px) scale(' + k + ')' };
    const whole = { height: box.height + 'px', borderRadius: '0px 0px 0px 0px' }, part = { height: cut + 'px', borderRadius: '0px 0px ' + round + 'px ' + round + 'px' };
    const how = fly();
    return { g, moves: [g.animate(open ? [big, little] : [little, big], how), c.animate(open ? [whole, part] : [part, whole], how)] };
  }
  // Everything that moves is first drawn once in its starting state and only then set in motion. That first drawing is the
  // costly one (the whole overview, the big picture). If the clock already ran during it, the start of the movement was
  // skipped and the picture seemed to jump into place.
  async function run(moves) {
    moves.forEach(a => a.pause());
    await within(frames(2), 400);
    moves.forEach(a => a.play());
    await moves[0].finished.catch(() => {});
  }
  // The bar over the overview, fading out or in. Under it lies a strip in the page's colour over the whole Tabs/Private
  // switch: the switch sits half under the bar and half under the page picture, and whichever of the two moved away first
  // left it cut in half. With the strip it comes and goes as a whole: when the overview opens only after the picture has
  // cleared it, when a tab is chosen before the picture gets there.
  function lift(from, to) {
    const bar = $('bbar'), lid = document.createElement('div'), sw = $('tabsPage').querySelector('.tkind').getBoundingClientRect(), opening = from > to;
    lid.className = 'lid'; Object.assign(lid.style, { top: sw.top + 'px', height: sw.height + 'px' });
    bar.parentNode.insertBefore(lid, bar); bar.classList.add('lift');           // same layer as the lifted bar, but earlier in the page: the bar lies on top
    const fade = [{ opacity: from }, { opacity: to }];
    const moves = [bar.animate(fade, { duration: 200 * slow, easing: 'ease', fill: 'forwards' }),
      lid.animate(fade, opening ? { duration: 130 * slow, delay: 140 * slow, easing: 'ease', fill: 'both' } : { duration: 100 * slow, easing: 'ease', fill: 'forwards' })];   // going, it is quicker than the bar: the switch dims evenly, not in two halves
    return { moves, drop: () => { moves[0].cancel(); bar.classList.remove('lift'); lid.remove(); } };
  }
  // Pictures of the little windows that got ready while something was flying are shown afterwards: drawing them in
  // the middle of the flight made it stumble.
  const showPictures = () => $('tabGrid').querySelectorAll('img[data-ok]:not(.in)').forEach(i => i.classList.add('in'));
  async function openTabs() {
    if (flying) return; flying = true;
    try {
      const from = pageRect(tab.home), page = $('tabsPage');
      const pre = early; early = null;                                     // asked for when the finger went down, a tenth of a second ago
      tabList = await (pre && pre.home === tab.home && performance.now() - pre.at < 1500 ? pre.list : Native.call('tabs', { home: tab.home })) || [];   // "home": the start page is on screen right now, so a picture of it can be taken
      kind = tab.private ? 'p' : 'n'; $('tabSearch').value = '';
      drawTabs();
      const t = tabList.find(x => x.active), others = [...$('tabGrid').querySelectorAll('.shot img')].slice(0, 8).map(i => i.ready);
      const img = t && t.thumb && !still() ? await picture(t.thumb) : null;
      if (img) await within(Promise.all(others), 120);                     // the other windows' pictures too if they are quick; the slow ones come after the flight
      showPictures();
      UI.openPage('tabsPage');
      const card = img && cardOf(t.id);
      if (!card) { page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease' }); return; }
      card.scrollIntoView({ block: 'center' });
      const shot = card.querySelector('.shot'); shot.style.visibility = 'hidden';
      // The overview stands there in full from the first moment, hidden by the picture (over the page's place), the bar and
      // the strip (over its bottom row). The picture shrinking and the bar fading uncover it; nothing of it has to fade in.
      const bar = lift(1, 0), fl = morph(img, from, shot.getBoundingClientRect(), true);
      await run([...fl.moves, ...bar.moves]);
      shot.style.visibility = '';
      const own = shot.querySelector('img');                               // the window's own picture stands, fully there, before the flying one goes
      if (own) { own.style.transition = 'none'; own.classList.add('in'); if (own.decode) await within(own.decode().catch(() => {}), 300); }
      await within(frames(2), 400); fl.g.remove(); bar.drop();
    } finally { flying = false; showPictures(); }
  }
  async function leaveTabs(id) {
    if (flying) return; flying = true;
    try {
      const t = tabList.find(x => x.id === id), card = t && cardOf(id), shot = card && card.querySelector('.shot'), r = shot && shot.getBoundingClientRect();
      const fly = t && t.thumb && r && r.bottom > 0 && r.top < innerHeight && !still();
      const [, img] = await Promise.all([Native.call('tabSelect', { id }), fly ? picture(t.thumb) : null]);
      if (!img) { UI.closePage('tabsPage'); return; }
      shot.style.visibility = 'hidden';
      const bar = lift(0, 1), fl = morph(img, pageRect(t.home), shot.getBoundingClientRect(), false);
      await run([...fl.moves, ...bar.moves]);
      UI.closePage('tabsPage', true); bar.drop();                          // the real page is underneath by now
      await fl.g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: 'ease', fill: 'forwards' }).finished.catch(() => {});
      fl.g.remove();
    } finally { flying = false; }
  }
  function drawTabs() {
    const q = $('tabSearch').value.trim().toLowerCase(), mine = tabList.filter(t => t.private === (kind === 'p'));
    const shown = mine.filter(t => !q || (t.title + ' ' + t.url).toLowerCase().includes(q)), grid = $('tabGrid');
    $('tabsTitle').textContent = mine.length ? mine.length + (kind === 'p' ? ' private' : '') + (mine.length === 1 ? ' tab' : ' tabs') : kind === 'p' ? 'No private tabs' : 'No tabs';
    $('tabKind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === kind));
    grid.innerHTML = shown.map(t => '<div class="tabc' + (t.active ? ' on' : '') + '" data-id="' + t.id + '" role="button" tabindex="0"><div class="tt"><i></i><span></span><button class="tx" aria-label="Close tab">' + I('x', 's') + '</button></div><div class="shot"></div></div>').join('');
    grid.querySelectorAll('.tabc').forEach((el, i) => {
      const t = shown[i];
      el.querySelector('i').textContent = t.home ? 'H' : letter(t.host || t.url); el.querySelector('.tt span').textContent = t.home ? 'Start page' : (t.title || t.host || t.url);
      const shot = el.querySelector('.shot'), blank = () => { shot.innerHTML = I(t.home ? 'home' : 'globe'); };
      if (t.thumb) {
        const im = new Image(); im.alt = ''; im.decoding = 'async'; im.onerror = blank; im.src = t.thumb; shot.appendChild(im);
        // "ready": loaded and unpacked, so showing it costs nothing. While a picture is flying it waits (see showPictures).
        im.ready = (im.decode ? im.decode() : new Promise((yes, no) => { im.onload = yes; im.addEventListener('error', no); })).then(() => { im.dataset.ok = '1'; if (!flying) im.classList.add('in'); }, () => {});
      } else blank();
      el.onclick = async e => {
        if (e.target.closest('.tx')) { tabList = await Native.call('tabClose', { id: t.id }) || []; drawTabs(); return; }
        leaveTabs(t.id);
      };
    });
    $('tabNone').hidden = shown.length > 0;
    $('tabNone').textContent = q ? 'No tab matches "' + q + '".' : kind === 'p' ? 'Private tabs leave no history and forget their logins when you close them.' : '';
    $('tabsCloseAll').disabled = !mine.length;
  }
  $('bTabs').onclick = openTabs;
  // The picture of the page takes the iPhone a moment. Asking for it when the finger goes down, not when it lifts, saves that moment.
  let early = null;
  $('bTabs').addEventListener('pointerdown', () => { if (!flying) early = { at: performance.now(), home: tab.home, list: Native.call('tabs', { home: tab.home }) }; });
  $('tabSearch').addEventListener('input', drawTabs);
  $('tabKind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { kind = b.dataset.v; drawTabs(); } });
  $('tabNew').onclick = async () => { await Native.call('tabOpen', { private: kind === 'p' }); UI.closePage('tabsPage'); };
  $('tabsDone').onclick = () => { const t = tabList.find(x => x.active && x.private === (kind === 'p')); if (t) leaveTabs(t.id); else UI.closePage('tabsPage'); };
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
    sw(c, 'Offer Hiyaa’s player', 'watch', 'on', 'A strip above the toolbar when a page has a video', () => draw());
    sw(c, 'Block pop-ups', 'popups', 'on');
    sw(c, 'Block jumps into other apps', 'appjumps', 'on');
    sw(c, 'Stop autoplay on websites', 'autoplay', 'off', 'For tabs you open from now on');
    c = sec('Browsing');
    const eng = line(c, 'Search engine', '', '<div class="seg" id="engSeg"><button data-v="google">Google</button><button data-v="duckduckgo">Duck</button><button data-v="yandex">Yandex</button></div>');
    const paintEng = () => eng.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === Store.get('engine', 'google')));
    eng.querySelectorAll('button').forEach(b => { b.onclick = () => { Store.set('engine', b.dataset.v); paintEng(); paintEngine(); }; }); paintEng();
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
    const look = sec('Look');
    const ico = line(look, 'App icon', '', '<span class="icons"><button data-v="" aria-label="Pink icon"><img src="img/icon-pink.png" alt=""></button><button data-v="AppIconDark" aria-label="Black icon"><img src="img/icon-black.png" alt=""></button></span>');
    const paintIco = name => ico.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === name));
    Native.call('appIcon').then(r => { if (r && r.can === false) { look.previousElementSibling.remove(); look.remove(); } else paintIco(r && r.name || ''); });   // can: false = this iPhone can't swap icons
    ico.querySelectorAll('button').forEach(b => { b.onclick = async () => {
      if (b.classList.contains('on')) return;
      const r = await Native.call('appIcon', { name: b.dataset.v });      // iOS itself then says that the icon changed
      if (r && r.error) UI.toast(r.error); else paintIco(b.dataset.v);
    }; });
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
  window.Browser = { openTabs, openMenu, openSettings, openHistory, go, watch, state: () => tab, _test: { setSmall, chrome, siteOf, pageRect, slow: k => { slow = k; }, flying: () => flying } };
})();
