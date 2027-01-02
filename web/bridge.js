// Talks to the iPhone side of the app.
// Native.call('list') -> Promise.  Native.on('library', fn) -> called when videos change.
// In a normal browser (used for testing) a small stand-in answers instead.
(function () {
  const native = !!(window.webkit && webkit.messageHandlers && webkit.messageHandlers.hiyaa);
  const waiting = {}, listeners = {};
  let seq = 0;

  window.__native = {
    done(id, res) { const f = waiting[id]; if (f) { delete waiting[id]; f(res); } },
    event(name, data) { (listeners[name] || []).forEach(f => f(data)); }
  };

  function call(cmd, args) {
    return new Promise(res => {
      const id = ++seq;
      waiting[id] = res;
      if (native) webkit.messageHandlers.hiyaa.postMessage({ id, cmd, args: args || {} });
      else standIn(cmd, args || {}).then(r => window.__native.done(id, r));
    });
  }

  // ---- stand-in, browser testing only ----
  let fake = null; const timers = {}, runs = {};
  // a pretend browser: tabs without real websites
  const B = { tabs: [{ id: 't1', url: '', title: '', home: true, private: false, desktop: false }], on: 't1', closed: [], n: 1, log: [],
              hist: [{ url: 'https://cozyclips.example/waves', title: 'Ten minutes of waves', time: Date.now() / 1000 - 300 }, { url: 'https://cozyclips.example/', title: 'cozy clips', time: Date.now() / 1000 - 4000 },
                     { url: 'https://wiki.example/Bunny', title: 'Bunny - Wiki', time: Date.now() / 1000 - 90000 }] };
  const bCur = () => B.tabs.find(t => t.id === B.on);
  const bHost = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return ''; } };
  function bState() {
    const t = bCur(), home = t.home;
    const vids = home ? [] : /stream/.test(t.url) ? [{ src: 'https://cdn.example/stream/master.m3u8', w: 0, h: 0, d: 600, page: t.url, title: t.title }]
      : /video|clips/.test(t.url) ? [{ src: 'https://cdn.example/v/clip.mp4', w: 1920, h: 1080, d: 602, page: t.url, title: t.title }] : [];
    return { id: t.id, url: home ? '' : t.url, host: home ? '' : bHost(t.url), title: home ? '' : t.title, home, hasPage: !!t.url, loading: false, progress: 1, back: !home, private: t.private,
             videos: vids, desktop: t.desktop, failed: /broken/.test(t.url) && !home ? 'The server could not be found.' : '', adsOff: (JSON.parse((localStorage.getItem('adsOff') || '\u0001[]').slice(1))).includes(bHost(t.url)),
             count: B.tabs.filter(x => !x.private).length, privateCount: B.tabs.filter(x => x.private).length };
  }
  const bSay = () => setTimeout(() => window.__native.event('tab', bState()), 0);
  function bGo(t, text) {
    const url = /^https?:/.test(text) ? text : /^\S+\.\S+$/.test(text) ? 'https://' + text : 'https://www.google.com/search?q=' + encodeURIComponent(text);
    t.url = url; t.home = false; t.title = bHost(url) + ' page'; if (!t.private) B.hist.unshift({ url, title: t.title, time: Date.now() / 1000 });
  }
  function browserStandIn(cmd, a) {
    const t = bCur(); B.log.push(cmd + (a.a ? ':' + a.a : ''));
    switch (cmd) {
      case 'chrome': window.__chrome = a; return { ok: true };
      case 'tabState': return bState();
      case 'go': bGo(t, a.text); bSay(); return { ok: true };
      case 'nav': if (a.a === 'home' || a.a === 'back') t.home = true; else if (a.a === 'page') t.home = !t.url; bSay(); return { ok: true };
      case 'tabs': return B.tabs.map(x => ({ id: x.id, title: x.title, host: bHost(x.url), url: x.url, home: x.home, private: x.private, active: x.id === B.on, thumb: window.__thumb || '' }));
      case 'tabOpen': { const x = { id: 't' + (++B.n), url: '', title: '', home: true, private: !!a.private, desktop: false }; B.tabs.push(x); if (!a.background) B.on = x.id; if (a.url) bGo(x, a.url); bSay(); return { id: x.id }; }
      case 'tabSelect': B.on = a.id; bSay(); return { ok: true };
      case 'tabClose': { const x = B.tabs.find(y => y.id === a.id); if (x.url && !x.private) B.closed.unshift({ url: x.url, title: x.title }); B.tabs = B.tabs.filter(y => y !== x);
        if (!B.tabs.some(y => !y.private)) B.tabs.push({ id: 't' + (++B.n), url: '', title: '', home: true, private: false }); if (!bCur()) B.on = B.tabs[0].id; bSay(); return browserStandIn('tabs', {}); }
      case 'tabsCloseAll': { const going = B.tabs.filter(x => x.private === !!a.private); going.forEach(x => { if (x.url && !x.private) B.closed.unshift({ url: x.url, title: x.title }); });
        B.tabs = B.tabs.filter(x => x.private !== !!a.private); if (!B.tabs.some(y => !y.private)) B.tabs.push({ id: 't' + (++B.n), url: '', title: '', home: true, private: false }); if (!bCur()) B.on = B.tabs.find(y => !y.private).id; bSay(); return { closed: going.filter(x => x.url).length }; }
      case 'closedList': return B.closed;
      case 'closedOpen': { const n = a.count || 1; for (let i = 0; i < n; i++) { const c = B.closed.splice(a.count ? 0 : a.index, 1)[0]; if (c) { const x = { id: 't' + (++B.n), url: c.url, title: c.title, home: false, private: false }; B.tabs.push(x); B.on = x.id; } } bSay(); return { ok: true }; }
      case 'page': if (a.a === 'desktop') { t.desktop = !t.desktop; bSay(); } return { ok: true };
      case 'history': { const q = (a.q || '').toLowerCase(); return B.hist.filter(h => !q || (h.title + ' ' + h.url).toLowerCase().includes(q)).slice(0, a.limit || 300); }
      case 'historyClear': B.hist = []; B.closed = []; return { ok: true };
      case 'historyDelete': B.hist = B.hist.filter(h => !(h.url === a.url && h.time === a.time)); return { ok: true };
      case 'shareLink': return { ok: true };
      case 'siteDataClear': case 'rulesChanged': bSay(); return { ok: true };
      case 'rulesStatus': return { lists: [], ready: true };
      case 'hlsInfo': return /nope/.test(a.url) ? { error: 'This video is protected and can\'t be saved.' } : { duration: 600, variants: [{ url: 'https://cdn.example/stream/720.m3u8', w: 1280, h: 720, bandwidth: 2500000 }, { url: 'https://cdn.example/stream/360.m3u8', w: 640, h: 360, bandwidth: 800000 }] };
    }
    return undefined;
  }
  window.__browserLog = B.log;
  async function standIn(cmd, a) {
    if (!fake) {
      const now = Date.now() / 1000, day = 86400;
      const mk = (id, name, file, size, duration, w, h, ago) =>
        ({ id, name, src: 'samples/' + file, thumb: '', size, duration, width: w, height: h, added: now - ago, trashed: false, kind: 'video', source: id === 'a' ? 'x:111:0' : id === 'c' ? 'web:https://www.example.com/clips/9?x=1' : id === 'd' ? 'web:https://x.com/hiyaa/status/222' : id === 'e' ? 'web:https://x.com/hiyaa/status/333' : '' });
      fake = [mk('a', 'tutorial part 2', 'sample-wide.mp4', 212e6, 6, 480, 270, 3600),
              mk('b', 'waves to study to', 'sample-tall.mp4', 96e6, 4, 360, 640, 7200),
              mk('c', 'forest walk', 'sample-wide.mp4', 61e6, 6, 480, 270, day * 1.2),
              mk('d', 'city at night', 'sample-tall.mp4', 33e6, 4, 360, 640, day * 1.4),
              mk('e', 'desert drive', 'sample-wide.mp4', 120e6, 6, 480, 270, day * 4),
              { id: 'p', name: 'bunny', src: 'img/icon-pink.png', thumb: 'img/icon-pink.png', size: 48e3, duration: 0, width: 1024, height: 1024, added: now - 5000, trashed: false, kind: 'image', source: 'web:https://example.com/pictures' }];
      if (location.hash === '#empty') fake = [];
    }
    const pick = ids => fake.filter(v => ids.includes(v.id));
    const br = browserStandIn(cmd, a); if (br !== undefined) return br;
    switch (cmd) {
      case 'list': return fake.filter(v => !v.trashed);
      case 'trash': pick(a.ids).forEach(v => { v.trashed = true; v.trashedAt = Date.now() / 1000; }); return { ok: true };
      case 'restore': pick(a.ids).forEach(v => v.trashed = false); return { ok: true };
      case 'storage': { const t = fake.filter(v => v.trashed); return { used: fake.filter(v => !v.trashed).reduce((s, v) => s + v.size, 0), free: 40e9, trashCount: t.length, trashBytes: t.reduce((s, v) => s + v.size, 0) }; }
      case 'emptyTrash': fake = fake.filter(v => !v.trashed); return { ok: true };
      case 'trashList': return fake.filter(v => v.trashed).map(v => Object.assign({ trashedAt: v.trashedAt || Date.now() / 1000 }, v));
      case 'purge': fake = fake.filter(v => !(v.trashed && a.ids.includes(v.id))); return { ok: true };
      case 'rename': pick([a.id]).forEach(v => v.name = a.name); return { ok: true };
      case 'move': pick(a.ids).forEach(v => v.folder = a.folder); return { ok: true };
      case 'stateSet': return { ok: true };
      case 'info': return { version: 'dev', build: 'browser' };
      case 'appIcon': if (a && 'name' in a) window.__appIcon = a.name; return { ok: true, can: true, name: window.__appIcon || '' };
      case 'share': case 'bars': return { ok: true };
      case 'poke': setTimeout(() => window.__native.event('library', null), 0); return { ok: true };
      case 'pickFiles': case 'pickPhotos': return { added: 0 };
      case 'clipboardHasLink': return { has: location.hash === '#catch', change: 7 };
      case 'clipboard': return { text: window.__clip || '' };
      case 'faceID': await new Promise(r => setTimeout(r, 350)); return window.__face ? { ok: false, why: window.__face } : { ok: true };   // tests set __face to 'failed', 'cancelled' …
      case 'paySuccess': case 'haptic': (window.__feel = window.__feel || []).push(cmd + (a.kind ? ':' + a.kind : '')); return { ok: true };
      case 'trim': {
        const v = fake.find(x => x.id === a.id); if (!v || /broken/.test(v.name)) return { error: 'Cutting didn\'t work for this video.' };
        await new Promise(r => setTimeout(r, 300));
        fake.push(Object.assign({}, v, { id: v.id + '-cut' + Date.now(), name: v.name + ' (cut)', duration: a.end - a.start, added: Date.now() / 1000, source: '' }));
        window.__native.event('library', null); return { ok: true };
      }
      case 'pauseDownload': clearInterval(timers[a.id]); setTimeout(() => window.__native.event('download', { id: a.id, state: 'paused', fromStart: /again/.test(a.id) }), 0); return { ok: true };
      case 'resumeDownload': if (runs[a.id]) timers[a.id] = setInterval(runs[a.id], 120); return { ok: true };
      case 'cancelDownload': clearInterval(timers[a.id]); setTimeout(() => window.__native.event('download', { id: a.id, state: 'cancelled' }), 0); return { ok: true };
      case 'download': {                                   // pretend: 5 MB a tick; a link with "fail" in it breaks half way
        let got = 0; const total = 40e6;
        timers[a.id] = setInterval(runs[a.id] = () => {
          got += 5e6;
          if (/fail/.test(a.url) && got >= 20e6) { clearInterval(timers[a.id]); window.__native.event('download', { id: a.id, state: 'failed', reason: 'no internet' }); }
          else if (got >= total) {
            clearInterval(timers[a.id]);
            fake.push({ id: a.id, name: a.name, src: 'samples/sample-wide.mp4', thumb: '', size: total, duration: 6, width: 480, height: 270, added: Date.now() / 1000, trashed: false, source: a.source, kind: /\.(png|jpe?g|gif|webp)(\?|$)|pbs\.twimg\.com/.test(a.url) ? 'image' : 'video' });
            window.__native.event('download', { id: a.id, state: 'done' }); window.__native.event('library', null);
          } else window.__native.event('download', { id: a.id, state: 'loading', received: got, total });
        }, 120);
        return { ok: true };
      }
      case 'shrink': { const v = fake.find(x => x.id === a.id); if (!v || v.size < 2e6) return { ok: false, reason: 'it is already about as small as it can get' };
        for (let k = 1; k <= 3; k++) { await new Promise(r => setTimeout(r, 150)); window.__native.event('shrink', { id: a.id, progress: k / 3 }); }
        const before = v.size; v.size = Math.round(v.size * 0.55); return { ok: true, before, after: v.size }; }
      case 'pageLinks': return { links: window.__pageLinks || [] };
      case 'log': console.log('[log]', a.text); return { ok: true };
      default: return { error: 'unknown command ' + cmd };
    }
  }

  window.Native = { call, on(name, f) { (listeners[name] = listeners[name] || []).push(f); }, isNative: native };
})();
