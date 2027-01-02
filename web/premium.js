// Pretend Premium. It looks and feels like buying, but no money exists anywhere in it:
// pick a plan, "Bunny Pay" comes up, the iPhone's real Face ID confirms, and four features unlock for a day or a week.
// It ends by itself and can be bought again. Also holds the trimming screen, which is one of the four features.
(function () {
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const PLANS = {
    day:  { name: 'Daily',  price: '0,99 €', per: 'per day',  length: '1 day',  ms: 864e5 },
    week: { name: 'Weekly', price: '4,99 €', per: 'per week', length: '1 week', ms: 6048e5, save: 'Save 28%' }
  };
  const CARDS = [['c1', 'Bunny Card'], ['c2', 'Carrot Card'], ['c3', 'Cloud Card']];
  const FEATURES = {
    trim:  { icon: 'cut',   name: 'Trimming videos',         short: 'Trimming',           title: 'Trimming is a Premium feature',               text: 'Cut the start and the end off a video and save the rest as a new clip.' },
    blur:  { icon: 'img',   name: 'Blurred background',      short: 'Blurred background', title: 'The blurred background is a Premium feature', text: 'A soft copy of the picture fills the black bars around a video.' },
    speed: { icon: 'speed', name: 'Speed above 2x',          short: 'Speed above 2x',     title: 'Speed above 2x is a Premium feature',         text: 'Watch at 2.5x, 3x or 4x.' },
    boost: { icon: 'spk',   name: 'Volume boost above 200%', short: 'Boost above 200%',   title: 'Boost above 200% is a Premium feature',       text: 'Turn quiet videos up to 400%.' }
  };
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // ---------- what is bought ----------
  const now = () => Date.now() + (window.__clockShift || 0);              // the tests move the clock forward
  const get = () => { const p = Store.get('premium', null); return p && typeof p === 'object' ? p : null; };
  const active = () => { const p = get(); return !!(p && p.until > now()); };
  const until = p => { const d = new Date(p.until - (window.__clockShift || 0)); return DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function digits() {                                                      // the made-up cards get their last four digits once and keep them
    let d = Store.get('payCards', null);
    if (!d || typeof d !== 'object') { d = {}; CARDS.forEach(c => { d[c[0]] = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); }); Store.set('payCards', d); }
    return d;
  }
  const listeners = [];
  const changed = () => { paintCrown(); listeners.forEach(f => f()); };

  let plan = 'week', card = 'c1', busy = false, mode = 'offer', endTimer = null;

  // Premium runs out by itself. When that is noticed, the features lock and a sheet says so, once.
  function check() {
    const p = get(); clearTimeout(endTimer);
    if (!p) return;
    const left = p.until - now();
    if (left > 0) { endTimer = setTimeout(check, Math.min(left + 300, 2e9)); return; }
    if (Store.get('premiumEndSeen', 0) === p.until) return;
    if (!$('intro').hidden || busy) { endTimer = setTimeout(check, 700); return; }    // not on top of the intro or a running purchase
    Store.set('premiumEndSeen', p.until);
    changed();
    if (UI.pageOpen('premiumPage')) { mode = 'offer'; draw(); }
    UI.openSheet('endedSheet');
  }

  // ---------- the Premium page ----------
  const feats = ok => '<div class="card">' + Object.keys(FEATURES).map(k => '<div class="feat' + (ok ? ' ok' : '') + '">' + I(ok ? 'check' : FEATURES[k].icon) + '<span class="g">' + FEATURES[k].name + '</span>' + (ok ? '<small>Unlocked</small>' : '') + '</div>').join('') + '</div>';
  function draw() {
    const body = $('premBody'), foot = $('premFoot'), p = get(), on = active();
    if (mode !== 'done') mode = on ? 'active' : 'offer';
    $('premConf').hidden = mode !== 'done';
    if (mode === 'offer') {
      body.innerHTML = '<div class="phero">' + Bunny.king(false) + '</div><div class="ptitle">Hiyaa Premium</div><div class="psub">Unlock the good stuff</div>' +
        '<div class="sec cr">' + I('crown', 's') + 'What you get</div>' + feats(false);
      foot.innerHTML = '<div class="plans">' + Object.keys(PLANS).map(k => '<button class="plan' + (k === plan ? ' on' : '') + '" data-k="' + k + '"><span class="ck">' + I('check', 's') + '</span><small>' + PLANS[k].name + '</small><b>' + PLANS[k].price + '</b><i>' + PLANS[k].per + '</i>' + (PLANS[k].save ? '<em class="save">' + PLANS[k].save + '</em>' : '') + '</button>').join('') + '</div>' +
        '<button class="big" id="premGet">Get Premium<small>' + PLANS[plan].price + ' for ' + PLANS[plan].length + '</small></button><div class="fineprint"><span>One-time payment</span><span>Cancel anytime</span></div>';
      foot.querySelectorAll('.plan').forEach(b => { b.onclick = () => { plan = b.dataset.k; draw(); }; });
      $('premGet').onclick = getPremium;
    } else if (mode === 'active') {
      const paid = PLANS[p.plan] || PLANS.week, name = (CARDS.find(c => c[0] === p.card) || CARDS[0])[1];
      body.innerHTML = '<div class="phero">' + Bunny.king(true) + '</div><div class="ptitle">You\'re Premium</div><div class="psub">Until ' + until(p) + '</div><div style="height:14px"></div>' + feats(true) +
        '<div class="card paid"><span class="cart ' + p.card + '"></span><span class="g">Paid with ' + name + '<small>' + paid.price + ' · one-time payment · pretend, no real money</small></span></div>' +
        '<button class="btn red endp" id="premEnd">Cancel Premium</button>';
      foot.innerHTML = '';
      $('premEnd').onclick = cancel;
    } else {                                               // just bought
      body.innerHTML = '<div class="phero done">' + Bunny.king(true) + '</div><div class="ptitle xl">You\'re Premium!</div><div class="psub">Until ' + until(p) + '</div>' +
        '<div class="try">Tap one to try it</div><div class="unl">' + Object.keys(FEATURES).map(k => '<button class="chip" data-k="' + k + '">' + I('crown', 's') + FEATURES[k].short + I('chev', 's') + '</button>').join('') + '</div>';
      foot.innerHTML = '<button class="big" id="premYay">Yay</button>';
      body.querySelectorAll('.chip').forEach(b => { b.onclick = () => tryIt(b.dataset.k); });
      $('premYay').onclick = close;
    }
  }
  let confTimer = null;
  function confetti() {                                  // falls from the top through the whole screen, then it is gone
    const colors = ['#ff76b6', '#ffd36b', '#fff1d6'], rnd = (a, b) => a + Math.random() * (b - a);
    $('premConf').innerHTML = Array.from({ length: 34 }, (_, i) => '<i style="left:' + rnd(3, 95).toFixed(1) + '%;background:' + colors[i % 3] + ';--x:' + Math.round(rnd(-60, 60)) + 'px;--r:' + Math.round(rnd(-540, 540)) + 'deg;--t:' + rnd(2.2, 3.6).toFixed(2) + 's;animation-delay:' + rnd(0, 0.7).toFixed(2) + 's"></i>').join('');
    clearTimeout(confTimer); confTimer = setTimeout(() => { $('premConf').innerHTML = ''; }, 4600);
  }
  function open() {
    if (window.Player && Player.isOpen()) Player.pause();
    mode = 'offer'; draw(); UI.closeSheets(); UI.openPage('premiumPage');
  }
  function close() { UI.closePage('premiumPage'); if (mode === 'done') mode = 'active'; }
  async function cancel() {
    if (!await UI.confirm('End Premium now?', 'The four Premium features lock again right away. Nothing is refunded, because nothing was paid.', 'End Premium')) return;
    Store.set('premium', null); clearTimeout(endTimer);
    changed(); mode = 'offer'; draw(); UI.toast('Premium ended');
  }

  // ---------- buying ----------
  async function getPremium() {
    if (busy) return; busy = true;
    UI.appear($('hud'));                                   // it "loads" for a moment, like a store would
    await wait(1100 + Math.random() * 500);
    UI.leave($('hud'), 200);
    paySheet('ready'); UI.openSheet('paySheet');
    busy = false;
  }
  function paySheet(state, why) {
    const d = digits(), P = PLANS[plan];
    $('payCards').innerHTML = CARDS.map(c => '<button class="pcard' + (c[0] === card ? ' on' : state === 'confirming' || state === 'processing' || state === 'paid' ? ' off' : '') + '" data-c="' + c[0] + '"><span class="ck">' + I('check', 's') + '</span><span class="cart ' + c[0] + '"></span><span class="g">' + c[1] + '<small>•••• ' + d[c[0]] + '</small></span></button>').join('');
    $('payCards').querySelectorAll('.pcard').forEach(b => { b.onclick = () => { if (busy) return; card = b.dataset.c; paySheet('ready'); }; });
    $('payWhat').textContent = P.length + ' of Premium'; $('payPrice').textContent = P.price;
    const slot = $('paySlot'), buy = $('payBuy');
    const REASONS = { cancelled: 'Cancelled. Nothing was paid.', locked: 'Face ID is locked. Unlock the iPhone with its passcode once, then try again.', none: 'Face ID isn\'t available for Hiyaa. Check Face ID in the iPhone\'s Settings.' };
    slot.className = 'slot' + (state === 'failed' ? ' bad' : '');
    slot.innerHTML = I(state === 'failed' ? 'x' : state === 'paid' ? 'check' : 'lock', 's') + '<span></span>';
    const name = (CARDS.find(c => c[0] === card) || CARDS[0])[1], waiting = state === 'confirming' || state === 'processing';
    slot.querySelector('span').textContent = state === 'failed' ? REASONS[why] || 'Face ID didn\'t recognise you. Nothing was paid.' : state === 'confirming' ? 'Keep looking at your iPhone'
      : state === 'processing' ? 'Paying with ' + name : state === 'paid' ? 'Paid with ' + name : 'You\'ll confirm with Face ID';
    buy.className = 'big row' + (waiting ? ' wait' : state === 'paid' ? ' paid' : '');
    buy.innerHTML = state === 'confirming' ? '<span class="spin"></span>Confirming…' : state === 'processing' ? '<span class="spin"></span>Processing…' : state === 'paid' ? I('check') + 'Done'
      : (state === 'failed' ? 'Try again' : 'Buy') + ' · ' + P.price;
  }
  async function buy() {
    if (busy) return; busy = true;
    paySheet('confirming');
    await wait(650);
    const r = await Native.call('faceID', { reason: 'Confirm your pretend Premium purchase' });
    if (r && r.ok) {
      UI.hold(true);                                       // from here on the sheet stays until the payment is through
      UI.openSheet('paySheet'); paySheet('processing');    // (it comes back up if it was dragged away during the scan)
      await wait(1700 + Math.random() * 500);              // it takes its time, like a real one
      Store.set('premium', { until: now() + PLANS[plan].ms, plan, card, bought: now() });
      paySheet('paid');
      Native.call('paySuccess');                           // now the sound (also on silent) and the happy buzz
      await wait(1250);
      UI.hold(false); busy = false;
      UI.closeSheets(); mode = 'done'; draw(); confetti(); UI.openPage('premiumPage');
      changed(); check();
    } else {
      Native.call('haptic', { kind: 'error' });
      busy = false;
      paySheet('failed', r && r.why);
    }
  }
  $('payBuy').onclick = buy;

  // ---------- locks ----------
  // need('speed') is true with Premium; without it, a sheet explains and offers to get it.
  function need(k) {
    if (active()) return true;
    const f = FEATURES[k];
    $('lockIc').innerHTML = I('crown'); $('lockTitle').textContent = f.title; $('lockText').textContent = f.text;
    UI.openSheet('lockSheet');
    return false;
  }
  $('lockGet').innerHTML = I('crown') + 'Get Premium'; $('lockGet').onclick = open;
  $('endedGet').innerHTML = I('crown') + 'Get it again'; $('endedGet').onclick = open;
  $('endedBunny').innerHTML = Bunny.fallen();

  // After buying: jump straight to one of the unlocked things.
  function tryIt(k) {
    const playing = window.Player && Player.isOpen() ? Player.current() : null;
    const v = playing || Videos.last() || Videos.all()[0];
    close();
    if (!v) { UI.openPage('videos'); UI.toast('Add a video first, then try it.'); return; }
    if (k === 'trim') { trim(v); return; }
    if (!playing) Player.open([v], 0, { loop: true });
    setTimeout(() => Player.reveal(k), playing ? 350 : 900);
  }

  // ---------- the crown on the start page, and the row in Settings ----------
  function paintCrown() { $('crownBtn').classList.toggle('gold', active()); }
  $('crownBtn').hidden = false; $('crownBtn').onclick = open;
  $('premX').innerHTML = I('x'); $('premX').onclick = close;
  $('payMark').innerHTML = Bunny.glyph() + 'Pay'; $('payX').innerHTML = I('x', 's'); $('payIcon').innerHTML = Bunny.app();
  function settingsRow(cardEl, line) {
    const p = get(), on = active();
    line(cardEl, 'Hiyaa Premium', (on ? 'Active until ' + until(p) : 'Not active') + ' · pretend, no real money', '<span class="val">' + I('chev', 's') + '</span>', open);
    if (on) line(cardEl, 'Cancel Premium', '', '', async () => { await cancel(); if (window.Browser) Browser.openSettings(); }, 'red');
  }

  // ---------- trimming: cut the start and the end, save the rest as a new clip ----------
  const tv = $('trimVideo'), bar = $('trimBar');
  let clip = null, a = 0, b = 0, dur = 0, grip = null, loop = 0, saving = false, hintTimer = null, priming = false, head = 0, restops = 0;
  const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
  function paintTrim() {
    const pc = t => (dur ? t / dur * 100 : 0) + '%';
    $('trimA').style.left = $('trimSel').style.left = pc(a); $('trimB').style.left = pc(b); $('trimSel').style.width = pc(b - a);
    $('trimPos').style.left = pc(Math.min(Math.max(tv.currentTime || 0, 0), dur));
    $('trimFrom').textContent = fmt(a); $('trimTo').textContent = fmt(b); $('trimLen').textContent = 'New clip: ' + fmt(b - a);
    $('trimPlay').innerHTML = I(tv.paused || priming ? 'play' : 'pause');
  }
  function trimTick() {
    if (!clip) return;
    if (!tv.paused && tv.currentTime >= b - 0.03) tv.currentTime = a;       // the preview only plays what will be kept
    paintTrim(); loop = requestAnimationFrame(trimTick);
  }
  function trim(v) {
    if (!need('trim')) return;
    if (window.Player && Player.isOpen()) Player.pause();
    UI.closeSheets();
    clip = v; a = 0; b = 0; dur = 0; saving = false; $('trimSave').textContent = 'Save clip'; $('trimSave').disabled = false;
    tv.muted = false; tv.src = v.src; tv.load();
    UI.openPage('trimPage'); paintTrim(); cancelAnimationFrame(loop); loop = requestAnimationFrame(trimTick);
  }
  const once = (name, ms) => new Promise(r => { const t = setTimeout(done, ms); function done() { clearTimeout(t); tv.removeEventListener(name, done); r(); } tv.addEventListener(name, done); });
  const nap = ms => new Promise(r => setTimeout(r, ms));
  tv.addEventListener('loadedmetadata', async () => {
    dur = isFinite(tv.duration) ? tv.duration : 0; a = 0; b = dur; paintTrim();
    // Some iPhones show nothing of a video that has never played. A silent moment of playing brings up the picture;
    // then the video goes back to the start handle, and only after that the sound is switched on again.
    // In some videos the first picture is due a moment after the start; before it there is nothing to show.
    // The playing notes when the first picture came ("head"), and the preview never rests before that.
    const mine = clip; priming = true; head = 0; restops = 0;
    const eye = { n: 0, first: -1, at: -1 };               // pictures put on screen so far, the moment of the first and of the newest one
    let caught = 0;
    const look = (now, m) => {
      if (!eye.n++) eye.first = m.mediaTime; eye.at = m.mediaTime;
      if (clip !== mine) return;
      // Later too: it counts as stopped, yet its pictures run ahead of where it stands. The stop got lost after all:
      // started and stopped anew (without sound), and back to its place. At most six times, in case a report was only late.
      if (!priming && tv.paused && !tv.seeking && m.mediaTime - tv.currentTime > 0.3 && caught < 6) {
        caught++; restops++;
        const at = tv.currentTime, loud = !tv.muted; tv.muted = true;
        tv.play().catch(() => {}).then(() => { if (clip !== mine) return; tv.pause(); tv.currentTime = at; if (loud) tv.muted = false; });
      }
      tv.requestVideoFrameCallback(look);
    };
    if (tv.requestVideoFrameCallback) tv.requestVideoFrameCallback(look);
    tv.muted = true;
    tv.play().catch(() => {});
    // Stop only once the pictures really run (a second one came). A stop right on the heels of the start can get lost
    // on the iPhone: the video then runs on while it counts as stopped.
    // A slow start (a big file, a busy phone) gets more time as long as no picture came at all: stopping before the
    // first picture would leave the preview black.
    for (let t0 = performance.now(); eye.n < 2 && clip === mine && performance.now() - t0 < (eye.n || !tv.requestVideoFrameCallback ? 1900 : 6000);) await nap(30);
    tv.pause(); await once('pause', 300);
    if (clip === mine) head = eye.first > 0 && eye.first < 1 ? eye.first + 0.001 : 0;
    // Back to the start handle. If pictures still keep coming after that, the stop got lost: the same again.
    // (The reports of pictures can arrive late, so they only tell "running or not", not which picture stands.)
    for (let i = 0; i < 3 && clip === mine; i++) {
      // a lost stop: the video counts as stopped, so stopping it once more does nothing. Started and stopped anew, the stop arrives.
      if (i) { await tv.play().catch(() => {}); await nap(60); }
      tv.pause(); if (i) await once('pause', 300);
      tv.currentTime = Math.max(a, head); await once('seeked', 1200);
      const n = eye.n; await nap(220);
      if (eye.n - n < 2) break;
      restops++;
    }
    if (clip === mine) tv.muted = false;
    priming = false;
  });
  function closeTrim() { clip = null; cancelAnimationFrame(loop); tv.pause(); tv.removeAttribute('src'); tv.load(); UI.closePage('trimPage'); }
  $('trimX').innerHTML = I('x'); $('trimX').onclick = closeTrim;
  $('trimPlay').onclick = () => { if (!dur || priming) return; if (tv.paused) { if (tv.currentTime < a || tv.currentTime >= b - 0.05) tv.currentTime = a; tv.play().catch(() => {}); } else tv.pause(); };
  ['trimA', 'trimB'].forEach(id => {
    const el = $(id);
    el.addEventListener('pointerdown', e => { if (!dur || saving || priming) return; grip = id; el.setPointerCapture(e.pointerId); tv.pause(); });
    el.addEventListener('pointermove', e => {
      if (grip !== id) return;
      const r = bar.getBoundingClientRect(), t = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * dur, gap = Math.min(1, dur / 2);   // at least a second stays
      if (id === 'trimA') { a = Math.min(t, b - gap); tv.currentTime = Math.max(a, head); } else { b = Math.max(t, a + gap); tv.currentTime = Math.max(a, b - 0.05); }
      paintTrim();
    });
    const up = () => { if (grip === id) { grip = null; if (id === 'trimB') tv.currentTime = Math.max(a, head); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  $('trimSave').onclick = async () => {
    if (!clip || !dur || saving) return;
    if (a < 0.05 && b > dur - 0.05) {                      // said right here, not in a toast: that would lie on top of the handles
      const h = $('trimHint'), usual = 'Drag the two handles. The original video stays as it is.';
      h.textContent = 'Move a handle first. Nothing would be cut yet.'; h.classList.add('warn');
      clearTimeout(hintTimer); hintTimer = setTimeout(() => { h.textContent = usual; h.classList.remove('warn'); }, 2600);
      return;
    }
    saving = true; tv.pause(); $('trimSave').disabled = true; $('trimSave').innerHTML = '<span class="spin" style="width:18px;height:18px"></span>Saving…';
    const r = await Native.call('trim', { id: clip.id, start: a, end: b });
    saving = false;
    if (r && r.ok) { closeTrim(); UI.toast('Saved as a new clip'); if (window.Videos) Videos.refresh(); }
    else { $('trimSave').disabled = false; $('trimSave').textContent = 'Save clip'; UI.toast(r && r.error || 'Cutting didn\'t work for this video.'); }
  };

  Native.on('active', check);
  window.Premium = { active, need, open, trim, settingsRow, onChange: f => listeners.push(f), features: FEATURES,
    _test: { head: () => head, priming: () => priming, restops: () => restops, clear: () => { Store.set('premium', null); clearTimeout(endTimer); changed(); },
      done: () => { mode = 'done'; draw(); confetti(); UI.openPage('premiumPage'); },
      grant: ms => { Store.set('premium', { until: now() + (ms || PLANS.week.ms), plan, card, bought: now() }); changed(); check(); }, check, get, until, state: () => mode, pay: paySheet, buy, getPremium, card: c => { card = c; }, plan: p => { plan = p; draw(); }, draw, trimState: () => ({ a, b, dur, saving, open: !!clip }) } };
  paintCrown(); check();
})();
