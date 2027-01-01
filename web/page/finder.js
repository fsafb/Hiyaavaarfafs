// Runs inside every website page (in a script world of its own) and tells the app the address of each video it sees.
// Two ways to find one: a <video> that plays a file or a piece list directly, and players that hide the address
// (blob:) but still fetch their piece list (.m3u8) - those requests show up in the page's list of loaded resources.
(function () {
  var seen = {}, timer = null, lists = {}, parts = {}, queue = [], busy = false, sent = 0;
  // The post a video sits in: on X and other feeds each post is an <article>, and its date is the link to the post.
  // For a hidden address nobody says which video it is: the one that plays, or else the first one on the screen.
  function home(v) {
    var all = v ? [] : document.querySelectorAll('video'), i, r;
    for (i = 0; i < all.length && !v; i++) if (!all[i].paused) v = all[i];
    for (i = 0; i < all.length && !v; i++) { r = all[i].getBoundingClientRect(); if (r.height > 0 && r.bottom > 0 && r.top < innerHeight) v = all[i]; }
    var a = v && v.closest('article'), t = a && a.querySelector('a[href] time'), l = t && t.closest('a');
    return l && /^https?:/.test(l.href) ? l.href : '';
  }
  function post(src, v) {
    if (!/^https?:/.test(src) || seen[src]) return;
    seen[src] = 1; sent++;
    var d = v && isFinite(v.duration) ? v.duration : 0;
    webkit.messageHandlers.hiyaaPage.postMessage({ src: src, w: v && v.videoWidth || 0, h: v && v.videoHeight || 0, d: d, page: location.href, post: home(v), title: document.title, poster: v && v.poster || '' });
  }
  function report(v) {
    var s = v.currentSrc || v.src || '';
    if (!s) { var c = v.querySelector('source[src]'); if (c) s = c.src; }
    post(s, v);
    if (/\.m3u8(\?|#|$)/i.test(s) && !lists[s]) { lists[s] = 1; queue.unshift(s); next(); }   // read it too, so its parts are known and not offered as videos
  }
  function scan() { timer = null; var list = document.querySelectorAll('video'); for (var i = 0; i < list.length; i++) report(list[i]); }
  function soon() { if (!timer) timer = setTimeout(scan, 800); }
  document.addEventListener('loadedmetadata', function (e) { if (e.target && e.target.tagName === 'VIDEO') { delete seen[e.target.currentSrc]; report(e.target); } }, true);
  document.addEventListener('play', function (e) { if (e.target && e.target.tagName === 'VIDEO') report(e.target); }, true);
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  scan();

  // Piece lists the page fetched, one after the other in the order they were loaded. A list of qualities is the video;
  // the lists it names are its parts and are left out; a list of pieces nobody named is a video with one quality.
  function next() {
    if (busy || !queue.length) return;
    busy = true;
    var u = queue.shift();
    fetch(u).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      if (t.indexOf('#EXTM3U') < 0) return;
      if (t.indexOf('#EXT-X-STREAM-INF') >= 0 || t.indexOf('#EXT-X-MEDIA:') >= 0) {
        t.split(/\r?\n/).forEach(function (line) {
          line = line.trim();
          var m = /URI="([^"]+)"/.exec(line), link = line.charAt(0) === '#' ? (m && m[1]) : line;
          if (link) try {
            var part = new URL(link, u).href; parts[part] = 1;
            if (seen[part]) webkit.messageHandlers.hiyaaPage.postMessage({ drop: part });      // was offered before its list of qualities turned up
          } catch (e) {}
        });
        post(u, null);
      } else if (!parts[u]) post(u, null);
    }).catch(function () { if (!sent) post(u, null); }).then(function () { busy = false; next(); });   // could not look inside: the first list a page loads is nearly always the video
  }
  function loaded(name) {
    if (!/\.m3u8(\?|#|$)/i.test(name) || lists[name] || seen[name]) return;
    lists[name] = 1; queue.push(name); next();
  }
  try {
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { loaded(e.name); }); }).observe({ type: 'resource', buffered: true });
  } catch (e) {}
})();
