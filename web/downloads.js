// Downloads from X: reads a post, lets you pick the quality, and shows what is downloading.
(function () {
  const $ = id => document.getElementById(id);
  const mb = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  $('xPaste').innerHTML = I('clip'); $('catchX').innerHTML = I('x', 's');

  // ---------- reading a post ----------
  // Accepts x.com / twitter.com / fxtwitter / vxtwitter links
  function parsePost(s) {
    const m = String(s || '').match(/(?:twitter\.com|x\.com|fxtwitter\.com|fixupx\.com|vxtwitter\.com|fixvx\.com)\/([^\/?#\s]+)\/status(?:es)?\/(\d+)/i);
    return m ? { user: m[1], id: m[2] } : null;
  }
  const isMp4 = v => /mp4/i.test(v.content_type || v.container || v.type || '') || /\.mp4(\?|$)/i.test(v.url || '');
  function sizeFromUrl(url) { const m = /\/(\d{2,5})x(\d{2,5})\//.exec(url || ''); return m ? { w: +m[1], h: +m[2] } : {}; }
  // One video of a post -> its download choices, best first
  function choices(m, seconds) {
    const seen = new Set(), out = [];
    for (const v of [].concat(m.variants || [], m.formats || [])) {
      if (!v || !isMp4(v) || !/^https:\/\//.test(v.url || '') || seen.has(v.url)) continue;
      seen.add(v.url);
      const s = sizeFromUrl(v.url), bitrate = +v.bitrate || 0;
      out.push({ url: v.url, w: s.w || 0, h: s.h || 0, bitrate, bytes: bitrate && seconds ? bitrate * seconds / 8 : 0 });
    }
    out.sort((a, b) => (b.bitrate - a.bitrate) || (b.w * b.h - a.w * a.h));
    if (!out.length && /^https:\/\//.test(m.url || '')) {          // the service gave one file only
      const s = sizeFromUrl(m.url), size = m.size || {};
      out.push({ url: m.url, w: s.w || m.width || size.width || 0, h: s.h || m.height || size.height || 0, bitrate: 0, bytes: 0 });
    }
    return out;
  }
  // Turns either service's answer into one simple shape
  function collect(json) {
    const post = json.tweet || json.status || json, media = post.media || {};
    let list = (media.all || [].concat(media.videos || [])).filter(m => m && (m.type === 'video' || m.type === 'gif'));
    if (!list.length && Array.isArray(json.media_extended)) list = json.media_extended.filter(m => m && (m.type === 'video' || m.type === 'gif'));
    const videos = list.map(m => ({ thumb: m.thumbnail_url || '', options: choices(m, +m.duration || (+m.duration_millis || 0) / 1000) })).filter(v => v.options.length);
    const author = (post.author && (post.author.screen_name || post.author.username)) || json.user_screen_name || '';
    let shots = (media.all || [].concat(media.photos || [])).filter(m => m && m.type === 'photo');
    if (!shots.length && Array.isArray(json.media_extended)) shots = json.media_extended.filter(m => m && m.type === 'image');
    const photos = shots.map(m => m.url).filter(u => /^https:\/\//.test(u || ''));
    return { videos, photos, author, text: String(post.text || json.text || ''), name: String(post.author && post.author.name || json.user_name || ''), date: +post.created_timestamp || +json.date_epoch || 0 };
  }
  // The archive: for every X post something was saved from, who posted it, its words and its date. Kept by post number,
  // so a video saved with a pasted link ("x:123:0") and one saved on the page ("web:https://x.com/name/status/123") meet.
  function postOf(source) {
    let m = /^x:(\d+):/.exec(source || ''); if (m) return { key: m[1], user: '' };
    m = /^web:https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/.exec(source || '');
    return m ? { key: m[2], user: m[1] } : null;
  }
  function note(source, facts) {                          // facts: { user, name, text, date } as far as known
    const p = postOf(source); if (!p) return;
    const all = Store.get('posts', {}), old = all[p.key] || {}, f = facts || {};
    all[p.key] = { user: f.user || p.user || old.user || '', name: f.name || old.name || '', text: f.text || old.text || '', date: +f.date || old.date || 0, saved: old.saved || Date.now() / 1000 };
    if (all[p.key].user) Store.set('posts', all);        // without a name there is no archive to file it under
  }
  function about(v) {                                    // for one saved video or picture: its post as the archive knows it, or null
    const p = postOf(v && v.source); if (!p) return null;
    const known = Store.get('posts', {})[p.key] || {}, user = known.user || p.user;
    return user ? { key: p.key, user, name: known.name || '', text: known.text || '', date: known.date || 0, url: 'https://x.com/' + user + '/status/' + p.key } : null;
  }
  async function lookUp(post, any) {                       // any: a post with pictures only is an answer too
    let last = new Error('network');
    for (const host of ['https://api.fxtwitter.com/', 'https://api.vxtwitter.com/']) {
      try {
        const r = await fetch(host + post.user + '/status/' + post.id, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
        if (!r.ok) { if ([401, 403, 404].includes(r.status)) last = new Error('missing'); continue; }
        const res = collect(await r.json());
        if (res.videos.length || any && res.photos.length) return res;
        last = new Error('no video');
      } catch (e) {}                                             // try the next helper, keep the more telling reason
    }
    throw last;
  }
  const label = o => (o.w && o.h ? Math.min(o.w, o.h) + 'p' : 'Best quality');
  const detail = o => [o.w && o.h ? o.w + '×' + o.h : '', o.bytes ? 'up to ' + mb(o.bytes) : ''].filter(Boolean).join(' · ');
  function nameFor(res, post, i, many) {
    const words = res.text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
    const base = words ? (words.length > 48 ? words.slice(0, 48).trim() + '…' : words) : '@' + (res.author || post.user) + ' video';
    return many ? base + ' (' + (i + 1) + ')' : base;
  }

  // ---------- the "Download from X" card ----------
  function say(kind, title, text) {
    $('xMsg').hidden = !kind; $('xMsg').className = 'xmsg' + (kind === 'bad' ? ' bad' : '');
    $('xMsgIcon').innerHTML = kind === 'busy' ? '<div class="spin"></div>' : kind === 'bad' ? I('x') : kind ? I('check') : '';
    $('xMsgTitle').textContent = title || ''; $('xMsgText').textContent = text || '';
  }
  let busy = false;
  async function get(link) {
    if (link !== undefined) $('xUrl').value = link;
    const post = parsePost($('xUrl').value);
    if (!post) { say('bad', 'That is not a post link', 'It should look like x.com/name/status/123…'); return; }
    if (busy) return;
    busy = true; $('xGet').disabled = true; $('xUrl').blur(); say('busy', 'Looking up the post…');
    try {
      const res = await lookUp(post), saved = new Set((await Native.call('list') || []).map(v => v.source));
      const rows = [];
      res.videos.forEach((v, i) => v.options.forEach(o => rows.push({ o, v, i, source: 'x:' + post.id + ':' + i, name: nameFor(res, post, i, res.videos.length > 1) })));
      const anySaved = rows.some(r => saved.has(r.source) || [...jobs.values()].some(j => j.source === r.source));
      say('', '');
      rows.forEach(r => { r.facts = { user: res.author || post.user, name: res.name, text: res.text, date: res.date }; });
      if (rows.length === 1 && !anySaved) start(rows[0]);
      else {
        $('qWarn').hidden = !anySaved;
        $('qList').innerHTML = rows.map(() => '<button class="opt"><span class="g"><span></span><small></small></span>' + I('chev', 's') + '</button>').join('');
        $('qList').querySelectorAll('.opt').forEach((b, k) => {
          const r = rows[k];
          b.querySelector('.g span').textContent = (res.videos.length > 1 ? 'Video ' + (r.i + 1) + ' · ' : '') + label(r.o);
          b.querySelector('small').textContent = detail(r.o);
          b.onclick = () => { UI.closeSheets(); start(r); };
        });
        $('qTitle').textContent = 'Choose quality'; UI.openSheet('qSheet');
      }
    } catch (e) {
      if (e.message === 'no video') say('bad', 'No video in this post', 'Check the link, or try another post.');
      else if (e.message === 'missing') say('bad', 'Post not found', 'It may be private or deleted.');
      else say('bad', 'Couldn\'t look up the post', 'Check your internet and try again.');
    }
    busy = false; $('xGet').disabled = false;
  }
  async function paste() {
    const r = await Native.call('clipboard'), text = (r && r.text || '').trim();
    if (!text) { say('bad', 'Nothing to paste', 'Copy a post link first, then tap paste.'); return; }
    $('xUrl').value = text;
    if (parsePost(text)) get(); else say('bad', 'That is not a post link', 'It should look like x.com/name/status/123…');
  }
  $('xGet').onclick = () => get();
  $('xPaste').onclick = paste;
  $('xUrl').addEventListener('keydown', e => { if (e.key === 'Enter') get(); });
  $('xUrl').addEventListener('input', () => say('', ''));

  // ---------- what is downloading ----------
  const jobs = new Map();                      // id -> { id, name, thumb, url, source, state, received, total, reason }
  let seq = 0;
  function start(r) {
    const job = { id: 'd' + Date.now() + '-' + (++seq), name: r.name, thumb: r.v.thumb, url: r.o.url, source: r.source, state: 'loading', received: 0, total: r.o.bytes || 0, reason: '' };
    jobs.set(job.id, job); draw(); note(job.source, r.facts);
    $('xUrl').value = ''; begin(job); say('ok', job.waiting ? 'Waiting for its turn' : 'Download started', job.name);
  }
  // One video at a time: the next one starts when the running one is done, has failed, was stopped or is paused.
  const running = but => [...jobs.values()].some(j => j !== but && j.state === 'loading' && !j.paused && !j.waiting && !j.pic);      // pictures are small: they neither wait nor hold anything up
  function begin(j) { j.waiting = running(j); if (!j.waiting) send(j); draw(); }
  function next() { const j = [...jobs.values()].find(j => j.waiting && j.state === 'loading'); if (j && !running(j)) { j.waiting = false; send(j); } }
  let drawn = null;
  function draw() {
    const list = [...jobs.values()];
    $('tabs').querySelector('[data-v=dl]').textContent = 'Downloading' + (list.length ? ' ' + list.length : ''); $('bDown').classList.toggle('dot', list.length > 0);
    $('dlList').hidden = !list.length; $('dlNone').hidden = !!list.length;
    // The rows are only built anew when a download comes, goes or fails. Progress arrives many times a second, and a
    // Stop button that is replaced under the finger never gets its tap.
    const shape = list.map(j => j.id + (j.state === 'failed' ? '!' : j.waiting ? 'w' : j.paused ? 'p' : '')).join('|'), fresh = shape !== drawn;
    drawn = shape;
    if (fresh) $('dlList').innerHTML = list.map(j => '<div class="dl' + (j.state === 'failed' ? ' bad' : '') + '"><div class="th2"></div><div class="g"><b></b><span class="m"><i></i></span><small></small></div>' +
      (j.state === 'failed' ? '<button class="btn sm" data-a="retry">' + I('retry', 's') + 'Retry</button><button class="btn sm sq" data-a="drop" aria-label="Remove">' + I('x', 's') + '</button>'
                            : '<button class="btn sm sq" data-a="' + (j.waiting ? 'now' : j.paused ? 'resume' : 'pause') + '" aria-label="' + (j.waiting ? 'Start now' : j.paused ? 'Resume' : 'Pause') + '">' + I(j.waiting || j.paused ? 'play' : 'pause', 's') + '</button>' +
                              '<button class="btn sm sq" data-a="stop" aria-label="Stop">' + I('x', 's') + '</button>') + '</div>').join('');
    $('dlList').querySelectorAll('.dl').forEach((row, k) => {
      const j = list[k];
      row.querySelector('.m i').style.width = (j.parts ? j.part / j.parts * 100 : j.total ? Math.min(100, j.received / j.total * 100) : 0) + '%';
      row.querySelector('b').textContent = j.name;
      if (/^https:\/\//.test(j.thumb)) row.querySelector('.th2').style.backgroundImage = 'url("' + encodeURI(j.thumb) + '")';
      const far = j.parts ? 'Part ' + j.part + ' of ' + j.parts + (j.received ? ' · ' + mb(j.received) : '') : j.received ? mb(j.received) + (j.total ? ' of ' + mb(j.total) : '') : '';
      row.querySelector('small').textContent = j.state === 'failed' ? 'Stopped · ' + j.reason
        : j.waiting ? 'Waiting for its turn'
        : j.paused ? 'Paused' + (j.fromStart ? ' · will start again from the beginning' : far ? ' · ' + far : '') : far || 'Starting…';
      if (fresh) row.querySelectorAll('button').forEach(b => b.onclick = () => {
        if (b.dataset.a === 'stop' && j.waiting) { jobs.delete(j.id); draw(); }              // it never started: nothing to tell the iPhone
        else if (b.dataset.a === 'stop') Native.call('cancelDownload', { id: j.id });
        else if (b.dataset.a === 'now') { j.waiting = false; draw(); send(j); }
        else if (b.dataset.a === 'pause') Native.call('pauseDownload', { id: j.id });
        else if (b.dataset.a === 'resume') { j.paused = false; if (j.fromStart) { j.received = 0; j.fromStart = false; } draw(); Native.call('resumeDownload', { id: j.id }); }
        else if (b.dataset.a === 'drop') { jobs.delete(j.id); draw(); }
        else { j.state = 'loading'; j.received = 0; j.reason = ''; begin(j); }
      });
    });
  }
  Native.on('download', d => {
    const j = jobs.get(d.id); if (!j) return;
    if (d.state === 'loading') { j.received = d.received; if (d.total > 0) j.total = d.total; if (d.parts) { j.parts = d.parts; j.part = d.part; } }
    else if (d.state === 'done') { jobs.delete(j.id); if (!j.quiet) UI.toast('Saved: ' + j.name); }       // a whole page being saved reports once, at its end
    else if (d.state === 'cancelled') jobs.delete(j.id);
    else if (d.state === 'paused') { j.paused = true; j.fromStart = !!d.fromStart; }
    else { j.paused = false; j.state = 'failed'; j.reason = d.reason || 'something went wrong'; }
    if (d.state !== 'loading') next();
    draw();
  });
  draw();

  // ---------- "You copied a link" card ----------
  const seen = () => String(Store.get('clipSeen', '')), setSeen = v => Store.set('clipSeen', String(v));
  let change = null;
  async function checkClipboard() {
    const r = await Native.call('clipboardHasLink');           // only asks IF there is a link; iOS shows no prompt for that
    change = r && r.has ? r.change : null;
    $('catch').hidden = !(r && r.has && String(r.change) !== seen() && Store.get('catchOn', 'on') === 'on');
  }
  $('catchX').onclick = () => { setSeen(change); $('catch').hidden = true; };
  $('catchGet').onclick = async () => {
    setSeen(change); $('catch').hidden = true;
    const r = await Native.call('clipboard'), text = (r && r.text || '').trim();
    if (parsePost(text)) { UI.openPage('videos'); UI.setTab('dl'); get(text); } else UI.toast('That link isn\'t a post on X.');
  };
  Native.on('active', checkClipboard);
  checkClipboard();

  // ---------- videos found on a website ----------
  // Asks which one (if the page has several) and, for videos that come in pieces, which quality.
  // A still of each video, fetched straight from the video's own address, so several videos on one page can be told apart.
  // The website's own picture for the video (if it named one) lies underneath; without either, the camera symbol stays.
  let stopStills = () => {};
  function stills(list, rows) {
    const made = [];
    list.querySelectorAll('.pv').forEach((box, k) => {
      const v = rows[k].pic; if (!v || !/^https?:/.test(v.src || '')) return;
      if (/^https?:/.test(v.poster || '')) { const im = new Image(); im.alt = ''; im.onload = () => im.classList.add('has'); im.onerror = () => im.remove(); im.src = v.poster; box.appendChild(im); }
      if (k >= 6) return;                                    // a long list does not load them all
      const el = document.createElement('video'), at = v.d ? Math.min(v.d * 0.15, 20) : 1.5;
      el.muted = true; el.playsInline = true; el.preload = 'auto'; el.setAttribute('muted', ''); el.setAttribute('playsinline', ''); el.disableRemotePlayback = true;
      const drop = () => { clearTimeout(timer); try { el.pause(); el.removeAttribute('src'); el.load(); } catch (e) {} el.remove(); };
      const timer = setTimeout(() => { if (!el.classList.contains('has')) drop(); }, 9000);      // the website does not hand it out to anyone but its own page
      const show = () => { if (el.readyState >= 2 && !el.seeking && !el.classList.contains('has')) { el.pause(); el.classList.add('has'); clearTimeout(timer); } };
      el.addEventListener('loadedmetadata', () => {          // not the very first picture: that is often black
        try { el.currentTime = Math.min(at, (isFinite(el.duration) && el.duration > 0 ? el.duration : at * 2) / 2); } catch (e) {}
        const p = el.play(); if (p && p.catch) p.catch(() => {});        // muted and only until its picture stands; the iPhone loads nothing of a video that never played
      }, { once: true });
      ['seeked', 'timeupdate', 'loadeddata', 'canplay'].forEach(n => el.addEventListener(n, show));
      el.addEventListener('error', drop);
      el.src = v.src; box.appendChild(el); made.push(drop);
    });
    return () => { made.forEach(f => f()); };
  }
  function pick(title, rows) {
    return new Promise(done => {
      if (rows.length === 1) { done(rows[0].value); return; }
      stopStills(); stopStills = () => {};
      $('qWarn').hidden = true; $('qList').innerHTML = rows.map(r => '<button class="opt">' + (r.pic ? '<i class="pv">' + I('cam', 's') + '</i>' : '') + '<span class="g"><span></span><small></small></span>' + I('chev', 's') + '</button>').join('');
      $('qList').querySelectorAll('.opt').forEach((b, k) => {
        b.querySelector('.g span').textContent = rows[k].label; b.querySelector('small').textContent = rows[k].small || ''; b.querySelector('small').hidden = !rows[k].small;
        b.onclick = () => { UI.closeSheets(); done(rows[k].value); };
      });
      $('qTitle').textContent = title; UI.openSheet('qSheet');
      if (rows.some(r => r.pic)) {
        stopStills = stills($('qList'), rows);
        const gone = new MutationObserver(() => { if ($('qSheet').hidden) { gone.disconnect(); stopStills(); stopStills = () => {}; } });     // sheet closed: nothing keeps loading
        gone.observe($('qSheet'), { attributes: true, attributeFilter: ['hidden'] });
      }
    });
  }
  const mins = d => d ? (d >= 3600 ? Math.floor(d / 3600) + ' h ' : '') + Math.max(1, Math.round(d % 3600 / 60)) + ' min' : '';
  const which = videos => videos.length ? pick('Which video?', videos.map((x, i) => ({ value: x, label: 'Video ' + (i + 1) + (x.h ? ' · ' + Math.min(x.w, x.h) + 'p' : ''), small: [x.w && x.h ? x.w + '×' + x.h : '', mins(x.d)].filter(Boolean).join(' · '), pic: x }))) : Promise.resolve(null);
  async function fromSite(videos, page) {
    const v = await which(videos); if (!v) return;
    const name = (v.title || page.title || page.host || 'video').replace(/\s+/g, ' ').trim().slice(0, 60) || 'video';
    const pieces = /\.m3u8(\?|#|$)/i.test(v.src);
    let url = v.src, audio = '';
    if (pieces) {
      UI.toast('Looking at the video…', null, 15000);
      const info = await Native.call('hlsInfo', { url: v.src, referer: v.page || page.url });
      if (!info || info.error) { UI.toast(info && info.error || 'This video can\'t be saved.'); return; }
      $('toast').hidden = true;
      const kinds = (info.variants || []).slice().sort((a, b) => (b.h - a.h) || (b.bandwidth - a.bandwidth));
      if (kinds.length) {
        const k = await pick('Choose quality', kinds.map(k => ({ value: k, label: k.h ? Math.min(k.w, k.h) + 'p' : 'Quality ' + Math.round(k.bandwidth / 1000) + ' kbit', small: [k.w && k.h ? k.w + '×' + k.h : '', k.bandwidth && info.duration ? 'up to ' + mb(k.bandwidth * info.duration / 8) : ''].filter(Boolean).join(' · ') })));
        url = k.url; audio = k.audio || '';                    // some websites keep the sound as a list of its own
      }
    }
    const job = { id: 'd' + Date.now() + '-' + (++seq), name, thumb: '', url, source: 'web:' + (v.post || v.page || page.url), state: 'loading', received: 0, total: 0, reason: '', referer: v.page || page.url, pieces, audio };
    jobs.set(job.id, job); note(job.source, v.about); begin(job);
    UI.toast((job.waiting ? 'Waiting for its turn: ' : 'Download started: ') + name);
  }
  // X hands out small copies of a picture; "orig" is the one as it was uploaded.
  function largest(u) {
    if (!/^https:\/\/pbs\.twimg\.com\/media\//.test(u)) return u;
    if (/[?&]name=/.test(u)) return u.replace(/([?&]name=)[^&#]*/, '$1orig');
    if (/\?/.test(u)) return u + '&name=orig';
    return u.replace(/:(thumb|small|medium|large|orig)$/, '') + ':orig';
  }
  function picture(d) {                                  // "Save picture" in the menu of a long press on a website
    const name = (d.title || 'Picture').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Picture';
    const job = { id: 'd' + Date.now() + '-' + (++seq), name, thumb: d.src, url: largest(d.src), source: 'web:' + (d.post || d.page), state: 'loading', received: 0, total: 0, reason: '', referer: d.page, pic: true };
    jobs.set(job.id, job); note(job.source, d.about); draw();
    UI.toast('Saving picture…');
    send(job);
  }
  async function everything(links) {
    const posts = [], met = new Set();
    (links || []).forEach(l => { const p = parsePost(l); if (p && !met.has(p.id)) { met.add(p.id); posts.push(p); } });
    if (!posts.length) { UI.toast('No posts found on this page. This works on X, for example on someone’s Media tab.'); return; }
    const have = new Set([...(await Native.call('list') || []), ...jobs.values()].map(v => (postOf(v.source) || {}).key));
    const fresh = posts.filter(p => !have.has(p.id)).slice(0, 40), old = posts.length - posts.filter(p => !have.has(p.id)).length;
    if (!fresh.length) { UI.toast('Everything on this page is already saved. Scroll further for more.'); return; }
    const n = k => k + (k === 1 ? ' post' : ' posts');
    if (!await UI.confirm('Save ' + n(fresh.length) + '?', 'Videos in the best quality, pictures in full size.' + (old ? ' ' + n(old) + (old === 1 ? ' is' : ' are') + ' already saved.' : '') +
      ' Only what the page has loaded so far: scroll further and tap again for more.', 'Save')) return;
    let videos = 0, pictures = 0, empty = 0;
    for (let k = 0; k < fresh.length; k++) {
      const post = fresh[k];
      UI.toast('Looking up post ' + (k + 1) + ' of ' + fresh.length + '…', null, 30000);
      try {
        const res = await lookUp(post, true), facts = { user: res.author || post.user, name: res.name, text: res.text, date: res.date };
        res.videos.forEach((v, i) => {
          const job = { id: 'd' + Date.now() + '-' + (++seq), name: nameFor(res, post, i, res.videos.length > 1), thumb: v.thumb, url: v.options[0].url, source: 'x:' + post.id + ':' + i, state: 'loading', received: 0, total: v.options[0].bytes || 0, reason: '', quiet: true };
          jobs.set(job.id, job); note(job.source, facts); begin(job); videos++;
        });
        res.photos.forEach((u, i) => {
          const job = { id: 'd' + Date.now() + '-' + (++seq), name: nameFor(res, post, i, res.photos.length > 1).replace(/ video( \(\d+\))?$/, ' picture$1'), thumb: u, url: largest(u), source: 'x:' + post.id + ':p' + i, state: 'loading', received: 0, total: 0, reason: '', pic: true, quiet: true };
          jobs.set(job.id, job); note(job.source, facts); send(job); pictures++;
        });
        draw();
      } catch (e) { empty++; }
      await new Promise(r => setTimeout(r, 250));          // gently: the helper that reads posts is someone else's service
    }
    const parts = [videos ? videos + (videos === 1 ? ' video' : ' videos') : '', pictures ? pictures + (pictures === 1 ? ' picture' : ' pictures') : ''].filter(Boolean).join(' and ');
    UI.toast((parts ? parts + ' on the way.' : 'Nothing to save in these posts.') + (empty ? ' ' + n(empty) + ' had nothing to save or could not be read.' : ''));
  }
  Native.on('holdPicture', async d => {                  // a finger rested on a picture on a website
    const rows = [{ value: 'save', label: 'Save picture', small: 'Into Hiyaa, in the Pictures tab' }, { value: 'open', label: 'Open picture in a new tab' }];
    if (d.link) rows.push({ value: 'link', label: 'Open link in a new tab', small: d.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60) });
    const what = await pick('Picture', rows);
    if (what === 'save') picture(d); else Native.call('tabOpen', { url: what === 'link' ? d.link : largest(d.src) });
  });
  const send = j => Native.call('download', { id: j.id, url: j.url, name: j.name, source: j.source, referer: j.referer || '', pieces: !!j.pieces, audio: j.audio || '' });

  window.Downloads = { get, paste, fromSite, which, about, everything, active: () => jobs.size > 0, TEST_POST: 'https://x.com/RafaelNadal/status/1844308861492318594', _test: { parsePost, collect, lookUp, jobs, largest, picture, postOf, note } };
  if (window.Videos) Videos.refresh();                   // the list was drawn before this part was there: now the archives can show
})();
