// The player. Player.open(items, index) starts it, Player.close() leaves it.
// Rotation, checkpoints, volume boost and mixing work like in the web player (v26).
(function () {
  const $ = id => document.getElementById(id);
  const video = $('video'), gest = $('gest'), chrome = $('chrome'), pmenu = $('pmenu'), boostRow = $('boostRow');
  const load = (k, d) => String(Store.get(k, d)), save = (k, v) => Store.set(k, String(v));   // settings are kept as short texts
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = t => {
    t = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  };

  let queue = [], qi = 0, isOpen = false, loopOne = false;   // loopOne: the video repeats; the rest of the list is only for double-tap
  let rot = load('rot', 'auto'), fit = load('fit', 'fit'), startSound = load('startsound', 'keep');
  let boost = parseFloat(load('boost', '2')); if (isNaN(boost)) boost = 2;
  let mixOn = load('mix', 'false') === 'true';
  let speed = 1, locked = false, clean = false, dragging = false, shown = false, lastT = 0, pinned = false;
  let zoom = 1, panX = 0, panY = 0, blurOn = load('blur', 'off') === 'on', frame = 0;
  const blur = $('backdrop'), bctx = blur.getContext('2d');
  const cur = () => queue[qi];
  // Three things here belong to Premium: boost above 200%, speed above 2x and the blurred background.
  const premium = () => !window.Premium || Premium.active();
  const loud = () => Math.min(boost, premium() ? 4 : 2), blurry = () => blurOn && premium();

  // ---------- icons that never change ----------
  $('pClose').innerHTML = I('x'); $('pShare').innerHTML = I('share'); $('pCut').innerHTML = I('cut'); $('boostCrown').innerHTML = I('crown', 's'); $('blurCrown').innerHTML = I('crown', 's'); $('queueBtn').innerHTML = I('queue');
  $('moreBtn').innerHTML = I('more'); $('thumb').innerHTML = I('heart'); $('unlock').innerHTML = I('lock', 's') + 'Hold to unlock';
  const menuIcons = { lock: 'lock', speed: 'speed', clean: 'eye', settings: 'gear' };
  pmenu.querySelectorAll('.li').forEach(b => { const ic = menuIcons[b.dataset.a]; if (ic) b.insertAdjacentHTML('beforeend', I(ic)); });

  // ---------- picture: rotation and fit ----------
  function angle() {
    if (rot !== 'auto') return +rot;
    return (innerHeight > innerWidth && video.videoWidth > video.videoHeight) ? 90 : 0;   // sideways video on an upright phone
  }
  function objFit(bw, bh) {
    if (fit === 'fill') return 'cover';
    if (fit === 'fit' || !video.videoWidth) return 'contain';
    const va = video.videoWidth / video.videoHeight, ba = bw / bh;
    return Math.max(va / ba, ba / va) <= 1.35 ? 'cover' : 'contain';                      // only crop when little gets lost
  }
  function layout() {
    const W = innerWidth, H = innerHeight, a = angle(), side = a % 180 !== 0, bw = side ? H : W, bh = side ? W : H, s = video.style;
    s.left = (W - bw) / 2 + 'px'; s.top = (H - bh) / 2 + 'px'; s.width = bw + 'px'; s.height = bh + 'px';
    s.transform = ((zoom > 1 ? 'translate(' + panX + 'px,' + panY + 'px) ' : '') + (a ? 'rotate(' + a + 'deg) ' : '') + (zoom > 1 ? 'scale(' + zoom + ')' : '')).trim() || 'none';
    s.objectFit = objFit(bw, bh);
    blur.style.display = blurry() && s.objectFit === 'contain' ? 'block' : 'none';
    $('rotBtn').textContent = rot === 'auto' ? 'Auto' : rot + '°';
  }
  addEventListener('resize', layout);
  video.addEventListener('loadedmetadata', layout);

  // ---------- sound: boost, mute, mixing ----------
  let ctx = null, gain = null;
  function setupAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      try {
        ctx = new AC(); gain = ctx.createGain();
        const lim = ctx.createDynamicsCompressor();          // stops loud parts from crackling
        lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.15;
        gain.connect(lim); lim.connect(ctx.destination);
        ctx.createMediaElementSource(video).connect(gain);
      } catch (e) { ctx = null; gain = null; }
    }
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    applyBoost();
  }
  // The boost can lose its voice when something else takes the iPhone's sound for a moment (a call, Siri, the pay sound):
  // it then thinks it is still playing and stays silent. Off and on again always brings it back, and takes no time.
  function wakeAudio() { if (!ctx) return; const c = ctx; c.suspend().then(() => c.resume()).catch(() => {}); }
  function applyBoost() {
    const b = loud();
    if (gain) gain.gain.value = video.muted ? 0 : b;
    else video.volume = clamp(b, 0, 1);                     // no boost engine: plain volume up to 100%
    $('boostRange').value = Math.round(b * 100); $('boostVal').textContent = Math.round(b * 100) + '%';
    $('boostCrown').hidden = premium();                     // the crown at the end of the slider: more is there with Premium
    $('volBtn').innerHTML = I(video.muted || b === 0 ? 'mute' : 'spk'); $('muteBtn').innerHTML = I(video.muted ? 'mute' : 'spk');
  }
  function applyMix() {
    // 'playback' is said outright: the sound runs through the boost, and left to itself the iPhone treats that like a game sound
    // and keeps it silent while the ring switch is off. Mixing with other apps ('ambient') does follow that switch; iOS offers nothing else there.
    try { if (navigator.audioSession) navigator.audioSession.type = mixOn ? 'ambient' : 'playback'; } catch (e) {}
    $('mixSw').classList.toggle('on', mixOn);
  }
  video.addEventListener('volumechange', applyBoost);
  video.addEventListener('play', () => { if (!isOpen) video.pause(); });       // nothing may play (or be heard) once the player was left
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });   // sound back after leaving the app
  Native.on('active', () => { if (isOpen) wakeAudio(); });       // back from a call or from another app with the player still open

  // ---------- queue ----------
  function playItem(i) {
    qi = (i + queue.length) % queue.length;
    const it = cur();
    zoom = 1; panX = panY = 0; bctx.clearRect(0, 0, 32, 32);
    // A website's video only gets through the sound boost when its server says other pages may use it; asked for with this mark.
    if (it.remote) video.crossOrigin = 'anonymous'; else video.removeAttribute('crossorigin');
    $('pShare').hidden = $('pCut').hidden = it.remote; $('pSave').hidden = !it.remote;
    clearTimeout(slowTimer); if (it.remote) slowTimer = setTimeout(() => { if (isOpen && cur() === it && video.readyState < 2) refused(); }, 12000);
    video.src = it.src; video.playbackRate = speed;
    $('pName').textContent = it.name;
    lastT = 0; paint(0); badges();
    video.play().catch(() => {});
    if (!it.remote) save('last', it.id);
  }
  // A website that hands its video only to its own page: the player closes and the caller takes over.
  let onFail = null, slowTimer = null;
  function refused() { const f = onFail; onFail = null; clearTimeout(slowTimer); close(); if (f) f(); }
  const next = () => { if (queue.length > 1) { playItem(qi + 1); ptoast('Next  ' + (qi + 1) + '/' + queue.length); } else ptoast('No other video here'); };
  const prev = () => { if (queue.length > 1) { playItem(qi - 1); ptoast('Previous  ' + (qi + 1) + '/' + queue.length); } else ptoast('No other video here'); };
  video.addEventListener('ended', () => {
    const it = cur(); if (!it) return;
    if (it.cp.length) { video.currentTime = it.cp[0]; video.play().catch(() => {}); }      // back to checkpoint 1
    else if (queue.length > 1 && !loopOne) playItem(qi + 1);
    else { video.currentTime = 0; video.play().catch(() => {}); }                         // a video opened on its own repeats
  });
  video.addEventListener('error', () => { if (!isOpen || !video.getAttribute('src')) return; if (cur() && cur().remote) refused(); else { show(true); ptoast('This file can\'t be played here.'); } });
  video.addEventListener('loadeddata', () => clearTimeout(slowTimer));
  function badges() {
    const q = $('queueBtn'), c = $('cpBtn'), it = cur();
    q.innerHTML = I('queue') + (queue.length > 1 && !loopOne ? '<i class="bd">' + queue.length + '</i>' : '');
    c.innerHTML = I('flag') + (it && it.cp.length ? '<i class="bd">' + it.cp.length + '</i>' : '');
  }

  // ---------- progress bar ----------
  const trk = $('trk');
  function paint(t) {
    const d = video.duration || 0, p = d ? clamp(t / d, 0, 1) : 0, it = cur();
    $('fill').style.width = $('thumb').style.left = $('clineFill').style.width = p * 100 + '%';
    $('tCur').textContent = fmt(t); $('tDur').textContent = fmt(d);
    const cp = it && d ? it.cp : [];
    [$('mk1'), $('mk2')].forEach((m, i) => { m.style.display = cp.length > i ? 'block' : 'none'; if (cp.length > i) m.style.left = cp[i] / d * 100 + '%'; });
    const r = $('rng'); r.style.display = cp.length === 2 ? 'block' : 'none';
    if (cp.length === 2) { r.style.left = cp[0] / d * 100 + '%'; r.style.width = (cp[1] - cp[0]) / d * 100 + '%'; }
  }
  function tick() {
    if (!isOpen) return;
    const t = video.currentTime || 0, it = cur();
    if (it && it.cp.length === 2 && !video.seeking && lastT < it.cp[1] && t >= it.cp[1]) video.currentTime = it.cp[0];   // played into checkpoint 2; a jump by hand doesn't count
    lastT = t;
    if (!dragging) paint(t);
    if (++frame % 8 === 0 && blur.style.display === 'block' && video.readyState >= 2) {      // a tiny, heavily blurred copy of the picture behind the video
      bctx.save(); bctx.translate(16, 16); bctx.rotate(angle() * Math.PI / 180); bctx.drawImage(video, -24, -24, 48, 48); bctx.restore();
    }
    $('bigPlay').innerHTML = I(video.paused ? 'play' : 'pause');
    requestAnimationFrame(tick);
  }
  function dragTo(e) {
    const r = trk.getBoundingClientRect(), d = video.duration || 0;
    const t = clamp((e.clientX - r.left) / r.width, 0, 1) * d;
    if (d) { video.currentTime = t; paint(t); }
  }
  trk.addEventListener('pointerdown', e => { dragging = true; trk.setPointerCapture(e.pointerId); dragTo(e); });
  trk.addEventListener('pointermove', e => { if (dragging) dragTo(e); });
  const endDrag = () => { if (dragging) { dragging = false; show(true); } };
  trk.addEventListener('pointerup', endDrag); trk.addEventListener('pointercancel', endDrag);

  // ---------- checkpoints ----------
  function checkpoint() {
    const it = cur(); if (!it || !isFinite(video.duration)) return;
    if (it.cp.length === 2) { it.cp = []; ptoast('Checkpoints cleared'); }
    else {
      const t = clamp(video.currentTime, 0, video.duration - 0.5);            // not right at the end, or it would bounce forever
      if (it.cp.length === 1 && Math.abs(t - it.cp[0]) < 0.5) { ptoast('Too close to checkpoint 1'); return; }
      it.cp.push(t); it.cp.sort((a, b) => a - b);
      ptoast(it.cp.length === 1 ? 'Checkpoint 1 at ' + fmt(t) + '. The video returns here when it ends.'
                                : 'Looping ' + fmt(it.cp[0]) + ' to ' + fmt(it.cp[1]) + '. Tap the flag again to clear.');
    }
    badges(); paint(video.currentTime || 0);
  }

  // ---------- showing and hiding the bars ----------
  let hideTimer = null;
  function show(on) {
    shown = on && !locked && !clean;
    chrome.classList.toggle('show', shown);
    if (!shown) { pmenu.hidden = true; boostRow.hidden = true; $('moreBtn').classList.remove('on'); $('volBtn').classList.remove('on'); }
    clearTimeout(hideTimer);
    if (shown && !pinned) hideTimer = setTimeout(() => {                                   // hide by itself while playing
      if (!video.paused && !dragging && pmenu.hidden && boostRow.hidden) show(false); else show(true);
    }, 3500);
  }
  let toastTimer = null;
  function ptoast(text) {
    let el = document.querySelector('.ptoast');
    if (!el) { el = document.createElement('div'); el.className = 'ptoast solid'; $('player').appendChild(el); }
    el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 1600);
  }

  // ---------- touches on the video ----------
  let down = null, lastTap = 0, tapTimer = null, toggled = false, holdTimer = null, holding = false, unlockTimer = null;
  const fingers = new Map(); let pinch = null;                // two fingers zoom, one finger moves the zoomed picture
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  // Sliding sideways moves through the video. It starts only after a clearly sideways move, so taps and up/down swipes never trigger it.
  let scrub = null, scrubOut = null;
  function scrubShow(t) {
    const el = $('scrub'), by = t - scrub.from;
    clearTimeout(scrubOut); el.classList.remove('out'); el.hidden = shown;      // with the bars up, their own progress bar already shows it
    $('scrubT').textContent = fmt(t) + '  ' + (by < 0 ? '\u2212' : '+') + fmt(Math.abs(by));
    $('scrubFill').style.width = t / video.duration * 100 + '%';
  }
  function scrubEnd(apply) {
    const s = scrub, el = $('scrub'); scrub = null; dragging = false;
    video.currentTime = apply ? s.t : s.from;               // exact spot on release; back to the start if the touch was cancelled
    if (!s.paused) video.play().catch(() => {});
    el.classList.add('out'); scrubOut = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 220);
  }
  function clampPan() { const mx = (zoom - 1) * innerWidth / 2, my = (zoom - 1) * innerHeight / 2; panX = clamp(panX, -mx, mx); panY = clamp(panY, -my, my); }
  function lift(e) {
    fingers.delete(e.pointerId);
    if (!pinch || fingers.size >= 2) return false;
    pinch = null;
    if (zoom < 1.08) { zoom = 1; panX = panY = 0; layout(); }
    ptoast(zoom > 1 ? zoom.toFixed(1) + 'x zoom' : 'Normal size');
    return true;
  }
  gest.addEventListener('pointerdown', e => {
    if (locked) { $('unlock').hidden = false; clearTimeout(unlockTimer); unlockTimer = setTimeout(() => { $('unlock').hidden = true; }, 3000); return; }
    setupAudio();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) {                                    // second finger: this is a pinch, not a tap or a hold
      clearTimeout(holdTimer); down = null; if (holding) { holding = false; video.playbackRate = speed; }
      if (scrub) scrubEnd(true);
      if (fingers.size === 2) pinch = { d: spread(), z: zoom };
      return;
    }
    down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY };
    holdTimer = setTimeout(() => { if (down) { holding = true; video.playbackRate = 2; ptoast('2x while you hold'); } }, 450);
  });
  gest.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && fingers.size === 2) { zoom = clamp(pinch.z * spread() / pinch.d, 1, 4); clampPan(); layout(); return; }
    if (!down) return;
    const mx = e.clientX - down.x, my = e.clientY - down.y;
    if (Math.hypot(mx, my) > 12) clearTimeout(holdTimer);
    if (scrub) {
      const d = video.duration;
      scrub.t = clamp(scrub.from + (e.clientX - scrub.x) / innerWidth * Math.min(d, 90), 0, d - 0.1);   // a swipe across the screen = 90 s, or the whole clip if it is shorter
      const now = performance.now();
      if (now - scrub.last > 60) { scrub.last = now; if (video.fastSeek) video.fastSeek(scrub.t); else video.currentTime = scrub.t; }   // quick jumps while the finger moves
      paint(scrub.t); scrubShow(scrub.t);
      return;
    }
    if (zoom === 1 && !holding && !down.vert) {
      if (Math.abs(my) > 25 && Math.abs(my) > Math.abs(mx)) down.vert = true;       // going up or down: this touch can't start it any more
      else if (Math.abs(mx) > 25 && Math.abs(mx) > Math.abs(my) * 2 && video.duration > 0 && isFinite(video.duration)) {
        scrub = { from: video.currentTime, t: video.currentTime, x: e.clientX, last: 0, paused: video.paused };
        dragging = true; video.pause();
        return;
      }
    }
    if (zoom > 1 && !holding) { panX += e.clientX - down.lx; panY += e.clientY - down.ly; down.lx = e.clientX; down.ly = e.clientY; clampPan(); layout(); }
  });
  gest.addEventListener('pointercancel', e => { lift(e); clearTimeout(holdTimer); down = null; if (scrub) scrubEnd(false); if (holding) { holding = false; video.playbackRate = speed; } });
  gest.addEventListener('pointerup', e => {
    clearTimeout(holdTimer);
    if (lift(e) || !down) return;
    if (scrub) { down = null; scrubEnd(true); return; }
    const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null;
    if (holding) { holding = false; video.playbackRate = speed; return; }
    if (zoom > 1 && Math.hypot(dx, dy) > 12) return;            // that was moving the zoomed picture
    if (dy > 70 && dy > Math.abs(dx) * 1.5) { close(); return; }                // swipe down puts the player away
    if (Math.hypot(dx, dy) > 12) return;
    if (clean) { setClean(false); return; }
    const now = performance.now();
    if (now - lastTap < 300) {                                                  // second tap: skip instead
      lastTap = 0; clearTimeout(tapTimer);
      if (toggled) show(!shown);
      e.clientX > innerWidth / 2 ? next() : prev();                            // right half: next video, left half: the one before
      return;
    }
    lastTap = now; toggled = false;
    tapTimer = setTimeout(() => { show(!shown); toggled = true; }, 100);         // tiny pause, then the bars fade
  });

  // ---------- lock and clean view ----------
  function setLocked(on) { locked = on; $('unlock').hidden = true; if (on) { show(false); ptoast('Locked. Tap, then hold the button to unlock.'); } }
  let unlockHold = null;
  $('unlock').addEventListener('pointerdown', () => { unlockHold = setTimeout(() => { setLocked(false); show(true); }, 600); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => $('unlock').addEventListener(n, () => clearTimeout(unlockHold)));
  function setClean(on) { clean = on; $('player').classList.toggle('clean', on); if (on) { show(false); ptoast('Clean view. Tap to leave.'); } else show(true); }

  // ---------- buttons ----------
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4], ROTS = ['auto', '90', '180', '270', '0'];
  $('pClose').onclick = () => close();
  $('pShare').onclick = () => { const it = cur(); if (it) Native.call('share', { ids: [it.id] }); };
  $('pSave').innerHTML = I('down'); $('pSave').onclick = () => { const it = cur(); if (it && it.save) it.save(); };
  $('pCut').onclick = () => { const it = cur(); if (it && window.Premium) Premium.trim(it); };
  $('boostCrown').onclick = () => Premium.need('boost');
  $('bigPlay').onclick = () => { setupAudio(); video.paused ? video.play().catch(() => {}) : video.pause(); show(true); };
  $('volBtn').onclick = () => { setupAudio(); pmenu.hidden = true; $('moreBtn').classList.remove('on'); boostRow.hidden = !boostRow.hidden; $('volBtn').classList.toggle('on', !boostRow.hidden); show(true); };
  $('muteBtn').onclick = () => { video.muted = !video.muted; save('muted', video.muted); show(true); };
  let wantedMore = false;
  $('boostRange').oninput = e => {
    boost = e.target.value / 100;
    if (!premium() && boost > 2) { boost = 2; wantedMore = true; }          // the slider stops at 200% without Premium
    save('boost', boost); if (video.muted && boost > 0) video.muted = false; applyBoost(); show(true);
  };
  $('boostRange').onchange = () => { if (wantedMore) { wantedMore = false; Premium.need('boost'); } };   // on letting go: say why it stopped
  $('rotBtn').onclick = () => { rot = ROTS[(ROTS.indexOf(rot) + 1) % ROTS.length]; save('rot', rot); layout(); show(true); };
  $('cpBtn').onclick = () => { checkpoint(); show(true); };
  $('queueBtn').onclick = () => {
    $('queueList').innerHTML = queue.map((it, i) => '<button class="opt' + (i === qi ? ' on' : '') + '" data-i="' + i + '"><em>' + (i === qi ? I('play') : i + 1) + '</em><span class="g"></span></button>').join('');
    $('queueList').querySelectorAll('.opt').forEach((b, i) => { b.querySelector('.g').textContent = queue[i].name; b.onclick = () => { UI.closeSheets(); playItem(i); }; });
    UI.openSheet('queueSheet');
  };
  $('moreBtn').onclick = () => { boostRow.hidden = true; $('volBtn').classList.remove('on'); pmenu.hidden = !pmenu.hidden; $('moreBtn').classList.toggle('on', !pmenu.hidden); show(true); };
  pmenu.addEventListener('click', e => {
    const b = e.target.closest('.li'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'lock') setLocked(true);
    else if (a === 'clean') setClean(true);
    else if (a === 'speed') { show(false); speedSheet(); }
    else if (a === 'mix') { mixOn = !mixOn; save('mix', mixOn); applyMix(); show(true); }
    else if (a === 'settings') { show(false); renderSettings(); UI.openSheet('setSheet'); }
  });
  function setSpeed(v) { speed = v; video.playbackRate = v; $('speedVal').textContent = v === 1 ? 'Normal' : v + 'x'; }
  function speedSheet() {
    $('speedList').innerHTML = SPEEDS.map(v => '<button class="opt' + (v === speed ? ' on' : '') + '"><span class="g">' + (v === 1 ? 'Normal' : v + 'x') + '</span>' +
      (v === speed ? I('check', 's') : v > 2 && !premium() ? '<span class="crn">' + I('crown', 's') + '</span>' : '') + '</button>').join('');
    $('speedList').querySelectorAll('.opt').forEach((b, i) => { b.onclick = () => { if (SPEEDS[i] > 2 && !Premium.need('speed')) return; UI.closeSheets(); setSpeed(SPEEDS[i]); ptoast(SPEEDS[i] === 1 ? 'Normal speed' : SPEEDS[i] + 'x'); }; });
    UI.openSheet('speedSheet');
  }
  function seg(id, val, set) {
    const el = $(id);
    el.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === String(val())); b.onclick = () => { set(b.dataset.v); seg(id, val, set); }; });
  }
  function renderSettings() {
    seg('fitSeg', () => fit, v => { fit = v; save('fit', v); layout(); });
    seg('startSeg', () => startSound, v => { startSound = v; save('startsound', v); });
    seg('blurSeg', () => blurry() ? 'on' : 'off', v => { if (v === 'on' && !Premium.need('blur')) return; blurOn = v === 'on'; save('blur', v); layout(); });
    $('blurCrown').hidden = premium();
  }

  // ---------- open and close ----------
  function open(items, index, opts) {
    queue = items.map(it => ({ id: it.id, name: it.name, src: it.src, cp: [], remote: !!it.remote, save: it.save }));
    if (!queue.length) return;
    onFail = opts && opts.onFail || null;
    loopOne = !!(opts && opts.loop);
    isOpen = true; locked = false; clean = false; speed = 1; video.playbackRate = 1; fingers.clear(); pinch = null; scrub = null; dragging = false; $('scrub').hidden = true; $('speedVal').textContent = 'Normal';
    $('player').classList.remove('clean'); $('unlock').hidden = true;
    UI.showView('player');
    Native.call('bars', { hidden: true });
    video.muted = startSound === 'off' ? true : startSound === 'on' ? false : load('muted', 'false') === 'true';
    const had = !!ctx;
    setupAudio(); applyMix(); layout();
    if (had) wakeAudio();                      // every video starts with a boost that is surely awake
    playItem(index || 0);
    show(false);                               // a video opens with nothing on top
    if (video.muted) ptoast('Sound is off. Tap the screen, then the speaker.');
    requestAnimationFrame(tick);
  }
  function close() {
    isOpen = false; clearTimeout(slowTimer); clearTimeout(hideTimer); clearTimeout(holdTimer); clearTimeout(tapTimer); down = null; holding = false;
    video.pause(); if (gain) gain.gain.value = 0;          // silent right away, also for sound that was already on its way
    Native.call('bars', { hidden: false });
    UI.closeSheets(); UI.showView('videos', () => { video.removeAttribute('src'); video.load(); });   // the last picture stays while it slides away
  }

  // only for the automatic tests: how loud the sound is after the boost (0 = silence)
  function level() {
    if (!gain) return Promise.resolve(-1);
    const an = ctx.createAnalyser(), data = new Uint8Array(an.fftSize); gain.connect(an);
    return new Promise(r => setTimeout(() => { an.getByteTimeDomainData(data); gain.disconnect(an); r(Math.max(...data) - Math.min(...data)); }, 700));
  }
  // Premium was bought, cancelled or ran out: what it unlocks follows at once.
  if (window.Premium) Premium.onChange(() => { if (speed > 2 && !premium()) setSpeed(2); applyBoost(); layout(); });
  // Opens one of the Premium things in the running player (used right after buying).
  function reveal(k) {
    if (!isOpen) return;
    if (k === 'speed') speedSheet();
    else if (k === 'boost') { pinned = true; show(true); if (boostRow.hidden) $('volBtn').onclick(); setTimeout(() => { pinned = false; show(true); }, 50); }
    else if (k === 'blur') { blurOn = true; save('blur', 'on'); layout(); ptoast('Blurred background is on'); }
  }
  window.Player = { open, close, reveal, isOpen: () => isOpen, pause: () => video.pause(), current: () => cur(), _test: { set: o => { if (o.rot) rot = o.rot; if (o.fit) fit = o.fit; if (o.blur) blurOn = o.blur === 'on'; layout(); }, zoom: () => [zoom, panX, panY], level, audio: () => ctx ? ctx.state : 'none', pin: () => { pinned = true; }, show, setClean, setLocked, checkpoint, openMenu: () => $('moreBtn').onclick(), openBoost: () => $('volBtn').onclick(), openQueue: () => $('queueBtn').onclick(), openSettings: () => { renderSettings(); UI.openSheet('setSheet'); }, seek: t => new Promise(r => { video.addEventListener('seeked', r, { once: true }); video.currentTime = t; }) } };
})();
