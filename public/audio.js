// Synthesized sound for Hollow House. MIA is where the listener's ears are; PANW is how wide left-to-right is.
const MIA = { x: 640, y: 360 }; let PANW = 480;
// ---------------------------------------------------------------- sound (all synthesized)
// volumes from the menu: music, monsters and effects on the TV, and one for a phone's own sound. Kept on each device.
const VOL = { music: 1, monsters: 1, fx: 1, phone: 1 };
try { Object.assign(VOL, JSON.parse(localStorage.hhVol || '{}')); } catch (e) {}
const volNodes = { music: [], monsters: [], fx: [] };
function volNode(k, dest) { const g = AC.createGain(); g.gain.value = VOL[k]; g.connect(dest); volNodes[k].push(g); return g; }
function setVol(k, v) {
  VOL[k] = Math.max(0, Math.min(1, +v || 0)); try { localStorage.hhVol = JSON.stringify(VOL); } catch (e) {}
  if (!AC) return;
  for (const g of volNodes[k] || []) g.gain.setTargetAtTime(VOL[k], AC.currentTime, 0.05);
  if (k === 'phone' && window.ROLE === 'phone' && master && !muted) master.gain.value = VOL.phone;
}
let PHONE = false;
let fxBus, fxDry, monBus, monDry, musOut;
let AC = null, master, bus, dryBus, noiseBuf, breathGain, breathPan, breathF, tenseGain, ambGain, muted = false;
function audioInit() {
  if (AC) return;
  PHONE = window.ROLE === 'phone';
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const comp = AC.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; const outG = AC.createGain(); outG.gain.value = 0.62; comp.connect(outG).connect(AC.destination);
  master = AC.createGain(); master.gain.value = window.ROLE === 'phone' ? VOL.phone : 1; master.connect(comp);
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // a big empty room: every effect also goes through a long dark echo
  const len = AC.sampleRate * 2.6, ir = AC.createBuffer(2, len, AC.sampleRate);
  for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.22; ch[i] = lp * Math.pow(1 - i / len, 2.6); } }
  const verb = AC.createConvolver(); verb.buffer = ir; const wet = AC.createGain(); wet.gain.value = PHONE ? 0.22 : 0.9; // a phone speaker turns the long echo into a hiss verb.connect(wet).connect(master);
  bus = AC.createGain(); bus.connect(master); bus.connect(verb);
  dryBus = AC.createGain(); dryBus.connect(master); const send = AC.createGain(); send.gain.value = 0.18; dryBus.connect(send).connect(verb);
  fxBus = volNode('fx', bus); fxDry = volNode('fx', dryBus); monBus = volNode('monsters', bus); monDry = volNode('monsters', dryBus); musOut = volNode('music', master);
  // background: no hiss at all. A sub drone that beats slowly, and a dark detuned pad that opens and closes
  ambGain = AC.createGain(); ambGain.gain.value = 1; ambGain.connect(musOut); droneG = AC.createGain(); droneG.gain.value = 0.22; droneG.connect(ambGain);
  for (const [f, v] of [[36.7, 0.22], [38.9, 0.18], [55.2, 0.07]]) { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = v; o.connect(g).connect(droneG); o.start(); }
  const padF = AC.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 150; padF.Q.value = 4;
  const padG = AC.createGain(); padG.gain.value = 0.022; padF.connect(padG).connect(ambGain); padG.connect(verb); padGn = padG;
  for (const f of [73.4, 77.8, 110.6, 116.9]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = Math.random() * 16 - 8; o.connect(padF); o.start(); }
  const lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = 0.045; lg.gain.value = 70; lfo.connect(lg).connect(padF.frequency); lfo.start();
  // a thin, sour high tone that only appears as something gets close
  tenseGain = AC.createGain(); tenseGain.gain.value = 0; tenseGain.connect(musOut); tenseGain.connect(verb);
  for (const f of [1108, 1174, 1661]) { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = 0.33; const t = AC.createOscillator(), tg = AC.createGain(); t.frequency.value = 3 + Math.random() * 4; tg.gain.value = 0.3; t.connect(tg).connect(g.gain); t.start(); o.connect(g).connect(tenseGain); o.start(); }
  // the Listener's breath: a wet rasp, placed left or right of you
  const br = AC.createBufferSource(); br.buffer = noiseBuf; br.loop = true;
  breathF = AC.createBiquadFilter(); breathF.type = 'bandpass'; breathF.frequency.value = 520; breathF.Q.value = 2.2;
  breathGain = AC.createGain(); breathGain.gain.value = 0;
  breathPan = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain();
  br.connect(breathF).connect(breathGain).connect(breathPan).connect(monBus); br.start();
}
function pan(x) { const p = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain(); if (p.pan) p.pan.value = Math.max(-1, Math.min(1, (x - MIA.x) / PANW)); p.connect(fxBus); return p; }
function tone(type, f0, f1, dur, vol, x, at) {
  if (!AC || muted) return;
  const t = AC.currentTime + (at || 0), o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.15)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(pan(x === undefined ? MIA.x : x)); o.start(t); o.stop(t + dur + 0.05);
}
function hiss(dur, vol, freq, type, x, at, q) {
  if (!AC || muted) return;
  const t = AC.currentTime + (at || 0), s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.5; f.type = type || 'highpass'; f.frequency.value = freq; if (q) f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(pan(x === undefined ? MIA.x : x)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
// a train of clicks pushed through throat-like or wood-like resonances: groaning boards, or a rattle in a throat
function rattle(dur, r0, r1, formants, vol, x, at, jitter) {
  if (!AC || muted) return;
  const t = AC.currentTime + (at || 0), o = AC.createOscillator(), g = AC.createGain(), n = 24, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = (r0 + (r1 - r0) * i / (n - 1)) * (1 + (Math.random() - 0.5) * (jitter || 0));
  o.type = 'sawtooth'; o.frequency.setValueCurveAtTime(curve, t, dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.2); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const out = pan(x === undefined ? MIA.x : x);
  for (const [f, q] of formants) { const b = AC.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f * (0.92 + Math.random() * 0.16); b.Q.value = q; o.connect(b).connect(g); }
  g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  // the Stalker: a long board groaning under weight, a heavy footfall, then something dragged
  creak(x) {
    rattle(0.55 + Math.random() * 0.3, 14, 46 + Math.random() * 20, [[310, 14], [760, 18], [1450, 12]], 0.55, x, 0, 0.5);
    tone('sine', 62, 27, 0.42, 0.95, x, 0.5); hiss(0.16, 0.6, 170, 'lowpass', x, 0.5);
    hiss(0.7, 0.10, 420, 'bandpass', x, 0.72, 0.8);
  },
  // the Listener: palms slapping the floor and a rattle in its throat
  scratch(x) {
    tone('sine', 90, 40, 0.14, 0.5, x); hiss(0.07, 0.3, 900, 'lowpass', x);
    hiss(0.05, 0.12, 2600, 'highpass', x, 0.09); hiss(0.05, 0.10, 2600, 'highpass', x, 0.15);
    if (Math.random() < 0.45) rattle(0.5 + Math.random() * 0.4, 30, 17, [[640, 9], [1180, 10], [2500, 7]], 0.32, x, 0.1, 0.9);
  },
  croak(x, v) { rattle(1.3, 34, 12, [[560, 8], [1100, 10], [2350, 8]], v || 0.6, x, 0, 1.0); tone('sawtooth', 96, 58, 1.2, 0.10, x); },
  click() { hiss(0.03, 0.5, 3000); tone('square', 120, 50, 0.1, 0.12); },
  // glass: the bottle clinks once, cracks, and breaks into ringing shards that scatter and bounce
  smash(x) {
    const P = (px) => { const p = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain(); if (p.pan) p.pan.value = Math.max(-1, Math.min(1, (px - MIA.x) / PANW)); p.connect(fxDry); return p; };
    // one shard: a few fixed, inharmonic partials with an instant attack and a clean ring. No pitch slide.
    const shard = (f, dur, vol, at, px) => {
      const t = AC.currentTime + at, out = P(px);
      for (const [m, a, dm] of [[1, 1, 1], [2.32, 0.55, 0.7], [4.25, 0.3, 0.45], [6.63, 0.15, 0.3]]) {
        if (f * m > 15000) continue;
        const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f * m;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * a, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * dm);
        o.connect(g).connect(out); o.start(t); o.stop(t + dur * dm + 0.02);
      }
    };
    // the crack: a 12 ms burst of noise ringing through tight glass resonances
    const crack = (at, vol) => {
      const t = AC.currentTime + at, src = AC.createBufferSource(), env = AC.createGain(), out = P(x);
      src.buffer = noiseBuf; env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      src.connect(env);
      for (const f of [1730, 2890, 4370, 5900, 7650, 9800]) { const b = AC.createBiquadFilter(), g = AC.createGain(); b.type = 'bandpass'; b.frequency.value = f * (0.94 + Math.random() * 0.12); b.Q.value = 45; g.gain.value = 5; env.connect(b).connect(g).connect(out); }
      const hp = AC.createBiquadFilter(), hg = AC.createGain(); hp.type = 'highpass'; hp.frequency.value = 5000; hg.gain.value = 0.7; env.connect(hp).connect(hg).connect(out);
      src.start(t, Math.random()); src.stop(t + 0.05);
    };
    shard(1840, 0.22, 0.5, 0, x); tone('sine', 180, 70, 0.08, 0.5, x);            // the bottle lands
    crack(0.11, 1.4); crack(0.125, 0.9);                                          // and breaks
    for (let i = 0; i < 26; i++) shard(2300 + Math.random() * 6200, 0.10 + Math.random() * 0.35, 0.10 + Math.random() * 0.16, 0.115 + Math.pow(Math.random(), 2.2) * 0.3, x + (Math.random() - 0.5) * 220);
    for (let k = 0; k < 7; k++) {                                                 // pieces skitter away, each bouncing a few times
      let at = 0.3 + Math.random() * 0.8, gap = 0.09 + Math.random() * 0.1, v = 0.10 + Math.random() * 0.08; const f = 3200 + Math.random() * 5200, px = x + (Math.random() - 0.5) * 260;
      for (let b = 0; b < 4; b++) { shard(f * (1 + (Math.random() - 0.5) * 0.03), 0.12, v, at, px); at += gap; gap *= 0.62; v *= 0.6; }
    }
    if (ambGain) { const t = AC.currentTime; ambGain.gain.cancelScheduledValues(t); ambGain.gain.setValueAtTime(1, t); ambGain.gain.linearRampToValueAtTime(0.12, t + 0.25); ambGain.gain.setValueAtTime(0.12, t + 2.6); ambGain.gain.linearRampToValueAtTime(1, t + 6); }
  },
  beat(v) {
    if (PHONE) return phoneBeat(v);
    v *= 1.6; duck(0.7); for (const [at, k] of [[0, 1], [0.19, 0.7]]) { tone('sine', 68, 36, 0.16, v * k, undefined, at); tone('triangle', 150, 62, 0.11, v * k * 0.9, undefined, at); tone('sine', 240, 90, 0.06, v * k * 0.5, undefined, at); hiss(0.03, v * k * 0.18, 300, 'lowpass', undefined, at); } },
  // far-off things the house does by itself
  groan() { const x = MIA.x + (Math.random() - 0.5) * 900; rattle(1.8 + Math.random() * 1.5, 9, 22, [[140, 10], [233, 14], [410, 10], [820, 8]], 2.4, x, 0, 0.4); duck(2.6); },
  knock() { const x = MIA.x + (Math.random() - 0.5) * 900, n = 2 + (Math.random() * 3 | 0); for (let i = 0; i < n; i++) { const at = i * (0.28 + Math.random() * 0.1); tone('sine', 130, 60, 0.14, 1.3, x, at); tone('triangle', 320, 140, 0.07, 0.7, x, at); hiss(0.05, 0.6, 900, 'lowpass', x, at); } duck(1.6); },
  pipe() { const x = MIA.x + (Math.random() - 0.5) * 900, f = 180 + Math.random() * 220; hiss(2.2, 26, f, 'bandpass', x, 0, 25); hiss(2.2, 13, f * 2.76, 'bandpass', x, 0, 25); duck(2.4); },
  caught() {
    for (const f of [98, 104, 147, 208, 311]) tone('sawtooth', f, f * 0.45, 2.6, 0.22);
    rattle(2.2, 60, 14, [[700, 6], [1500, 6], [2900, 5]], 0.9, MIA.x, 0, 1.0); hiss(0.08, 1.5, 300, 'highpass'); hiss(2.0, 0.5, 500, 'lowpass');
  },
};
// the phone's heartbeat: a small speaker cannot play the TV's deep thump, so this one sits higher, with no hiss and no echo,
// and the phone buzzes in time with it
function phoneBeat(v) {
  duck(0.7); v = Math.min(1.4, v * 1.3);
  for (const [at, k] of [[0, 1], [0.19, 0.7]]) {
    const t = AC.currentTime + at;
    for (const [f0, f1, dur, a, type] of [[190, 95, 0.13, 1, 'sine'], [300, 150, 0.08, 0.45, 'triangle']]) {
      const o = AC.createOscillator(), g = AC.createGain(); o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * k * a, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(fxDry); o.start(t); o.stop(t + dur + 0.03);
    }
  }
  if (navigator.vibrate) try { navigator.vibrate([40, 150, 30]); } catch (e) {}
}
let ambT = 4;
// every background layer can be switched off on its own, so each one can be heard and judged alone
// important sounds push the music and the hum down for a moment so they are never buried
let duckUntil = 0;
function duck(sec) { if (AC) duckUntil = Math.max(duckUntil, AC.currentTime + sec); }
const LAYER = { drone: true, pad: true, house: true, box: true, chords: true, tense: true, breath: true, heart: true };
let droneG = null, padGn = null, boxG = null, chordG = null;
function applyLayers() {
  if (!AC) return; const t = AC.currentTime;
  if (droneG) droneG.gain.setTargetAtTime(LAYER.drone ? 0.22 : 0, t, 0.05);
  if (padGn) padGn.gain.setTargetAtTime(LAYER.pad ? 0.022 : 0, t, 0.05);
  if (boxG) boxG.gain.setTargetAtTime(LAYER.box ? 1 : 0, t, 0.05);
  if (chordG) chordG.gain.setTargetAtTime(LAYER.chords ? 0.016 : 0, t, 0.05);
}
// music: a broken music box. A small lullaby in three-time that winds down, goes flat, sticks on a note and stops,
// over a low held chord that keeps sliding to the wrong place.
const N = { A4: 440, B4: 493.9, C5: 523.3, D5: 587.3, E5: 659.3, F5: 698.5 };
const TUNE = ['E5', 0, 'C5', 'A4', 0, 'C5', 'E5', 'D5', 'C5', 'B4', 0, 0, 'F5', 0, 'D5', 'B4', 0, 'D5', 'E5', 'C5', 'B4', 'A4', 0, 0];
const CHORDS = [[110, 164.8, 261.6], [110, 174.6, 233.1], [103.8, 155.6, 246.9], [110, 155.6, 220]];
let musG = null, musPad = [], musBar = 0, musT = 3, chordT = 0;
function musicNote(f, at, vol, droop) {
  const t = AC.currentTime + at, g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6); g.connect(boxG);
  // a struck metal tine: the partials are not in tune with each other, and the whole note sags as the spring runs down
  for (const [m, v, len] of [[1, 1, 2.6], [2.76, 0.32, 0.9], [5.4, 0.16, 0.35], [0.5, 0.12, 2.0]]) {
    const o = AC.createOscillator(), og = AC.createGain(); o.frequency.value = f * m; o.detune.setValueAtTime(Math.random() * 16 - 8, t); o.detune.linearRampToValueAtTime(-(droop || 18), t + 2.4);
    og.gain.setValueAtTime(v, t); og.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(og).connect(g); o.start(t); o.stop(t + len + 0.05);
  }
}
function music(dt, fear) {
  if (!musG) {
    musG = AC.createGain(); musG.gain.value = 0.8; musG.connect(volNode('music', bus));
    boxG = AC.createGain(); boxG.connect(musG);
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 3; chordG = AC.createGain(); chordG.gain.value = 0.016; lp.connect(chordG).connect(musG);
    for (let n = 0; n < 3; n++) for (const d of [-9, 10]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = CHORDS[0][n]; o.detune.value = d; o.connect(lp); o.start(); musPad.push([o, n]); }
    const trem = AC.createOscillator(), tg = AC.createGain(); trem.frequency.value = 0.13; tg.gain.value = 120; trem.connect(tg).connect(lp.frequency); trem.start();
    applyLayers();
  }
  chordT -= dt;
  if (chordT <= 0) { chordT = 9 + Math.random() * 5; const c = CHORDS[musBar++ % 4]; for (const [o, n] of musPad) o.frequency.setTargetAtTime(c[n], AC.currentTime, 2.5); }
  musT -= dt;
  if (musT <= 0) {
    // one pass of the lullaby. It slows as it goes. Some notes come out flat. Sometimes it jams on a note, or just stops.
    let at = 0.05, beat = 0.5 + Math.random() * 0.12; const stopAt = Math.random() < 0.45 ? 6 + (Math.random() * 14 | 0) : 99, sour = Math.random() < 0.5, low = Math.random() < 0.25 ? 0.5 : 1;
    for (let k = 0; k < TUNE.length && k < stopAt; k++) {
      const n = TUNE[k]; beat *= 1.035;
      if (n) {
        const flat = Math.random() < (sour ? 0.22 : 0.06) ? 0.9439 : 1;
        musicNote(N[n] * flat * low, at, 0.045, 14 + k * 2);
        if (k === stopAt - 1 || (k > 8 && Math.random() < 0.06)) { let gap = beat * 0.8; for (let r = 1; r <= 3; r++) { at += gap; gap *= 1.5; musicNote(N[n] * flat * low, at, 0.045 * (1 - r * 0.22), 30 + r * 25); } }
        else if (Math.random() < 0.05) musicNote(N[n] * low * 1.0595, at + 0.03, 0.02, 40);
      }
      at += beat;
    }
    musT = at + 5 + Math.random() * 12;
  }
  const dk = AC.currentTime < duckUntil;
  musG.gain.setTargetAtTime((0.8 - fear * 0.35) * (dk ? 0.3 : 1), AC.currentTime, dk ? 0.08 : 0.6);
  ambGain.gain.setTargetAtTime(dk ? 0.4 : 1, AC.currentTime, dk ? 0.08 : 0.6);
}
function ambience(dt, fear) {
  if (!AC) return;
  music(dt, fear);
  ambT -= dt;
  if (ambT <= 0) { ambT = 5 + Math.random() * 9; const r = LAYER.house ? Math.random() : 9; if (r < 0.4) sfx.groan(); else if (r < 0.75) sfx.knock(); else if (r < 1) sfx.pipe(); }
  tenseGain.gain.setTargetAtTime(muted || !LAYER.tense ? 0 : Math.pow(fear, 2.2) * 0.05, AC.currentTime, 0.3);
}


