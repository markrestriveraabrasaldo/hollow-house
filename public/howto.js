// How to play, shown on the TV before round 1 of a game (until this TV has shown it once; the menu can ask again).
// Three parts: the goal, a short live scene on the real house map, and what the house does to you.
// The host's phone moves it on (NEXT) or ends it (SKIP); everyone else just watches.
window.HOWTO = (() => {
  let step = 0, done = null, cut = null, skipped = false, cap = null, runId = 0, active = null;
  // waits that stand still while the game is paused, and that NEXT, SKIP or a cancel can cut short
  const wait = ms => new Promise(r => { let left = ms, last = Date.now(); const t = setInterval(() => { const now = Date.now(); if (!PAUSED) left -= now - last; last = now; if (left <= 0) { clearInterval(t); r(); } }, 100); cut = () => { clearInterval(t); r(); }; });
  const seen = () => { try { return localStorage.hhHowtoSeen === '1'; } catch (e) { return true; } };
  const remember = v => { try { if (v) localStorage.hhHowtoSeen = '1'; else localStorage.removeItem('hhHowtoSeen'); } catch (e) {} };
  function caption(text) {
    if (!cap) { cap = document.createElement('div'); cap.id = 'howCap'; document.body.appendChild(cap); }
    cap.style.display = text ? '' : 'none'; cap.innerHTML = text || '';
  }
  function show(title, html) {
    const c = $('cover'); c.style.display = 'flex'; $('ctitle').textContent = title; $('ctitle').style.color = '#d6cfba';
    $('ctext').innerHTML = html + '<br><br><small class="howHint">The host can press NEXT or SKIP on their phone.</small>'; $('go').style.display = 'none'; $('tip').textContent = '';
  }
  const tell = () => { if (window.NET && NET.howtoStep) NET.howtoStep(step); };

  // part 2: a survivor sneaks (nothing hears), runs (a ring of noise), and a creature crawls to the noise
  async function scene(id) {
    const gone = () => skipped || step !== 3 || id !== runId;
    const real = G, demo = JSON.parse(JSON.stringify(real, (k, v) => (k === 'rings' || k === 'fx' ? [] : v)));
    // a straight run of thirteen open squares across the hallway
    let row = null;
    for (const j of [8, 7]) for (let i = 1; i + 13 < COLS && !row; i++) { let ok = true; for (let k = 0; k < 13; k++) if (!canGo(i + k, j, 1, 0)) ok = false; if (ok) row = [i, j]; }
    if (!row) return;
    const [i0, j0] = row, who = real.surv[0];
    Object.assign(demo, { phase: 'howto', items: [], drawers: [], creaks: [], happen: null, music: null, flares: [], blocks: [], hx: {}, rings: [], fx: [], fuse: 0, event: null });
    demo.surv = [Object.assign({}, who, { i: i0 + 1, j: j0, x: px(i0 + 1), y: py(j0), ang: 0, torch: true, alive: true, ghost: false, hidden: false })];
    demo.lis = Object.assign({}, real.lis, { i: i0 + 12, j: j0, x: px(i0 + 12), y: py(j0), rot: Math.PI, show: 0 });
    demo.sta = Object.assign({}, real.sta, { i: -50, j: -50, x: -5000, y: -5000, show: 0 });
    G = demo; active = { real, demo }; $('cover').style.display = 'none';
    camTo = { x: px(i0 + 6), y: py(j0), z: 1.6 };
    const s = demo.surv[0], L = demo.lis;
    try {
      caption('<b>EVERYONE PLANS IN SECRET</b>On your phone you pick a square, then what to do. Then the house plays out every move at once.'); await wait(4200); if (gone()) return;
      caption('<b>SNEAK ONE SQUARE</b>Nobody hears you.'); await glide(s, i0 + 2, j0, 600); await wait(1800); if (gone()) return;
      caption('<b>RUN FURTHER, AND THE HOUSE HEARS</b>Running is loud.');
      for (const k of [3, 4, 5]) { tone('sine', 95, 45, 0.12, 0.5, px(i0 + k)); await glide(s, i0 + k, j0, 300); s.ang = 0; }
      ring(s.x, s.y, true); await wait(1500); if (gone()) return;
      caption('<b>SOMETHING COMES TO THE NOISE</b>Every creature hunts in its own way. You only see them in your light.'); L.show = 99;
      for (const k of [11, 10, 9]) { sfx.scratch(px(i0 + k)); await glide(L, i0 + k, j0, 450); }
      await wait(2600); if (gone()) return;
      caption('<b>SO PLAN TOGETHER</b>Sneak, hide, throw a bottle to pull it away, or light it up. Talk it over, then lock in.'); await wait(4500);
    } finally { active = null; if (G === demo) G = real; caption(''); if (id === runId) camTo = { x: 640, y: 360, z: 1 }; }
  }

  async function run(onDone) {
    const id = ++runId; done = onDone; skipped = false; G.phase = 'howto';
    const stale = () => id !== runId; document.body.classList.add('idle');
    const n = G.need, total = G.keysTotal, small = G.sealed;
    step = 1; tell();
    show('HOW TO PLAY', `<b>You wake up together</b> somewhere in the dark house. It is a different room every game.<br><br><b>Find ${n} of the ${total} keys</b> hidden around the house: some lie on the floor, some are shut in drawers.<br><br><b>Then everyone still standing</b> meets at the front door, marked in green, and you all get out.` + (small ? '<br><br>With two of you, the bedroom is boarded up.' : ''));
    await wait(11000); if (stale()) return; if (skipped) return finish();
    // part 2: the phone, shown on the TV, so nobody has to learn it from their own small screen
    step = 2; tell();
    // what to look at in each picture: the squares, the cards, the lock button (filling up)
    const HL = ['<i class="hl" style="left:20%;top:9%;width:62%;height:33%"></i>', '<i class="hl" style="left:2%;top:47%;width:95%;height:29%"></i>', '<i class="hl fill" style="left:31%;top:88%;width:66%;height:8%"></i>'];
    const P = [['Tap a lit square', 'That is where you go. Pale squares are quiet, orange ones are loud.'], ['Pick what to do', 'Sneak, hide, throw a bottle, search, or use your special move.'], ['Hold to lock in', 'Hold the big button until it fills. Then watch the TV.']];
    for (let k = 0; k < 3; k++) {
      show('ON YOUR PHONE', '<span class="howPhones">' + P.map(([t, d], n) => `<span class="howPhone${n <= k ? ' on' : ''}${n === k ? ' now' : ''}"><span class="howImg"><img src="howto_phone${n + 1}.jpg" alt="">${HL[n]}</span><b>${n + 1}. ${t}</b><i>${d}</i></span>`).join('') + '</span><br><small>Your phone also shows these steps in round 1.</small>');
      await wait(k === 2 ? 6500 : 5000); if (stale()) return; if (skipped) return finish(); if (step !== 2) break;
    }
    step = 3; tell(); await scene(id); if (stale()) return; if (skipped) return finish();
    step = 4; tell();
    const lines = CREATURES.map(c => `<b>${c.name}</b>: ${c.how}`).join('<br>');
    show('THE HOUSE FIGHTS BACK', lines + `<br><br><b>Loose boards</b> are always loud. <b>Drawers</b> can hide a key. A pink <b>!</b> is a house event: go to it if you want it.<br><br>If someone is caught, stand beside them to bring them back, while the candles last.`);
    await wait(14000); if (stale()) return;
    finish();
  }
  function finish() { if (!done) return; const d = done; done = null; step = 0; remember(true); caption(''); tell(); d(); }
  return {
    seen, remember, run, get step() { return step; },
    next() { if (cut) cut(); if (step === 2 || step === 3) step += 0.5; },
    skip() { skipped = true; if (cut) cut(); },
    // NEW GAME or QUIT from the menu: the guide stops at once and never touches the game again
    cancel() { if (!done && !step) return; runId++; if (active && G === active.demo) G = active.real; done = null; step = 0; if (cut) cut(); caption(''); camTo = { x: 640, y: 360, z: 1 }; tell(); },
  };
})();
