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
  let fake = null; const timers = {};
  async function standIn(cmd, a) {
    if (!fake) {
      const now = Date.now() / 1000, day = 86400;
      const mk = (id, name, file, size, duration, w, h, ago) =>
        ({ id, name, src: 'samples/' + file, thumb: '', size, duration, width: w, height: h, added: now - ago, trashed: false, source: id === 'a' ? 'x:111:0' : '' });
      fake = [mk('a', 'tutorial part 2', 'sample-wide.mp4', 212e6, 6, 480, 270, 3600),
              mk('b', 'waves to study to', 'sample-tall.mp4', 96e6, 4, 360, 640, 7200),
              mk('c', 'forest walk', 'sample-wide.mp4', 61e6, 6, 480, 270, day * 1.2),
              mk('d', 'city at night', 'sample-tall.mp4', 33e6, 4, 360, 640, day * 1.4),
              mk('e', 'desert drive', 'sample-wide.mp4', 120e6, 6, 480, 270, day * 4)];
      if (location.hash === '#empty') fake = [];
    }
    const pick = ids => fake.filter(v => ids.includes(v.id));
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
      case 'share': case 'bars': return { ok: true };
      case 'poke': setTimeout(() => window.__native.event('library', null), 0); return { ok: true };
      case 'pickFiles': case 'pickPhotos': return { added: 0 };
      case 'clipboardHasLink': return { has: location.hash === '#catch', change: 7 };
      case 'clipboard': return { text: window.__clip || '' };
      case 'cancelDownload': clearInterval(timers[a.id]); setTimeout(() => window.__native.event('download', { id: a.id, state: 'cancelled' }), 0); return { ok: true };
      case 'download': {                                   // pretend: 5 MB a tick; a link with "fail" in it breaks half way
        let got = 0; const total = 40e6;
        timers[a.id] = setInterval(() => {
          got += 5e6;
          if (/fail/.test(a.url) && got >= 20e6) { clearInterval(timers[a.id]); window.__native.event('download', { id: a.id, state: 'failed', reason: 'no internet' }); }
          else if (got >= total) {
            clearInterval(timers[a.id]);
            fake.push({ id: a.id, name: a.name, src: 'samples/sample-wide.mp4', thumb: '', size: total, duration: 6, width: 480, height: 270, added: Date.now() / 1000, trashed: false, source: a.source });
            window.__native.event('download', { id: a.id, state: 'done' }); window.__native.event('library', null);
          } else window.__native.event('download', { id: a.id, state: 'loading', received: got, total });
        }, 120);
        return { ok: true };
      }
      case 'log': console.log('[log]', a.text); return { ok: true };
      default: return { error: 'unknown command ' + cmd };
    }
  }

  window.Native = { call, on(name, f) { (listeners[name] = listeners[name] || []).push(f); }, isNative: native };
})();
