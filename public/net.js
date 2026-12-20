// Hollow House networking. Loaded before game.js on the TV page (ROLE = 'tv') and the phone page (ROLE = 'phone').
// The TV owns the game: it keeps the state, plays the reveal, and sends each phone what it needs.
// A phone only plans its own survivor in secret and sends the plan back.
window.NET = (() => {
  const role = window.ROLE;
  const $ = id => document.getElementById(id);
  let ws = null, retry = 0, code = null, players = [];
  const NAMES = ['Dad', 'Mia', 'Leo', 'Mom'];
  // the preview keeps who you are per tab, so a TV tab and phone tabs on one computer don't mix
  const store = window.HH_TRANSPORT === 'room' ? sessionStorage : localStorage;
  const myId = store.hhId || (store.hhId = Math.random().toString(36).slice(2) + Date.now().toString(36));

  // Two ways to connect. 'ws': the game's own server (a Cloudflare Worker with one Durable Object per game code).
  // 'room': no server at all, for the preview inside Claude. The TV page itself plays the server's part over the
  // page's live room, and everything is re-sent every couple of seconds because room messages can drop.
  const MODE = window.HH_TRANSPORT || 'ws';
  let connect, raw;
  if (MODE === 'ws') {
    // one socket per game code: the code picks which game on the server you talk to
    let at = null, hello = () => {};
    const open = (c, first) => {
      if (ws) { ws.onclose = null; try { ws.close(); } catch (e) {} }
      at = c;
      const s = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?code=' + encodeURIComponent(c));
      s.onopen = () => { retry = 0; heard = Date.now(); net.online(true); (first || hello)(); };
      s.onmessage = e => { heard = Date.now(); let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m.t !== 'pong') net.on(m); };
      s.onclose = () => { if (ws !== s) return; net.online(false); setTimeout(() => { if (ws === s) open(c); }, Math.min(5000, 400 * 2 ** retry++)); };
    };
    // like Manila Tycoon: ping while open, and replace a connection that has gone quiet instead of trusting it
    let heard = 0;
    const abandon = () => { const s = ws; if (!s || !at) return; ws = null; try { s.onclose = null; s.close(); } catch (e) {} net.online(false); open(at); };
    setInterval(() => {
      if (!ws || !at) return;
      if (ws.readyState === 1) { if (Date.now() - heard > 12000) return abandon(); ws.send('{"t":"ping"}'); }
    }, 4000);
    // a phone that wakes up, or a network that comes back: check at once rather than many seconds later
    const wake = () => {
      if (document.visibilityState === 'hidden' || !at) return;
      if (!ws || ws.readyState > 1) return open(at);
      if (ws.readyState === 1) { const asked = Date.now(), s = ws; ws.send('{"t":"ping"}'); setTimeout(() => { if (ws === s && heard < asked) abandon(); }, 3000); }
    };
    for (const e of ['pageshow', 'online']) addEventListener(e, wake);
    document.addEventListener('visibilitychange', wake);
    const send = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
    connect = onOpen => {
      hello = onOpen;
      if (role === 'tv') {
        // a TV that reloads keeps its code; a new one asks the server for a free code first
        const go = c => open(c);
        if (sessionStorage.hhRoom) go(sessionStorage.hhRoom);
        else fetch('/api/new', { method: 'POST' }).then(r => r.json()).then(d => { sessionStorage.hhRoom = d.code; go(d.code); })
          .catch(() => { net.online(false); setTimeout(() => connect(onOpen), 2000); });
      } else { net.online(true); if (code && code.length === 4) open(code); }
    };
    raw = m => {
      if ((m.t === 'peek' || m.t === 'join') && m.code !== at) return open(m.code, () => send(m));
      send(m);
    };
  } else {
    let lobby = null, rm = null, rmName = '';
    const deliver = m => setTimeout(() => net.on(m), 0);
    const getLobby = async () => { if (!lobby) lobby = await window.claude.use('room'); return lobby; };
    const enter = async c => {
      const want = 'hh-' + String(c).toLowerCase();
      if (rm && rmName === want) return rm;
      const L = await getLobby(); if (!L) { deliver({ t: 'error', text: 'Live play is not available in this view.' }); return null; }
      if (rm) { try { await rm.leave(); } catch (e) {} }
      rm = await L.join(want); rmName = want;
      rm.onConnection(up => net.online(up));
      return rm;
    };
    if (role === 'tv') {
      // the TV is the hub: it keeps who is who and answers joins
      const seats = {}; let lastAll = null; const lastTo = {};
      const taken = () => Object.keys(seats);
      const down = (d) => rm && rm.emit('down', d).catch(() => {});
      connect = async onOpen => {
        const A = 'BCDFGHJKLMNPQRSTVWXZ';
        let c = sessionStorage.hhRoom; if (!c) { c = ''; for (let i = 0; i < 4; i++) c += A[Math.random() * A.length | 0]; }
        let r = null; try { r = await enter(c); } catch (e) {}
        if (!r) { $('ctext').textContent = 'This view could not connect the phones. Open the page from its Claude link while signed in, then reload.'; $('go').style.display = 'none'; return; }
        r.on('up', msg => {
          const d = msg.data || {}; if (typeof d.id !== 'string') return;
          if (d.k === 'peek') return down({ toId: d.id, msg: { t: 'names', code: c, taken: taken(), host: true } });
          if (d.k === 'join') {
            if (!NAMES.includes(d.name)) return;
            const p = seats[d.name];
            if (p && p.id !== d.id && r.peers().some(q => q.peer === p.peer)) return down({ toId: d.id, msg: { t: 'error', text: d.name + ' is already taken. Pick someone else.' } });
            for (const n of taken()) if (seats[n].id === d.id && n !== d.name) { delete seats[n]; deliver({ t: 'left', name: n, players: taken() }); }
            const fresh = !p || p.id !== d.id || p.peer !== msg.peer;
            seats[d.name] = { id: d.id, peer: msg.peer };
            down({ toId: d.id, msg: { t: 'welcome', name: d.name, code: c, host: true } });
            if (lastAll) down({ toId: d.id, msg: lastAll });
            if (lastTo[d.name]) down({ toId: d.id, msg: lastTo[d.name] });
            if (fresh) deliver({ t: 'joined', name: d.name, players: taken() });
            return;
          }
          if (d.k === 'plan') { const n = taken().find(q => seats[q].id === d.id); if (n) deliver({ t: 'from', name: n, msg: d.msg }); }
        });
        r.onPeers(ch => { for (const q of ch.left) for (const n of taken()) if (seats[n].peer === q.peer) { delete seats[n]; deliver({ t: 'left', name: n, players: taken() }); } });
        deliver({ t: 'room', code: c, players: taken() }); net.online(r.connected());
        const L = await getLobby(), open = () => { const g = typeof G === 'undefined' ? null : G; L.emit('open', { code: c, seats: taken(), playing: !!g && g.phase !== 'title' && g.phase !== 'end' }).catch(() => {}); };
        open(); setInterval(open, 2500);
        // heartbeat: who is seated, who is locked in, and the latest state for anyone who missed it
        setInterval(() => {
          const g = typeof G === 'undefined' ? null : G; down({ to: '*', msg: { t: 'beat', taken: taken(), round: g ? g.round : 0, phase: g ? g.phase : '', locked: g && g.surv ? g.surv.filter(q => q.locked).map(q => q.name) : [] } });
          if (lastAll) down({ to: '*', msg: lastAll });
        }, 2000);
      };
      raw = m => {
        if (m.t !== 'send') return;
        if (m.keep !== false) { if (m.to === '*') { lastAll = m.msg; for (const k in lastTo) delete lastTo[k]; } else lastTo[m.to] = m.msg; }
        if (m.to === '*') down({ to: '*', msg: m.msg }); else if (seats[m.to]) down({ toId: seats[m.to].id, msg: m.msg });
      };
    } else {
      let lastPeekAt = 0, heard = 0;
      const up = d => rm && rm.emit('up', Object.assign({ id: myId }, d)).catch(() => {});
      const listen = r => {
        if (r._hh) return; r._hh = true;
        r.on('down', msg => {
          const d = msg.data || {}; if (d.toId && d.toId !== myId) return; heard = Date.now();
          if (d.msg) net.on(d.msg);
        });
      };
      connect = onOpen => { getLobby().then(L => {
        net.online(!!L);
        if (L) L.on('open', msg => { const d = msg.data || {}; if (typeof d.code === 'string' && /^[A-Z]{4}$/.test(d.code)) net.on({ t: 'found', code: d.code }); });
        onOpen();
      }); };
      raw = async m => {
        if (m.t === 'peek' || m.t === 'join') {
          const r = await enter(m.code); if (!r) return; listen(r);
          if (m.t === 'peek') { lastPeekAt = Date.now(); up({ k: 'peek' }); setTimeout(() => { if (heard < lastPeekAt) net.on({ t: 'nogame' }); }, 6000); }
          else up({ k: 'join', name: m.name });
        } else if (m.t === 'up') up({ k: 'plan', msg: m.msg });
      };
    }
  }
  // the parts of the game state a phone needs; animation leftovers stay behind
  const r2 = v => Math.round(v * 100) / 100;
  const pack = () => ({ r: G.round, n: G.noise, k: G.keys, e: G.event,
    s: G.surv.map(q => [q.name, q.i, q.j, r2(q.ang), q.torch ? 1 : 0, q.alive ? 1 : 0, q.hidden ? 1 : 0, q.bottles, q.ghost ? 1 : 0, q.body, q.charges, q.knocks]),
    fl: G.flares, bk: G.blocks,
    // the house: what a phone may know (a drawer's contents stay on the TV until someone opens it)
    h: { need: G.need, kt: G.keysTotal, c: G.candles, se: G.sealed ? 1 : 0, dw: G.drawers.map(d => [d.i, d.j, d.open ? 1 : 0, d.shown ? 1 : 0]), cr: G.creaks, fu: G.fuse, ra: [G.radio.left, G.radio.uses], sh: G.sta.held || 0, hp: G.happen, hx: G.hx, mu: G.music, lc: G.lastChill || [], lf: G.lastFlick || [], ex: G.extra || null },
    dr: G.doors, it: G.items.map(q => [q.t, q.i, q.j]), l: [G.lis.i, G.lis.j, r2(G.lis.rot)], st: [G.sta.i, G.sta.j, r2(G.sta.rot)] });
  const unpack = d => {
    newGame(d.s.map(q => q[0]));
    G.round = d.r; G.noise = d.n; G.keys = d.k; G.event = d.e;
    const h = d.h || {}; if (h.need) { G.need = h.need; G.keysTotal = h.kt; G.candles = h.c; G.sealed = !!h.se; G.drawers = h.dw.map(([i, j, open, shown]) => ({ i, j, open: !!open, has: null, shown: !!shown })); G.happen = h.hp || null; G.hx = h.hx || {}; G.music = h.mu || null; G.creaks = h.cr; G.fuse = h.fu; G.radio = { left: h.ra[0], uses: h.ra[1] }; G.sta.held = h.sh; G.lastChill = h.lc || []; G.lastFlick = h.lf || []; G.extra = h.ex || null; }
    G.doors = d.dr || [0, 1, 2, 3]; applyDoors(G.doors, G.sealed);
    d.s.forEach(([name, i, j, ang, torch, alive, hidden, bottles, ghost, body, charges, knocks]) => {
      const q = G.surv.find(z => z.name === name); Object.assign(q, { i, j, x: px(i), y: py(j), ang, torch: !!torch, alive: !!alive, hidden: !!hidden, bottles, ghost: !!ghost, body, charges: charges ?? q.charges, knocks: knocks ?? q.knocks });
    });
    G.flares = d.fl || []; G.blocks = d.bk || [];
    G.items = d.it.map(([t, i, j]) => ({ t, i, j }));
    Object.assign(G.lis, { i: d.l[0], j: d.l[1], x: px(d.l[0]), y: py(d.l[1]), rot: d.l[2] });
    Object.assign(G.sta, { i: d.st[0], j: d.st[1], x: px(d.st[0]), y: py(d.st[1]), rot: d.st[2] });
    showEvent();
    hud();
  };
  const snapshot = () => JSON.parse(JSON.stringify(G, (k, v) => (k === 'rings' || k === 'fx' ? [] : v)));
  const back = () => document.documentElement.classList.remove('resuming');
  const cover = (title, text, btn, color) => {
    back(); $('cover').style.display = 'flex'; $('ctitle').textContent = title; $('ctitle').style.color = color || '#d6cfba';
    $('ctext').innerHTML = text; $('go').style.display = btn ? '' : 'none'; if (btn) $('go').textContent = btn; document.body.classList.add('idle');
  };

  const net = { role, online() {}, on() {} };

  // ================================================================ TV
  if (role === 'tv') {
    let joinUrl = '', order = [];
    // Like Manila Tycoon: the first player to join is the host, and the host starts the game from their phone.
    // If the host leaves, the next one to have joined takes over.
    const host = () => { order = order.filter(n => players.includes(n)); for (const n of players) if (!order.includes(n)) order.push(n); return order[0] || null; };
    const lobby = () => {
      if (G && G.phase !== 'title' && G.phase !== 'end') return;
      const h = host();
      raw({ t: 'send', to: '*', msg: { t: 'lobby', players: players.slice(), host: h, end: !!(G && G.phase === 'end') } });
      const list = ['Dad', 'Mia', 'Leo', 'Mom'].map(n => {
        const p = PEOPLE.find(q => q[0] === n), on = players.includes(n);
        return `<span class="seat" style="color:${on ? p[1] : '#4a4740'};border-color:${on ? p[1] : '#2a2824'}">${n.toUpperCase()}${on ? '' : ' · empty'}</span>`;
      }).join('');
      const qr = joinUrl ? `<img class="qr" alt="" src="/qr?text=${encodeURIComponent(joinUrl)}">` : '';
      const how = MODE === 'room' ? `<span class="join"><img class="qr" alt="QR code that opens this page" src="join-qr.svg"><span>Scan with your phone to join.<br>Or open this page and tap <b>JOIN A GAME</b>.<br>Code <b class="code">${code || '····'}</b></span></span>`
        : `<span class="join">${qr}<span>Scan with your phone, or open<br><b>${joinUrl ? joinUrl.replace(/^https?:\/\//, '').replace(/\?.*/, '') : '…'}</b><br>and enter the code <b class="code">${code || '····'}</b></span></span>`;
      $('ctext').innerHTML = (G && G.phase === 'end' ? `<span class="endtext">${net.endText || ''}</span><br><br>` : 'Find the keys (two with two players, three with more) and bring everyone back to the front door. Everyone plans in secret on their phone, then the house answers.<br><br>') +
        how + `<span class="seats">${list}</span>` +
        `<span class="starter">${h ? `<b style="color:${PEOPLE.find(q => q[0] === h)[1]}">${h.toUpperCase()}</b> ${G && G.phase === 'end' ? 'starts the next game' : 'starts the game'} on their phone when everyone has joined.` : 'The first player to join starts the game on their phone.'}</span>`;
      $('go').style.display = 'none'; // the game starts from the host's phone, not from the TV
    };
    net.lobby = lobby;
    net.on = m => {
      if (m.t === 'room') {
        back(); code = m.code; sessionStorage.hhRoom = code; players = m.players; if (MODE === 'ws') joinUrl = location.origin + '/play?room=' + code;
        // the server keeps the round in play and the moves already made: carry on from there
        if (m.turn && m.turn.state) {
          const same = G && G.round === m.turn.round && ['waiting', 'reveal'].includes(G.phase);
          if (!same) { unpack(m.turn.state); net.tvTurn(); }
          for (const [n2, plan] of Object.entries(m.moves || {})) onPlan(n2, { t: 'plan', round: m.turn.round, plan });
          status();
        } else { lobby(); sendState(); }
        net.settings();
      }
      else if (m.t === 'joined' || m.t === 'left') {
        players = m.players; lobby(); status(); net.settings(); if (G && G.phase === 'waiting') check();
        if (m.t === 'joined' && G && G.phase === 'waiting') sendTo(m.name);
      } else if (m.t === 'from') {
        // the host's phone pressed START (or PLAY AGAIN)
        // the menu on a phone: anyone can pause or resume; starting over, quitting and the TV's sound are the host's
        if (m.msg && m.msg.t === 'menu') { if (['new', 'quit', 'vol', 'howto'].includes(m.msg.a) && m.name !== host()) return; if (window.MENU) MENU.apply(m.msg.a, m.name, m.msg); return; }
        if (m.msg && m.msg.t === 'start') { if (m.name === host() && (!G || G.phase === 'title' || G.phase === 'end') && players.length) { newGame(players.slice()); begin(); } return; }
        // a signal from a phone while planning: shown on the TV and every phone, at most one every 1.5 seconds each
        if (m.msg && m.msg.t === 'ping') { const i = m.msg.i | 0, j = m.msg.j | 0, now = Date.now(); if (G && G.phase === 'waiting' && i >= 0 && j >= 0 && i < COLS && j < ROWS && now - (pingAt[m.name] || 0) > 1500) { pingAt[m.name] = now; ping(m.name, i, j); raw({ t: 'send', to: '*', keep: false, msg: { t: 'ping', name: m.name, i, j } }); } return; }
        if (m.msg && m.msg.t === 'howto') { if (m.name === host() && G && G.phase === 'howto' && window.HOWTO) { if (m.msg.a === 'skip') HOWTO.skip(); else HOWTO.next(); } return; }
        onPlan(m.name, m.msg);
      }
      else if (m.t === 'replaced') cover('THIS TV WAS REPLACED', 'The game was opened on another screen.', null);
    };
    net.online = up => { $('net').textContent = up ? '' : 'Reconnecting…'; };
    net.init = () => {
      $('ctitle').textContent = 'HOLLOW HOUSE'; $('tip').textContent = '';
      if (MODE === 'room') { $('ctext').textContent = 'Opening a room for the phones…'; $('go').style.display = 'none'; }
      // a TV that reloads mid-game picks up at the start of the same round: in the room preview from this tab, otherwise from the server
      if (MODE === 'room') try { const g = sessionStorage.hhGame && JSON.parse(sessionStorage.hhGame); if (g && g.phase === 'waiting') { G = g; G.rings = []; G.fx = []; applyDoors(G.doors, G.sealed); hud(); rollEvent(); setTimeout(() => net.tvTurn(), 300); } } catch (e) {}
      // like a party game: a start page first, and the room with its QR opens when someone presses START GAME
      if (MODE === 'ws' && !sessionStorage.hhRoom) {
        back(); $('ctext').innerHTML = 'A co-op horror game for the whole family. The TV shows the house. Everyone plays on their own phone.<br><br>Turn the sound on.';
        $('go').style.display = ''; $('go').textContent = 'START GAME';
      } else started();
    };
    let opened = false;
    const started = () => { if (opened) return; opened = true; connect(() => raw({ t: 'host', code: sessionStorage.hhRoom })); };
    net.go = () => {
      if (!opened) { if (window.goFull) goFull(); started(); $('go').style.display = 'none'; $('ctext').textContent = 'Opening the game…'; return true; }
      if (G.phase === 'title' || G.phase === 'end') {
        if (!players.length) return true;
        newGame(players.slice()); begin();
      }
      return true;
    };
    // what every phone's menu shows: who paused, the TV's volumes, who the host is, and whether a game is on (not saved by the server)
    net.settings = () => raw({ t: 'send', to: '*', keep: false, msg: { t: 'settings', paused: PAUSED, vol: { music: VOL.music, monsters: VOL.monsters, fx: VOL.fx }, host: host(), playing: !!(G && !['title', 'end'].includes(G.phase)) } });
    // NEW GAME from the menu: the same players, a fresh house, round 1 (the old round's saved moves are dropped)
    // round 1 waits for the how-to-play when this TV has not shown it yet
    const begin = () => { if (window.HOWTO && !HOWTO.seen()) HOWTO.run(() => net.tvTurn()); else net.tvTurn(); };
    net.howtoStep = step => raw({ t: 'send', to: '*', msg: { t: 'howto', step, host: host() } });
    net.restart = () => {
      raw({ t: 'send', to: '*', msg: { t: 'end', title: 'NEW GAME', text: 'Starting a new game.', restart: true } });
      sessionStorage.removeItem('hhGame'); newGame(players.slice()); net.tvTurn();
    };
    const sendTo = name => raw({ t: 'send', to: name, msg: { t: 'plan', state: pack(), round: G.round } });
    const sendState = () => { if (G && G.phase === 'waiting') raw({ t: 'send', to: '*', msg: { t: 'plan', state: pack(), round: G.round } }); };
    const pingAt = {};
    const status = () => {
      if (!G || G.phase !== 'waiting') { $('status').innerHTML = ''; return; }
      // two short lists: who has locked in, in their colour, and who is still deciding, in red
      const tag = s => s.name.toUpperCase() + (s.ghost ? ' (ghost)' : '') + (!s.locked && !players.includes(s.name) ? ' (no phone)' : '');
      const done = G.surv.filter(s => s.locked), open = G.surv.filter(s => !s.locked);
      const rows = (done.length ? `<span class="stl">READY <span class="stn">${done.map(s => `<span style="color:${s.color}">${tag(s)}</span>`).join(', ')}</span></span>` : '')
        + (open.length ? `<span class="stl">STILL DECIDING <span class="stn stw">${open.map(tag).join(', ')}</span></span>` : '');
      const missing = G.surv.filter(s => !s.locked).length;
      $('status').innerHTML = rows + (missing && missing < G.surv.length ? '<button id="skip" class="ghost">SKIP THE REST</button>' : '');
      const sk = $('skip'); if (sk) sk.onclick = () => { for (const s of G.surv) if (!s.locked) stay(s); check(); };
    };
    const stay = s => { s.plan = { i: s.i, j: s.j, path: [[s.i, s.j]], ang: s.ang, torch: s.torch && !s.ghost, throwAt: null, hide: s.hidden, picked: true, knock: false, sig: null, act: null }; s.locked = true; };
    // a survivor whose phone is gone (asleep, closed, out of battery) stays still once everyone with a phone has
    // locked in, after a short wait in case it comes back; they rejoin the next round as soon as the phone does
    let awayT = null;
    const check = () => {
      status(); clearTimeout(awayT);
      if (G.surv.every(s => s.locked)) { $('status').innerHTML = ''; reveal(); return; }
      const open = G.surv.filter(s => !s.locked), here = open.filter(s => players.includes(s.name));
      if (!here.length && players.length) awayT = setTimeout(() => { if (!G || G.phase !== 'waiting') return; for (const s of G.surv) if (!s.locked && !players.includes(s.name)) stay(s); check(); }, 5000);
    };
    net.check = () => G && G.phase === 'waiting' && check();
    // a new planning turn: everyone chooses at once on their own phone
    net.tvTurn = () => {
      G.phase = 'waiting'; G.cur = 0; $('cover').style.display = 'none';
      camTo = { x: 640, y: 360, z: 1 }; MIA.x = 640; MIA.y = 360; PANW = 520;
      for (const s of G.surv) { s.locked = false; s.plan = null; }
      try { sessionStorage.hhGame = JSON.stringify(snapshot()); } catch (e) {}
      say(G.round === 1 ? 'You wake up in the ' + room(G.surv[0].x, G.surv[0].y) + '. On your phone: 1. tap a lit square. 2. pick what to do. 3. hold to lock in.' : 'Round ' + G.round + '. Choose on your phones.', 99);
      buttons(); status(); sendState(); net.settings(); check();
    };
    function onPlan(name, msg) {
      if (!G || G.phase !== 'waiting' || msg.t !== 'plan' || msg.round !== G.round) return;
      const s = G.surv.find(q => q.name === name); if (!s || s.locked) return;
      const p = msg.plan, ok = p && Array.isArray(p.path) && p.path.length >= 1 && p.path.length <= 6;
      if (!ok) return stay(s), check();
      const pi = p.i | 0, pj = p.j | 0, ta = p.throwAt ? [p.throwAt[0] | 0, p.throwAt[1] | 0] : null, g = SIG[p.sig && ownsSig(name, p.sig.from || name) ? (p.sig.from || name) : name], from = p.sig ? (p.sig.from || name) : name;
      // the TV only takes what the rules allow: no bottle through a wall, a signature only with a charge and in reach
      const sig = p.sig && g && ownsSig(name, from) && p.sig.t === g.t && s.charges > 0 && !s.ghost && (g.t === 'hush' || (Array.isArray(p.sig.at) && sigOk(from, pi, pj, p.sig.at[0] | 0, p.sig.at[1] | 0))) ? { t: g.t, from, at: g.t === 'hush' ? null : [p.sig.at[0] | 0, p.sig.at[1] | 0] } : null;
      s.plan = { i: pi, j: pj, path: p.path.map(q => [q[0] | 0, q[1] | 0]), ang: +p.ang || 0, torch: !!p.torch, throwAt: ta && canThrow(pi, pj, ta[0], ta[1]) ? ta : null, hide: !!p.hide, picked: true, knock: false, power: null, chill: null, sig, act: ['search', 'fuse', 'radio', 'event'].includes(p.act) && !s.ghost ? p.act : null };
      // a ghost's haunt: Knock anywhere, Chill a friend beside where it ends up, Flicker where it was not flickered last round
      const pw = p.power || (p.knock ? 'knock' : null);
      if (s.ghost && s.knocks > 0 && pw) {
        if (pw === 'knock') s.plan.power = 'knock';
        else if (pw === 'chill' && chillable(s, pi, pj).some(o => o.name === p.chill)) { s.plan.power = 'chill'; s.plan.chill = p.chill; }
        else if (pw === 'flicker' && flickOk(pi, pj)) s.plan.power = 'flicker';
      }
      s.locked = true; tone('sine', 660, 660, 0.25, 0.08); check();
    }
    net.onReveal = () => raw({ t: 'send', to: '*', msg: { t: 'reveal', round: G.round } });
    net.onFinish = (title, text) => {
      net.endText = text; sessionStorage.removeItem('hhGame'); raw({ t: 'send', to: '*', msg: { t: 'end', title, text } });
      setTimeout(() => { lobby(); net.settings(); }, 0);
    };
  }

  // ================================================================ phone
  if (role === 'phone') {
    const pending = () => { try { return JSON.parse(sessionStorage.hhPending || 'null'); } catch (e) { return null; } };
    let lobbyInfo = null, lastEnd = null;
    let planRound = 0, name = store.hhName || null, lockedRound = +(sessionStorage.hhLocked || 0), lastPlan = null;
    code = (new URLSearchParams(location.search).get('room') || store.hhCode || '').toUpperCase();
    const pick = taken => {
      back();
      cover('JOIN THE GAME', `<input id="code" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="CODE" value="${code}"><span class="seats">` +
        PEOPLE.map(([n, c]) => `<button class="seat pick" data-n="${n}" style="color:${c};border-color:${c}" ${taken && taken.includes(n) && n !== name ? 'disabled' : ''}>${n.toUpperCase()}</button>`).join('') +
        '</span><span class="skill" id="skillText">Pick who you play. Each survivor has one skill.</span>', null);
      for (const b of document.querySelectorAll('.pick')) {
        b.onmouseenter = b.onfocus = () => { $('skillText').textContent = SKILL[b.dataset.n][0] + ': ' + SKILL[b.dataset.n][1]; };
        b.onclick = () => {
          audioInit(); if (AC && AC.state === 'suspended') AC.resume().catch(() => {});
          code = $('code').value.trim().toUpperCase(); if (code.length !== 4) { $('skillText').textContent = 'Type the 4-letter code from the TV.'; return; }
          name = b.dataset.n; store.hhName = name; store.hhCode = code; raw({ t: 'join', code, name, id: myId });
        };
      }
      const ci = $('code'); ci.oninput = () => { ci.value = ci.value.toUpperCase(); if (ci.value.length === 4) raw({ t: 'peek', code: ci.value }); };
    };
    net.init = () => {
      for (const k in LAYER) LAYER[k] = k === 'heart'; // the TV plays the house; a phone keeps only your own heartbeat
      $('tip').textContent = '';
      // coming back with a survivor already chosen: say so, and only show the picker if the server says the seat or game is gone
      if (name && code) cover('RECONNECTING…', 'Getting your game back.', null); else pick([]);
      connect(() => { if (name && code) raw({ t: 'join', code, name, id: myId }); else if (code.length === 4) raw({ t: 'peek', code }); });
    };
    net.online = up => { $('net').textContent = up ? '' : 'Reconnecting…'; };
    const me = () => G && G.surv.findIndex(s => s.name === name);
    net.myName = () => name;
    net.ping = (i, j) => raw({ t: 'up', msg: { t: 'ping', i, j } });
    net.menu = (a, extra) => raw({ t: 'up', msg: Object.assign({ t: 'menu', a }, extra || {}) });
    net.on = m => {
      if (m.t === 'names') { code = m.code; if (!$('code') || G.phase === 'title') pick(m.taken); }
      else if (m.t === 'error') { if (G.phase !== 'title') pick([]); $('skillText').textContent = m.text; name = null; store.removeItem('hhName'); }
      else if (m.t === 'ack') {
        const p = pending(); if (p && p.id === m.id) sessionStorage.removeItem('hhPending');
      } else if (m.t === 'hostback') {
        $('net').textContent = '';
      } else if (m.t === 'lobby') {
        lobbyInfo = m; if (name && G && (G.phase === 'title' || G.phase === 'end')) waitCover();
      } else if (m.t === 'welcome') {
        const pm = pending(); if (pm && MODE === 'ws') raw(Object.assign({ t: 'move' }, pm));
        store.hhName = name; store.hhCode = code; $('who').innerHTML = '';
        const p = PEOPLE.find(q => q[0] === name);
        if (G.phase === 'title' || G.phase === 'end') waitCover();
      } else if (m.t === 'beat') {
        if (name && lockedRound === m.round && !m.locked.includes(name) && lastPlan && m.phase === 'waiting') raw({ t: 'up', msg: { t: 'plan', round: m.round, plan: lastPlan } });
        if (name && code && !m.taken.includes(name)) raw({ t: 'join', code, name, id: myId });
      } else if (m.t === 'found') {
        // a game is open on a TV right now: fill in its code so scanning the QR is all it takes
        const ci = $('code'); if (!name && G.phase === 'title' && ci && ci.value.length !== 4) { ci.value = m.code; code = m.code; raw({ t: 'peek', code: m.code }); }
      } else if (m.t === 'nogame') {
        if (G.phase === 'title' && !name) { const st = $('skillText'); if (st) st.textContent = 'No game with that code yet. Check the TV.'; }
      } else if (m.t === 'plan') {
        if (planRound === m.round && ['cover', 'plan', 'locked'].includes(G.phase)) return;
        planRound = m.round;
        unpack(m.state); G.rings = []; G.fx = [];
        const k = me();
        if (k < 0) { G.phase = 'watch'; cover('GAME IN PROGRESS', 'You will join the next game. Watch the TV.', null); return; }
        G.cur = k;
        if (lockedRound === m.round) { G.phase = 'locked'; lockedCover(); return; }
        const ghostKey = 'hhGhost-' + code + '-' + name, firstGhost = G.surv[k].ghost && sessionStorage[ghostKey] !== '1';
        if (m.round > 1 && !firstGhost) {
          // every round after the first: straight into choosing, with a short ROUND banner and a buzz
          G.phase = 'cover'; hud(); $('cover').style.display = 'none'; back();
          if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
          roundBanner(m.round); net.go();
          const s = G.surv[k];
          if (!s.ghost) say(SKILL[name][0] + ': ' + SKILL[name][1] + ' ' + $('whisper').textContent, 99);
          return;
        }
        if (firstGhost) sessionStorage[ghostKey] = '1';
        cover('ROUND ' + m.round, (G.surv[k].ghost ? 'You are a ghost. Nothing can hurt you, and you see creatures near you. Haunt to help: KNOCK draws whatever hunts by sound, CHILL makes a friend next to you move silently, FLICKER lights the squares around you.' : SKILL[name][0] + '. ' + SKILL[name][1] + (G.extra && G.extra[name] ? ' With two players you also have ' + G.extra[name] + "'s " + SIG[G.extra[name]].name + '.' : '')) + '<br><br>Hide your screen from the others.', 'I AM READY', G.surv[k].color);
        $('tip').textContent = tip(); G.phase = 'cover'; hud();
        if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
      } else if (m.t === 'ping') {
        if (G && m.name !== name && ['plan', 'locked', 'cover'].includes(G.phase)) ping(m.name, m.i, m.j);
      } else if (m.t === 'howto') {
        if (!m.step || (G && ['cover', 'plan', 'locked'].includes(G.phase))) return;
        const isHost = m.host === name, part = ['', 'THE GOAL', 'YOUR PHONE', 'A ROUND', 'THE HOUSE'][Math.floor(m.step)] || '';
        cover('HOW TO PLAY', 'Look at the TV.<br><br><small>Part ' + Math.floor(m.step) + ' of 4: ' + part + '</small>' + (isHost ? '<br><br><span class="howBtns"><button id="hNext" type="button">NEXT</button><button id="hSkip" class="ghost" type="button">SKIP</button></span>' : '<br><br><small>The host can move it on.</small>'), null);
        if (isHost) { $('hNext').onclick = () => raw({ t: 'up', msg: { t: 'howto', a: 'next' } }); $('hSkip').onclick = () => raw({ t: 'up', msg: { t: 'howto', a: 'skip' } }); }
      } else if (m.t === 'reveal') {
        if (G) G.phase = 'locked'; cover('WATCH THE TV', 'Everyone has chosen. See what the house does.', null);
      } else if (m.t === 'settings') {
        if (window.MENU) MENU.set(m);
      } else if (m.t === 'end' && m.restart) {
        // the host started a new game from the menu: round 1 follows at once
        G.phase = 'end'; planRound = 0; lockedRound = 0; sessionStorage.hhLocked = 0; sessionStorage.removeItem('hhPending'); sessionStorage.removeItem('hhGhost-' + code + '-' + name);
        cover('NEW GAME', 'Starting a new game…', null);
      } else if (m.t === 'end') {
        G.phase = 'end'; planRound = 0; lockedRound = 0; sessionStorage.hhLocked = 0; sessionStorage.removeItem('hhGhost-' + code + '-' + name); lastEnd = m; waitCover();
      } else if (m.t === 'hostgone') {
        $('net').textContent = 'The TV disconnected. Waiting for it to come back…';
      } else if (m.t === 'replaced') {
        cover('OPENED ELSEWHERE', 'You joined as ' + (name || '').toUpperCase() + ' on another phone.', null);
      } else if (m.t === 'kicked') {
        name = null; store.removeItem('hhName'); pick([]);
      }
    };
    // a small ROUND N at the top for two seconds, so a new round is noticed without a button to press
    const roundBanner = n => {
      let b = $('roundBanner');
      if (!b) { b = document.createElement('div'); b.id = 'roundBanner'; b.setAttribute('role', 'status'); b.style.cssText = 'position:fixed;top:54px;left:50%;transform:translateX(-50%);z-index:60;padding:6px 18px;background:rgba(0,0,0,0.85);border-bottom:2px solid #d9553a;color:#d6cfba;font:400 20px "Special Elite",monospace;letter-spacing:4px;pointer-events:none;transition:opacity 0.5s;'; document.body.appendChild(b); }
      b.textContent = 'ROUND ' + n; b.style.opacity = '1'; clearTimeout(b._t); b._t = setTimeout(() => { b.style.opacity = '0'; }, 2000);
    };
    const lockedCover = () => {
      const s = G.surv[G.cur];
      cover('LOCKED IN', 'You chose your move. Wait for the others, then watch the TV.', null, s.color);
    };
    net.go = () => {
      if (G.phase === 'cover') { document.body.classList.remove('idle'); beginPlan(); return true; }
      if ((G.phase === 'title' || G.phase === 'end') && name && lobbyInfo && lobbyInfo.host === name) {
        raw({ t: 'up', msg: { t: 'start' } }); $('go').disabled = true; $('ctext').insertAdjacentHTML('beforeend', '<br><br>Starting…');
        setTimeout(() => { $('go').disabled = false; }, 4000);
      }
      return true;
    };
    // before a game, and after one: who you are, who has joined, and who starts the game (the host, on their phone)
    function waitCover() {
      if (!name) return;
      const p = PEOPLE.find(q => q[0] === name), L = lobbyInfo, n = L ? L.players.length : 0;
      const isHost = L && L.host === name, hostColor = L && L.host ? PEOPLE.find(q => q[0] === L.host)[1] : '';
      const who = L ? L.players.map(q => q === name ? 'you' : q).join(', ') : '';
      const top = lastEnd && G.phase === 'end' ? lastEnd.text + '<br><br>' : SKILL[name][0] + '. ' + SKILL[name][1] + '<br><br>';
      const info = !L || !L.host ? 'Waiting for the TV.' : isHost
        ? `You are the host. Joined so far: ${who}.<br>${G.phase === 'end' ? 'Press PLAY AGAIN when everyone is ready.' : 'Press start when everyone has joined.'}`
        : `Joined so far: ${who}.<br>Waiting for <b style="color:${hostColor}">${L.host.toUpperCase()}</b> to start the game on their phone.`;
      cover(lastEnd && G.phase === 'end' ? lastEnd.title : 'YOU ARE ' + name.toUpperCase(), top + info + (G.phase === 'end' ? '' : '<br><button id="change" class="ghost small">CHANGE SURVIVOR</button>'),
        isHost ? (G.phase === 'end' ? 'PLAY AGAIN' : 'START WITH ' + n + (n === 1 ? ' PLAYER' : ' PLAYERS')) : null, lastEnd && G.phase === 'end' ? '#d6cfba' : p[1]);
      $('go').disabled = false;
      const ch = $('change'); if (ch) ch.onclick = () => { store.removeItem('hhName'); location.reload(); };
    }
    net.sendPlan = () => {
      const s = G.surv[G.cur], p = s.plan;
      lastPlan = { i: p.i, j: p.j, path: p.path, ang: p.ang, torch: p.torch, throwAt: p.throwAt, hide: p.hide, knock: p.knock, power: p.power || null, chill: p.chill || null, sig: p.sig || null, act: p.act || null };
      if (MODE === 'ws') {
        // the move is kept on this phone until the server says it has it, and sent again after any drop
        const p = { id: Math.random().toString(36).slice(2) + Date.now().toString(36), round: G.round, plan: lastPlan };
        sessionStorage.hhPending = JSON.stringify(p); raw(Object.assign({ t: 'move' }, p));
        setTimeout(function again() { const q = pending(); if (q && q.id === p.id) { raw(Object.assign({ t: 'move' }, q)); setTimeout(again, 4000); } }, 4000);
      } else raw({ t: 'up', msg: { t: 'plan', round: G.round, plan: lastPlan } });
      lockedRound = G.round; sessionStorage.hhLocked = G.round; G.phase = 'locked'; say('', 0.1); buttons(); lockedCover();
    };
  }
  return net;
})();
