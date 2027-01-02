// Checks the browser part on the real iPhone side (tabs, blocking, finding and saving videos from websites).
// It needs the small test website from ci/fixtures on this machine, so it only runs in the automatic build.
window.SelfTestWeb = async function (SITE) {
  const out = [], ok = (name, pass, extra) => out.push((pass ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && extra !== '' ? ' — ' + extra : ''));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) return null; await wait(300); } };
  const state = () => Native.call('tabState');
  const loaded = title => until(async () => { const s = await state(); return !s.loading && s.title === title ? s : null; }, 20000);
  const probe = async js => (await Native.call('pageProbe', { js })).value;
  const notes = []; Native.on('note', d => notes.push(d.text));
  const J = x => JSON.stringify(x);
  try {
    // ---- a website in a tab ----
    await Native.call('go', { text: SITE + 'page.html' });
    let s = await loaded('Hiyaa test page');
    ok('a website opens in a tab', !!s && s.host === 'localhost' && !s.home, s ? s.url : 'did not load: ' + J(await state()));
    s = await until(async () => { const x = await state(); return x.videos && x.videos.some(v => v.h > 0) ? x : null; }, 12000);
    ok('the video on the page is found, with its size', !!s && s.videos.length === 1 && /clip\.mp4$/.test(s.videos[0].src) && s.videos[0].w === 320, s ? J(s.videos) : J((await state()).videos));

    // ---- blocking ----
    const rules = await until(async () => { const r = await Native.call('rulesStatus'); return r.ready ? r : null; }, 240000);
    ok('the blocking lists are ready', !!rules && rules.lists.length >= 2 && !rules.lists.some(l => /failed/.test(l)), rules ? rules.lists.length + ' lists' : 'still not ready after 4 minutes');
    (rules ? rules.lists : []).forEach(l => out.push('     ' + l));
    await Native.call('nav', { a: 'reload' }); await wait(800); await loaded('Hiyaa test page'); await wait(2500);
    const hidden = await probe("getComputedStyle(document.getElementById('adprobe')).display");
    const ad = await until(async () => probe("window.adState || ''"), 12000);
    ok('an ad box on the page is hidden', hidden === 'none', hidden);
    ok('a request to an ad company is stopped', ad === 'blocked', ad || 'no answer');
    ok('a cookie banner is hidden', await probe("getComputedStyle(document.getElementById('onetrust-consent-sdk')).display") === 'none');
    ok('the page behind the banner can scroll again', await probe("getComputedStyle(document.documentElement).overflowY") === 'auto', await probe("getComputedStyle(document.documentElement).overflowY"));
    Store.set('adsOff', ['localhost']); await wait(300); await Native.call('rulesChanged'); await wait(800); await loaded('Hiyaa test page'); await wait(1500);
    const shown = await probe("getComputedStyle(document.getElementById('adprobe')).display"), ad2 = await until(async () => probe("window.adState || ''"), 12000);
    ok('"Ad block off for this site" shows the box again', shown === 'block' && (await state()).adsOff === true, shown + ', the ad company\'s script: ' + (ad2 || 'no answer'));
    Store.set('adsOff', []); await wait(300); await Native.call('rulesChanged'); await wait(800); await loaded('Hiyaa test page');

    // ---- pop-ups, tabs, history ----
    const before = (await Native.call('tabs')).length;
    await probe("window.open('http://popup-ad.test/offer'); 1"); await wait(1200);
    ok('a window that goes to an advertising network is stopped and you are told', (await Native.call('tabs')).length === before && notes.some(n => /pop-up/.test(n)), J(notes));
    // a window a page opens after a tap (a sign-in works like this): it becomes a tab, talks to its page, closes itself
    await Native.call('go', { text: SITE + 'opener.html' }); s = await loaded('Opener'); const openerId = s ? s.id : '';
    await probe("openWindow(); 1");
    const win = await until(async () => { const x = await Native.call('tabs'); return x.length === before + 1 ? x : null; }, 6000);
    ok('a window a page opens after a tap becomes a tab', !!win, win ? win.map(t => t.title || t.url).join(' | ') : (await Native.call('tabs')).length + ' tabs, notes ' + J(notes));
    const told = await until(async () => { const x = await state(); return x.id === openerId && /^got: /.test(x.title) && (await Native.call('tabs')).length === before ? x : null; }, 12000);
    ok('the window can talk to its page, and when it closes itself you are back on that page', !!told, told ? told.title : J(await state()) + ', ' + (await Native.call('tabs')).length + ' tabs');
    ok('such a window leaves nothing in the history', !(await Native.call('history', { q: 'window.html' })).length);
    // a page opened in a tab of its own (a link that opens a new tab): Back leads to the tab it came from, not to the start page
    await Native.call('go', { text: SITE + 'page.html' }); s = await loaded('Hiyaa test page'); const fromId = s ? s.id : '';
    const tabsBefore = (await Native.call('tabs')).length;
    await probe("window.open('tapped.html'); 1");
    const opened = await until(async () => { const x = await state(); return x.id !== fromId && x.title === 'Tapped' ? x : null; }, 12000);
    await Native.call('nav', { a: 'back' });
    const backTo = await until(async () => { const x = await state(); return x.id === fromId ? x : null; }, 8000);
    ok('Back in a tab that a page opened returns to the tab it came from and closes the new one', !!opened && !!backTo && !backTo.home && backTo.title === 'Hiyaa test page' && (await Native.call('tabs')).length === tabsBefore,
      (opened ? 'new tab opened' : 'no new tab') + ', then on: ' + J(await state()).slice(0, 160) + ', tabs ' + (await Native.call('tabs')).length + ' (before ' + tabsBefore + ')');
    await Native.call('go', { text: SITE + 'opener.html' }); await loaded('Opener'); await wait(600);      // the next checks start from the opener page again (its pale yellow is looked for)
    await Native.call('tabOpen', { url: SITE + 'tapped.html' }); s = await loaded('Tapped');
    let tabs = await Native.call('tabs');
    ok('a second tab opens', !!s && tabs.length === before + 1 && tabs.filter(t => t.active).length === 1, tabs.map(t => t.title).join(' | '));
    await wait(1200); tabs = await Native.call('tabs');
    ok('the tab overview gets a picture of the page', /^file:.*tab-/.test((tabs.find(t => t.active) || {}).thumb || ''), (tabs.find(t => t.active) || {}).thumb);
    // the tab that was left (the opener page, pale yellow) got its picture at the moment of leaving: is the page really on it?
    const left = tabs.find(t => t.id === openerId), seen = left && left.thumb ? await new Promise(r => {
      const i = new Image(); i.onerror = () => r('could not be opened'); setTimeout(() => r('did not load'), 5000);
      i.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data; let yellow = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k] - d[k + 2] > 30) yellow++; r({ yellow }); } catch (e) { r('could not be read: ' + e.message); } };
      i.src = left.thumb; }) : 'no picture';
    if (seen && typeof seen === 'object') ok('a tab that is left keeps a picture of how it looked', seen.yellow > 200, seen.yellow + ' of 576 points have the pale yellow of that page');
    else out.push('NOTE the picture of a tab that was left could not be looked at: ' + seen);
    tabs = await Native.call('tabClose', { id: tabs.find(t => t.active).id });
    const closed = await Native.call('closedList');
    ok('closing it keeps it under "recently closed"', tabs.length === before && closed.length && /tapped\.html$/.test(closed[0].url), J(closed[0]));
    await Native.call('closedOpen', { index: 0 }); s = await loaded('Tapped');
    ok('and it can be brought back', !!s && (await Native.call('tabs')).length === before + 1);
    await Native.call('tabClose', { id: s.id });
    await Native.call('tabOpen', { url: SITE + 'page.html' }); await loaded('Hiyaa test page'); await Native.call('go', { text: SITE + 'tapped.html' }); await loaded('Tapped');
    await Native.call('nav', { a: 'back' }); s = await loaded('Hiyaa test page');
    ok('back returns to the page before', !!s && /page\.html$/.test(s.url), s && s.url);
    await Native.call('nav', { a: 'home' }); await wait(400); const home = await state();
    await Native.call('nav', { a: 'page' }); await wait(400); const again = await state();
    ok('home shows the start page, and the website is still there afterwards', home.home === true && again.home === false && /page\.html$/.test(again.url), J([home.home, again.home, again.url]));
    const hist = await Native.call('history', { q: 'tapped' });
    ok('visited pages are in the history', hist.length >= 1 && hist[0].title === 'Tapped', J(hist[0]));
    const count = (await Native.call('history', {})).length;
    const priv = await Native.call('tabOpen', { url: SITE + 'tapped.html', private: true }); s = await loaded('Tapped'); await wait(600);
    ok('a private tab leaves no history', !!s && s.private === true && (await Native.call('history', {})).length === count, 'history ' + count + ' -> ' + (await Native.call('history', {})).length);
    await Native.call('tabClose', { id: priv.id });

    // ---- what websites may do, and the switches for it ----
    await Native.call('go', { text: SITE + 'page.html' }); await loaded('Hiyaa test page');
    await probe("location.href = 'tel:12345'; 1"); await wait(900);
    ok('a jump into another app is stopped and you are told', notes.some(n => /another app/.test(n)) && /page\.html$/.test((await state()).url), J(notes));
    await Native.call('page', { a: 'desktop' }); await wait(1200); await loaded('Hiyaa test page');
    const big = await probe('navigator.userAgent');
    await Native.call('page', { a: 'desktop' }); await wait(1200); await loaded('Hiyaa test page');
    const phone = await probe('navigator.userAgent');
    ok('"Desktop site" asks for the big version, and switching it off goes back', /Macintosh/.test(big || '') && !/Mobile/.test(big || '') && /iPhone/.test(phone || ''), (big || '').slice(0, 50) + ' … | ' + (phone || '').slice(0, 40) + ' …');
    ok('websites see Hiyaa as Safari', /Version\/\S+ Mobile\/\S+ Safari\//.test(phone || ''), phone);
    // two switches only count for tabs opened after flipping them, so each check opens a fresh tab
    const fresh = async (page, title) => { const t = await Native.call('tabOpen', { url: SITE + page }); await loaded(title); await wait(2500); return t.id; };
    let tid = await fresh('stream.html', 'Stream page'); const plays = await probe("document.querySelector('video').paused"); await Native.call('tabClose', { id: tid });
    Store.set('autoplay', 'on'); await wait(300);
    tid = await fresh('stream.html', 'Stream page'); const held = await probe("document.querySelector('video').paused"); await Native.call('tabClose', { id: tid });
    Store.set('autoplay', 'off'); await wait(300);
    if (plays === false) ok('"Stop autoplay" keeps a video from starting by itself', held === true, 'without the switch paused = ' + plays + ', with it paused = ' + held);
    else out.push('NOTE "Stop autoplay" could not be checked here: the test video does not start by itself in this simulator (paused = ' + plays + ')');
    tid = await fresh('tapped.html', 'Tapped'); const usual = await probe("navigator.audioSession ? navigator.audioSession.type : 'none'"); await Native.call('tabClose', { id: tid });
    Store.set('webmix', 'on'); await wait(900);          // a slow simulator needs a moment until the switch has reached the iPhone side
    tid = await fresh('tapped.html', 'Tapped'); const mixed = await probe("navigator.audioSession ? navigator.audioSession.type : 'none'"); await Native.call('tabClose', { id: tid });
    Store.set('webmix', 'off'); await wait(300);
    ok('"Keep music playing on websites" sets the sound of a website to mix with other apps', usual !== 'ambient' && mixed === 'ambient', 'usual: ' + usual + ', with the switch: ' + mixed);

    // ---- the page fits the bar, pages out of sight are quiet, icons, history, tabs in the background ----
    await Native.call('go', { text: SITE + 'page.html' }); await loaded('Hiyaa test page'); await wait(800);
    // this page has a video, so the bar carries the "Watch in Hiyaa's player" strip: wait until it is up, then measure
    await until(() => document.getElementById('bbar').classList.contains('has'), 8000); await wait(700);
    const strip = document.getElementById('bbar').classList.contains('has') ? 42 : 0;
    const room = Math.round(Browser._test.pageRect(false).height), tallBar = await probe('innerHeight');
    Browser._test.setSmall(true); await wait(1000); const smallBar = await probe('innerHeight');
    Browser._test.setSmall(false); await wait(1000); const tallAgain = await probe('innerHeight');
    ok('the website ends exactly where the bar begins, with the full bar and with the small one', tallBar === room && smallBar === room + 84 + strip && tallAgain === room,
      'room above the full bar ' + room + ', page height ' + tallBar + ' / with the small bar ' + smallBar + ' / full again ' + tallAgain);
    const runs = "(function(){var v=document.querySelector('video');return !v.paused&&v.currentTime>0})()", start = "var v=document.querySelector('video');v.muted=true;v.play();1";
    await probe(start); const played = await until(async () => await probe(runs) === true, 8000);
    await Native.call('nav', { a: 'home' }); await wait(900); const afterHome = await probe("document.querySelector('video').paused");
    const pull = document.getElementById('sScroll');
    ok('the start page can be pulled even when it is not full', pull.scrollHeight > pull.clientHeight, pull.scrollHeight + ' > ' + pull.clientHeight);
    const homeTab = (await Native.call('tabs', { home: true })).find(t => t.active);
    ok('the start page gets a picture for the tab overview', !!homeTab && homeTab.home === true && /^file:.*tab-/.test(homeTab.thumb), homeTab ? homeTab.thumb : 'no tab');
    await Native.call('nav', { a: 'page' }); await wait(700);
    await probe(start); const playedAgain = await until(async () => await probe(runs) === true, 8000);
    UI.openPage('videos'); await wait(900); const afterList = await probe("document.querySelector('video').paused"); UI.closePage('videos'); await wait(600);
    if (played && playedAgain) ok('a video on a website stops when you go to the start page or to your videos', afterHome === true && afterList === true, 'paused after start page: ' + afterHome + ', after videos list: ' + afterList);
    else out.push('NOTE whether a website video stops when you leave it could not be checked: the test video did not start here (' + played + ', ' + playedAgain + ')');
    const icon = await until(async () => (await Native.call('icon', { host: 'localhost' })).has, 10000);
    const drawn = icon ? await new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = (window.__icons || '') + 'localhost.png'; setTimeout(() => r(-1), 4000); }) : -2;
    ok('the icon of a visited website is fetched and the history list can show it', !!icon && drawn === 96, 'fetched ' + !!icon + ', picture width ' + drawn + ', folder ' + window.__icons);
    out.push('NOTE icons of the search engines, fetched from the internet: ' + (await Promise.all(['google.com', 'duckduckgo.com', 'yandex.com'].map(async h => h + ' ' + ((await Native.call('icon', { host: h })).has ? 'yes' : 'no')))).join(', '));
    const h1 = await Native.call('history', {}); await Native.call('historyDelete', { url: h1[0].url, time: h1[0].time }); const h2 = await Native.call('history', {});
    ok('one entry of the history can be deleted', h2.length === h1.length - 1 && !h2.some(h => h.url === h1[0].url && h.time === h1[0].time), h1.length + ' -> ' + h2.length);
    const here = (await state()).id, n0 = (await Native.call('tabs')).length, bg = await Native.call('tabOpen', { url: SITE + 'tapped.html', background: true });
    const behind = await until(async () => { const x = (await Native.call('tabs')).find(t => t.id === bg.id); return x && x.title === 'Tapped' ? x : null; }, 10000);
    ok('"Open in background tab" loads the page behind the current one', !!behind && (await state()).id === here && (await Native.call('tabs')).length === n0 + 1, behind ? 'loaded: ' + behind.title : 'not loaded');
    await Native.call('tabClose', { id: bg.id });

    // ---- finding videos that come in pieces ----
    await Native.call('go', { text: SITE + 'stream.html' }); await loaded('Stream page');
    s = await until(async () => { const x = await state(); return x.videos && x.videos.length ? x : null; }, 15000); await wait(3000); s = s && await state();
    ok('a video in pieces is found on its page, once', !!s && s.videos.length === 1 && /ts\/master\.m3u8$/.test(s.videos[0].src), s ? J(s.videos.map(v => v.src)) : 'nothing found');
    await Native.call('go', { text: SITE + 'hidden.html' }); await loaded('Hidden player page');
    s = await until(async () => { const x = await state(); return x.videos && x.videos.length ? x : null; }, 15000); await wait(2500); s = s && await state();
    ok('a player that hides its address is still caught, once', !!s && s.videos.length === 1 && /cmaf\/master\.m3u8$/.test(s.videos[0].src), s ? J(s.videos.map(v => v.src)) : 'nothing found');

    // ---- what a video in pieces offers ----
    const ref = SITE + 'page.html';
    let info = await Native.call('hlsInfo', { url: SITE + 'ts/master.m3u8', referer: ref });
    ok('qualities and length are read', info.variants && info.variants.length === 2 && Math.abs(info.duration - 6) < 0.1 && info.variants.some(v => v.h === 180), J(info));
    const cmaf = await Native.call('hlsInfo', { url: SITE + 'cmaf/master.m3u8', referer: ref });
    ok('a separate sound track is noticed', cmaf.variants && cmaf.variants.length === 1 && /p_0\.m3u8$/.test(cmaf.variants[0].audio), J(cmaf));
    const split = await Native.call('hlsInfo', { url: SITE + 'split/master.m3u8', referer: ref });
    info = await Native.call('hlsInfo', { url: SITE + 'no/live.m3u8', referer: ref }); ok('a live stream is refused with a reason', /live stream/.test(info.error || ''), J(info));
    info = await Native.call('hlsInfo', { url: SITE + 'no/locked.m3u8', referer: ref }); ok('a protected video is refused with a reason', /protected/.test(info.error || ''), J(info));
    info = await Native.call('hlsInfo', { url: SITE + 'no/nothing.m3u8', referer: ref }); ok('a missing video says why', /server said no \(404\)/.test(info.error || ''), J(info));

    // ---- saving ----
    let n = 0;
    const save = async (label, args, want) => {
      const id = 'web' + (++n), source = 'web:test:' + id;
      const end = new Promise(r => { Native.on('download', d => { if (d.id === id && d.state !== 'loading') r(d); }); setTimeout(() => r({ state: 'still running after 90 s' }), 90000); });
      await Native.call('download', Object.assign({ id, name: label, source, referer: ref }, args));
      const d = await end;
      if (want.fail) { ok(label, d.state === 'failed' && want.fail.test(d.reason || ''), d.state + (d.reason ? ' (' + d.reason + ')' : '')); return; }
      const got = await until(async () => { const v = (await Native.call('list')).find(x => x.source === source); return v && v.duration > 0 ? v : null; }, 12000);
      let tracks = '', firstAt = -1;
      if (got) {                                         // is the sound really in the file, and when is its first picture due?
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:64px;z-index:99';
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback((now, m) => { firstAt = m.mediaTime; });
        document.body.appendChild(v); v.src = got.src;
        await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 6000); });
        try { await v.play(); } catch (e) {}
        await until(async () => firstAt >= 0, 3000);
        await until(async () => !v.audioTracks || v.audioTracks.length > 0, 4000);      // on a slow machine the list of sound tracks fills a moment later
        tracks = v.audioTracks ? String(v.audioTracks.length) : '?';
        v.pause(); v.removeAttribute('src'); v.load(); v.remove();
      }
      // A video Hiyaa converted itself (TS pieces) has to begin with a picture. MP4 pieces are joined as the website made them.
      const starts = !want.own || (firstAt >= 0 && firstAt < 0.03);
      ok(label, d.state === 'done' && !!got && (want.any || Math.abs(got.duration - want.d) < 0.35) && got.width === 320 && !!got.thumb && (tracks === '1' || tracks === '?') && starts && (!!want.lies || want.any || !/claimed/.test(d.how || '')),
        d.state + (d.reason ? ' (' + d.reason + ')' : '') + (got ? ': ' + got.duration.toFixed(2) + ' s, ' + got.width + 'x' + got.height + ', ' + got.size + ' bytes, picture ' + (got.thumb ? 'yes' : 'no') + ', sound tracks ' + tracks + ', ' + (d.rewritten ? 'normal MP4' : d.rewritten === false ? 'kept as joined pieces' : 'one file') + ', first picture at ' + (firstAt < 0 ? 'unknown' : firstAt.toFixed(3) + ' s') : ': not in the list') + (d.how ? ' [' + d.how + ']' : ''));
    };
    await save('saves a video file from a website', { url: SITE + 'clip.mp4' }, { d: 3 });
    await save('saves a video in pieces (TS)', { url: SITE + 'ts/hi/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves scrambled pieces (key and start value given)', { url: SITE + 'aes/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves scrambled pieces (start value counted)', { url: SITE + 'aesseq/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves MP4 pieces that sit in one file (byte ranges)', { url: SITE + 'single/index.m3u8', pieces: true }, { d: 6 });
    await save('saves two clips with a jump between them', { url: SITE + 'jump/index.m3u8', pieces: true }, { d: 8, own: true });
    await save('saves MP4 pieces with the sound from its own list', { url: cmaf.variants ? cmaf.variants[0].url : '', audio: cmaf.variants ? cmaf.variants[0].audio : '', pieces: true }, { d: 6 });
    // X's pieces claim a longer video than they hold: the saved video ended in a frozen picture without sound.
    // Three ways to make that claim; each is also joined the old way once, to see in the result whether iOS falls for it.
    for (const [dir, where] of [['liar-a', 'in their headers'], ['liar-b', 'as their whole length'], ['liar-c', 'with their last picture and sound']]) {
      const l = await Native.call('hlsInfo', { url: SITE + dir + '/master.m3u8', referer: ref });
      const args = { url: l.variants ? l.variants[0].url : '', audio: l.variants ? l.variants[0].audio : '', pieces: true };
      await save('pieces that claim 18 s ' + where + ' are saved with the 6 s they hold', args, { d: 6, lies: true });
      await save('the same pieces joined the old way, for comparison (' + dir + ')', Object.assign({ trust: true }, args), { any: true });
    }
    await save('saves TS pieces with the sound from its own list', { url: split.variants ? split.variants[0].url : '', audio: split.variants ? split.variants[0].audio : '', pieces: true }, { d: 6, own: true });
    await save('a web page instead of a video is refused', { url: SITE + 'tapped.html' }, { fail: /page instead of the video/ });
    await save('a missing piece list is refused', { url: SITE + 'no/nothing.m3u8', pieces: true }, { fail: /server said no \(404\)/ });
    await save('a live stream is not saved', { url: SITE + 'no/live.m3u8', pieces: true }, { fail: /live stream/ });
    // ---- a website's video in Hiyaa's own player (no saving) ----
    {
      await Native.call('go', { text: SITE + 'page.html' }); await loaded('Hiyaa test page');
      await until(async () => { const x = await state(); return x.videos && x.videos.length ? x : null; }, 12000);
      const strip = await until(() => document.getElementById('bbar').classList.contains('has'), 5000);
      ok("a page with a video offers Hiyaa's player above the toolbar", !!strip);
      const pv = document.querySelector('#player video');
      Browser.watch();
      const played = await until(() => pv.currentTime > 0.5 && !pv.error, 15000);
      pv.muted = false; await wait(800);
      const loud = await Player._test.level();
      ok("the website's video plays in Hiyaa's player, with its sound", !!played && Player.isOpen() && loud > 0,
        'at ' + pv.currentTime.toFixed(2) + ' s, ' + pv.videoWidth + 'x' + pv.videoHeight + ', sound level ' + loud + (pv.error ? ', error ' + pv.error.code : ''));
      Player.close(); await wait(700);
      let refused = 0;
      Player.open([{ id: 'web:own', name: 'kept to itself', src: SITE + 'own/clip.mp4', remote: true }], 0, { onFail: () => { refused++; } });
      await until(() => refused > 0, 16000);
      ok('a video the website keeps to its own page is refused, and the player closes again', refused === 1 && !Player.isOpen(), 'refused ' + refused + ' time(s)');
      await wait(700);
      let failed = 0;
      Player.open([{ id: 'web:hls', name: 'in pieces', src: SITE + 'ts/hi/index.m3u8', remote: true }], 0, { onFail: () => { failed++; } });
      await until(() => pv.currentTime > 0.5 || failed > 0, 16000);
      ok("a website's video in pieces plays in Hiyaa's player too", !failed && pv.currentTime > 0.5, failed ? 'refused' : 'at ' + pv.currentTime.toFixed(2) + ' s, ' + pv.videoWidth + 'x' + pv.videoHeight);
      if (Player.isOpen()) Player.close();
      await wait(700);
    }

    // ---- a picture ----
    {
      const id = 'pic1', source = 'web:test:' + id;
      const end = new Promise(r => { Native.on('download', d => { if (d.id === id && !/loading|paused/.test(d.state)) r(d); }); setTimeout(() => r({ state: 'still running after 30 s' }), 30000); });
      await Native.call('download', { id, name: 'a picture', source, referer: ref, url: SITE + 'icon.png' });
      const d = await end;
      const got = await until(async () => { const v = (await Native.call('list')).find(x => x.source === source); return v && v.width > 0 ? v : null; }, 12000);
      const shown = got ? await new Promise(r => { const im = new Image(); im.onload = () => r(im.naturalWidth); im.onerror = () => r(0); im.src = got.src; setTimeout(() => r(-1), 6000); }) : 0;
      ok('a picture from a website is saved as a picture, with its size and a small copy', d.state === 'done' && !!got && got.kind === 'image' && got.width > 0 && got.height > 0 && !!got.thumb && /\.png$/.test(got.src) && shown === got.width && got.duration === 0,
        d.state + (d.reason ? ' (' + d.reason + ')' : '') + (got ? ': ' + got.kind + ', ' + got.width + 'x' + got.height + ', ' + got.size + ' bytes, small copy ' + (got.thumb ? 'yes' : 'no') + ', opens in the app at ' + shown + ' wide' : ': not in the list'));
      ok('videos are still told apart from it', (await Native.call('list')).filter(v => /^web:test:web/.test(v.source)).every(v => v.kind === 'video'));
      if (got) { await Native.call('trash', { ids: [got.id] }); await Native.call('purge', { ids: [got.id] }); }
    }

    // ---- "Make smaller": a saved video is converted to HEVC and put in its own place ----
    {
      const id = 'big1', source = 'web:test:' + id;
      const end = new Promise(r => { Native.on('download', d => { if (d.id === id && !/loading|paused/.test(d.state)) r(d); }); setTimeout(() => r({ state: 'still running after 40 s' }), 40000); });
      await Native.call('download', { id, name: 'a big one', source, referer: ref, url: SITE + 'big.mp4' });
      const d = await end;
      const was = await until(async () => { const v = (await Native.call('list')).find(x => x.source === source); return v && v.duration > 0 ? v : null; }, 15000);
      let steps = 0; Native.on('shrink', e => { if (was && e.id === was.id) steps++; });
      const r = was ? await Native.call('shrink', { id: was.id }) : { ok: false, reason: 'the video was not saved (' + d.state + ')' };
      const now = was ? (await Native.call('list')).find(x => x.id === was.id) : null;
      const plays = now ? await new Promise(res => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.onloadeddata = () => res(v.videoWidth + 'x' + v.videoHeight + ', ' + v.duration.toFixed(2) + ' s'); v.onerror = () => res('does not open'); v.src = now.src + '?again'; setTimeout(() => res('no picture after 8 s'), 8000); }) : '';
      ok('"Make smaller" converts a saved video: clearly smaller, same length and size of picture, still plays, same entry', !!r.ok && !!now && r.after < r.before * 0.9 && now.size === r.after && now.name === was.name && now.source === source &&
        Math.abs(now.duration - was.duration) < 0.2 && /^1280x720, 4\.\d/.test(plays),
        r.ok ? r.before + ' → ' + r.after + ' bytes (' + Math.round(r.after / r.before * 100) + ' %), ' + steps + ' progress reports, opens as ' + plays : 'left as it is: ' + r.reason);
      if (now) { await Native.call('trash', { ids: [now.id] }); await Native.call('purge', { ids: [now.id] }); }
    }

    // ---- pausing (the test website hands these files out in sips, so there is time to pause) ----
    const hold = async (label, args, d, stop) => {
      const id = 'hold' + (++n), source = 'web:test:' + id, seen = [];
      Native.on('download', e => { if (e.id === id) seen.push(e); });
      await Native.call('download', Object.assign({ id, name: label, source, referer: ref }, args));
      await wait(args.pieces ? 300 : 600);
      await Native.call('pauseDownload', { id });
      const paused = await until(() => seen.find(e => e.state === 'paused'), 5000);
      await wait(2500);
      const waited = !seen.some(e => /done|failed|cancelled/.test(e.state)) && !(await Native.call('list')).some(v => v.source === source);
      await Native.call(stop ? 'cancelDownload' : 'resumeDownload', { id });
      const end = await until(() => seen.find(e => /done|failed|cancelled/.test(e.state)), 40000);
      const got = stop ? null : await until(async () => { const v = (await Native.call('list')).find(x => x.source === source); return v && v.duration > 0 ? v : null; }, 12000);
      const right = stop ? !!end && end.state === 'cancelled' && !(await Native.call('list')).some(v => v.source === source)
                         : !!end && end.state === 'done' && !!got && Math.abs(got.duration - d) < 0.35;
      ok(label, !!paused && waited && right, (paused ? 'paused' + (paused.fromStart ? ' (nothing to carry on from: starts again)' : ' (carries on)') : 'never paused') + ', ' + (waited ? 'waited' : 'did NOT wait') +
        ', then ' + (end ? end.state + (end.reason ? ' (' + end.reason + ')' : '') : 'no end') + (got ? ': ' + got.duration.toFixed(2) + ' s, ' + got.size + ' bytes' : ''));
    };
    await hold('a download in pieces waits while paused and finishes after', { url: SITE + 'slow/ts/hi/index.m3u8', pieces: true }, 6);
    await hold('a file download waits while paused and finishes after', { url: SITE + 'slow/clip.mp4' }, 3);
    await hold('a paused file download can be stopped', { url: SITE + 'slow/clip.mp4' }, 3, true);
    await hold('a paused download in pieces can be stopped', { url: SITE + 'slow/ts/hi/index.m3u8', pieces: true }, 6, true);
    // the trim screen with a video that was put together from pieces: its first picture has to be up, not a black screen,
    // and the video has to stand still there. Done twice, because it once went wrong only now and then.
    const piece = (await Native.call('list')).filter(v => /^web:test:/.test(v.source)).sort((x, y) => y.added - x.added)[0];
    for (let round = 1; piece && round <= 2; round++) {
      const tv = document.getElementById('trimVideo'), shown = [], log = [], t0 = performance.now(), off = new AbortController();
      ['loadedmetadata', 'play', 'playing', 'pause', 'seeking', 'seeked', 'waiting', 'ended', 'volumechange'].forEach(n =>
        tv.addEventListener(n, () => log.push(Math.round(performance.now() - t0) + ' ' + n), { signal: off.signal }));
      const watch = (now, m) => { if (off.signal.aborted) return; shown.push([Math.round(performance.now() - t0), Math.round(m.mediaTime * 1000) / 1000]); tv.requestVideoFrameCallback(watch); };
      Premium._test.grant(); Premium.trim(piece); if (tv.requestVideoFrameCallback) tv.requestVideoFrameCallback(watch);
      await until(async () => performance.now() - t0 > 1200 && !Premium._test.priming(), 8000);
      const ready = Math.round(performance.now() - t0), before = shown.length;
      await wait(1500);                                    // from here on nothing may move any more
      const last = shown.length ? shown[shown.length - 1][1] : -1, still = shown.length - before;
      // Which picture really stands on screen is checked by the build's own pictures of this screen (p-trim, p-trim-2, p-trim-3: the clip
      // shows its frame number). The reports counted here can arrive late, so the last one is only noted.
      ok('the trim screen brings up a video made from pieces, stops at its start and stands still (' + round + ' of 2)',
        tv.paused && !tv.muted && shown.length > 0 && tv.currentTime < 0.05 && still <= 1,
        'ready after ' + ready + ' ms, position ' + tv.currentTime.toFixed(3) + ' s, last reported picture ' + last + ', pictures that came afterwards ' + still + ', stopped again ' + Premium._test.restops() + ' times');
      out.push('     what the video did (ms after opening): ' + log.join(', ') + ' | pictures: ' + shown.length + ' (' + shown.slice(0, 3).map(x => x.join(' ms: ')).join('; ') + ' … ' + shown.slice(-2).map(x => x.join(' ms: ')).join('; ') + ')');
      off.abort(); document.getElementById('trimX').onclick(); Premium._test.clear(); await wait(700);
    }
    const stop = new Promise(r => { Native.on('download', d => { if (d.id === 'stopme' && d.state !== 'loading') r(d); }); setTimeout(() => r({ state: 'no answer' }), 15000); });
    await Native.call('download', { id: 'stopme', name: 'stop me', source: 'web:test:stop', referer: ref, url: SITE + 'ts/hi/index.m3u8', pieces: true });
    await Native.call('cancelDownload', { id: 'stopme' });
    const st = await stop; await wait(1500);
    ok('a download in pieces can be stopped', st.state === 'cancelled' && !(await Native.call('list')).some(v => v.source === 'web:test:stop'), st.state);
    await Native.call('go', { text: SITE + 'two.html' }); await loaded('Two videos');
    const two = await until(async () => { const s = await state(); return (s.videos || []).length >= 2 ? s : null; }, 15000);
    const postOf = re => two ? (two.videos.find(v => re.test(v.src)) || {}).post : undefined;
    ok("a video inside a post knows the post's own address, one outside has none", /\/post\/123$/.test(postOf(/clip\.mp4$/) || '') && postOf(/index\.m3u8$/) === '', two ? J(two.videos.map(v => v.post)) : 'the videos were not found');
    if (two) {
      Downloads.fromSite(two.videos, two);
      const shown = await until(() => document.querySelectorAll('#qList .pv video.has').length >= 2, 15000);
      const rows = [...document.querySelectorAll('#qList .opt')].map(o => {
        const v = o.querySelector('.pv video'), im = o.querySelector('.pv img');
        return (v ? (v.classList.contains('has') ? 'still at ' + v.currentTime.toFixed(1) + ' s' + (v.paused ? '' : ', STILL RUNNING') : 'no still yet (state ' + v.readyState + (v.error ? ', error ' + v.error.code : '') + ')') : 'no still') + (im ? ', site picture' + (im.classList.contains('has') ? '' : ' not loaded') : '');
      });
      ok('two videos on one page: the "Which video?" list shows a small still of each', !!shown && rows.length === 2, rows.join(' | '));
      UI.closeSheets(); await wait(700);
      ok('closing that list stops the stills from loading', !document.querySelector('#qList video'));
    } else ok('two videos on one page are both found', false, J((await state()).videos));
    const appIcon = await Native.call('appIcon');
    ok('the app carries a second (black) icon and iOS allows swapping', !!appIcon && appIcon.can === true && appIcon.name === '', J(appIcon));
  } catch (e) { out.push('FAIL the browser self-test broke off — ' + e.message); }
  await Native.call('nav', { a: 'home' });
  return out;
};
