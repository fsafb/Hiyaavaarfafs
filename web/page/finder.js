// Runs inside every website page (in a script world of its own) and tells the app the address of each video it sees.
// Two ways to find one: a <video> that plays a file or a piece list directly, and players that hide the address
// (blob:) but still fetch their piece list (.m3u8) - those requests show up in the page's list of loaded resources.
(function () {
  var seen = {}, timer = null, lists = {}, parts = {}, queue = [], busy = false, sent = 0;
  // The post a video sits in: on X and other feeds each post is an <article>, and its date is the link to the post.
  // For a hidden address nobody says which video it is: the one that plays, or else the first one on the screen.
  function meant(v) {                                   // v: a video or any other part of the post; nothing: see above
    var all = v ? [] : document.querySelectorAll('video'), i, r;
    for (i = 0; i < all.length && !v; i++) if (!all[i].paused) v = all[i];
    for (i = 0; i < all.length && !v; i++) { r = all[i].getBoundingClientRect(); if (r.height > 0 && r.bottom > 0 && r.top < innerHeight) v = all[i]; }
    return v || null;
  }
  function home(v) {
    v = meant(v);
    var a = v && v.closest('article'), t = a && a.querySelector('a[href] time'), l = t && t.closest('a');
    return l && /^https?:/.test(l.href) ? l.href : '';
  }
  // Who posted it, the words and the date, as far as the post's box shows them (X's own marks first, then the usual ones).
  function facts(el) {
    el = meant(el);
    var a = el && el.closest && el.closest('article'); if (!a) return {};
    var one = function (q) { var e = a.querySelector(q); return e ? (e.innerText || e.textContent || '').trim() : ''; };
    var t = a.querySelector('a[href] time[datetime], time[datetime]'), when = t ? Date.parse(t.getAttribute('datetime')) / 1000 : 0;
    return { name: one('[data-testid="User-Name"]').split('\n')[0].split(/\s@/)[0].slice(0, 80), text: one('[data-testid="tweetText"]').slice(0, 2000), date: when > 0 ? when : 0 };
  }
  function post(src, v) {
    if (!/^https?:/.test(src) || seen[src]) return;
    seen[src] = 1; sent++;
    var d = v && isFinite(v.duration) ? v.duration : 0;
    webkit.messageHandlers.hiyaaPage.postMessage({ src: src, w: v && v.videoWidth || 0, h: v && v.videoHeight || 0, d: d, page: location.href, post: home(v), about: facts(v), title: document.title, poster: v && v.poster || '' });
  }
  // The picture a finger rests on, for "Save picture" in the menu of a long press: the <img> itself, the one inside the
  // link or frame that was touched, or a picture painted as a background. Small ones (icons, faces in a row) don't count.
  function pictureAt(t) {
    if (!t || !t.closest) return '';
    var box = t.closest('a, figure, picture, [role=link]'), im = t.tagName === 'IMG' ? t : box && box.querySelector('img'), src = '';
    if (im && im.getBoundingClientRect().width >= 80) src = im.currentSrc || im.src || '';
    if (!src && t.getBoundingClientRect().width >= 80) {
      var bg = /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(t).backgroundImage || '');
      if (bg) try { src = new URL(bg[1], location.href).href; } catch (e) {}
    }
    return /^https?:/.test(src) ? src : '';
  }
  // Also told: a finger that rests on a picture ("hold"): the app then shows its sheet with "Save picture".
  var hold = null, held = null;
  function letGo() { clearTimeout(hold); hold = null; }
  document.addEventListener('touchstart', function (e) {   // told every time, also "none": the app must never keep an old picture
    var src = pictureAt(e.target), t = e.touches[0];
    var told = { touch: src, post: src ? home(e.target) : '', about: src ? facts(e.target) : {}, page: location.href, title: document.title };
    if (src) {                                          // iOS's own long-press menu would come up as well (and know nothing of Hiyaa's list): not for this picture
      var wrap = e.target.closest('a[href]');
      told.link = wrap && /^https?:/.test(wrap.href) ? wrap.href : '';
      [e.target, wrap].forEach(function (el) { if (el) el.style.setProperty('-webkit-touch-callout', 'none', 'important'); });
    }
    webkit.messageHandlers.hiyaaPage.postMessage(told);
    letGo();
    if (!src || e.touches.length !== 1) return;
    held = [t.clientX, t.clientY];
    hold = setTimeout(function () { hold = null; told.hold = true; webkit.messageHandlers.hiyaaPage.postMessage(told); }, 650);
  }, { capture: true, passive: true });
  document.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    if (hold && (!t || Math.abs(t.clientX - held[0]) + Math.abs(t.clientY - held[1]) > 10)) letGo();
  }, { capture: true, passive: true });
  document.addEventListener('touchend', letGo, true);
  document.addEventListener('touchcancel', letGo, true);
  document.addEventListener('scroll', letGo, true);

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
  // Back to a page the iPhone kept as it was: nothing loads anew, so its videos are told once more (the app forgot them when it left).
  addEventListener('pageshow', function (e) { if (e.persisted) { seen = {}; scan(); } });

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
