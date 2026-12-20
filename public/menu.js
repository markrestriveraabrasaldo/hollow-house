// Hollow House menu: pause, sound, new game and quit. Loaded after game.js on the TV, the phones and the solo page.
// The TV runs the game, so a phone's choice is sent to the TV, and the TV tells every phone what changed.
// Anyone can pause and resume. Only the host (the player who starts games) and the TV itself can start over or quit.
(() => {
  const $ = id => document.getElementById(id);
  const role = window.NET ? NET.role : 'solo', isTV = role === 'tv', isPhone = role === 'phone';
  const SOUNDS = [['music', 'Music'], ['monsters', 'Monster sounds'], ['fx', 'Effects']];
  // what a phone knows from the TV: who paused, the TV's volumes, who the host is, and whether a game is on
  let cfg = { paused: null, vol: { music: VOL.music, monsters: VOL.monsters, fx: VOL.fx }, host: null, playing: false };
  const playing = () => isPhone ? cfg.playing : !!(G && !['title', 'end'].includes(G.phase));
  const amHost = () => !isPhone || (!!cfg.host && cfg.host === NET.myName());

  // ------------------------------------------------------------ look
  const css = document.createElement('style');
  css.textContent = `
  /* above the covers too, so the menu can always be opened */
  #menuBtn { position: fixed; top: 8px; right: 8px; z-index: 85; pointer-events: auto; font-size: 12px; padding: 6px 12px; background: rgba(0,0,0,0.6); border: 1px solid #6d685c; color: #d6cfba; opacity: 0.85; }
  #hud { padding-right: 88px !important; }
  #menu, #paused { position: fixed; inset: 0; z-index: 90; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,0.78); }
  #menu.open, #paused.open { display: flex; }
  #menu .panel, #paused .panel { width: min(92vw, 460px); max-height: 90vh; overflow: auto; box-sizing: border-box; padding: 18px 20px; background: #0d0c0b; border: 1px solid #3a3730; color: #d6cfba; font: 15px 'IBM Plex Mono', monospace; }
  #menu h2, #paused h2 { margin: 0 0 12px; font: 400 26px 'Special Elite', monospace; letter-spacing: 4px; }
  #menu h3 { margin: 16px 0 6px; font-size: 12px; letter-spacing: 2px; color: #8a8476; font-weight: 600; }
  #menu button, #paused button { display: block; width: 100%; margin: 8px 0; padding: 12px; font-size: 15px; }
  #menu label { display: grid; grid-template-columns: 9.5em 1fr 3em; align-items: center; gap: 8px; margin: 8px 0; }
  #menu input[type=range] { width: 100%; accent-color: #d9553a; }
  #menu .note { margin: 6px 0; color: #8a8476; font-size: 13px; }
  #menu button.danger { background: transparent; border: 1px solid #d9553a; color: #f0b0a0; }
  #menu :focus-visible, #paused :focus-visible { outline: 3px solid #f0d27a; outline-offset: 2px; }
  #paused .panel { text-align: center; }
  #paused p { color: #a8a190; }
  body.tvpage #menu .panel, body.tvpage #paused .panel { width: min(70vw, 760px); font-size: clamp(16px, 2.4vh, 30px); }
  body.tvpage #menu h2, body.tvpage #paused h2 { font-size: clamp(26px, 4.5vh, 56px); }
  body.tvpage #menu button, body.tvpage #paused button { font-size: clamp(16px, 2.4vh, 30px); padding: 1.4vh; }
  body.tvpage #menuBtn { font-size: clamp(12px, 1.6vh, 20px); top: 1.2vh; right: 1.4vh; }
  body.tvpage #hud { padding-right: 12vh !important; }`;
  document.head.appendChild(css);
  if (isTV) document.body.classList.add('tvpage');

  const btn = document.createElement('button'); btn.id = 'menuBtn'; btn.className = 'ghost'; btn.type = 'button'; btn.textContent = 'MENU';
  btn.setAttribute('aria-haspopup', 'dialog');
  document.body.appendChild(btn);
  const menu = document.createElement('div'); menu.id = 'menu'; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-modal', 'true'); menu.setAttribute('aria-label', 'Menu');
  menu.innerHTML = '<div class="panel"></div>'; document.body.appendChild(menu);
  const pausedEl = document.createElement('div'); pausedEl.id = 'paused'; pausedEl.setAttribute('role', 'alertdialog'); pausedEl.setAttribute('aria-label', 'Game paused');
  pausedEl.innerHTML = '<div class="panel"><h2>PAUSED</h2><p id="pausedBy"></p><button id="resumeBtn" type="button">RESUME</button></div>'; document.body.appendChild(pausedEl);

  // ------------------------------------------------------------ actions
  // on the TV (or solo) an action happens here; on a phone it goes to the TV
  const send = (a, extra) => NET.menu(a, extra);
  const act = {
    pause: () => isPhone ? send('pause') : apply('pause', isTV ? 'the TV' : 'you'),
    resume: () => isPhone ? send('resume') : apply('resume'),
    newGame: () => isPhone ? send('new') : apply('new'),
    quit: () => isPhone ? send('quit') : apply('quit'),
    vol: (k, v) => isPhone ? send('vol', { k, v }) : apply('vol', null, { k, v }),
  };
  // the TV's side of every action (the solo page does the same, without phones)
  let howtoAsked = false;
  function apply(a, by, extra) {
    if (a === 'howto') { if (window.HOWTO) HOWTO.remember(false); return; }
    if (a === 'pause' && playing()) setPaused(by || 'someone');
    else if (a === 'resume') setPaused(null);
    else if (a === 'vol' && extra && ['music', 'monsters', 'fx'].includes(extra.k)) setVol(extra.k, extra.v);
    else if ((a === 'new' || a === 'quit') && window.HOWTO && G && G.phase === 'howto' && (HOWTO.cancel(), false)) {}
    else if (a === 'new' && playing()) { GEN++; setPaused(null); if (isTV) NET.restart(); else { newGame(); G.cur = 0; startTurn(); } }
    else if (a === 'quit' && playing()) { GEN++; setPaused(null); finish('GAME ENDED', 'The game was stopped from the menu.'); }
    if (isTV) NET.settings();
    refresh();
  }
  window.MENU = { apply, refresh: () => refresh(), set: c => { cfg = c; refresh(); }, cfg: () => cfg };

  // ------------------------------------------------------------ drawing the menu
  let confirmAt = null, confirmT = 0;
  function render() {
    const p = menu.firstElementChild, on = playing(), host = amHost();
    const vol = isPhone ? cfg.vol : VOL;
    let h = '<h2>MENU</h2>';
    if (on) h += PAUSED || cfg.paused ? '<button id="mResume" type="button">RESUME GAME</button>' : '<button id="mPause" type="button">PAUSE GAME</button>';
    if (!isPhone || host) {
      h += `<h3>${isPhone ? 'TV SOUND' : 'SOUND'}</h3>`;
      for (const [k, label] of SOUNDS) h += `<label>${label}<input type="range" min="0" max="100" step="5" data-k="${k}" value="${Math.round(vol[k] * 100)}" aria-label="${label} volume"><span>${Math.round(vol[k] * 100)}%</span></label>`;
    }
    if (isPhone) {
      h += '<h3>THIS PHONE</h3>' + `<label>Heartbeat<input type="range" min="0" max="100" step="5" data-k="phone" value="${Math.round(VOL.phone * 100)}" aria-label="This phone's sound volume"><span>${Math.round(VOL.phone * 100)}%</span></label>`;
      if (!host && cfg.host) h += `<p class="note">${cfg.host.toUpperCase()} is the host. Only the host can change the TV's sound, start a new game or quit.</p>`;
    }
    if (on && host) {
      h += '<h3>GAME</h3>';
      h += `<button id="mNew" class="danger" type="button">${confirmAt === 'new' ? 'TAP AGAIN TO START OVER' : 'NEW GAME'}</button>`;
      h += `<button id="mQuit" class="danger" type="button">${confirmAt === 'quit' ? 'TAP AGAIN TO QUIT' : 'QUIT TO LOBBY'}</button>`;
    }
    if (!isPhone || host) h += `<button id="mHowto" type="button">${cfg.howto === false || howtoAsked ? 'HOW TO PLAY: NEXT GAME' : 'SHOW HOW TO PLAY NEXT GAME'}</button>`;
    h += '<button id="mClose" class="ghost" type="button">CLOSE</button>';
    const focusId = document.activeElement && menu.contains(document.activeElement) ? (document.activeElement.id || 'r-' + document.activeElement.dataset.k) : null;
    p.innerHTML = h;
    const r = id => p.querySelector('#' + id);
    if (r('mPause')) r('mPause').onclick = () => { act.pause(); close(); };
    if (r('mResume')) r('mResume').onclick = () => act.resume();
    if (r('mClose')) r('mClose').onclick = close;
    if (r('mHowto')) r('mHowto').onclick = () => { howtoAsked = true; if (isPhone) send('howto'); else apply('howto'); render(); };
    // starting over or quitting ends everyone's game, so it takes a second tap
    const twice = (id, k, fn) => { const b = r(id); if (b) b.onclick = () => { if (confirmAt === k) { confirmAt = null; fn(); close(); return; } confirmAt = k; clearTimeout(confirmT); confirmT = setTimeout(() => { confirmAt = null; if (menu.classList.contains('open')) render(); }, 5000); render(); r(id) && r(id).focus(); }; };
    twice('mNew', 'new', act.newGame); twice('mQuit', 'quit', act.quit);
    for (const s of p.querySelectorAll('input[type=range]')) {
      s.oninput = () => {
        const v = s.value / 100; s.nextElementSibling.textContent = s.value + '%';
        if (s.dataset.k === 'phone') setVol('phone', v); else if (isPhone) { cfg.vol[s.dataset.k] = v; act.vol(s.dataset.k, v); } else act.vol(s.dataset.k, v);
      };
    }
    if (focusId) { const f = focusId.startsWith('r-') ? p.querySelector(`input[data-k="${focusId.slice(2)}"]`) : r(focusId); if (f) f.focus(); }
  }
  function open() { confirmAt = null; render(); menu.classList.add('open'); const f = menu.querySelector('button, input'); if (f) f.focus(); }
  function close() { menu.classList.remove('open'); confirmAt = null; if (isTV) btn.focus(); }
  btn.onclick = () => (menu.classList.contains('open') ? close() : open());
  menu.addEventListener('pointerdown', e => { if (e.target === menu) close(); });
  $('resumeBtn').onclick = () => act.resume();

  function refresh() {
    const by = isPhone ? cfg.paused : PAUSED;
    if (isPhone && !!cfg.paused !== !!PAUSED) setPaused(cfg.paused);
    pausedEl.classList.toggle('open', !!by && !menu.classList.contains('open'));
    $('pausedBy').textContent = by ? (isPhone && by === NET.myName() ? 'You paused the game.' : 'Paused by ' + String(by).toUpperCase() + '.') + ' Anyone can resume.' : '';
    if (pausedEl.classList.contains('open') && isTV && !pausedEl.contains(document.activeElement)) $('resumeBtn').focus();
    if (menu.classList.contains('open')) render();
  }
  // the paused screen comes back when the menu closes
  new MutationObserver(refresh).observe(menu, { attributes: true, attributeFilter: ['class'] });

  // ------------------------------------------------------------ the TV remote: arrows, OK and Back
  addEventListener('keydown', e => {
    const k = e.key, inMenu = menu.classList.contains('open');
    if (k === 'GoBack' || k === 'Escape' || k === 'BrowserBack' || e.keyCode === 461) { if (inMenu) { e.preventDefault(); close(); } return; }
    if (k === 'm' || k === 'M' || k === 'ContextMenu') { e.preventDefault(); btn.onclick(); return; }
    if (inMenu && (k === 'ArrowDown' || k === 'ArrowUp')) {
      const all = [...menu.querySelectorAll('button, input')], at = all.indexOf(document.activeElement);
      const next = all[(at + (k === 'ArrowDown' ? 1 : -1) + all.length) % all.length]; if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    // with nothing in focus, the first arrow press lands on MENU, so a remote can always reach it
    if (isTV && !inMenu && /^Arrow/.test(k) && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); (pausedEl.classList.contains('open') ? $('resumeBtn') : btn).focus(); }
  });
  refresh();
})();
