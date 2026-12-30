// Videos that come in pieces (HLS): reading their lists and turning the pieces into one MP4 stream.
// Runs outside any web page (JavaScriptCore in the app, node in the tests): no DOM, no timers, no URL class.
// The host supplies __resolve(link, base) -> absolute link, and loads mux.min.js first.
var HlsCore = (function () {
  var SORRY = "This video can't be saved.", LIVE = "This is a live stream. It can't be saved.", LOCKED = "This video is protected and can't be saved.";

  function attrs(s) {                                   // 'BANDWIDTH=1,CODECS="a,b"' -> { BANDWIDTH: '1', CODECS: 'a,b' }
    var o = {}, re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g, m;
    while ((m = re.exec(s))) o[m[1]] = m[2].charAt(0) === '"' ? m[2].slice(1, -1) : m[2];
    return o;
  }
  function rows(text) { return String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean); }
  function isList(text) { return /^\uFEFF?\s*#EXTM3U/.test(String(text)); }
  function range(spec, next) {                          // "length@offset"; without the offset it continues where the piece before ended
    var m = /^(\d+)(?:@(\d+))?$/.exec(spec || '');
    return m ? [m[2] === undefined ? next : +m[2], +m[1]] : null;
  }

  // The list of qualities. Leaves out sound-only entries and, when H.264 is offered, formats the converter can't read.
  function master(text, url) {
    var l = rows(text), sound = {}, list = [], i, a;
    for (i = 0; i < l.length; i++) {
      if (l[i].indexOf('#EXT-X-MEDIA:') !== 0) continue;
      a = attrs(l[i].slice(13));
      if (a.TYPE === 'AUDIO' && a.URI && a['GROUP-ID'] && (!sound[a['GROUP-ID']] || a.DEFAULT === 'YES')) sound[a['GROUP-ID']] = __resolve(a.URI, url);
    }
    for (i = 0; i < l.length - 1; i++) {
      if (l[i].indexOf('#EXT-X-STREAM-INF:') !== 0) continue;
      a = attrs(l[i].slice(18));
      var j = i + 1; while (j < l.length && l[j].charAt(0) === '#') j++;
      if (j >= l.length) break;
      var res = /^(\d+)x(\d+)$/i.exec(a.RESOLUTION || '');
      list.push({ url: __resolve(l[j], url), w: res ? +res[1] : 0, h: res ? +res[2] : 0, bandwidth: +(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH) || 0,
                  codecs: (a.CODECS || '').toLowerCase(), audio: a.AUDIO && sound[a.AUDIO] || '' });
    }
    var other = function (v) { return /hvc|hev|dvh|av01|vp0?9/.test(v.codecs) && !/avc/.test(v.codecs); };
    var soundOnly = function (v) { return !v.w && v.codecs && !/avc|hvc|hev|dvh|av01|vp0?9/.test(v.codecs); };
    if (list.some(function (v) { return !soundOnly(v); })) list = list.filter(function (v) { return !soundOnly(v); });
    if (list.some(function (v) { return !other(v); })) list = list.filter(function (v) { return !other(v); });
    var best = {};                                      // one entry per picture size: the one with the most data
    list.forEach(function (v) { var k = v.w ? v.w + 'x' + v.h : 'b' + v.bandwidth; if (!best[k] || v.bandwidth > best[k].bandwidth) best[k] = v; });
    return Object.keys(best).map(function (k) { var v = best[k]; return { url: v.url, w: v.w, h: v.h, bandwidth: v.bandwidth, audio: v.audio }; });
  }

  // The list of pieces of one quality, in the order they have to be fetched.
  function media(text, url) {
    var l = rows(text), items = [], seq = 0, key = null, map = null, mapSent = null, dur = 0, total = 0, part = null, next = 0, jump = false, ended = false, problem = '';
    for (var i = 0; i < l.length; i++) {
      var s = l[i], a;
      if (s.charAt(0) !== '#') {
        if (map && map !== mapSent) { items.push(map); mapSent = map; }
        items.push({ url: __resolve(s, url), range: part, key: key ? key.url : '', iv: key ? key.iv || ('0000000000000000000000000000000' + seq.toString(16)).slice(-32) : '', init: false, dur: dur, jump: jump });
        total += dur; seq++; dur = 0; part = null; jump = false;
      } else if (s.indexOf('#EXTINF:') === 0) dur = parseFloat(s.slice(8)) || 0;
      else if (s.indexOf('#EXT-X-MEDIA-SEQUENCE:') === 0) seq = parseInt(s.slice(22), 10) || 0;
      else if (s.indexOf('#EXT-X-BYTERANGE:') === 0) { part = range(s.slice(17), next); if (part) next = part[0] + part[1]; }
      else if (s === '#EXT-X-DISCONTINUITY') jump = true;
      else if (s === '#EXT-X-ENDLIST') ended = true;
      else if (s.indexOf('#EXT-X-KEY:') === 0) {
        a = attrs(s.slice(11));
        if (a.METHOD === 'NONE') key = null;
        else if (a.METHOD === 'AES-128' && a.URI && (!a.KEYFORMAT || a.KEYFORMAT === 'identity')) key = { url: __resolve(a.URI, url), iv: a.IV ? ('00000000000000000000000000000000' + a.IV.replace(/^0x/i, '').toLowerCase()).slice(-32) : '' };
        else problem = LOCKED;
      } else if (s.indexOf('#EXT-X-MAP:') === 0) {
        a = attrs(s.slice(11));
        if (a.URI) map = { url: __resolve(a.URI, url), range: range(a.BYTERANGE, 0), key: key ? key.url : '', iv: key ? key.iv || ('0000000000000000000000000000000' + seq.toString(16)).slice(-32) : '', init: true, dur: 0, jump: false };
      }
    }
    if (!problem && !items.length) problem = SORRY;
    if (!problem && !ended) problem = LIVE;
    return { items: problem ? [] : items, duration: total, problem: problem };
  }

  // What a list is: { kind: 'master', variants } or { kind: 'media', duration, count, problem } or { kind: 'none', problem }.
  function look(text, url) {
    if (!isList(text)) return { kind: 'none', problem: SORRY };
    if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
      var v = master(text, url);
      return v.length ? { kind: 'master', variants: v } : { kind: 'none', problem: SORRY };
    }
    var m = media(text, url);
    return { kind: 'media', duration: m.duration, count: m.items.length, problem: m.problem };
  }
  function plan(text, url) { return isList(text) ? media(text, url) : { items: [], duration: 0, problem: SORRY }; }

  // ---------- pieces -> MP4 ----------
  function join(list) {
    var n = 0, i, at = 0; for (i = 0; i < list.length; i++) n += list[i].length;
    var out = new Uint8Array(n); for (i = 0; i < list.length; i++) { out.set(list[i], at); at += list[i].length; }
    return out;
  }
  function kindOf(b) {
    if (b.length > 188 && b[0] === 0x47 && b[188] === 0x47) return 'ts';
    if (b.length > 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'ts';            // "ID3": plain sound pieces, the converter reads those too
    if (b.length > 1 && b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) return 'ts';
    var t = b.length > 7 ? String.fromCharCode(b[4], b[5], b[6], b[7]) : '';
    return /^(ftyp|styp|moof|moov|sidx|emsg|prft|free)$/.test(t) ? 'mp4' : '';
  }
  // The converter writes "length unknown" as the largest number; players read that as 13 hours. Zero means "see the pieces".
  function fixInit(init) {
    var b = new Uint8Array(init);
    function walk(from, to) {
      kids(b, from, to).forEach(function (x) {
        if (x.type === 'moov' || x.type === 'trak' || x.type === 'mdia') walk(x.at + 8, x.end);
        else if (b[x.at + 8] === 0 && (x.type === 'mvhd' || x.type === 'mdhd' || x.type === 'tkhd')) put32(b, x.at + (x.type === 'tkhd' ? 28 : 24), 0);
      });
    }
    walk(0, b.length);
    return b;
  }
  function u32(b, p) { return (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0; }
  function put32(b, p, v) { b[p] = v >>> 24 & 255; b[p + 1] = v >>> 16 & 255; b[p + 2] = v >>> 8 & 255; b[p + 3] = v & 255; }   // a negative v is written the usual way (two's complement)
  function name(b, p) { return String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]); }
  function kids(b, from, to) {                          // the boxes between two positions: [{ type, at, end }]
    var list = [];
    for (var p = from; p + 8 <= to;) { var n = u32(b, p); if (n < 8 || p + n > to) break; list.push({ type: name(b, p + 4), at: p, end: p + n }); p += n; }
    return list;
  }
  function kid(b, box, type) { var l = kids(b, box.at + 8, box.end); for (var i = 0; i < l.length; i++) if (l[i].type === type) return l[i]; return null; }
  function run(b, traf) {                               // how one part describes its pictures or sound frames
    var tfhd = kid(b, traf, 'tfhd'), trun = kid(b, traf, 'trun'); if (!tfhd || !trun) return null;
    var tf = u32(b, tfhd.at + 8) & 0xFFFFFF, flags = u32(b, trun.at + 8) & 0xFFFFFF, p = tfhd.at + 16;
    if (tf & 1) p += 8; if (tf & 2) p += 4;
    return { id: u32(b, tfhd.at + 12), tfhd: tfhd, tfdt: kid(b, traf, 'tfdt'), trun: trun, flags: flags, count: u32(b, trun.at + 12), each: tf & 8 ? u32(b, p) : 0,
             first: trun.at + 16 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0), step: 4 * ((flags >> 8 & 1) + (flags >> 9 & 1) + (flags >> 10 & 1) + (flags >> 11 & 1)) };
  }

  // Makes what the converter wrote readable and clean for iOS. Three things:
  // 1. The converter numbers picture parts and sound parts separately (0, 0, 1, 1 …). iOS stops reading at the first number
  //    that isn't higher than the one before, so every part gets the next number of one count, starting at 1. Each part also
  //    gets the mark "positions inside count from the start of this part", which is how they are already meant.
  // 2. Pictures are stored in another order than they are shown, so the first one is due a few hundredths of a second after
  //    the clock starts ("lead"). Left like that, the video begins with nothing on screen. Every picture's show-time is
  //    moved earlier by the lead, so the first picture is due at zero.
  // 3. The sound is moved earlier by the same amount, as far as it can go (it cannot start before zero), to stay in step.
  //    shortcut: where the sound would have to start before zero it ends up a few hundredths of a second late; cut the first sound frames instead if that is ever heard.
  //    shortcut: after a jump the lead of the first clip is used for the second too; upgrade if clips with different picture orders turn up.
  function tidy(b, st) {
    var top = kids(b, 0, b.length);
    top.forEach(function (moov) {                       // the start piece: which track is the picture, and how each track counts time
      if (moov.type === 'moov') kids(b, moov.at + 8, moov.end).forEach(function (trak) {
        var tkhd = trak.type === 'trak' && kid(b, trak, 'tkhd'), mdia = tkhd && kid(b, trak, 'mdia'), mdhd = mdia && kid(b, mdia, 'mdhd'), hdlr = mdia && kid(b, mdia, 'hdlr');
        if (!mdhd || !hdlr) return;
        var id = u32(b, tkhd.at + (b[tkhd.at + 8] ? 28 : 20));
        st.scale[id] = u32(b, mdhd.at + (b[mdhd.at + 8] ? 28 : 20));
        if (name(b, hdlr.at + 16) === 'vide') st.video = id;
      });
    });
    var runs = [];
    top.forEach(function (moof) {
      if (moof.type !== 'moof') return;
      kids(b, moof.at + 8, moof.end).forEach(function (box) {
        if (box.type === 'mfhd') put32(b, box.at + 12, ++st.parts);
        else if (box.type === 'traf') { var r = run(b, box); if (r) { if (!(b[r.tfhd.at + 11] & 1)) b[r.tfhd.at + 9] |= 2; runs.push(r); } }
      });
    });
    runs.forEach(function (r) {                         // the lead: when the earliest picture of the very first part is due
      if (st.lead >= 0 || r.id !== st.video || !(r.flags & 0x800)) return;
      for (var k = 0, at = 0, min = Infinity; k < r.count; k++) {
        var e = r.first + k * r.step, due = at + (u32(b, e + r.step - 4) | 0);
        if (due < min) min = due;
        at += r.flags & 0x100 ? u32(b, e) : r.each;
      }
      st.lead = isFinite(min) && min > 0 ? min : 0;
    });
    if (!(st.lead > 0)) return;
    runs.forEach(function (r) {
      if (r.id === st.video) {
        if (!(r.flags & 0x800)) return;
        b[r.trun.at + 8] = 1;                           // "show-times may lie before the stored order", the form iOS itself writes
        for (var k = 0; k < r.count; k++) { var c = r.first + k * r.step + r.step - 4; put32(b, c, (u32(b, c) | 0) - st.lead); }
      } else if (r.tfdt) {
        var wide = b[r.tfdt.at + 8] === 1, p = r.tfdt.at + 12, t = wide ? u32(b, p) * 4294967296 + u32(b, p + 4) : u32(b, p);
        if (st.shift[r.id] === undefined) st.shift[r.id] = Math.min(Math.round(st.lead * (st.scale[r.id] || 0) / (st.scale[st.video] || 90000)), t);
        t -= st.shift[r.id];
        if (wide) { put32(b, p, Math.floor(t / 4294967296)); put32(b, p + 4, t % 4294967296); } else put32(b, p, t);
      }
    });
  }

  // One per quality (and one more for a separate sound track). feed() takes a piece and returns the MP4 bytes to append.
  function Muxer() {
    var kind = '', t = null, out = [], wroteInit = false, end = 0, st = { parts: 0, lead: -1, video: -1, scale: {}, shift: {} };
    function fresh(base) {
      t = new muxjs.mp4.Transmuxer({ baseMediaDecodeTime: base });
      t.on('data', function (seg) {
        if (!wroteInit && seg.initSegment && seg.initSegment.length) { out.push(fixInit(seg.initSegment)); wroteInit = true; }
        if (seg.data && seg.data.length) out.push(seg.data);
      });
      var mark = function (info) { if (info && info.end && info.end.dts > end) end = info.end.dts; };
      t.on('videoSegmentTimingInfo', mark); t.on('audioSegmentTimingInfo', mark);
    }
    this.feed = function (bytes, init, jump) {
      if (!kind) kind = init ? 'mp4' : kindOf(bytes);
      if (!kind) throw new Error(SORRY);
      if (kind === 'mp4') return bytes;                 // shortcut: MP4 pieces are joined as they are; a jump in their clock stays in, upgrade if such videos turn up
      // A jump (an ad break, a second clip): the clock of the pieces starts over, so a new converter continues where the last one ended.
      // shortcut: pieces that don't begin with a full picture can stutter at the joins; upgrade by converting across piece borders.
      if (!t) fresh(0); else if (jump) fresh(end);
      t.push(bytes); t.flush();
      var made = join(out); out = [];
      tidy(made, st);
      return made;
    };
  }

  return { look: look, plan: plan, Muxer: Muxer, _test: { attrs: attrs, kindOf: kindOf, fixInit: fixInit, tidy: tidy } };
})();
