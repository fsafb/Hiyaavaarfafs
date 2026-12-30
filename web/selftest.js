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
    await probe("window.open('tapped.html'); 1"); await wait(1200);
    ok('a pop-up is stopped and you are told', (await Native.call('tabs')).length === before && notes.some(n => /pop-up/.test(n)), J(notes));
    await Native.call('tabOpen', { url: SITE + 'tapped.html' }); s = await loaded('Tapped');
    let tabs = await Native.call('tabs');
    ok('a second tab opens', !!s && tabs.length === before + 1 && tabs.filter(t => t.active).length === 1, tabs.map(t => t.title).join(' | '));
    await wait(1200); tabs = await Native.call('tabs');
    ok('the tab overview gets a picture of the page', /^file:.*tab-/.test((tabs.find(t => t.active) || {}).thumb || ''), (tabs.find(t => t.active) || {}).thumb);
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
    Store.set('webmix', 'on'); await wait(300);
    tid = await fresh('tapped.html', 'Tapped'); const mixed = await probe("navigator.audioSession ? navigator.audioSession.type : 'none'"); await Native.call('tabClose', { id: tid });
    Store.set('webmix', 'off'); await wait(300);
    ok('"Keep music playing on websites" sets the sound of a website to mix with other apps', usual !== 'ambient' && mixed === 'ambient', 'usual: ' + usual + ', with the switch: ' + mixed);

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
        tracks = v.audioTracks ? String(v.audioTracks.length) : '?';
        try { await v.play(); } catch (e) {}
        await until(async () => firstAt >= 0, 3000);
        v.pause(); v.removeAttribute('src'); v.load(); v.remove();
      }
      // A video Hiyaa converted itself (TS pieces) has to begin with a picture. MP4 pieces are joined as the website made them.
      const starts = !want.own || (firstAt >= 0 && firstAt < 0.03);
      ok(label, d.state === 'done' && !!got && Math.abs(got.duration - want.d) < 0.35 && got.width === 320 && !!got.thumb && (tracks === '1' || tracks === '?') && starts,
        d.state + (d.reason ? ' (' + d.reason + ')' : '') + (got ? ': ' + got.duration.toFixed(2) + ' s, ' + got.width + 'x' + got.height + ', ' + got.size + ' bytes, picture ' + (got.thumb ? 'yes' : 'no') + ', sound tracks ' + tracks + ', ' + (d.rewritten ? 'normal MP4' : d.rewritten === false ? 'kept as joined pieces' : 'one file') + ', first picture at ' + (firstAt < 0 ? 'unknown' : firstAt.toFixed(3) + ' s') : ': not in the list') + (d.how ? ' [' + d.how + ']' : ''));
    };
    await save('saves a video file from a website', { url: SITE + 'clip.mp4' }, { d: 3 });
    await save('saves a video in pieces (TS)', { url: SITE + 'ts/hi/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves scrambled pieces (key and start value given)', { url: SITE + 'aes/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves scrambled pieces (start value counted)', { url: SITE + 'aesseq/index.m3u8', pieces: true }, { d: 6, own: true });
    await save('saves MP4 pieces that sit in one file (byte ranges)', { url: SITE + 'single/index.m3u8', pieces: true }, { d: 6 });
    await save('saves two clips with a jump between them', { url: SITE + 'jump/index.m3u8', pieces: true }, { d: 8, own: true });
    await save('saves MP4 pieces with the sound from its own list', { url: cmaf.variants ? cmaf.variants[0].url : '', audio: cmaf.variants ? cmaf.variants[0].audio : '', pieces: true }, { d: 6 });
    await save('saves TS pieces with the sound from its own list', { url: split.variants ? split.variants[0].url : '', audio: split.variants ? split.variants[0].audio : '', pieces: true }, { d: 6, own: true });
    await save('a web page instead of a video is refused', { url: SITE + 'tapped.html' }, { fail: /page instead of the video/ });
    await save('a missing piece list is refused', { url: SITE + 'no/nothing.m3u8', pieces: true }, { fail: /server said no \(404\)/ });
    await save('a live stream is not saved', { url: SITE + 'no/live.m3u8', pieces: true }, { fail: /live stream/ });
    // the trim screen with a video that was put together from pieces: its first picture has to be up, not a black screen
    const piece = (await Native.call('list')).filter(v => /^web:test:/.test(v.source)).sort((x, y) => y.added - x.added)[0];
    if (piece) {
      const tv = document.getElementById('trimVideo'), shown = [];
      const watch = (now, m) => { shown.push(Math.round(m.mediaTime * 1000) / 1000); tv.requestVideoFrameCallback(watch); };
      Premium._test.grant(); Premium.trim(piece); if (tv.requestVideoFrameCallback) tv.requestVideoFrameCallback(watch);
      await wait(4500);
      const last = shown.length ? shown[shown.length - 1] : -1;
      ok('the trim screen shows the first picture of a video made from pieces', tv.paused && shown.length > 0 && last < 0.05 && Math.abs(tv.currentTime - last) < 0.05,
        piece.name + ': position ' + tv.currentTime.toFixed(3) + ' s, pictures put on screen at ' + (shown.slice(-5).join(', ') || 'none seen') + ', first picture noted at ' + Premium._test.head().toFixed(3));
      document.getElementById('trimX').onclick(); Premium._test.clear(); await wait(500);
    }
    const stop = new Promise(r => { Native.on('download', d => { if (d.id === 'stopme' && d.state !== 'loading') r(d); }); setTimeout(() => r({ state: 'no answer' }), 15000); });
    await Native.call('download', { id: 'stopme', name: 'stop me', source: 'web:test:stop', referer: ref, url: SITE + 'ts/hi/index.m3u8', pieces: true });
    await Native.call('cancelDownload', { id: 'stopme' });
    const st = await stop; await wait(1500);
    ok('a download in pieces can be stopped', st.state === 'cancelled' && !(await Native.call('list')).some(v => v.source === 'web:test:stop'), st.state);
  } catch (e) { out.push('FAIL the browser self-test broke off — ' + e.message); }
  await Native.call('nav', { a: 'home' });
  return out;
};