// Your own breath when something is close: a scared person, not a creature and not wind.
// "hah": a quick shaky sip of air in, then a short open-mouthed breath out with a trace of voice in it.
// "mmff": the same breath caught behind a closed mouth and let out through the nose and teeth.
// What makes it a mouth: vowel formants, a hard start, a short length, a tremble, and a little voice. Dry and centred.
sfx.breath = function (vol, kind) {
  if (muted) return; duck(1.3);
  const t = AC.currentTime + 0.02, out = AC.createGain(); out.gain.value = vol; out.connect(monDry);
  // shaped air through a mouth: [centre, Q, level] per formant, with a tremble on the level
  const air = (t0, dur, peak, formants, atk, shake) => {
    const n = AC.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + atk); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    for (const [f, q, v] of formants) { const b = AC.createBiquadFilter(), bg = AC.createGain(); b.type = 'bandpass'; b.Q.value = q; b.frequency.value = f; bg.gain.value = v; n.connect(b).connect(bg).connect(g); }
    if (shake) { const tr = AC.createGain(), l = AC.createOscillator(), lg = AC.createGain(); tr.gain.value = 1 - shake; l.frequency.value = 11 + Math.random() * 5; lg.gain.value = shake; l.connect(lg).connect(tr.gain); g.connect(tr).connect(out); l.start(t0); l.stop(t0 + dur + 0.05); } else g.connect(out);
    n.start(t0, Math.random()); n.stop(t0 + dur + 0.05);
  };
  // a breathy voice: a falling glottal buzz through the same mouth shape
  const voice = (t0, dur, peak, f0, f1, formants) => {
    const o = AC.createOscillator(), g = AC.createGain(), j = AC.createOscillator(), jg = AC.createGain(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur); j.frequency.value = 9; jg.gain.value = f0 * 0.03; j.connect(jg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    for (const [f, q, v] of formants) { const b = AC.createBiquadFilter(), bg = AC.createGain(); b.type = 'bandpass'; b.Q.value = q; b.frequency.value = f; bg.gain.value = v; o.connect(b).connect(bg).connect(g); }
    g.connect(out); o.start(t0); j.start(t0); o.stop(t0 + dur + 0.05); j.stop(t0 + dur + 0.05);
  };
  const pitch = 190 + Math.random() * 50;
  const IH = [[430, 4, 0.7], [2050, 6, 1], [2900, 6, 0.6]], AH = [[780, 5, 1], [1250, 6, 0.8], [2650, 6, 0.35]], MM = [[260, 4, 1], [1000, 5, 0.12]];
  if (kind === 'mm') {
    // "mm": a small frightened hum behind closed lips. "ff": the air escaping through teeth
    voice(t, 0.22, 2.2, pitch * 1.1, pitch * 0.92, MM);
    air(t, 0.2, 0.5, [[300, 2, 1]], 0.03, 0.3);
    air(t + 0.2, 0.42, 1.5, [[5200, 1.2, 1], [8000, 1.5, 0.7], [1900, 3, 0.25]], 0.05, 0.25);
  } else {
    // in: a short high sip that trembles
    air(t, 0.24, 1.6, IH, 0.09, 0.45);
    // "h": the burst at the lips, then "ah" with the mouth open, then it trails off
    const te = t + 0.36, de = 0.42 + Math.random() * 0.12;
    air(te, 0.07, 1.4, [[3400, 1, 1]], 0.008, 0);
    air(te, de, 3.2, AH, 0.03, 0.2);
    voice(te + 0.01, de * 0.75, 0.9, pitch, pitch * 0.72, AH);
  }
};
// The Listener's breath: five recorded-style breaths, each slow, long and hollow (see the style guide).
// Which one plays depends on what it is doing; it is placed left or right of you and gets louder as it nears.
const BREATHS = { far: 'breath_d_hunting_sniffs', mid: 'breath_a_wet_rasp', moving: 'breath_b_animal_huff', took: 'breath_c_clicking_croak', close: 'breath_e_close_and_slow' };
const breathBuf = {};
let breathPlaying = null;
function loadBreaths() {
  for (const k in BREATHS) if (!breathBuf[k]) fetch(BREATHS[k] + '.mp3').then(r => r.arrayBuffer()).then(b => AC.decodeAudioData(b)).then(d => { breathBuf[k] = d; }).catch(() => {});
}
function listenerBreath(kind, vol, x) {
  if (!AC || muted || !breathBuf[kind]) return 0;
  if (breathPlaying) { try { breathPlaying.g.gain.setTargetAtTime(0.0001, AC.currentTime, 0.3); breathPlaying.s.stop(AC.currentTime + 1.5); } catch (e) {} }
  const s = AC.createBufferSource(), g = AC.createGain(), p = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain();
  s.buffer = breathBuf[kind]; s.playbackRate.value = 0.94 + Math.random() * 0.12; g.gain.value = vol;
  if (p.pan) p.pan.value = Math.max(-1, Math.min(1, (x - MIA.x) / PANW));
  s.connect(g).connect(p).connect(monDry); s.start();
  breathPlaying = { s, g, p }; s.onended = () => { if (breathPlaying && breathPlaying.s === s) breathPlaying = null; };
  duck(Math.min(5, s.buffer.duration * 0.6));
  return s.buffer.duration / s.playbackRate.value;
}
function breathFollow(x) { if (breathPlaying && breathPlaying.p.pan) breathPlaying.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, (x - MIA.x) / PANW)), AC.currentTime, 0.2); }
for (const k in sfx) { const f = sfx[k]; sfx[k] = (...a) => (AC ? f(...a) : undefined); }
