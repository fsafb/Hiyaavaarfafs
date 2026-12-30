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
    return { videos, author, text: String(post.text || json.text || '') };
  }
  async function lookUp(post) {
    let last = new Error('network');
    for (const host of ['https://api.fxtwitter.com/', 'https://api.vxtwitter.com/']) {
      try {
        const r = await fetch(host + post.user + '/status/' + post.id, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
        if (!r.ok) { if ([401, 403, 404].includes(r.status)) last = new Error('missing'); continue; }
        const res = collect(await r.json());
        if (res.videos.length) return res;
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
        UI.openSheet('qSheet');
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
    jobs.set(job.id, job); draw();
    $('xUrl').value = ''; say('ok', 'Download started', job.name);
    Native.call('download', { id: job.id, url: job.url, name: job.name, source: job.source });
  }
  function draw() {
    const list = [...jobs.values()];
    $('tabs').children[1].textContent = 'Downloading' + (list.length ? ' ' + list.length : '');
    $('dlList').hidden = !list.length; $('dlNone').hidden = !!list.length;
    $('dlList').innerHTML = list.map(j => '<div class="dl' + (j.state === 'failed' ? ' bad' : '') + '"><div class="th2"></div><div class="g"><b></b><span class="m"><i style="width:' +
      (j.total ? Math.min(100, j.received / j.total * 100) : 0) + '%"></i></span><small></small></div>' +
      (j.state === 'failed' ? '<button class="btn sm" data-a="retry">' + I('retry', 's') + 'Retry</button><button class="btn sm sq" data-a="drop" aria-label="Remove">' + I('x', 's') + '</button>'
                            : '<button class="btn sm sq" data-a="stop" aria-label="Stop">' + I('x', 's') + '</button>') + '</div>').join('');
    $('dlList').querySelectorAll('.dl').forEach((row, k) => {
      const j = list[k];
      row.querySelector('b').textContent = j.name;
      if (/^https:\/\//.test(j.thumb)) row.querySelector('.th2').style.backgroundImage = 'url("' + encodeURI(j.thumb) + '")';
      row.querySelector('small').textContent = j.state === 'failed' ? 'Stopped · ' + j.reason
        : j.received ? mb(j.received) + (j.total ? ' of ' + mb(j.total) : '') : 'Starting…';
      row.querySelectorAll('button').forEach(b => b.onclick = () => {
        if (b.dataset.a === 'stop') Native.call('cancelDownload', { id: j.id });
        else if (b.dataset.a === 'drop') { jobs.delete(j.id); draw(); }
        else { j.state = 'loading'; j.received = 0; j.reason = ''; draw(); Native.call('download', { id: j.id, url: j.url, name: j.name, source: j.source }); }
      });
    });
  }
  Native.on('download', d => {
    const j = jobs.get(d.id); if (!j) return;
    if (d.state === 'loading') { j.received = d.received; if (d.total > 0) j.total = d.total; }
    else if (d.state === 'done') { jobs.delete(j.id); UI.toast('Saved: ' + j.name); }
    else if (d.state === 'cancelled') jobs.delete(j.id);
    else { j.state = 'failed'; j.reason = d.reason || 'something went wrong'; }
    draw();
  });
  draw();

  // ---------- "You copied a link" card ----------
  const seen = () => { try { return localStorage.getItem('clipSeen'); } catch (e) { return null; } };
  const setSeen = v => { try { localStorage.setItem('clipSeen', String(v)); } catch (e) {} };
  let change = null;
  async function checkClipboard() {
    const r = await Native.call('clipboardHasLink');           // only asks IF there is a link; iOS shows no prompt for that
    change = r && r.has ? r.change : null;
    $('catch').hidden = !(r && r.has && String(r.change) !== seen());
  }
  $('catchX').onclick = () => { setSeen(change); $('catch').hidden = true; };
  $('catchGet').onclick = async () => {
    setSeen(change); $('catch').hidden = true;
    const r = await Native.call('clipboard'), text = (r && r.text || '').trim();
    if (parsePost(text)) { UI.setTab('dl'); get(text); } else UI.toast('That link isn\'t a post on X.');
  };
  Native.on('active', checkClipboard);
  checkClipboard();

  window.Downloads = { get, paste, TEST_POST: 'https://x.com/RafaelNadal/status/1844308861492318594', _test: { parsePost, collect, lookUp, jobs } };
})();
