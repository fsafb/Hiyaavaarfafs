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
      for (var p = from; p + 8 <= to;) {
        var size = (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0, type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
        if (size < 8 || p + size > to) return;
        if (type === 'moov' || type === 'trak' || type === 'mdia') walk(p + 8, p + size);
        else if (b[p + 8] === 0 && (type === 'mvhd' || type === 'mdhd' || type === 'tkhd')) { var d = p + (type === 'tkhd' ? 28 : 24); b[d] = b[d + 1] = b[d + 2] = b[d + 3] = 0; }
        p += size;
      }
    }
    walk(0, b.length);
    return b;
  }

  // The converter numbers the picture parts and the sound parts separately (0, 0, 1, 1 …). iOS stops reading at the first
  // number that isn't higher than the one before, so every part gets the next number of one count, starting at 1.
  // It also gets the mark "positions inside count from the start of this part", which is how they are already meant.
  function renumber(b, count) {
    for (var p = 0; p + 8 <= b.length;) {
      var size = (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;
      if (size < 8 || p + size > b.length) break;
      if (b[p + 4] === 0x6D && b[p + 5] === 0x6F && b[p + 6] === 0x6F && b[p + 7] === 0x66) {              // "moof"
        for (var q = p + 8; q + 8 <= p + size;) {
          var n = (b[q] << 24 | b[q + 1] << 16 | b[q + 2] << 8 | b[q + 3]) >>> 0, type = String.fromCharCode(b[q + 4], b[q + 5], b[q + 6], b[q + 7]);
          if (n < 8) break;
          if (type === 'mfhd') { count++; b[q + 12] = count >>> 24; b[q + 13] = count >>> 16 & 255; b[q + 14] = count >>> 8 & 255; b[q + 15] = count & 255; }
          else if (type === 'traf' && String.fromCharCode(b[q + 12], b[q + 13], b[q + 14], b[q + 15]) === 'tfhd' && !(b[q + 19] & 1)) b[q + 17] |= 2;
          q += n;
        }
      }
      p += size;
    }
    return count;
  }

  // One per quality (and one more for a separate sound track). feed() takes a piece and returns the MP4 bytes to append.
  function Muxer() {
    var kind = '', t = null, out = [], wroteInit = false, end = 0, parts = 0;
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
      parts = renumber(made, parts);
      return made;
    };
  }

  return { look: look, plan: plan, Muxer: Muxer, _test: { attrs: attrs, kindOf: kindOf, fixInit: fixInit, renumber: renumber } };
})();
