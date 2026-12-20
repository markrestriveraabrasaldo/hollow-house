// The TV's screen saver. When nothing happens on the title, lobby or end screen for 3 minutes, the screen goes
// almost black and only a small line drifts around, so a TV left on does not burn the house into its screen.
// Any key, mouse, touch, a phone joining or the game starting brings it back.
(() => {
  const IDLE = 180000, idle = () => !!G && (G.phase === 'title' || G.phase === 'end'), $ = id => document.getElementById(id);
  const el = document.createElement('div'); el.id = 'saver'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div id="saverText"><b>HOLLOW HOUSE</b><span id="saverSub"></span></div>';
  document.body.appendChild(el);
  let last = Date.now(), on = false, seen = '', moveT = 0;
  const wake = () => { last = Date.now(); if (on) { on = false; el.classList.remove('on'); } };
  for (const ev of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']) addEventListener(ev, wake, { passive: true });
  const drift = () => { const t = $('saverText'); t.style.left = (8 + Math.random() * 60) + '%'; t.style.top = (10 + Math.random() * 70) + '%'; };
  setInterval(() => {
    // anything new on the cover (someone joined, a new code) counts as activity
    const c = $('cover'), now = c ? c.textContent : ''; if (now !== seen) { seen = now; wake(); }
    if (!idle()) return wake();
    if (!on && Date.now() - last > IDLE) { on = true; el.classList.add('on'); drift(); moveT = Date.now(); }
    if (on) { const code = document.querySelector('.code'); $('saverSub').textContent = code && code.textContent ? 'Join on your phone with code ' + code.textContent : 'Press any key'; if (Date.now() - moveT > 12000) { drift(); moveT = Date.now(); } }
  }, 1000);
  window.SAVER = { wake, get on() { return on; }, set idleMs(v) { last = Date.now() - IDLE + v; } };
})();
