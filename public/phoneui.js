// Hollow House phone screen: one question at a time. "Where to?" on the map, then "Then what?" as a few cards
// that fit the square you picked, a plan line in plain words, and a hold to lock in.
// Loaded after game.js on the phone page only; game.js hands planning to it when window.PUI is set.
window.PUI = (() => {
  const $ = id => document.getElementById(id);
  let mode = 'move'; // 'move': pick a square · 'target': pick where a bottle or a signature goes
  let drag = null;
  const me = () => G.surv[G.cur];
  const plan = () => me().plan;

  // ---------------------------------------------------------------- the panel under the map
  const bar = $('bar');
  const box = document.createElement('div'); box.id = 'act';
  box.innerHTML = `
    <div id="actHead"><span id="actQ">1. WHERE TO?</span><span id="actInfo"></span></div>
    <div id="cards"></div>
    <div id="planLine" role="status"></div>
    <div id="lockRow">
      <button id="torchSw" class="ghost" aria-pressed="true">TORCH ON</button>
      <button id="bHold"><span id="holdFill"></span><span id="holdText">PICK A SQUARE</span></button>
    </div>`;
  bar.parentNode.insertBefore(box, bar.nextSibling);
  bar.style.display = 'none';
  const here = document.createElement('div'); here.id = 'here'; $('wrap').appendChild(here);
  // CHANGE SQUARE sits on the map, beside PING, so the lock row keeps room for HOLD TO LOCK IN
  const chg = document.createElement('button'); chg.id = 'chgSq'; chg.className = 'ghost'; chg.textContent = 'CHANGE SQUARE'; $('wrap').appendChild(chg);
  // the signal: tap PING, then a square, and a ring with your name shows there on the TV and every phone
  const pingBtn = document.createElement('button'); pingBtn.id = 'pingBtn'; pingBtn.className = 'ghost'; pingBtn.textContent = 'PING'; pingBtn.setAttribute('aria-pressed', 'false'); $('wrap').appendChild(pingBtn);
  let pinging = false;
  const setPing = on => { pinging = on; pingBtn.classList.toggle('on', on); pingBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); pingBtn.textContent = on ? 'TAP A SQUARE' : 'PING'; };
  pingBtn.addEventListener('click', e => { e.stopPropagation(); if (!G || G.phase !== 'plan') return; setPing(!pinging); });
  const mini = document.createElement('canvas'); mini.id = 'mini'; mini.width = 192; mini.height = 108; mini.setAttribute('aria-hidden', 'true'); $('wrap').appendChild(mini);

  // ---------------------------------------------------------------- planning
  function begin(s) {
    mode = 'move';
    camTo.y = s.y - 32; // a little room above you for the title and the room name
    const p = s.plan; p.chosen = false; p.card = 'move';
    if (s.hidden) { p.hide = true; p.card = 'hide'; p.chosen = true; }
    render();
  }
  const creaky = path => path.slice(1).some(([i, j]) => creakAt(i, j));
  const occupied = (s, i, j) => G.surv.some(o => o !== s && o.alive && o.i === i && o.j === j);
  function setDest(i, j) {
    const s = me(), p = s.plan;
    p.i = i; p.j = j; p.path = pathTo(s.reachB, i, j); p.picked = true; p.chosen = true;
    p.hide = false; p.throwAt = null; p.sig = null; p.knock = false; p.power = null; p.chill = null; p.act = null; p.card = 'move'; mode = 'move';
    if (p.path.length > 1) { const a = p.path[p.path.length - 2]; p.ang = Math.atan2(j - a[1], i - a[0]); }
    if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
  }
  function aimAt(w) { const p = plan(), dx = w.x - px(p.i), dy = w.y - py(p.j); if (Math.hypot(dx, dy) > 6) p.ang = Math.atan2(dy, dx); }
  function down(e) {
    if (!G || G.phase !== 'plan') return;
    const s = me(), p = s.plan, w = worldOf(e), i = Math.round((w.x - OX) / T), j = Math.round((w.y - OY) / T);
    drag = { x: e.clientX, y: e.clientY, moved: false };
    if (pinging) { drag = null; setPing(false); if (i >= 0 && j >= 0 && i < COLS && j < ROWS) { ping(s.name, i, j); if (window.NET && NET.ping) NET.ping(i, j); if (navigator.vibrate) try { navigator.vibrate(20); } catch (err) {} } return; }
    if (mode === 'target') {
      if (p.card === 'throw') {
        if (canThrow(p.i, p.j, i, j)) { p.throwAt = [i, j]; mode = 'move'; }
        else say(walk(i, j) && Math.hypot(i - p.i, j - p.j) <= 4.3 ? 'A wall is in the way.' : 'Too far. Pick a glowing square.', 2);
      } else if (isSig(p.card)) {
        const f = sigFrom(s, p), g = SIG[f];
        if (sigOk(f, p.i, p.j, i, j)) { p.sig = { t: g.t, from: f, at: [i, j] }; mode = 'move'; }
        else say('Pick one of the glowing squares.', 2);
      }
      return render();
    }
    drag.i = i; drag.j = j; drag.w = w;
  }
  // once a survivor has picked a square it stays put: touching the map only turns the torch.
  // CHANGE SQUARE picks again. Ghosts and hiders have no torch, so a tap still re-picks for them.
  function tapAt(i, j, w) {
    const s = me(), p = s.plan;
    if (p.chosen && !s.ghost && !p.hide) { aimAt(w); return render(); }
    if (key(i, j) in s.reachB.dist) {
      if (occupied(s, i, j)) { say('Someone is standing there.', 2); return; }
      setDest(i, j); return render();
    }
    if (p.chosen && !s.ghost) { aimAt(w); render(); }
  }
  function move(e) {
    if (!drag || !e.buttons || !G || G.phase !== 'plan' || mode === 'target') return;
    const s = me(), p = s.plan; if (!p.chosen || s.ghost || p.hide) return;
    drag.moved = true; aimAt(worldOf(e)); render();
  }
  function up() {
    const d = drag; drag = null;
    if (!d || d.moved || d.i === undefined || !G || G.phase !== 'plan' || mode === 'target') return;
    tapAt(d.i, d.j, d.w);
  }
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', () => { drag = null; });

  // the cards that fit where you are going
  function cards() {
    const s = me(), p = s.plan, out = [];
    if (!p.chosen) return out;
    const d = p.path.length - 1, board = !s.ghost && creaky(p.path), loud = !s.ghost && (d > quiet(s) || board);
    if (s.ghost) {
      out.push({ id: 'move', title: d ? 'Drift there' : 'Stay here', desc: 'Nothing can hurt you. You see creatures near you.', cost: 'Silent', ok: true });
      // haunts: one shared pool. They come back one every second round, and with every key found.
      const h = s.knocks > 0, left = ' · ' + s.knocks + (s.knocks === 1 ? ' haunt' : ' haunts') + ' left', none = 'No haunts left. One comes back every second round.';
      out.push({ id: 'knock', title: 'Knock', desc: 'Bang on the wall where you end up. Whatever hunts by sound comes to look.', cost: h ? 'A noise' + left : none, ok: h, warm: true });
      const near = chillable(s, p.i, p.j);
      for (const f of near) out.push({ id: 'chill:' + f.name, title: 'Chill ' + f.name, desc: f.name + ' is next to where you end up. Breathe cold on them: their steps make no sound this round, even running or on a loose board. Bottles and the fuse are still loud.', cost: h ? 'Silent' + left : none, ok: h, gold: true });
      if (!near.length && G.surv.some(o => o.alive && !o.ghost)) out.push({ id: 'chill', title: 'Chill a friend', desc: (rested => rested.length ? rested.join(' and ') + (rested.length > 1 ? ' were' : ' was') + ' chilled last round. Not two rounds running.' : 'End next to a friend to make their steps silent this round.')(G.surv.filter(o => o.alive && !o.ghost && (G.lastChill || []).includes(o.name) && Math.max(Math.abs(o.i - p.i), Math.abs(o.j - p.j)) <= 1).map(o => o.name)), cost: 'Not here', ok: false });
      const fo = flickOk(p.i, p.j);
      out.push({ id: 'flicker', title: 'Flicker the lights', desc: fo ? 'The lights come on two squares around you until the round ends. Whatever is caught in them shows, and whatever moves in the dark is held.' : 'The lights here flickered last round. Pick another square.', cost: !fo ? 'Not here' : h ? 'Bright' + left : none, ok: h && fo, gold: true });
      return out;
    }
    out.push({ id: 'move', title: d === 0 ? 'Stay here' : loud ? 'Run there' : 'Sneak there', desc: d === 0 ? 'Keep still and keep watch.' : board ? 'The way crosses a loose board.' : 'Just move. Keep your hands free.', cost: board ? 'Loud: loose board' : loud ? 'Loud' : 'Quiet', ok: true, warm: loud });
    const dr = drawerAt(p.i, p.j);
    if (dr && !dr.open) out.push({ id: 'search', title: 'Search the drawer', desc: 'Look inside when you get there. It might hold a key or a bottle.', cost: 'A small noise', ok: true });
    if (p.i === FUSE[0] && p.j === FUSE[1] && G.fuse <= 0) out.push({ id: 'fuse', title: 'Throw the fuse', desc: 'The hallway and the foyer light up for 3 rounds. Light holds the Stalker.', cost: 'Very loud', ok: true, warm: true });
    if (happenNear(p.i, p.j)) { const e = HAPPEN[G.happen.t]; out.push({ id: 'event', title: e.card, desc: e.desc, cost: e.cost, ok: true, gold: true, warm: /noise|bang/i.test(e.cost) }); }
    if (G.hx && G.hx.draft === G.round) out[0].desc = 'The window is open: you move further, but your torch is out this round.';
    if (radioReach(p.i, p.j)) out.push({ id: 'radio', title: 'Switch on the radio', desc: 'It plays in the ' + room(px(RADIO[0]), py(RADIO[1])) + ' for 3 rounds and draws the Listener there.', cost: 'Loud, at the radio · ' + G.radio.uses + (G.radio.uses === 1 ? ' use' : ' uses') + ' left', ok: true, warm: true });
    const spot = HIDES[key(p.i, p.j)];
    if (spot) out.push({ id: 'hide', title: 'Hide', desc: 'Hide ' + (spot.startsWith('the') ? 'in ' : '') + spot + '. Torch off.', cost: loud ? 'Safe only if you get there quietly' : 'Silent', ok: true });
    out.push({ id: 'throw', title: 'Throw a bottle', desc: s.bottles ? 'Then tap where it lands. Never through a wall.' : 'You have no bottles. Pick one up first.', cost: s.bottles ? 'Loud where it lands · ' + s.bottles + ' left' : 'None left', ok: s.bottles > 0, warm: true });
    for (const f of sigsOf(s.name)) { const g = SIG[f];
    out.push({ id: f === s.name ? 'sig' : 'sig:' + f, title: g.name.charAt(0) + g.name.slice(1).toLowerCase() + (f === s.name ? '' : ' (' + f + "'s)"), desc: g.text, cost: s.charges > 0 ? g.cost + ' · ' + s.charges + (s.charges === 1 ? ' charge' : ' charges') : 'No charges. Each key found gives one back.', ok: s.charges > 0, gold: true, warm: /loud|bright|bang/i.test(g.cost) }); }
    return out;
  }
  // the signature card: 'sig' is your own move, 'sig:Leo' is the one you borrow with two players
  const isSig = id => !!id && (id === 'sig' || id.startsWith('sig:'));
  const sigFrom = (s, p) => p.card && p.card.startsWith('sig:') ? p.card.slice(4) : s.name;
  function pick(id) {
    const s = me(), p = s.plan;
    p.hide = false; p.throwAt = null; p.sig = null; p.knock = false; p.power = null; p.chill = null; p.act = null; mode = 'move'; p.card = id; p.cardPicked = true;
    if (id === 'hide') p.hide = true;
    else if (id === 'search' || id === 'fuse' || id === 'radio' || id === 'event') p.act = id;
    else if (id === 'knock') { p.knock = true; p.power = 'knock'; }
    else if (id.startsWith('chill:')) { p.power = 'chill'; p.chill = id.slice(6); }
    else if (id === 'flicker') p.power = 'flicker';
    else if (id === 'throw') mode = 'target';
    else if (isSig(id)) { const f = sigFrom(s, p), g = SIG[f]; if (g.t === 'hush') p.sig = { t: 'hush', from: f }; else mode = 'target'; }
    if (mode === 'target' && navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
    render();
  }

  // ---------------------------------------------------------------- words
  const where = (i, j) => 'the ' + room(px(i), py(j));
  function sentence() {
    const s = me(), p = s.plan;
    if (!p.chosen) return s.ghost ? 'Tap a square to drift there, or tap yourself to stay.' : 'Tap a lit square to go there, or tap yourself to stay. Pale squares are quiet, orange ones loud.';
    const d = p.path.length - 1, loud = !s.ghost && (d > quiet(s) || creaky(p.path));
    let a = d === 0 ? s.name + ' stays in ' + where(p.i, p.j) : s.name + (s.ghost ? ' drifts ' : loud ? ' runs ' : ' sneaks ') + d + (d === 1 ? ' square' : ' squares') + ' into ' + where(p.i, p.j) + (s.ghost ? '' : loud ? ' (loud)' : ' (quiet)');
    if (!s.ghost && creaky(p.path)) a += ' over a loose board';
    if (p.card === 'hide') a += ', then hides.';
    else if (p.card === 'search') a += ', then searches the drawer.';
    else if (p.card === 'fuse') a += ', then throws the fuse.';
    else if (p.card === 'radio') a += ', then switches on the radio.';
    else if (p.card === 'event') a += ', then: ' + (G.happen ? HAPPEN[G.happen.t].card.toLowerCase() : 'the event') + '.';
    else if (p.card === 'knock') a += ', then knocks.';
    else if (p.card && p.card.startsWith('chill:')) a += ', then chills ' + p.chill + '. Their steps are silent.';
    else if (p.card === 'flicker') a += ', then flickers the lights on.';
    else if (p.card === 'throw') a += p.throwAt ? ', then throws a bottle into ' + where(p.throwAt[0], p.throwAt[1]) + '.' : '. Now tap where the bottle lands.';
    else if (isSig(p.card)) {
      const g = SIG[sigFrom(s, p)];
      if (g.t === 'hush') a += ', then hushes everyone near.';
      else if (!p.sig) a += g.t === 'slam' ? '. Now tap the square beside you to bar.' : '. Now tap where the ' + g.short.toLowerCase() + ' goes.';
      else a += g.t === 'flare' ? ', then lights a flare in ' + where(p.sig.at[0], p.sig.at[1]) + '.' : g.t === 'decoy' ? ', then sets a decoy ticking in ' + where(p.sig.at[0], p.sig.at[1]) + '.' : ', then slams a barricade beside ' + (s.name === 'Leo' ? 'him' : 'them') + '.';
    } else a += '.';
    if (!s.ghost && p.card !== 'hide') a += G.hx && G.hx.draft === G.round ? ' The draft blows your torch out this round.' : p.torch ? ' Torch on: touch the map to point it.' : ' Torch off.';
    return a;
  }
  const ready = () => { const s = me(), p = s.plan; return p.chosen && mode !== 'target' && !(p.card === 'throw' && !p.throwAt) && !(isSig(p.card) && !p.sig); };

  // ---------------------------------------------------------------- hints
  // round 1: one step at a time, in the plan line (never over the map). Later: a hint the first time something new is near.
  const store = (k, v) => { try { if (v === undefined) return localStorage[k]; localStorage[k] = v; } catch (e) {} };
  const seenNew = () => { try { return JSON.parse(store('hhSeen') || '[]'); } catch (e) { return []; } };
  const NEWS = {
    ghost: 'NEW: you are a ghost. Nothing can hurt you. Scout for the others and haunt: knock to draw a creature, chill a friend so their steps are silent, or flicker the lights.',
    search: 'NEW: a drawer. Search it to find what is inside: maybe a key.',
    event: 'NEW: a house event. Pick its gold card to take the trade, or leave it.',
    fuse: 'NEW: the fuse box. It lights the hallway and foyer for 3 rounds, but it is loud.',
    radio: 'NEW: the radio. Switch it on from here to draw the Listener to it for 3 rounds.',
    board: 'NEW: your way crosses a loose board (the striped square). It is always loud.',
  };
  function coach(s, p, list) {
    if (G.round === 1 && store('hhCoach') !== '1') {
      if (!p.chosen) return 'STEP 1 OF 3: tap a lit square on the map. That is where you go.';
      if (mode === 'target') return 'Now tap one of the glowing squares on the map.';
      if (!p.cardPicked) return 'STEP 2 OF 3: pick what to do from the cards above. Sneak there is fine.';
      return 'STEP 3 OF 3: hold the button below until it fills. Then watch the TV.';
    }
    const have = seenNew(), ids = list.map(k => k.id), cand = [s.ghost && 'ghost', ...['search', 'event', 'fuse', 'radio'].filter(k => ids.includes(k)), !s.ghost && p.chosen && p.path && p.path.slice(1).some(([i, j]) => creakAt(i, j)) && 'board'].filter(Boolean);
    const k = cand.find(c => shownNow.includes(c)) || cand.find(c => !have.includes(c));
    if (!k) return '';
    if (!shownNow.includes(k)) { shownNow.push(k); store('hhSeen', JSON.stringify(have.concat(k))); }
    return NEWS[k];
  }
  let shownNow = [];
  function coachDone() { if (G && G.round === 1) store('hhCoach', '1'); shownNow = []; }

  // ---------------------------------------------------------------- draw the panel
  function render() {
    const planning = G && G.phase === 'plan';
    box.style.display = planning ? '' : 'none'; here.style.display = mini.style.display = pingBtn.style.display = planning ? '' : 'none';
    if (!planning) { chg.style.display = 'none'; if (pinging) setPing(false); return; }
    // only cards you can use, one short row each; what is special about the square comes first, and only the picked card shows its details
    const FIRST = ['search', 'fuse', 'event', 'radio', 'hide'], rank = k => FIRST.includes(k.id) ? 0 : k.id === 'move' ? 1 : 2;
    const s = me(), p = s.plan, all = cards(), list = all.filter(k => k.ok).sort((a, b) => rank(a) - rank(b));
    // hidden cards still say why, in one grey line under the rest
    const why = [...new Set(all.filter(k => !k.ok).map(k => /^(None left|Not here)$/.test(k.cost) ? k.desc : k.cost))];
    $('actQ').textContent = !p.chosen ? '1. WHERE TO?' : mode === 'target' ? '3. WHERE TO AIM?' : '2. THEN WHAT?';
    $('actInfo').textContent = s.ghost ? 'GHOST · HAUNTS ' + s.knocks + ' · CANDLES ' + G.candles : 'BOTTLES ' + s.bottles + ' · CHARGES ' + s.charges + ' · CANDLES ' + G.candles;
    // each row: a coloured stripe for the kind of card, the name, a noise tag, and how many uses are left
    const kind = k => FIRST.includes(k.id) ? 'here' : k.id === 'move' ? 'go' : k.id === 'throw' ? 'item' : 'special';
    const noise = c => { const t = c.split(' · ')[0], l = t.toLowerCase(); return { t: t.replace(/, at the radio| where it lands|: loose board/i, '').replace(/^Safe only if you get there quietly$/, 'Quiet only').replace(/^Bright.*$/i, 'Bright').replace(/^Loud bang$/i, 'Loud').replace(/^A small noise$/i, 'Little noise').replace(/^A noise$/i, 'Noise'), c: /silent/.test(l) ? 'silent' : /quiet/.test(l) ? 'quiet' : /bright/.test(l) ? 'bright' : /loud|noise|bang/.test(l) ? 'loud' : 'quiet' }; };
    const left = c => { const m = c.match(/(\d+) (charge|use|left|haunt)/); return m ? '×' + m[1] : ''; };
    $('cards').innerHTML = list.map(k => { const n = noise(k.cost), on = p.card === k.id; return `<button class="card k-${kind(k)}${on ? ' sel' : ''}" data-id="${k.id}" style="${on ? '--you:' + s.color : ''}"><b>${on ? '✓ ' : ''}${k.title}</b><em>${left(k.cost)}</em><i class="nz ${n.c}">${n.t}</i>${on ? '<span>' + k.desc + '</span>' : ''}</button>`; }).join('')
      + (why.length ? '<div class="why">' + why.join(' ') + '</div>' : '')
      || '<div class="empty">Your choices for that square show up here.</div>';
    for (const b of $('cards').querySelectorAll('button')) b.onclick = () => pick(b.dataset.id);
    const tipNow = coach(s, p, list);
    $('planLine').innerHTML = (tipNow ? '<b class="coach">' + tipNow + '</b>' : '') + sentence().replace(/</g, '&lt;');
    $('planLine').classList.toggle('coaching', !!tipNow);
    const t = $('torchSw'); t.style.visibility = s.ghost || !p.chosen || p.hide || (G.hx && G.hx.draft === G.round) ? 'hidden' : 'visible';
    t.textContent = p.torch ? 'TORCH ON' : 'TORCH OFF'; t.className = p.torch ? 'ghost' : 'ghost on'; t.setAttribute('aria-pressed', p.torch ? 'true' : 'false');
    $('chgSq').style.display = p.chosen && !s.ghost && mode !== 'target' ? '' : 'none';
    const h = $('bHold'); h.disabled = !ready();
    $('holdText').textContent = ready() ? 'HOLD TO LOCK IN' : !p.chosen ? 'PICK A SQUARE' : 'TAP THE MAP';
    here.textContent = mode === 'target' ? (p.card === 'throw' ? 'TAP WHERE THE BOTTLE LANDS' : 'TAP A GLOWING SQUARE') : 'YOU ARE IN THE ' + room(s.x, s.y).toUpperCase();
    here.className = mode === 'target' ? 'aim' : '';
    $('who').innerHTML = '';
    requestAnimationFrame(fit);
  }
  // the map takes whatever height the panel leaves, so LOCK IN is always on screen without scrolling
  function fit() {
    const w = $('wrap');
    if (!G || G.phase !== 'plan' || innerWidth > innerHeight) { w.style.removeProperty('width'); return; }
    const free = innerHeight - box.offsetHeight - 6;
    w.style.setProperty('width', Math.round(Math.min(innerWidth, 560, Math.max(200, free * 720 / 640))) + 'px', 'important');
  }
  addEventListener('resize', () => requestAnimationFrame(fit));
  // the map buttons live outside the panel, so hide them whenever planning ends, however the phone left it
  setInterval(() => { if (!G || G.phase !== 'plan') { chg.style.display = pingBtn.style.display = 'none'; if (pinging) setPing(false); } }, 250);
  $('chgSq').onclick = () => { const s = me(), p = s.plan; p.chosen = false; p.picked = false; p.card = 'move'; p.hide = false; p.throwAt = null; p.sig = null; p.knock = false; p.power = null; p.chill = null; p.act = null; mode = 'move'; render(); };
  $('torchSw').onclick = () => { const p = plan(); p.torch = !p.torch; render(); };
  // hold to lock in, so a stray tap never sends a half-made plan; a keyboard press locks at once
  let holdT = null;
  const hb = $('bHold'), fill = $('holdFill');
  const lock = () => { clearTimeout(holdT); holdT = null; fill.style.transition = 'none'; fill.style.width = '0'; if (!ready()) return; if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) {} coachDone(); $('bLock').onclick(); };
  hb.addEventListener('pointerdown', e => { if (hb.disabled) return; e.preventDefault(); fill.style.transition = 'width 0.6s linear'; fill.style.width = '100%'; holdT = setTimeout(lock, 600); });
  const cancel = () => { if (!holdT) return; clearTimeout(holdT); holdT = null; fill.style.transition = 'width 0.15s'; fill.style.width = '0'; };
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) hb.addEventListener(ev, cancel);
  hb.addEventListener('click', e => { if (e.detail === 0) lock(); });
  hb.addEventListener('contextmenu', e => e.preventDefault());

  // ---------------------------------------------------------------- marks on the map
  function sq(c, i, j, fill, stroke, dash) {
    const x = px(i) - T / 2 + 2, y = py(j) - T / 2 + 2, w = T - 4;
    c.fillStyle = fill; c.fillRect(x, y, w, w);
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.setLineDash(dash ? [4, 3] : []); c.strokeRect(x, y, w, w); c.setLineDash([]); }
  }
  function marks(c, s, tc) {
    const p = s.plan, b = s.reachB, pulse = 0.5 + 0.5 * Math.sin(tc * 3);
    if (mode !== 'target') for (const k in b.dist) {
      const [i, j] = k.split(',').map(Number), d = b.dist[k], q = s.ghost || (d <= quiet(s) && !creaky(pathTo(b, i, j)));
      if (d === 0) continue;
      // quiet and loud differ in shape too (solid vs dashed edge), not only in colour
      sq(c, i, j, q ? 'rgba(236,230,216,0.22)' : 'rgba(224,150,60,0.28)', q ? 'rgba(236,230,216,0.7)' : 'rgba(240,160,70,0.9)', !q);
    }
    if (mode === 'target') {
      const sf = sigFrom(s, p);
      for (let i = p.i - 7; i <= p.i + 7; i++) for (let j = p.j - 7; j <= p.j + 7; j++) {
        const ok = p.card === 'throw' ? canThrow(p.i, p.j, i, j) : sigOk(sf, p.i, p.j, i, j);
        if (ok) sq(c, i, j, `rgba(79,179,189,${0.18 + 0.12 * pulse})`, 'rgba(79,179,189,0.85)');
      }
    }
    if (!p.chosen) return;
    c.strokeStyle = s.color; c.lineWidth = 2; c.setLineDash([5, 5]); c.beginPath(); p.path.forEach(([i, j], n) => n ? c.lineTo(px(i), py(j)) : c.moveTo(px(i), py(j))); c.stroke(); c.setLineDash([]);
    const x = px(p.i), y = py(p.j); c.lineWidth = 2.5; c.beginPath(); c.arc(x, y, 14, 0, 7); c.stroke();
    if (p.torch && !p.hide && !s.ghost) { c.globalAlpha = 0.55; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); c.arc(x, y, 90, p.ang - SPREAD, p.ang + SPREAD); c.closePath(); c.stroke(); c.globalAlpha = 1; }
    const X = (i, j, col) => { const tx = px(i), ty = py(j); c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath(); c.moveTo(tx - 8, ty - 8); c.lineTo(tx + 8, ty + 8); c.moveTo(tx + 8, ty - 8); c.lineTo(tx - 8, ty + 8); c.stroke(); };
    if (p.throwAt) {
      const tx = px(p.throwAt[0]), ty = py(p.throwAt[1]); c.strokeStyle = 'rgba(159,192,143,0.8)'; c.setLineDash([3, 4]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + tx) / 2, (y + ty) / 2 - 40, tx, ty); c.stroke(); c.setLineDash([]);
      X(p.throwAt[0], p.throwAt[1], '#d9553a'); c.strokeStyle = 'rgba(217,85,58,0.35)'; c.beginPath(); c.arc(tx, ty, 150, 0, 7); c.stroke();
    }
    if (p.sig && p.sig.at) {
      const [i, j] = p.sig.at;
      if (p.sig.t === 'flare') { c.fillStyle = 'rgba(255,140,90,0.22)'; c.fillRect(px(i) - T * 2.5, py(j) - T * 2.5, T * 5, T * 5); c.strokeStyle = '#f0a35a'; c.lineWidth = 1.5; c.strokeRect(px(i) - T * 2.5, py(j) - T * 2.5, T * 5, T * 5); }
      else if (p.sig.t === 'decoy') { X(i, j, '#e3b65a'); c.strokeStyle = 'rgba(227,182,90,0.4)'; c.beginPath(); c.arc(px(i), py(j), 150, 0, 7); c.stroke(); }
      else sq(c, i, j, 'rgba(107,74,42,0.7)', '#c79a5a');
    }
    if (p.sig && p.sig.t === 'hush') { c.strokeStyle = 'rgba(183,156,224,0.7)'; c.setLineDash([4, 4]); c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, T * 2.2, 0, 7); c.stroke(); c.setLineDash([]); }
  }

  // the whole house in the corner: your dot, the part the close-up shows, and the way out
  function drawMini() {
    if (!G || G.phase !== 'plan') return;
    const m = mini.getContext('2d'), k = mini.width / 1280, s = me();
    m.clearRect(0, 0, mini.width, mini.height);
    if (img.house.complete && img.house.naturalWidth) { m.globalAlpha = 0.8; m.drawImage(img.house, 0, 0, mini.width, mini.height); m.globalAlpha = 1; }
    m.fillStyle = 'rgba(0,0,0,0.35)'; m.fillRect(0, 0, mini.width, mini.height);
    m.strokeStyle = '#7fd07a'; m.lineWidth = 2; m.strokeRect((OX + 7.5 * T) * k, (OY + 9.5 * T) * k, 8 * T * k, 3.6 * T * k);
    m.fillStyle = '#7fd07a'; m.font = '600 13px "IBM Plex Mono", monospace'; m.fillText('EXIT', (OX + 9.8 * T) * k, (OY + 11.6 * T) * k);
    const vw = cv.width / (cam.z * SCL), vh = cv.height / (cam.z * SCL);
    m.strokeStyle = '#ffffff'; m.lineWidth = 2; m.strokeRect((cam.x - vw / 2) * k, (cam.y - vh / 2) * k, vw * k, vh * k);
    if (G.happen) { m.strokeStyle = '#eb78dc'; m.lineWidth = 2.5; m.beginPath(); m.arc(px(G.happen.i) * k, py(G.happen.j) * k, 7, 0, 7); m.stroke(); }
    m.fillStyle = s.color; m.beginPath(); m.arc(s.x * k, s.y * k, 5, 0, 7); m.fill(); m.strokeStyle = '#000'; m.lineWidth = 1.5; m.stroke();
  }
  // the panel, the room name and the small map only show while you are choosing (not on the join screen, a cover or the reveal)
  const sync = () => { const on = !!G && G.phase === 'plan'; for (const e of [box, here, mini]) if ((e.style.display === 'none') === on) e.style.display = on ? '' : 'none'; };
  for (const e of [box, here, mini]) e.style.display = 'none';
  setInterval(() => { sync(); drawMini(); }, 200);

  return { begin, render, marks, sentence, ready };
})();
