// Hollow House: one playable turn-based round loop. World units are the 1280 x 720 house map.
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);
const { T, OX, OY, COLS, ROWS } = GRID;
const img = {};
for (const n of ['house.jpg', 'house_walls.jpg', 'dad.png', 'mia.png', 'leo.png', 'mom.png', 'stalker.png', 'listener.png']) { const i = new Image(); i.src = n; img[n.split('.')[0]] = i; }
// pause, and starting over: game time stops while PAUSED, and every wait or glide from a game that was replaced
// (NEW GAME or QUIT from the menu) never finishes, so an old reveal stops where it was instead of touching the new game
let PAUSED = null, pausedAt = 0, pausedTotal = 0, GEN = 0;
const gnow = () => (PAUSED ? pausedAt : performance.now()) - pausedTotal;
function setPaused(by) {
  if (!!by === !!PAUSED) { PAUSED = by || null; return; }
  if (by) pausedAt = performance.now(); else pausedTotal += performance.now() - pausedAt;
  PAUSED = by || null;
  if (AC) (PAUSED ? AC.suspend() : AC.resume()).catch(() => {});
}
const sleep = ms => { const gen = GEN, end = gnow() + ms; return new Promise(r => (function f() { if (gen !== GEN) return; const left = end - gnow(); if (left <= 0 && !PAUSED) r(); else setTimeout(f, PAUSED ? 100 : Math.max(1, Math.min(left, 100))); })()); };
const px = i => OX + i * T, py = j => OY + j * T;
const key = (i, j) => i + ',' + j;
const RANGE = 300, SPREAD = 0.5;

// ---------------------------------------------------------------- the grid
// ---------------------------------------------------------------- doorways
// house.jpg shows every doorway open and house_walls.jpg shows none. Each game opens a random set:
// a closed one is painted back from house_walls.jpg and blocked in the grid and the light map.
const DOORWAYS = [
  { name: 'kitchen to bedroom', box: [850, 260, 23, 34], walk: [19, 4], r: [[18, 4], [19, 4]] },
  { name: 'front hall to bathroom', box: [760, 500, 21, 34], r: [[16, 10]] },
  { name: 'living room to hallway', box: [133, 362, 34, 28], d: [[1, 6]] },
  { name: 'kitchen to hallway', box: [533, 364, 34, 19], d: [[11, 6]] },
  { name: 'bedroom to hallway', box: [1133, 364, 34, 19], d: [[26, 6]] },
  { name: 'living room to kitchen, lower', box: [511, 300, 21, 34], walk: [10, 5], r: [[9, 5], [10, 5]] },
  { name: 'kitchen to bedroom, upper', box: [850, 180, 23, 34], walk: [19, 2], r: [[18, 2], [19, 2]] },
];
// always open, so the study and the storeroom always have a second way out: study to front hall, bathroom to storeroom
const BASE = JSON.parse(JSON.stringify({ walk: GRID.walk, blockR: GRID.blockR, blockD: GRID.blockD }));
const OCCA = new Uint8Array(OCC_W * OCC_H);
let closedDoors = [];
// the bedroom wing can be boarded up (no player count uses this now: it left small groups trapped)
const WING = []; for (let j = 0; j < 7; j++) for (let i = 19; i < 28; i++) WING.push([i, j]);
const WING_DOORS = [0, 4, 6];
const inWing = (i, j) => j < 7 && i >= 19;
function applyDoors(open, sealed) {
  const b = JSON.parse(JSON.stringify(BASE)); GRID.walk = b.walk; GRID.blockR = b.blockR; GRID.blockD = b.blockD;
  if (sealed) for (const [i, j] of WING) GRID.walk[j][i] = 0;
  for (let k = 0; k < OCCA.length; k++) OCCA[k] = OCC.charCodeAt(k) === 49 ? 1 : 0;
  closedDoors = DOORWAYS.filter((_, n) => !open.includes(n));
  for (const d of closedDoors) {
    if (d.walk) GRID.walk[d.walk[1]][d.walk[0]] = 0;
    for (const [i, j] of d.r || []) GRID.blockR[j][i] = 1;
    for (const [i, j] of d.d || []) GRID.blockD[j][i] = 1;
    const [x, y, w, h] = d.box;
    for (let cy = y >> 2; cy <= (y + h) >> 2; cy++) for (let cx = x >> 2; cx <= (x + w) >> 2; cx++) OCCA[cy * OCC_W + cx] = 1;
  }
}
// the largest group of squares that one square can cut off from the front door: big means a trap
function worstTrap() {
  const cells = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (walk(i, j)) cells.push([i, j]);
  const reach = skip => { const seen = new Set([key(12, 10)]), st = [[12, 10]]; while (st.length) { const [i, j] = st.pop(); for (const [di, dj] of DIRS) { const k = key(i + di, j + dj); if (k !== skip && !seen.has(k) && canGo(i, j, di, dj)) { seen.add(k); st.push([i + di, j + dj]); } } } return seen.size; };
  const all = reach(null); if (cells.length - all > 2) return Infinity; // a stray square or two (like the window nook) is not a room
  let worst = 0; for (const [i, j] of cells) if (!(i === 12 && j === 10)) worst = Math.max(worst, all - 1 - reach(key(i, j)));
  return worst;
}
// three to five of the seven a game, redrawn until no group of more than a few squares hangs off a single square:
// every room keeps at least two ways out
// Two doorways are never open between the same two rooms side by side: the two kitchen-to-bedroom doors are two
// squares apart, and the lower living-room door sits two squares below the wide opening, which made a room a sieve.
const NEVER = [5], PAIRS = [[0, 6]];
function pickDoors(sealed, allOpen) {
  const pool = DOORWAYS.map((_, k) => k).filter(k => !NEVER.includes(k) && !(sealed && WING_DOORS.includes(k)));
  if (allOpen) { const drop = PAIRS.map(pr => pr[Math.random() * pr.length | 0]), open = pool.filter(k => !drop.includes(k)); applyDoors(open, sealed); return open; }
  for (let tries = 0; tries < 300; tries++) {
    const n = Math.min(pool.length, 2 + (Math.random() * 3 | 0)), open = pool.slice().sort(() => Math.random() - 0.5).slice(0, n).sort((a, b) => a - b);
    if (PAIRS.some(([a, b]) => open.includes(a) && open.includes(b))) continue;
    applyDoors(open, sealed); if (worstTrap() <= 3) return open;
  }
  applyDoors(pool.filter(k => k !== 6), sealed); return pool.filter(k => k !== 6);
}
// keys: one in each part of the house, from spots that are fair (not on the Listener, not by the door)
// one key per part of the house; with more players there are more parts with a key, and more keys are needed
const REGIONS = {
  'living room': { keys: [[5, 5], [1, 1], [8, 1], [2, 4]], drawers: [[3, 1], [8, 2], [2, 5]] },
  study: { keys: [[4, 12], [1, 9]], drawers: [[2, 10], [5, 13], [4, 9]] },
  kitchen: { keys: [[12, 1], [16, 5], [17, 2]], drawers: [[13, 1], [15, 1], [17, 3]] },
  bedroom: { keys: [[23, 1], [21, 2], [20, 5]], drawers: [[22, 1], [24, 5], [21, 4]], wing: true },
  'storage room': { keys: [[25, 11], [26, 9], [19, 13]], drawers: [[18, 12], [23, 10], [25, 13]] },
};
// by number of players: keys in the house, keys needed, revive candles, and whether the bedroom wing is boarded up
// 1 or 2 players: the whole house is open (no boarded wing) and every doorway is open, so two people never get boxed in
const SCALE = { 1: { keys: 3, need: 2, candles: 4, sealed: false, allOpen: true }, 2: { keys: 3, need: 2, candles: 4, sealed: false, allOpen: true }, 3: { keys: 4, need: 3, candles: 3, sealed: false }, 4: { keys: 5, need: 3, candles: 3, sealed: false } };
const FUSE = [21, 8], RADIO = [6, 4], LIT_BY_FUSE = ['hallway', 'foyer'], FUSE_RECTS = [[90, 372, 1100, 90], [400, 462, 370, 210]];
const drawerAt = (i, j) => G.drawers.find(d => d.i === i && d.j === j);
const creakAt = (i, j) => G.creaks.some(([a, b]) => a === i && b === j);
// the radio can be switched on from anywhere you could throw a bottle to it
const radioReach = (i, j) => G.radio.left <= 0 && G.radio.uses > 0 && Math.hypot(i - RADIO[0], j - RADIO[1]) <= 4.3 && inSight(i, j, RADIO[0], RADIO[1]);
const occ = (x, y) => { const cx = x >> 2, cy = y >> 2; return cx < 0 || cy < 0 || cx >= OCC_W || cy >= OCC_H || OCCA[cy * OCC_W + cx] === 1; };
const walk = (i, j) => i >= 0 && j >= 0 && i < COLS && j < ROWS && GRID.walk[j][i] === 1;
function canGo(i, j, di, dj) {
  const ni = i + di, nj = j + dj;
  if (!walk(ni, nj)) return false;
  if (typeof G !== 'undefined' && G && G.blocks && G.blocks.some(b => b.i === ni && b.j === nj)) return false;
  if (di === 1) return !GRID.blockR[j][i]; if (di === -1) return !GRID.blockR[j][ni];
  if (dj === 1) return !GRID.blockD[j][i]; return !GRID.blockD[nj][i];
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function bfs(si, sj, max) {
  const dist = { [key(si, sj)]: 0 }, prev = {}, q = [[si, sj]];
  while (q.length) {
    const [i, j] = q.shift(), d = dist[key(i, j)];
    if (d >= max) continue;
    for (const [di, dj] of DIRS) if (canGo(i, j, di, dj) && !(key(i + di, j + dj) in dist)) { dist[key(i + di, j + dj)] = d + 1; prev[key(i + di, j + dj)] = [i, j]; q.push([i + di, j + dj]); }
  }
  return { dist, prev };
}
function pathTo(b, i, j) { const p = []; let k = [i, j]; while (k) { p.unshift(k); k = b.prev[key(k[0], k[1])]; } return p; }
function room(x, y) {
  if (y < 372) return x < 520 ? 'living room' : x < 860 ? 'kitchen' : 'bedroom';
  if (y < 462) return 'hallway';
  return x < 400 ? 'study' : x < 770 ? 'foyer' : x < 980 ? 'bathroom' : 'storage room';
}
// the creatures in this house, for the how-to-play: a new creature adds its own line here
const CREATURES = [
  { key: 'lis', name: 'The Listener', how: 'blind. Each round it goes to the loudest sound in the house.' },
  { key: 'sta', name: 'The Stalker', how: 'moves only in the dark. A light holds it for two rounds, then it pushes through.' },
];
const HIDES = { '20,1': 'the wardrobe', '23,3': 'under the bed', '5,0': 'behind the curtains', '2,12': 'under the desk', '24,10': 'behind the shelves' };
const DOORS = [[5, 6], [14, 6], [23, 6], [3, 8], [19, 8], [25, 8]];
const inExit = s => s.j >= 10 && s.i >= 8 && s.i <= 15;

const TIPS = [
  'One square is silent. Two or three squares can be heard.',
  'The Listener is blind. It goes to the loudest sound of the round.',
  'A smashed bottle is louder than any footstep.',
  'A light holds the Stalker for two rounds at most. On the third it pushes through and lunges.',
  'A hidden survivor is safe, as long as they got there quietly.',
  'A torch that is off shows you nothing, and hides nothing from the Stalker.',
  'Keys, bottles and hiding places only show where a torch is pointing.',
  'Each survivor has a skill and a special move. Every key found gives everyone a charge back.',
  'A bottle never flies through a wall, but it does fly through an open doorway.',
  'A pounding heart means something is close to you.',
  'Ghosts can see creatures that are near them.',
  'Stand beside a fallen friend to bring them back, while the candles last.',
  'Ghosts can haunt: knock, chill a friend, or flicker the lights. Haunts come back slowly, and with every key found.',
  'Drawers can hide a key or a bottle. Searching one makes a small noise.',
  'Loose boards are marked on the floor. Step on one and you are heard.',
  'The fuse box lights the hallway and the foyer for three rounds, but everyone hears it.',
  'The radio plays for three rounds and draws the Listener to it.',
  'Each fallen friend you bring back burns a candle. When the candles are gone, ghosts stay ghosts.',
  'The noise meter fades by one each round. Past halfway the Stalker speeds up, and near the top the Listener does too.',
  'You only see a creature inside a torch beam.',
  'Two torches cover more of a room than one.',
  'Each survivor can carry two bottles.',
  'Everyone alive must be at the front door to leave.',
];
const SKILL = {
  Dad: ['THE LOOKOUT', 'You see any creature within three squares of you, even in the dark.'],
  Mia: ['THE SNEAK', 'You move two squares in silence and start with two bottles.'],
  Leo: ['THE RUNNER', 'You move up to four squares and pick up anything you pass.'],
  Mom: ['THE KEEPER', 'You revive a friend from three squares away, torch already on.'],
};
// each survivor's signature move: used with a charge, and it changes the house (light, noise, a way through, the
// team's footsteps), never one creature. Charges: 3 each in a game of 1 or 2, else 2; every key found gives one back.
const SIG = {
  Dad: { t: 'flare', name: 'FLARE', short: 'Flare', text: 'Light a 5 by 5 area for 2 rounds. Everyone sees what is in it.', cost: 'Bright, and a little loud', range: 4, sight: true },
  Mia: { t: 'decoy', name: 'DECOY', short: 'Decoy', text: 'A ticking noise up to 6 squares away, even through walls.', cost: 'Loud, but far from you', range: 6, sight: false },
  Leo: { t: 'slam', name: 'SLAM', short: 'Slam', text: 'Bar one square beside where you stop. Nothing gets through for 3 rounds.', cost: 'Loud bang', range: 1, sight: false },
  Mom: { t: 'hush', name: 'HUSH', short: 'Hush', text: 'You and anyone within 2 squares move silently. Noise drops by 3.', cost: 'Silent', range: 0, sight: false },
};
const MAXCH = 3;
// with two players, each also borrows the move of a survivor who is not playing (same charges)
const sigsOf = name => [name, G && G.extra && G.extra[name]].filter(Boolean);
const ownsSig = (name, from) => sigsOf(name).includes(from);
// every key found gives each survivor a charge back, and each ghost one more haunt (knocks holds the haunts)
function keyFound() { for (const q of G.surv) { q.charges = Math.min(MAXCH, (q.charges || 0) + 1); q.knocks = Math.min(3, (q.knocks || 0) + 1); } }
const cellOf = (x, y) => [Math.round((x - OX) / T), Math.round((y - OY) / T)];
// a bottle or flare flies in a straight line and never through a wall (an open doorway lets it into the next room)
function inSight(i0, j0, i1, j1) {
  const x0 = px(i0), y0 = py(j0), x1 = px(i1), y1 = py(j1), d = Math.hypot(x1 - x0, y1 - y0);
  for (let r = 6; r < d - 6; r += 4) if (occ(x0 + (x1 - x0) / d * r, y0 + (y1 - y0) / d * r)) return false;
  return true;
}
const canThrow = (i0, j0, i, j) => { const d = Math.hypot(i - i0, j - j0); return d >= 1 && d <= 4.3 && walk(i, j) && inSight(i0, j0, i, j); };
// where a signature can go from the square you end on
function sigOk(name, i0, j0, i, j) {
  const g = SIG[name]; if (!g) return false;
  if (g.t === 'hush') return true;
  if (!walk(i, j)) return false;
  const d = Math.abs(i - i0) + Math.abs(j - j0);
  if (g.t === 'slam') return d === 1 && canGo(i0, j0, i - i0, j - j0);
  if (g.t === 'flare') return Math.hypot(i - i0, j - j0) <= g.range + 0.3 && inSight(i0, j0, i, j);
  return d >= 1 && Math.hypot(i - i0, j - j0) <= g.range + 0.3;
}
const quiet = s => (G && G.fx && G.hx.hush === G.round ? 9 : s.name === 'Mia' ? 2 : 1), range = s => (s.name === 'Leo' && !s.ghost ? 4 : 3) + (G && G.fx && G.hx.draft === G.round && !s.ghost ? 1 : 0);
// ---------------------------------------------------------------- house events
// Now and then something happens somewhere in the house. It is announced on the TV and every phone and marked on the
// map. Nobody has to go: anyone who wants it walks to it (on it or beside it) and picks its card. Each one is a trade,
// and none of them names a creature: they change noise, light, doors and the survivors, so new creatures fit too.
const HAPPEN = {
  music: { name: 'A MUSIC BOX', text: 'A music box sits in the {r}, waiting to be wound.', card: 'Wind it up', desc: 'It plays for 3 rounds and draws whatever hears to it.', cost: 'Noise meter +2' },
  wall: { name: 'A RATTLE IN THE WALL', text: 'Something rattles behind the wall in the {r}.', card: 'Listen at the wall', desc: 'Marks every drawer that still hides a key.', cost: 'A noise where you stand' },
  clock: { name: 'A CLOCK', text: 'An old clock in the {r} is about to strike.', card: 'Set it chiming', desc: 'Next round the chimes cover every footstep: all moving is silent.', cost: 'Noise meter +2' },
  draft: { name: 'A COLD DRAFT', text: 'A window rattles in the {r}.', card: 'Open the window', desc: 'Next round everyone moves 1 square further, but every torch blows out.', cost: 'Torches out for a round' },
  prints: { name: 'WET FOOTPRINTS', text: 'Wet footprints lead out of the {r}.', card: 'Follow the prints', desc: 'For 2 rounds everyone sees every creature. Next round every creature moves 1 further.', cost: 'Creatures faster for a round' },
  door: { name: 'A GROANING DOOR', text: 'A door groans in the {r}. It could be forced.', card: 'Force the door', desc: 'A shut doorway opens somewhere, and an open one slams shut.', cost: 'A loud bang here' },
  cry: { name: 'CRYING', text: 'Someone is crying in the {r}.', card: 'Find who is crying', desc: 'You find a candle: one more revive for the team.', cost: 'A noise where you stand' },
  pills: { name: 'A MEDICINE CABINET', text: 'A medicine cabinet hangs open in the {r}.', card: 'Take the pills', desc: 'You get one charge back.', cost: 'A small noise' },
  crate: { name: 'A CRATE OF BOTTLES', text: 'A crate of empty bottles in the {r}.', card: 'Grab bottles', desc: 'Fill your hands: you carry 2 bottles.', cost: 'A small noise' },
};
const happenNear = (i, j) => G.happen && Math.abs(G.happen.i - i) + Math.abs(G.happen.j - j) <= 1;
function happenText() { const h = G.happen; if (!h) return ''; const e = HAPPEN[h.t]; return '<b>' + e.name + '</b> ' + e.text.replace('{r}', room(px(h.i), py(h.j))) + ' Go there and pick <i>' + e.card + '</i> if you want it. ' + (h.left === 1 ? 'Last round.' : h.left + ' rounds left.'); }
function spawnHappen() {
  const free = []; const d0 = bfs(12, 10, 60).dist;
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const k = key(i, j); if (!walk(i, j) || !(d0[k] >= 5) || (j >= 9 && i >= 8 && i <= 15) || creakAt(i, j)) continue;
    if (G.surv.some(s => s.i === i && s.j === j) || G.items.some(t => t.i === i && t.j === j) || G.drawers.some(d => d.i === i && d.j === j)) continue;
    free.push([i, j]);
  }
  let types = Object.keys(HAPPEN).filter(t => t !== G.lastType);
  if (!G.drawers.some(d => d.has === 'key' && !d.open && !d.shown)) types = types.filter(t => t !== 'wall');
  if (!free.length) return;
  const [i, j] = free[Math.random() * free.length | 0], t = types[Math.random() * types.length | 0];
  G.happen = { t, i, j, left: 3 }; G.lastType = t;
  for (const [f, at] of [[392, 0], [523.3, 0.2], [466.2, 0.4]]) tone('triangle', f, f, 0.9, 0.12, px(i), at);
  ring(px(i), py(j), true); say('Something is happening in the ' + room(px(i), py(j)) + '. Look at the top of the screen.', 5);
}
async function takeHappen(s) {
  const h = G.happen, e = HAPPEN[h.t], x = px(s.i), y = py(s.j), noisy = v => { ring(x, y, v > 2); return { i: s.i, j: s.j, v, who: 'event' }; };
  const out = [];
  if (h.t === 'music') { G.music = { i: h.i, j: h.j, left: 3 }; G.noise = Math.min(12, G.noise + 2); say(s.name + ' winds the music box. It starts to play.', 3.5); }
  else if (h.t === 'wall') { for (const d of G.drawers) if (d.has === 'key' && !d.open) d.shown = true; out.push(noisy(3)); say(s.name + ' listens at the wall. The drawers with keys are marked.', 3.5); }
  else if (h.t === 'clock') { G.hx.hush = G.round + 1; G.noise = Math.min(12, G.noise + 2); say(s.name + ' sets the clock chiming. Next round, every step is covered.', 3.5); }
  else if (h.t === 'draft') { G.hx.draft = G.round + 1; say(s.name + ' opens the window. Next round everyone moves further, in the dark.', 3.5); }
  else if (h.t === 'prints') { G.hx.seeAll = G.round + 2; G.hx.rush = G.round + 1; say(s.name + ' follows the prints. Every creature shows for 2 rounds, but they hurry.', 3.5); }
  else if (h.t === 'door') {
    let moved = false; const shut = DOORWAYS.map((_, k) => k).filter(k => !G.doors.includes(k) && !NEVER.includes(k) && !(G.sealed && WING_DOORS.includes(k))), was = G.doors.slice();
    for (let tries = 0; tries < 40; tries++) {
      const add = shut[Math.random() * shut.length | 0], drop = was[Math.random() * was.length | 0], nd = was.filter(k => k !== drop).concat(add === undefined ? [] : [add]).sort((a, b) => a - b);
      if (PAIRS.some(([a, b]) => nd.includes(a) && nd.includes(b))) continue;
      applyDoors(nd, G.sealed); const spots = [...G.surv.map(q => q.body || [q.i, q.j]), ...G.surv.map(q => [q.i, q.j]), ...[G.lis, G.sta, ...G.items, ...G.drawers].map(q => [q.i, q.j])];
      if (worstTrap() <= 3 && !spots.some(([a, b]) => !walk(a, b))) { G.doors = nd; moved = true; break; }
      applyDoors(was, G.sealed);
    }
    out.push(noisy(4)); G.noise = Math.min(12, G.noise + 1); say(moved ? s.name + ' forces the door. Somewhere else, another one slams shut.' : s.name + ' forces the door, but it will not budge.', 3.5);
  }
  else if (h.t === 'cry') { G.candles++; out.push(noisy(3)); say(s.name + ' finds a candle where the crying was.', 3.5); }
  else if (h.t === 'pills') { s.charges = Math.min(MAXCH, (s.charges || 0) + 1); out.push(noisy(2)); say(s.name + ' takes the pills. One charge back.', 3.5); }
  else if (h.t === 'crate') { s.bottles = 2; out.push(noisy(2)); say(s.name + ' grabs two bottles from the crate.', 3.5); }
  tone('sine', 660, 660, 0.4, 0.12, x); G.happen = null; G.lastHappen = G.round; hud(); await sleep(1500);
  return out;
}
const tip = () => 'TIP  ' + TIPS[Math.random() * TIPS.length | 0];
// ---------------------------------------------------------------- state
const PEOPLE = [['Dad', '#d79a3a'], ['Mia', '#4fb3bd'], ['Leo', '#9bb84a'], ['Mom', '#c77fb0']];
let G, cam = { x: 640, y: 360, z: 1 }, camTo = { x: 640, y: 360, z: 1 }, tclock = 0;
function newGame(names) {
  const starts = [[11, 10], [12, 10], [13, 10], [12, 11]], use = PEOPLE.map((p, n) => [...p, n]).filter(p => !names || names.includes(p[0]));
  const C = SCALE[Math.max(1, Math.min(4, use.length))], doors = pickDoors(C.sealed, C.allOpen), rnd = a => a[Math.random() * a.length | 0];
  // the team wakes up together somewhere in the house (never in the foyer by the door), on clear floor, and only
  // where the house leaves room for the Listener to start far away
  {
    const fixed = new Set([...Object.values(REGIONS).flatMap(r => [...r.keys, ...r.drawers]), [12, 4], [3, 10], [20, 8], [17, 11], FUSE, RADIO].map(([i, j]) => key(i, j)));
    const clear = (i, j) => walk(i, j) && !fixed.has(key(i, j)) && !HIDES[key(i, j)] && !inExit({ i, j }) && room(px(i), py(j)) !== 'foyer';
    const by = {}; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (clear(i, j)) (by[room(px(i), py(j))] ||= []).push([i, j]);
    for (let t = 0; t < 60; t++) {
      const r = rnd(Object.keys(by)), c = rnd(by[r]), b = bfs(c[0], c[1], 2), cl = Object.keys(b.dist).map(k => k.split(',').map(Number)).filter(([i, j]) => clear(i, j) && room(px(i), py(j)) === r).sort((a, z) => b.dist[key(...a)] - b.dist[key(...z)]).slice(0, 4);
      if (cl.length < 4) continue;
      const d = bfs(c[0], c[1], 80).dist; if (Object.values(d).filter(v => v >= 16).length < 25) continue;
      if (Object.entries(d).some(([k, v]) => v < 6 && inExit({ i: +k.split(',')[0], j: +k.split(',')[1] }))) continue;
      starts.splice(0, 4, ...cl); break;
    }
  }
  // keys: one in each of a few parts of the house; about half lie in the open, the rest are shut in a drawer
  const regions = Object.keys(REGIONS).filter(r => !(C.sealed && REGIONS[r].wing)).sort(() => Math.random() - 0.5).slice(0, C.keys);
  const drawers = [], items = [];
  for (const r of Object.keys(REGIONS)) if (!(C.sealed && REGIONS[r].wing)) for (const [i, j] of REGIONS[r].drawers) if (walk(i, j)) drawers.push({ i, j, has: null, open: false, r });
  for (const r of regions) {
    const inside = drawers.filter(d => d.r === r), floor = REGIONS[r].keys.filter(([i, j]) => walk(i, j));
    if (inside.length && (Math.random() < 0.5 || !floor.length)) rnd(inside).has = 'key'; else { const [i, j] = rnd(floor); items.push({ t: 'key', i, j }); }
  }
  for (const d of drawers) if (!d.has && Math.random() < 0.4) d.has = 'bottle';
  for (const b of [[12, 4], [3, 10], [20, 8], [17, 11]]) if (walk(b[0], b[1])) items.push({ t: 'bottle', i: b[0], j: b[1] });
  // a few loose boards: shown faintly, and anyone who steps on one is heard
  const busy = new Set([...starts, FUSE, RADIO, ...items.map(t => [t.i, t.j]), ...drawers.map(d => [d.i, d.j]), ...Object.keys(HIDES).map(k => k.split(',').map(Number)), ...DOORWAYS.filter(d => d.walk).map(d => d.walk)].map(([i, j]) => key(i, j)));
  const floorSq = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (walk(i, j) && !busy.has(key(i, j)) && !(j >= 9 && i >= 8 && i <= 15)) floorSq.push([i, j]);
  const creaks = floorSq.sort(() => Math.random() - 0.5).slice(0, 6);
  // the creatures start somewhere new each game: the Listener far from every player (12 steps with 1-2 players, 15 with
  // more), the Stalker at least 7 steps off, so it can be close by;
  // in two different rooms and at least 6 steps apart, never on a key, drawer or bottle
  const fromAll = use.map(([, , n]) => bfs(starts[n][0], starts[n][1], 80).dist), far = {}; for (const k of Object.keys(fromAll[0] || {})) far[k] = Math.min(...fromAll.map(d => d[k] ?? 99)); const minD = use.length <= 2 ? 12 : 14, taken = new Set([...items.map(t => key(t.i, t.j)), ...drawers.map(d => key(d.i, d.j))]);
  const spots = Object.keys(far).filter(k => far[k] >= 7 && !taken.has(k) && !HIDES[k]).map(k => k.split(',').map(Number)), pick = a => a[Math.random() * a.length | 0];
  // pick a room first, then a square in it, so a big room is not chosen more often than a small one
  const inRoom = list => { const by = {}; for (const q of list) (by[room(px(q[0]), py(q[1]))] ||= []).push(q); const r = pick(Object.keys(by)); return r ? pick(by[r]) : null; };
  // the Listener hunts by sound and moves fastest, so in bigger groups it starts further off: 15 steps from everyone
  const lisMin = use.length <= 2 ? minD : 15, ls = inRoom(spots.filter(([i, j]) => far[key(i, j)] >= lisMin)) || inRoom(spots.filter(([i, j]) => far[key(i, j)] >= minD)) || inRoom(spots) || [8, 1], lsD = bfs(ls[0], ls[1], 80).dist, lsRoom = room(px(ls[0]), py(ls[1]));
  const ss = inRoom(spots.filter(([i, j]) => (lsD[key(i, j)] ?? 99) >= 6 && room(px(i), py(j)) !== lsRoom)) || inRoom(spots.filter(([i, j]) => (lsD[key(i, j)] ?? 99) >= 6)) || [2, 2];
  G = {
    extra: use.length === 2 ? Object.fromEntries(use.map((p, n) => [p[0], PEOPLE.filter(q => !names || !names.includes(q[0])).map(q => q[0])[n]])) : null,
    round: 1, phase: 'cover', cur: 0, mode: 'move', noise: 0, keys: 0, event: null, busy: false,
    need: C.need, keysTotal: C.keys, candles: C.candles, sealed: C.sealed, drawers, creaks, fuse: 0, radio: { left: 0, uses: 2 }, happen: null, lastHappen: 0, lastType: null, music: null, hx: {},
    surv: use.map(([name, color, n]) => ({ name, color, i: starts[n][0], j: starts[n][1], x: px(starts[n][0]), y: py(starts[n][1]), ang: -Math.PI / 2, torch: true, alive: true, hidden: false, bottles: name === 'Mia' ? 2 : 0, charges: use.length <= 2 ? 3 : 2, knocks: 2, plan: null, ghost: false, body: null, flick: Math.random() * 9 })),
    doors, items,
    lis: { i: ls[0], j: ls[1], x: px(ls[0]), y: py(ls[1]), rot: Math.PI, heard: null, show: 0 },
    sta: { i: ss[0], j: ss[1], x: px(ss[0]), y: py(ss[1]), rot: 0, show: 0, frozen: false, held: 0 },
    rings: [], fx: [], flash: 0, blocks: [], flares: [],
  };
  rollEvent(); hud();
}
function rollEvent() {
  const r = Math.random();
  const dl = DOORS.map((d, n) => n).filter(n => walk(DOORS[n][0], DOORS[n][1]));
  G.event = G.round === 1 ? null : r < 0.3 ? { t: 'flicker', text: 'The torches are dying. Every beam is short this round.' } : r < 0.55 ? { t: 'slam', door: dl[Math.random() * dl.length | 0], text: 'Somewhere a door will slam. It will be heard.' } : null;
  if (G.happen && --G.happen.left <= 0) { say('The ' + HAPPEN[G.happen.t].name.toLowerCase().replace(/^an? /, '') + ' fades. Nobody went.', 3); G.lastHappen = G.round; G.happen = null; }
  if (!G.happen && G.round >= 2 && G.round - (G.lastHappen || 0) >= 2 && Math.random() < 0.4) spawnHappen();
  showEvent();
}
function showEvent() { $('event').innerHTML = [G.event ? '<b>THIS ROUND</b> ' + G.event.text : '', happenText()].filter(Boolean).join('<br>'); }
function hud() {
  $('round').textContent = 'ROUND ' + G.round;
  $('keys').innerHTML = 'KEYS <b>' + Math.min(G.keys, G.need) + '</b> / ' + G.need + ' · CANDLES <b>' + G.candles + '</b>';
  let h = ''; for (let n = 0; n < 12; n++) h += `<i style="height:${5 + n * 1.5}px;opacity:${n < G.noise ? 1 : 0.22};background:${n >= 6 ? '#d9553a' : '#d6cfba'}"></i>`;
  $('noise').innerHTML = h;
}
let wt = 0;
function say(t, hold) { $('whisper').textContent = t; wt = hold || 3.5; }
const reach = () => (G.event && G.event.t === 'flicker') ? RANGE * 0.55 : RANGE;

// ---------------------------------------------------------------- light
function cone(ox, oy, ang, spread, range) {
  const pts = [[ox, oy]], n = 70;
  for (let k = 0; k <= n; k++) {
    const a = ang - spread + 2 * spread * k / n, dx = Math.cos(a), dy = Math.sin(a);
    let r = 4; for (; r < range; r += 4) if (occ(ox + dx * r, oy + dy * r)) break;
    pts.push([ox + dx * Math.min(r + 8, range), oy + dy * Math.min(r + 8, range)]);
  }
  return pts;
}
function sees(s, x, y) {
  if (!s.alive || !s.torch || s.hidden) return false;
  const dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy);
  if (d > reach() * 0.95) return false; if (d < 30) return true;
  let da = Math.atan2(dy, dx) - s.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
  if (Math.abs(da) > SPREAD * 0.95) return false;
  for (let r = 8; r < d - 8; r += 5) if (occ(s.x + dx / d * r, s.y + dy / d * r)) return false;
  return true;
}
// ghost powers: who a ghost could chill from a square, and where Flicker may go (not the same square two rounds running)
const chillable = (g, i, j) => G.surv.filter(o => o.alive && !o.ghost && !(G.lastChill || []).includes(o.name) && Math.max(Math.abs(o.i - i), Math.abs(o.j - j)) <= 1);
const flickOk = (i, j) => !(G.lastFlick || []).includes(key(i, j));
const inFlare = (x, y) => { const [i, j] = cellOf(x, y); return (G.flares || []).some(f => Math.abs(i - f.i) <= (f.r || 1) && Math.abs(j - f.j) <= (f.r || 1)); };
const inFuse = (x, y) => G.fuse > 0 && LIT_BY_FUSE.includes(room(x, y));
const litByAny = (x, y) => G.surv.some(s => sees(s, x, y)) || inFlare(x, y) || inFuse(x, y);

// ---------------------------------------------------------------- planning (the phone, passed around)
function cur() { return G.surv[G.cur]; }
function startTurn() {
  if (window.NET && NET.role === 'tv') return NET.tvTurn();
  if (G.cur >= G.surv.length) return reveal();
  const s = cur();
  G.phase = 'cover'; $('cover').style.display = 'flex';
  $('ctitle').textContent = 'PASS THE PHONE TO ' + s.name.toUpperCase(); $('ctitle').style.color = s.color;
  $('ctext').textContent = s.ghost ? 'Round ' + G.round + '. You are a ghost. Nothing can hurt you, and you see creatures near you. Haunt to help: KNOCK draws whatever hunts by sound, CHILL makes a friend next to you move silently, FLICKER lights the squares around you.' : 'Round ' + G.round + '. ' + SKILL[s.name][0] + '. ' + SKILL[s.name][1]; $('tip').textContent = tip(); $('go').textContent = 'I AM ' + s.name.toUpperCase();
  buttons();
}
function beginPlan() {
  const s = cur(); $('cover').style.display = 'none'; G.phase = 'plan'; G.mode = 'move';
  s.plan = { i: s.i, j: s.j, path: [[s.i, s.j]], ang: s.ang, torch: s.torch, throwAt: null, hide: s.hidden, picked: true, knock: false, sig: null, act: null }; if (s.ghost) s.plan.torch = false;
  s.reachB = bfs(s.i, s.j, range(s));
  camTo = { x: s.x, y: s.y, z: 2.4 }; MIA.x = s.x; MIA.y = s.y; PANW = 300;
  if (window.PUI) return PUI.begin(s);
  say(s.ghost ? 'You are a ghost. Nothing can hurt you, and you see creatures near you. Haunt to help: KNOCK draws whatever hunts by sound, CHILL makes a friend next to you move silently, FLICKER lights the squares around you.' : s.hidden ? 'You are hidden. Stay, or tap a square to come out.' : 'Tap a marked square to move, or lock in to stay where you are.', 99);
  buttons();
}
function buttons() {
  if (window.PUI) return PUI.render();
  const s = G.phase === 'plan' ? cur() : null, p = s && s.plan, act = !!(p && p.picked);
  $('who').innerHTML = s ? `<span style="color:${s.color}">${s.name.toUpperCase()}</span><small>${p.picked ? (p.path.length - 1 > quiet(s) ? 'moving loudly' : p.path.length > 1 ? 'sneaking quietly' : 'staying put') : 'choose where to go'}</small><small>${s.ghost ? 'ghost' : 'bottles: ' + s.bottles}</small>` : G.phase === 'reveal' ? '<span>THE REVEAL</span><small>watch the house</small>' : '';
  for (const b of ['bAim', 'bTorch', 'bThrow', 'bHide', 'bBack', 'bLock']) $(b).disabled = !act;
  if (!s) return;
  $('bTorch').textContent = p.torch ? 'TORCH ON' : 'TORCH OFF'; $('bTorch').className = p.torch ? 'ghost' : 'ghost on';
  $('bAim').className = G.mode === 'aim' ? 'ghost on' : 'ghost';
  $('bThrow').disabled = !act || s.bottles < 1; $('bThrow').className = (G.mode === 'throw' || p.throwAt) ? 'ghost on' : 'ghost';
  $('bThrow').textContent = p.throwAt ? 'THROW SET' : 'THROW';
  const spot = HIDES[key(p.i, p.j)]; $('bHide').disabled = !act || !spot; $('bHide').className = p.hide ? 'ghost on' : 'ghost';
  $('bHide').textContent = p.hide ? 'HIDING' : 'HIDE';
  if (s.ghost) {
    for (const b of ['bAim', 'bTorch', 'bHide']) $(b).disabled = true;
    $('bThrow').disabled = false; $('bThrow').textContent = p.knock ? 'KNOCKING' : 'KNOCK'; $('bThrow').className = p.knock ? 'ghost on' : 'ghost';
    $('who').querySelector('small').textContent = p.path.length > 1 ? 'drifting' : 'staying put';
  }
}
function worldOf(e) { const r = cv.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * cv.width, sy = (e.clientY - r.top) / r.height * cv.height; return { x: (sx - cv.width / 2) / (cam.z * SCL) + cam.x, y: (sy - cv.height / 2) / (cam.z * SCL) + cam.y }; }
let SCL = cv.width / 1280;
function tap(e) {
  if (window.PUI || G.phase !== 'plan') return;
  const s = cur(), p = s.plan, w = worldOf(e), i = Math.round((w.x - OX) / T), j = Math.round((w.y - OY) / T);
  if (G.mode === 'move') {
    if (!(key(i, j) in s.reachB.dist)) return;
    if (G.surv.some(o => o !== s && o.alive && o.i === i && o.j === j)) { say('Someone is standing there.', 2); return; }
    p.i = i; p.j = j; p.path = pathTo(s.reachB, i, j); p.picked = true; p.hide = false; p.throwAt = null;
    if (p.path.length > 1) { const a = p.path[p.path.length - 2]; p.ang = Math.atan2(j - a[1], i - a[0]); }
    G.mode = s.ghost ? 'move' : 'aim';
    if (s.ghost) { say('Lock in when ready. Knock if you want the Listener to come here.', 99); buttons(); return; }
    const spot = HIDES[key(i, j)];
    say(spot ? 'You could hide ' + (spot.startsWith('the') ? 'in ' : '') + spot + '. Or tap to aim your torch.' : 'Tap anywhere to aim your torch. Then lock in.', 99);
  } else if (G.mode === 'aim') {
    const dx = w.x - px(p.i), dy = w.y - py(p.j); if (Math.hypot(dx, dy) > 6) p.ang = Math.atan2(dy, dx);
  } else if (G.mode === 'throw') {
    if (!walk(i, j)) return;
    const d = Math.hypot(i - p.i, j - p.j); if (d > 4.3 || d < 1) { say('Too far. Four squares at most.', 2); return; }
    p.throwAt = [i, j]; G.mode = 'aim'; say('The bottle will land there. Lock in when ready.', 99);
  }
  buttons();
}
cv.addEventListener('pointerdown', tap);
cv.addEventListener('pointermove', e => { if (G && G.phase === 'plan' && G.mode === 'aim' && e.buttons) tap(e); });
$('bAim').onclick = () => { G.mode = 'aim'; say('Tap anywhere to aim your torch.', 99); buttons(); };
$('bTorch').onclick = () => { const p = cur().plan; p.torch = !p.torch; say(p.torch ? 'Torch on.' : 'Torch off. You see nothing, and the Stalker is free to walk.', 4); buttons(); };
$('bThrow').onclick = () => { const p = cur().plan; if (cur().ghost) { p.knock = !p.knock; say(p.knock ? 'You will knock where you end up. The Listener will crawl toward you, away from the living.' : 'No knock.', 5); } else if (p.throwAt) { p.throwAt = null; G.mode = 'aim'; } else { G.mode = 'throw'; say('Tap one of the marked squares. The bottle is loud where it lands.', 99); } buttons(); };
$('bHide').onclick = () => { const p = cur().plan; p.hide = !p.hide; if (p.hide) { p.throwAt = null; say('You will hide. Torch off, silent, unseen.', 4); } buttons(); };
$('bBack').onclick = () => { const s = cur(); s.plan.picked = false; G.mode = 'move'; say('Tap a marked square to move.', 99); buttons(); };
$('bLock').onclick = () => { if (window.NET && NET.role === 'phone') return NET.sendPlan(); G.cur++; say('', 0.1); startTurn(); };
for (const c of document.querySelectorAll('#layers input')) c.onchange = () => { LAYER[c.dataset.l] = c.checked; applyLayers(); };
$('bMute').onclick = () => { muted = !muted; $('bMute').textContent = muted ? 'SOUND OFF' : 'SOUND ON'; if (master) master.gain.value = muted ? 0 : window.ROLE === 'phone' ? VOL.phone : 1; };
// Browsers keep a page silent until someone taps it, and that starts over on every reload. A game that picks
// itself back up after a reload has had no tap yet, so the first tap, click or remote button anywhere brings the sound back.
const soundOn = () => {
  audioInit(); if (!AC) return;
  if (AC.state === 'suspended' && !PAUSED) AC.resume().catch(() => {});
  loadBreaths();
};
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, soundOn, { capture: true, passive: true });
const hint = document.createElement('div'); hint.id = 'soundhint'; hint.setAttribute('role', 'status');
hint.textContent = window.ROLE === 'phone' ? 'Tap anywhere to turn the sound on' : 'Press OK or click anywhere to turn the sound back on';
hint.style.cssText = 'position:fixed;left:50%;bottom:7vh;transform:translateX(-50%);z-index:70;display:none;padding:8px 16px;border:1px solid #6d685c;background:rgba(0,0,0,0.8);color:#d6cfba;font:600 clamp(12px,1.8vh,22px) "IBM Plex Mono",monospace;letter-spacing:0.06em;pointer-events:none;border-radius:4px;';
document.body.appendChild(hint);
// shown only while a game is under way and the page is still silent
setInterval(() => { const silent = !AC || AC.state !== 'running', playing = G && !['title', 'end'].includes(G.phase); hint.style.display = silent && playing && !muted && !PAUSED ? 'block' : 'none'; }, 500);
$('go').onclick = () => {
  audioInit(); if (AC) loadBreaths(); if (AC && AC.state === 'suspended') AC.resume().catch(() => {});
  if (window.NET && NET.go()) return;
  if (!G || G.phase === 'end' || G.phase === 'title') { newGame(); G.cur = 0; startTurn(); return; }
  if (G.phase === 'cover') beginPlan();
};

// ---------------------------------------------------------------- reveal (the TV)
function ring(x, y, big) { G.rings.push({ x, y, t: 0, big }); }
// a player's signal: a ring in their colour with their name, on the TV and every phone, for a few seconds
function ping(name, i, j) { const s = G && G.surv.find(q => q.name === name); if (!s) return; (G.pings = G.pings || []).push({ x: px(i), y: py(j), color: s.color, name, t: 0 }); tone('sine', 1046, 1046, 0.12, 0.06, px(i)); tone('sine', 1318, 1318, 0.16, 0.05, px(i), 0.12); }
async function glide(o, i, j, ms) {
  const x0 = o.x, y0 = o.y, x1 = px(i), y1 = py(j), t0 = gnow(), gen = GEN;
  if (x1 !== x0 || y1 !== y0) o.rot = Math.atan2(y1 - y0, x1 - x0);
  return new Promise(res => { (function f() { if (gen !== GEN) return; const k = Math.min(1, (gnow() - t0) / ms); o.x = x0 + (x1 - x0) * k; o.y = y0 + (y1 - y0) * k; if (k < 1) requestAnimationFrame(f); else { o.i = i; o.j = j; res(); } })(); });
}
function catchCheck(m, who) {
  for (const s of G.surv) if (s.alive && s.i === m.i && s.j === m.j && (!s.hidden || s.loud)) {
    if (m === G.lis && LAYER.breath) { listenerBreath('took', 1.1, m.x); breathT = 9; }
    s.alive = false; s.ghost = true; s.hidden = false; s.torch = false; s.body = [s.i, s.j]; G.flash = 1; m.show = 3; sfx.caught(); say(who + ' took ' + s.name + ' in the ' + room(s.x, s.y) + '. Stand beside the body to bring ' + s.name + ' back.', 6); return true;
  }
  return false;
}
async function reveal() {
  if (window.NET && NET.onReveal) NET.onReveal();
  G.phase = 'reveal'; $('cover').style.display = 'none'; buttons();
  camTo = { x: 640, y: 360, z: 1 }; MIA.x = 640; MIA.y = 360; PANW = 520;
  say('Everyone has chosen.', 3); await sleep(1300);
  const noises = [];
  // 1. survivors move together
  const movers = G.surv.slice();
  const sigOf = s => { const g = s.alive && !s.ghost && s.plan.sig && s.charges > 0 ? s.plan.sig : null, from = g && (g.from || s.name); return g && ownsSig(s.name, from) && SIG[from] && g.t === SIG[from].t ? g : null; };
  const hushers = movers.filter(s => sigOf(s) && sigOf(s).t === 'hush');
  for (const s of movers) {
    const p = s.plan; s.creak = !s.ghost && G.hx.hush !== G.round && p.path.slice(1).find(([i, j]) => creakAt(i, j)); s.loud = !s.ghost && (p.path.length - 1 > quiet(s) || !!s.creak); s.hidden = false; s.torch = !s.ghost && p.torch && G.hx.draft !== G.round;
    if (s.loud && hushers.some(m => Math.abs(m.plan.i - p.i) + Math.abs(m.plan.j - p.j) <= 2)) s.loud = s.creak = false;
  }
  for (const m of hushers) { m.charges--; G.noise = Math.max(0, G.noise - 3); }
  // ghosts: Chill makes a friend who starts beside where the ghost ends up silent this round
  G.chilled = [];
  for (const g of G.surv.filter(q => q.ghost && q.plan.power === 'chill' && q.knocks > 0)) {
    const f = chillable(g, g.plan.i, g.plan.j).find(o => o.name === g.plan.chill); if (!f || G.chilled.includes(f.name)) continue;
    g.knocks--; f.loud = f.creak = false; G.chilled.push(f.name);
    tone('sine', 880, 440, 1.2, 0.05, f.x); hiss(0.6, 0.08, 6000, 'highpass', f.x);
    say(g.name + ' breathes cold on ' + f.name + '. ' + f.name + "'s steps make no sound this round.", 3); hud(); await sleep(1500);
  }
  if (hushers.length) { say(hushers[0].name + ' hushes everyone nearby. Not a sound.', 3); hud(); }
  const steps = Math.max(...movers.map(s => s.plan.path.length - 1), 0);
  for (let k = 1; k <= steps; k++) {
    await Promise.all(movers.map(async s => {
      const p = s.plan.path[k]; if (!p) return;
      if (s.loud) { tone('sine', 95, 45, 0.12, 0.5, px(p[0])); hiss(0.05, 0.2, 700, 'lowpass', px(p[0])); }
      await glide(s, p[0], p[1], 260); s.ang = s.rot;
    }));
  }
  for (const s of movers) {
    if (s.ghost) continue;
    s.ang = s.plan.ang;
    if (s.loud) { noises.push({ i: s.i, j: s.j, v: 2, who: s.name }); ring(s.x, s.y); G.noise = Math.min(12, G.noise + 1); }
    if (s.creak) { const [ci, cj] = s.creak; tone('sawtooth', 70, 140, 0.35, 0.25, px(ci)); ring(px(ci), py(cj)); say('A loose board groans under ' + s.name + '.', 2.5); }
    const over = s.name === 'Leo' ? s.plan.path : [[s.i, s.j]];
    for (const it of G.items.filter(it => over.some(([a, b]) => it.i === a && it.j === b))) {
      if (it.t === 'key') { G.keys++; it.gone = true; keyFound(); tone('sine', 1320, 1320, 0.5, 0.25, s.x); tone('sine', 1980, 1980, 0.7, 0.18, s.x, 0.12); say(s.name + ' found a key in the ' + room(s.x, s.y) + '.', 3); await sleep(900); }
      else if (s.bottles < 2) { s.bottles++; it.gone = true; }
    }
    G.items = G.items.filter(it => !it.gone);
  }
  // the house's own things: drawers, the fuse box and the radio
  for (const s of movers) {
    if (!s.alive || s.ghost) continue; const a = s.plan.act;
    if (a === 'search') {
      const d = drawerAt(s.i, s.j); if (!d || d.open) continue;
      d.open = true; noises.push({ i: s.i, j: s.j, v: 1, who: 'drawer' }); hiss(0.25, 0.3, 900, 'bandpass', s.x, 0, 3); ring(s.x, s.y);
      if (d.has === 'key') { G.keys++; keyFound(); tone('sine', 1320, 1320, 0.5, 0.25, s.x); tone('sine', 1980, 1980, 0.7, 0.18, s.x, 0.12); say(s.name + ' finds a key in a drawer!', 3); }
      else if (d.has === 'bottle') { if (s.bottles < 2) s.bottles++; else G.items.push({ t: 'bottle', i: s.i, j: s.j }); say(s.name + ' finds a bottle in a drawer.', 3); }
      else say(s.name + ' searches a drawer. Nothing.', 2.5);
      d.has = null; hud(); await sleep(1100);
    } else if (a === 'fuse' && s.i === FUSE[0] && s.j === FUSE[1] && G.fuse <= 0) {
      G.fuse = 3; noises.push({ i: s.i, j: s.j, v: 5, who: 'fuse' }); G.noise = Math.min(12, G.noise + 2); tone('square', 60, 60, 0.4, 0.3, s.x); hiss(0.3, 0.6, 3000, 'highpass', s.x); ring(s.x, s.y, true);
      say(s.name + ' throws the fuse. The hallway and the foyer light up. Loud.', 3.5); hud(); await sleep(1500);
    } else if (a === 'event' && happenNear(s.i, s.j)) {
      noises.push(...await takeHappen(s));
    } else if (a === 'radio' && radioReach(s.i, s.j)) {
      G.radio.left = 3; G.radio.uses--; say(s.name + ' switches on the radio in the ' + room(px(RADIO[0]), py(RADIO[1])) + '.', 3); await sleep(900);
    }
  }
  if (G.music && G.music.left > 0) { const x = px(G.music.i), y = py(G.music.j); for (const [f, at] of [[1318, 0], [1175, 0.3], [988, 0.6], [880, 0.9]]) tone('sine', f, f * 0.98, 0.5, 0.05, x, at); ring(x, y, true); noises.push({ i: G.music.i, j: G.music.j, v: 3, who: 'music' }); if (--G.music.left <= 0) G.music = null; }
  if (G.radio.left > 0) { const x = px(RADIO[0]), y = py(RADIO[1]); for (const at of [0, 0.25, 0.5]) tone('square', 300 + Math.random() * 400, 200, 0.18, 0.06, x, at); ring(x, y, true); noises.push({ i: RADIO[0], j: RADIO[1], v: 3, who: 'radio' }); G.radio.left--; }
  hud(); await sleep(350);
  for (const [m, who] of [[G.lis, 'The Listener'], [G.sta, 'The Stalker']]) if (catchCheck(m, who)) await sleep(2200);
  // a living friend beside a body brings that survivor back
  for (const g of G.surv.filter(s => s.ghost)) {
    if (!g.body) continue; const near = bfs(g.body[0], g.body[1], 3).dist, by = G.surv.find(s => s.alive && near[key(s.i, s.j)] <= (s.name === 'Mom' ? 3 : 1));
    if (!by || !g.ghost || !g.body) continue;
    if (G.candles <= 0) { if (!g.toldNoCandle) { say('No candles left. ' + g.name + ' cannot come back.', 3); g.toldNoCandle = true; } continue; }
    G.candles--; g.ghost = false; g.alive = true; g.torch = true; g.i = g.body[0]; g.j = g.body[1]; g.x = px(g.i); g.y = py(g.j); g.body = null; g.ang = by.ang;
    for (const [f, at] of [[440, 0], [523.3, 0.16], [659.3, 0.32], [880, 0.5]]) tone('sine', f, f, 1.1, 0.16, g.x, at);
    ring(g.x, g.y); say(by.name + ' brought ' + g.name + ' back. ' + (G.candles ? G.candles + (G.candles === 1 ? ' candle' : ' candles') + ' left.' : 'That was the last candle.'), 4); hud(); await sleep(1700);
  }
  for (const g of G.surv.filter(s => s.ghost && (s.plan.knock || s.plan.power === 'knock') && s.knocks > 0)) {
    g.knocks--;
    for (const at of [0, 0.22, 0.44]) { tone('sine', 170, 70, 0.14, 0.9, g.x, at); hiss(0.05, 0.25, 500, 'lowpass', g.x, at); }
    ring(g.x, g.y, true); noises.push({ i: g.i, j: g.j, v: 1.5, who: 'knock' }); G.noise = Math.min(12, G.noise + 1);
    say(g.name + ' knocks in the ' + room(g.x, g.y) + '. Something heard it.', 4); hud(); await sleep(1700);
  }
  // ghosts: Flicker lights two squares each way around the ghost until the round ends
  G.flick = [];
  for (const g of G.surv.filter(q => q.ghost && q.plan.power === 'flicker' && q.knocks > 0 && flickOk(q.i, q.j))) {
    g.knocks--; G.flares.push({ i: g.i, j: g.j, left: 1, r: 2, cold: 1 }); G.flick.push(key(g.i, g.j));
    for (const at of [0, 0.12, 0.3]) hiss(0.05, 0.3, 3000, 'bandpass', g.x, at);
    say('The lights flicker on around ' + g.name + ' in the ' + room(g.x, g.y) + '.', 3.5); hud(); await sleep(1500);
  }
  // signature moves: they change the house, and the creatures react to the house
  for (const s of movers) {
    const g = sigOf(s); if (!g || g.t === 'hush' || !g.at || !sigOk(g.from || s.name, s.i, s.j, g.at[0], g.at[1])) continue;
    const [ti, tj] = g.at, tx = px(ti), ty = py(tj); s.charges--;
    if (g.t === 'flare') {
      G.flares.push({ i: ti, j: tj, left: 2, r: 2, sig: 1 }); tone('sawtooth', 180, 900, 0.5, 0.12, tx); hiss(0.6, 0.25, 2400, 'highpass', tx);
      ring(tx, ty); noises.push({ i: ti, j: tj, v: 3, who: 'flare' }); G.noise = Math.min(12, G.noise + 1);
      say(s.name + ' lights a flare in the ' + room(tx, ty) + '.', 3);
    } else if (g.t === 'decoy') {
      for (const at of [0, 0.3, 0.6, 0.9]) tone('square', 1500, 1500, 0.05, 0.12, tx, at);
      ring(tx, ty, true); noises.push({ i: ti, j: tj, v: 6, who: 'decoy' }); G.noise = Math.min(12, G.noise + 1);
      say('Something starts ticking in the ' + room(tx, ty) + '.', 3);
    } else if (g.t === 'slam') {
      G.blocks.push({ i: ti, j: tj, left: 3 }); tone('sine', 110, 40, 0.3, 1.0, tx); hiss(0.12, 0.9, 400, 'lowpass', tx);
      ring(tx, ty, true); noises.push({ i: ti, j: tj, v: 3, who: 'slam' }); G.noise = Math.min(12, G.noise + 1);
      say(s.name + ' slams a barricade into place. Nothing gets through.', 3);
    }
    hud(); await sleep(1500);
  }
  // 2. hiding and throwing
  for (const s of movers) if (s.alive && s.plan.hide && HIDES[key(s.i, s.j)]) { s.hidden = true; s.torch = false; }
  for (const s of movers) if (s.alive && s.plan.throwAt && s.bottles > 0 && !s.hidden && canThrow(s.i, s.j, s.plan.throwAt[0], s.plan.throwAt[1])) {
    s.bottles--; const [ti, tj] = s.plan.throwAt, fx = { x: s.x, y: s.y, x0: s.x, y0: s.y, x1: px(ti), y1: py(tj), t: 0 }; G.fx.push(fx);
    hiss(0.35, 0.1, 1200, 'bandpass', s.x, 0, 2); await sleep(420); G.fx = G.fx.filter(f => f !== fx);
    sfx.smash(px(ti)); ring(px(ti), py(tj), true); noises.push({ i: ti, j: tj, v: 5, who: 'glass' }); G.noise = Math.min(12, G.noise + 2);
    say('Glass breaks in the ' + room(px(ti), py(tj)) + '.', 3); hud(); await sleep(1500);
  }
  if (G.event && G.event.t === 'slam') {
    const d = DOORS[G.event.door ?? (Math.random() * DOORS.length | 0)]; tone('sine', 120, 38, 0.3, 1.0, px(d[0])); hiss(0.12, 0.9, 400, 'lowpass', px(d[0])); ring(px(d[0]), py(d[1]), true);
    noises.push({ i: d[0], j: d[1], v: 3, who: 'door' }); G.noise = Math.min(12, G.noise + 1); say('A door slams near the ' + room(px(d[0]), py(d[1]) - 20) + '.', 3); hud(); await sleep(1300);
  }
  // 3. the Listener goes to the loudest thing it heard
  const L = G.lis, alive = () => G.surv.filter(s => s.alive);
  let target = null;
  if (noises.length) { noises.sort((a, b) => b.v - a.v || (Math.hypot(a.i - L.i, a.j - L.j) - Math.hypot(b.i - L.i, b.j - L.j))); target = noises[0]; L.heard = [target.i, target.j]; }
  else {
    const near = alive().filter(s => !s.hidden).map(s => ({ s, d: bfs(L.i, L.j, 1).dist[key(s.i, s.j)] })).filter(o => o.d !== undefined).sort((a, b) => a.d - b.d)[0];
    if (near) target = { i: near.s.i, j: near.s.j }; else if (L.heard) target = { i: L.heard[0], j: L.heard[1] };
  }
  const lsp = (G.noise >= 8 ? 3 : 2) + (G.hx.rush === G.round ? 1 : 0); // survivors move 1 quietly or 3 loud, so a 3-4 square Listener left no escape
  if (target) {
    const b = bfs(L.i, L.j, 60), p = (key(target.i, target.j) in b.dist) ? pathTo(b, target.i, target.j) : [];
    const lured = target.who === 'knock'; if (p.length > 1) say(lured ? 'The Listener crawls toward the knocking.' : 'Something crawls through the ' + room(L.x, L.y) + '.', 3.5);
    if (p.length > 1 && LAYER.breath) { listenerBreath('moving', 0.9, L.x); breathT = 7; }
    for (let k = 1; k < p.length && k <= lsp; k++) { if (lured) L.show = 1.6; sfx.scratch(px(p[k][0])); await glide(L, p[k][0], p[k][1], 330); await sleep(130); if (catchCheck(L, 'The Listener')) { await sleep(2200); break; } }
    if (L.heard && L.i === L.heard[0] && L.j === L.heard[1]) L.heard = null;
  } else { sfx.croak(L.x, 0.35); say('It is listening.', 2.5); await sleep(900); }
  await sleep(400);
  // 4. the Stalker walks, unless a torch held it when the round began to turn
  // light holds it for two rounds in a row at most; the third, it pushes through and lunges
  const S = G.sta, lit = litByAny(S.x, S.y); S.frozen = lit && (S.held || 0) < 2; S.held = S.frozen ? (S.held || 0) + 1 : 0;
  const lunge = lit && !S.frozen;
  if (S.frozen) { say(S.held === 2 ? 'The Stalker strains against the light. It will not hold much longer.' : 'A light is on the Stalker. It does not move.', 3); await sleep(1500); }
  else {
    if (lunge) { say('The Stalker pushes through the light!', 3); sfx.croak(S.x, 0.5); await sleep(900); }
    const b = bfs(S.i, S.j, 60), prey = alive().filter(s => !s.hidden && key(s.i, s.j) in b.dist).sort((a, c) => b.dist[key(a.i, a.j)] - b.dist[key(c.i, c.j)])[0];
    if (prey) {
      const p = pathTo(b, prey.i, prey.j), ssp = (lunge || G.noise >= 6 ? 2 : 1) + (G.hx.rush === G.round ? 1 : 0);
      say('A floorboard creaks in the ' + room(S.x, S.y) + '.', 3);
      for (let k = 1; k < p.length && k <= ssp; k++) { sfx.creak(px(p[k][0])); await sleep(520); await glide(S, p[k][0], p[k][1], 420); await sleep(380); if (catchCheck(S, 'The Stalker')) { await sleep(2200); break; } }
    }
  }
  // 5. end of round
  await sleep(700);
  const left = alive();
  if (!left.length) return finish('NO ONE GOT OUT', 'The house keeps you all. You lasted ' + G.round + ' rounds.');
  if (G.keys >= G.need && left.every(inExit)) return finish(left.length === G.surv.length ? 'EVERYONE GOT OUT' : left.length + ' OF ' + G.surv.length + ' GOT OUT', 'The door gave way on round ' + G.round + '.');
  if (G.keys >= G.need) say('You have the keys you need. Get everyone to the front door.', 4);
  // the draft only blew the torches out for its own round
  if (G.hx.draft === G.round) for (const s of G.surv) if (s.alive && !s.hidden) s.torch = !!s.plan.torch;
  if (G.fuse > 0 && --G.fuse === 0) say('The fuse blows. The lights go out.', 3);
  // haunts come back slowly: one every second round, up to two (keys can push it to three)
  G.lastChill = G.chilled || []; G.lastFlick = G.flick || [];
  if (G.round % 2 === 0) for (const q of G.surv) if (q.ghost && q.knocks < 2) q.knocks++;
  for (const f of G.flares) f.left--; for (const b of G.blocks) b.left--;
  G.flares = G.flares.filter(f => f.left > 0); G.blocks = G.blocks.filter(b => b.left > 0);
  G.noise = Math.max(0, G.noise - 1); G.round++; G.cur = 0; rollEvent(); hud();
  await sleep(1200); startTurn();
}
function finish(title, text) {
  if (window.NET && NET.onFinish) NET.onFinish(title, text);
  G.phase = 'end'; $('cover').style.display = 'flex'; $('ctitle').textContent = title; $('ctitle').style.color = '#d6cfba'; $('ctext').textContent = text; $('tip').textContent = tip(); $('go').textContent = 'PLAY AGAIN'; buttons();
}

// ---------------------------------------------------------------- draw
// the darkness is drawn small and stretched: the stretch gives the soft edge that a blur filter would, at a fraction of the cost
const DS = 1 / 3, dark = document.createElement('canvas'); dark.width = Math.ceil(cv.width * DS); dark.height = Math.ceil(cv.height * DS); const dx = dark.getContext('2d');
// the TV fills the whole screen, whatever its shape: the canvas takes the screen's proportions, and the house is
// zoomed so it fills the screen, trimming only the dark yard around it (never showing past the edge of the picture)
function fitTV() {
  if (window.ROLE !== 'tv') return;
  const aspect = Math.max(16 / 9, Math.min(1280 / 660, innerWidth / Math.max(1, innerHeight))); // wider than this would cut off rooms
  const w = Math.round(900 * aspect); if (cv.width !== w) { cv.width = w; cv.height = 900; dark.width = Math.ceil(cv.width * DS); dark.height = Math.ceil(cv.height * DS); }
  SCL = Math.max(Math.min(cv.width / 1150, cv.height / 660), cv.width / 1280, cv.height / 720);
}
fitTV(); addEventListener('resize', fitTV);
const grain = document.createElement('canvas'); grain.width = grain.height = 256;
{ const g = grain.getContext('2d'), id = g.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); }
function world(c, f = 1) { const k = cam.z * SCL * f; c.setTransform(k, 0, 0, k, cv.width * f / 2 - cam.x * k, cv.height * f / 2 - cam.y * k); }
function sprite(im, x, y, rot, size, alpha) { if (!im.complete || !im.naturalWidth) return; ctx.save(); ctx.translate(x, y); ctx.rotate(rot + Math.PI / 2); if (alpha !== undefined) ctx.globalAlpha *= alpha; ctx.drawImage(im, -size / 2, -size / 2, size, size); ctx.restore(); }
function poly(c, pts) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); }
function monsters() { const L = G.lis, S = G.sta; sprite(img.listener, L.x, L.y, L.rot, 100); sprite(img.stalker, S.x + (S.frozen ? (Math.random() - 0.5) : 0), S.y, S.rot, 84); }
const PHONEV = window.ROLE === 'phone';
let grainPat = null, vgCache = null;
function draw(dt) {
  tclock += dt; cam.x += (camTo.x - cam.x) * Math.min(1, dt * 5); cam.y += (camTo.y - cam.y) * Math.min(1, dt * 5); cam.z += (camTo.z - cam.z) * Math.min(1, dt * 5);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!G) return;
  world(ctx);
  if (img.house.complete && img.house.naturalWidth) { ctx.drawImage(img.house, 0, 0, 1280, 720); if (img.house_walls.complete && img.house_walls.naturalWidth) for (const { box: [x, y, w, h] } of closedDoors) ctx.drawImage(img.house_walls, x, y, w + 1, h + 1, x, y, w + 1, h + 1); }
  const plan = G.phase === 'plan', me = plan ? cur() : null;
  for (const s of G.surv) { if (!s.alive) continue; if (plan && s !== me && !sees(me, s.x, s.y) && Math.hypot(s.x - me.x, s.y - me.y) > (me.ghost ? 100 : 60)) continue; sprite(img[s.name.toLowerCase()], s.x, s.y, s.ang, 58, s.hidden ? 0.3 : 1); }
  // darkness with torch beams cut out
  world(dx, DS); dx.globalCompositeOperation = 'source-over'; dx.save(); dx.setTransform(1, 0, 0, 1, 0, 0); dx.clearRect(0, 0, dark.width, dark.height); dx.fillStyle = plan ? (PHONEV ? 'rgba(2,4,6,0.74)' : 'rgba(2,4,6,0.9)') : 'rgba(2,4,6,0.86)'; dx.fillRect(0, 0, dark.width, dark.height); dx.restore();
  dx.globalCompositeOperation = 'destination-out';
  const cones = [];
  for (const s of G.surv) {
    if ((plan && s !== me) || (!s.alive && !plan)) continue;
    const gr = s.alive ? (plan && PHONEV ? 95 : 36) : 110, g0 = dx.createRadialGradient(s.x, s.y, 2, s.x, s.y, gr); g0.addColorStop(0, 'rgba(0,0,0,0.5)'); g0.addColorStop(1, 'rgba(0,0,0,0)'); dx.fillStyle = g0; dx.fillRect(s.x - gr, s.y - gr, gr * 2, gr * 2);
    if (!s.alive || !s.torch || s.hidden) continue;
    const fl = 0.86 + 0.14 * Math.sin(tclock * 31 + s.flick) * Math.sin(tclock * 7.3 + s.flick) - ((G.event && G.event.t === 'flicker' && Math.random() < 0.08) ? 0.5 : 0);
    const ox = s.x + Math.cos(s.ang) * 22, oy = s.y + Math.sin(s.ang) * 22, pts = cone(occ(ox, oy) ? s.x : ox, occ(ox, oy) ? s.y : oy, s.ang, SPREAD, reach());
    const g = dx.createRadialGradient(s.x, s.y, 6, s.x, s.y, reach()); g.addColorStop(0, `rgba(0,0,0,${fl})`); g.addColorStop(0.55, `rgba(0,0,0,${fl * 0.8})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    dx.fillStyle = g; poly(dx, pts); dx.fill(); cones.push({ s, pts, fl });
  }
  if (G.fuse > 0) { dx.fillStyle = 'rgba(0,0,0,0.8)'; for (const [x, y, w, h] of FUSE_RECTS) dx.fillRect(x, y, w, h); }
  for (const f of G.flares) { const x = px(f.i), y = py(f.j), R = T * ((f.r || 1) + 1.2), g = dx.createRadialGradient(x, y, 10, x, y, R); g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(0.6, 'rgba(0,0,0,0.8)'); g.addColorStop(1, 'rgba(0,0,0,0)'); dx.fillStyle = g; dx.fillRect(x - R, y - R, R * 2, R * 2); }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium'; ctx.drawImage(dark, 0, 0, cv.width, cv.height); ctx.imageSmoothingQuality = 'high'; world(ctx);
  // the way out: the front door is always marked, and glows once the team has the keys it needs
  { const x0 = px(8) - T / 2, x1 = px(15) + T / 2, y0 = py(10) - T / 2, y1 = py(ROWS - 1) + T / 2, ready = G.keys >= G.need, k = ready ? 0.55 + 0.35 * Math.sin(tclock * 3) : 0.45;
    ctx.save(); ctx.strokeStyle = `rgba(127,208,122,${k})`; ctx.lineWidth = plan ? 2 : 3; ctx.setLineDash([10, 8]); ctx.strokeRect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6); ctx.setLineDash([]);
    ctx.fillStyle = `rgba(127,208,122,${Math.min(1, k + 0.3)})`; ctx.font = `600 ${plan ? 12 : 18}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'center'; const lt = ready ? 'FRONT DOOR: GET EVERYONE HERE' : 'FRONT DOOR', lw = ctx.measureText(lt).width + 16, lh = plan ? 18 : 26; ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect((x0 + x1) / 2 - lw / 2, y0 + 8, lw, lh); ctx.fillStyle = `rgba(127,208,122,${Math.min(1, k + 0.3)})`; ctx.fillText(lt, (x0 + x1) / 2, y0 + 8 + lh * 0.72); ctx.restore(); }
  if (G.sealed) { const x = OX + 18.5 * T, y = OY - T / 2 - 20, w = 1190 - x, h = OY + 6.5 * T - y; ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#4a3420'; ctx.lineWidth = 9; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(x + 10, y + 60 + k * 90); ctx.lineTo(x + w - 10, y + 30 + k * 90); ctx.stroke(); } ctx.fillStyle = 'rgba(214,207,186,0.6)'; ctx.font = "600 18px 'IBM Plex Mono', monospace"; ctx.textAlign = 'center'; ctx.fillText('BOARDED UP', x + w / 2, y + h / 2 + 6); }
  // on a phone the rooms show faintly through the dark while you plan, so walls and doorways can be read
  if (plan && PHONEV && img.house.complete && img.house.naturalWidth) { ctx.save(); ctx.globalAlpha = 0.2; ctx.drawImage(img.house, 0, 0, 1280, 720); ctx.restore(); }
  for (const f of G.flares) { const x = px(f.i), y = py(f.j), r = (f.r || 1) + 0.5, c = f.cold ? '150,190,255' : '255,120,80'; ctx.save(); ctx.beginPath(); ctx.rect(x - T * r, y - T * r, T * r * 2, T * r * 2); ctx.clip(); monsters(); ctx.restore(); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(x, y, 4, x, y, T * (r + 0.5)); g.addColorStop(0, 'rgba(' + c + ',0.28)'); g.addColorStop(1, 'rgba(' + c + ',0)'); ctx.fillStyle = g; ctx.fillRect(x - T * (r + 0.5), y - T * (r + 0.5), T * (r + 0.5) * 2, T * (r + 0.5) * 2); ctx.globalCompositeOperation = 'source-over'; }
  for (const b of G.blocks) { const x = px(b.i), y = py(b.j); ctx.save(); ctx.translate(x, y); ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 6; ctx.lineCap = 'round'; for (const a of [0.6, -0.6]) { ctx.save(); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(16, 0); ctx.stroke(); ctx.restore(); } ctx.restore(); }
  // creatures only exist on screen where a beam touches them (or for a moment after they take someone)
  for (const c of cones) { ctx.save(); poly(ctx, c.pts); ctx.clip(); ctx.globalAlpha = Math.min(1, c.fl); monsters(); const f = ctx.createRadialGradient(c.s.x, c.s.y, reach() * 0.45, c.s.x, c.s.y, reach()); f.addColorStop(0, 'rgba(2,4,6,0)'); f.addColorStop(1, 'rgba(2,4,6,0.6)'); ctx.globalAlpha = 1; ctx.fillStyle = f; ctx.fillRect(c.s.x - 400, c.s.y - 400, 800, 800); ctx.restore(); }
  if (G.fx && G.hx.seeAll >= G.round) { ctx.save(); ctx.globalAlpha = 0.75; monsters(); ctx.restore(); }
  for (const m of [G.lis, G.sta]) if (m.show > 0) { m.show -= dt; ctx.save(); ctx.globalAlpha = Math.min(1, m.show); sprite(m === G.lis ? img.listener : img.stalker, m.x, m.y, m.rot, m === G.lis ? 100 : 84); ctx.restore(); }
  for (const c of cones) { ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(c.s.x, c.s.y, 4, c.s.x, c.s.y, reach()); g.addColorStop(0, `rgba(255,214,150,${0.09 * c.fl})`); g.addColorStop(1, 'rgba(255,214,150,0)'); ctx.fillStyle = g; poly(ctx, c.pts); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
  // things you can use: marked clearly, but only where a torch reaches or right beside you
  {
    const sc = plan ? 1 : 1.6, pulse = 0.5 + 0.5 * Math.sin(tclock * 3), lab = (t, x, y, col) => { ctx.font = `600 ${plan ? 7 : 12}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillText(t, x + 0.7, y + 0.7); ctx.fillStyle = col; ctx.fillText(t, x, y); };
    for (const k in HIDES) {
      const [i, j] = k.split(',').map(Number), x = px(i), y = py(j), r = 15, c = 6, taken = G.surv.some(s => s.hidden && s.i === i && s.j === j), nr = s => s.alive && Math.hypot(s.x - x, s.y - y) < 44;
      if (!(plan ? (sees(me, x, y) || nr(me)) : G.surv.some(s => sees(s, x, y) || nr(s)))) continue;
      ctx.strokeStyle = taken ? 'rgba(79,179,189,0.35)' : 'rgba(79,179,189,0.85)'; ctx.lineWidth = 2; ctx.beginPath();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x + a * r, y + b * (r - c)); ctx.lineTo(x + a * r, y + b * r); ctx.lineTo(x + a * (r - c), y + b * r); }
      ctx.stroke(); lab(taken ? 'TAKEN' : 'HIDE', x, y + r + (plan ? 9 : 14), 'rgba(79,179,189,0.95)');
    }
    for (const it of G.items) {
      const x = px(it.i), y = py(it.j), near = s => s.alive && Math.hypot(s.x - x, s.y - y) < 44, lit = inFlare(x, y) || (plan ? (sees(me, x, y) || near(me)) : G.surv.some(s => sees(s, x, y) || near(s)));
      if (!lit) continue;
      ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc); ctx.globalAlpha = lit ? 1 : 0.7;
      const col = it.t === 'key' ? '226,192,99' : '132,196,120';
      const h = ctx.createRadialGradient(0, 0, 2, 0, 0, 17); h.addColorStop(0, `rgba(${col},${0.3 + 0.2 * pulse})`); h.addColorStop(1, `rgba(${col},0)`); ctx.fillStyle = h; ctx.beginPath(); ctx.arc(0, 0, 17, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(${col},${0.5 + 0.4 * pulse})`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, 11 + pulse * 1.5, 0, 7); ctx.stroke();
      ctx.lineWidth = 2; ctx.lineCap = 'round';
      if (it.t === 'key') { ctx.strokeStyle = '#f0d27a'; ctx.beginPath(); ctx.arc(-4, 0, 3.4, 0, 7); ctx.moveTo(-0.6, 0); ctx.lineTo(7, 0); ctx.moveTo(4, 0); ctx.lineTo(4, 3.4); ctx.moveTo(7, 0); ctx.lineTo(7, 3); ctx.stroke(); }
      else { ctx.fillStyle = '#7fbf74'; ctx.beginPath(); ctx.moveTo(-3.2, 7); ctx.lineTo(-3.2, -1); ctx.lineTo(-1.2, -3.5); ctx.lineTo(-1.2, -8); ctx.lineTo(1.2, -8); ctx.lineTo(1.2, -3.5); ctx.lineTo(3.2, -1); ctx.lineTo(3.2, 7); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(-1.9, -0.5, 1.1, 5); }
      ctx.restore();
      lab(it.t === 'key' ? 'KEY' : 'BOTTLE', x, y + 17 * sc + (plan ? 3 : 6), `rgba(${col},0.95)`);
    }
    // drawers, the fuse box and the radio: shown where a torch reaches or right beside you, like hiding places
    const seen = (x, y) => inFlare(x, y) || inFuse(x, y) || (plan ? (sees(me, x, y) || Math.hypot(me.x - x, me.y - y) < 44) : G.surv.some(s => s.alive && (sees(s, x, y) || Math.hypot(s.x - x, s.y - y) < 44)));
    for (const d of G.drawers) {
      const x = px(d.i), y = py(d.j); if (!seen(x, y)) continue;
      ctx.strokeStyle = d.open ? 'rgba(200,170,120,0.3)' : 'rgba(214,180,120,0.85)'; ctx.lineWidth = 1.6; ctx.strokeRect(x - 11, y - 8, 22, 16); ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(x - 2, y - 5, 4, 2); ctx.fillRect(x - 2, y + 3, 4, 2);
      lab(d.open ? 'EMPTY' : 'DRAWER', x, y + 18 + (plan ? 0 : 4), d.open ? 'rgba(200,170,120,0.5)' : 'rgba(214,180,120,0.95)');
    }
    { const x = px(FUSE[0]), y = py(FUSE[1]); if (seen(x, y)) { ctx.strokeStyle = G.fuse > 0 ? '#f3d36b' : 'rgba(243,211,107,0.8)'; ctx.lineWidth = 1.8; ctx.strokeRect(x - 9, y - 12, 18, 24); ctx.beginPath(); ctx.moveTo(x + 2, y - 8); ctx.lineTo(x - 3, y + 1); ctx.lineTo(x + 3, y + 1); ctx.lineTo(x - 2, y + 9); ctx.stroke(); lab('FUSE BOX', x, y + 22 + (plan ? 0 : 4), 'rgba(243,211,107,0.95)'); } }
    { const x = px(RADIO[0]), y = py(RADIO[1]), on = G.radio.left > 0; if (seen(x, y) || on) { ctx.strokeStyle = on ? '#9fd3ff' : 'rgba(159,211,255,0.8)'; ctx.lineWidth = 1.8; ctx.strokeRect(x - 12, y - 7, 24, 15); ctx.beginPath(); ctx.arc(x - 4, y + 0.5, 4, 0, 7); ctx.moveTo(x + 4, y - 3); ctx.lineTo(x + 9, y - 3); ctx.moveTo(x + 4, y + 1); ctx.lineTo(x + 9, y + 1); ctx.moveTo(x - 8, y - 7); ctx.lineTo(x - 2, y - 14); ctx.stroke(); lab(on ? 'RADIO ON' : G.radio.uses ? 'RADIO' : 'RADIO (DEAD)', x, y + 20 + (plan ? 0 : 4), 'rgba(159,211,255,0.95)'); } }
    // the event of the moment: always marked, wherever it is, so nobody misses it
    if (G.happen) { const x = px(G.happen.i), y = py(G.happen.j), r = 14 + pulse * 5; ctx.strokeStyle = `rgba(235,120,220,${0.6 + 0.4 * pulse})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, r + 9, 0, 7); ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = '#eb78dc'; ctx.font = `700 ${plan ? 14 : 20}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'center'; ctx.fillText('!', x, y + (plan ? 5 : 7)); lab(HAPPEN[G.happen.t].name, x, y + r + (plan ? 12 : 18), 'rgba(235,120,220,0.95)'); }
    for (const d of G.drawers) if (d.shown && !d.open) { const x = px(d.i), y = py(d.j); ctx.strokeStyle = `rgba(240,210,122,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 16, 0, 7); ctx.stroke(); lab('KEY INSIDE', x, y - 20, 'rgba(240,210,122,0.95)'); }
    if (G.music) { const x = px(G.music.i), y = py(G.music.j); lab('♪ MUSIC BOX', x, y + 4, `rgba(235,120,220,${0.6 + 0.4 * pulse})`); }
    // loose boards are always faintly marked: you can plan around them
    for (const [i, j] of G.creaks) { const x = px(i), y = py(j); ctx.strokeStyle = 'rgba(214,120,80,0.45)'; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]); for (const o of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(x - 12, y + o); ctx.lineTo(x + 12, y + o + 2); ctx.stroke(); } ctx.setLineDash([]); }
    // the fallen: where the body lies, and the ghost itself
    for (const g of G.surv) {
      if (!g.ghost) continue;
      const x = px(g.body[0]), y = py(g.body[1]);
      ctx.strokeStyle = g.color; ctx.globalAlpha = 0.55 + 0.35 * pulse; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 13 * sc, 0, 7); ctx.moveTo(x, y - 7 * sc); ctx.lineTo(x, y + 7 * sc); ctx.moveTo(x - 7 * sc, y); ctx.lineTo(x + 7 * sc, y); ctx.stroke(); ctx.globalAlpha = 1;
      lab('REVIVE ' + g.name.toUpperCase(), x, y - 17 * sc, g.color);
      if (!plan || g === me) sprite(img[g.name.toLowerCase()], g.x, g.y + Math.sin(tclock * 2 + g.flick) * 2, g.ang, 58, 0.38);
    }
    // a ghost sees creatures that are near it; the Lookout always knows where the Listener is
    if (plan && me.ghost) for (const m of [G.lis, G.sta]) if (Math.hypot(m.x - me.x, m.y - me.y) < 170) { ctx.save(); ctx.globalAlpha = 0.85; sprite(m === G.lis ? img.listener : img.stalker, m.x, m.y, m.rot, m === G.lis ? 100 : 84); ctx.restore(); }
    // the Lookout sees any creature within three squares, even in the dark
    if (plan && me.alive && me.name === 'Dad') for (const m of [G.lis, G.sta]) if (Math.hypot(m.x - me.x, m.y - me.y) < T * 3.3) { ctx.save(); ctx.globalAlpha = 0.85; sprite(m === G.lis ? img.listener : img.stalker, m.x, m.y, m.rot, m === G.lis ? 100 : 84); ctx.restore(); ctx.strokeStyle = `rgba(217,85,58,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(m.x, m.y, 22 + pulse * 4, 0, 7); ctx.stroke(); }
  }
  // planning marks
  if (plan && window.PUI) PUI.marks(ctx, me, tclock);
  else if (plan) {
    const p = me.plan, b = me.reachB;
    if (G.mode === 'move') for (const k in b.dist) { const [i, j] = k.split(',').map(Number), d = b.dist[k], q = me.ghost || d <= quiet(me); ctx.fillStyle = q ? 'rgba(214,207,186,0.75)' : 'rgba(215,154,58,0.8)'; ctx.beginPath(); ctx.arc(px(i), py(j), q ? 4 : 5.5, 0, 7); ctx.fill(); }
    if (p.picked) {
      ctx.strokeStyle = me.color; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.beginPath(); p.path.forEach(([i, j], n) => n ? ctx.lineTo(px(i), py(j)) : ctx.moveTo(px(i), py(j))); ctx.stroke(); ctx.setLineDash([]);
      const x = px(p.i), y = py(p.j); ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.stroke();
      if (p.torch && !p.hide && !me.ghost) { ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 90, p.ang - SPREAD, p.ang + SPREAD); ctx.closePath(); ctx.stroke(); ctx.globalAlpha = 1; }
      if (G.mode === 'throw') {
        ctx.strokeStyle = 'rgba(217,85,58,0.7)'; ctx.beginPath(); ctx.arc(x, y, 4.3 * T, 0, 7); ctx.stroke();
        // every square the bottle can land on
        ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(232,150,120,0.55)'; ctx.fillStyle = 'rgba(217,85,58,0.06)';
        for (let i = p.i - 5; i <= p.i + 5; i++) for (let j = p.j - 5; j <= p.j + 5; j++) { const d = Math.hypot(i - p.i, j - p.j); if (d < 1 || d > 4.3 || !walk(i, j)) continue; ctx.fillRect(px(i) - T / 2 + 3, py(j) - T / 2 + 3, T - 6, T - 6); ctx.strokeRect(px(i) - T / 2 + 3, py(j) - T / 2 + 3, T - 6, T - 6); }
        ctx.setLineDash([]); ctx.lineWidth = 2; ctx.strokeStyle = me.color;
      }
      if (p.throwAt) { const tx = px(p.throwAt[0]), ty = py(p.throwAt[1]); ctx.strokeStyle = '#d9553a'; ctx.beginPath(); ctx.moveTo(tx - 8, ty - 8); ctx.lineTo(tx + 8, ty + 8); ctx.moveTo(tx + 8, ty - 8); ctx.lineTo(tx - 8, ty + 8); ctx.stroke(); }
    }
  }
  // sound made visible, thrown bottles, name tags
  for (const r of G.rings) { r.t += dt; const k = r.t / 1.6; ctx.strokeStyle = `rgba(217,85,58,${Math.max(0, 0.8 - k)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(r.x, r.y, (r.big ? 150 : 70) * k + 6, 0, 7); ctx.stroke(); }
  G.rings = G.rings.filter(r => r.t < 1.6);
  for (const q of G.pings || []) { q.t += dt; const k = (q.t % 1.2) / 1.2, a = Math.max(0, 1 - q.t / 4); ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = q.color; ctx.lineWidth = plan ? 2 : 4; ctx.beginPath(); ctx.arc(q.x, q.y, T * 0.45, 0, 7); ctx.stroke(); ctx.globalAlpha = a * (1 - k); ctx.beginPath(); ctx.arc(q.x, q.y, T * (0.45 + k * 1.2), 0, 7); ctx.stroke(); ctx.globalAlpha = a; ctx.fillStyle = q.color; ctx.font = `600 ${plan ? 10 : 18}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'center'; ctx.fillText(q.name.toUpperCase() + ': HERE', q.x, q.y - T * 0.75); ctx.restore(); }
  if (G.pings) G.pings = G.pings.filter(q => q.t < 4);
  for (const f of G.fx) { f.t += dt / 0.42; const k = Math.min(1, f.t); ctx.fillStyle = '#9fc08f'; ctx.beginPath(); ctx.arc(f.x0 + (f.x1 - f.x0) * k, f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 40, 4, 0, 7); ctx.fill(); }
  ctx.font = `600 ${plan ? 9 : 20}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'center';
  for (const s of G.surv) { if (plan && s !== me) continue; ctx.fillStyle = s.alive ? s.color : 'rgba(160,160,150,0.5)'; ctx.fillText(s.alive ? s.name.toUpperCase() + (s.hidden ? ' (hidden)' : '') : s.name.toUpperCase() + ' (ghost)', s.x, s.y + (plan ? 30 : 38)); }
  // grain, vignette, flash
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.11; ctx.globalCompositeOperation = 'overlay';
  // grain: one fill with a repeating pattern, shifted at random, instead of a drawImage per tile
  if (!grainPat) grainPat = ctx.createPattern(grain, 'repeat'); const ox = Math.random() * 256 | 0, oy = Math.random() * 256 | 0; ctx.translate(-ox, -oy); ctx.fillStyle = grainPat; ctx.fillRect(0, 0, cv.width + 256, cv.height + 256); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  // the vignette only changes when the screen size does
  if (!vgCache || vgCache.w !== cv.width || vgCache.h !== cv.height) { const vg = ctx.createRadialGradient(cv.width / 2, cv.height / 2, cv.height * 0.4, cv.width / 2, cv.height / 2, cv.height * 0.9); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.7)'); vgCache = { w: cv.width, h: cv.height, g: vg }; } ctx.fillStyle = vgCache.g; ctx.fillRect(0, 0, cv.width, cv.height);
  if (G.pulse > 0) { const pg = ctx.createRadialGradient(cv.width / 2, cv.height / 2, cv.height * 0.32, cv.width / 2, cv.height / 2, cv.height * 0.85); pg.addColorStop(0, 'rgba(150,12,8,0)'); pg.addColorStop(1, `rgba(150,12,8,${G.pulse * 0.55})`); ctx.fillStyle = pg; ctx.fillRect(0, 0, cv.width, cv.height); G.pulse -= dt * 1.6; }
  if (G.flash > 0) { ctx.fillStyle = `rgba(120,10,6,${G.flash * 0.5})`; ctx.fillRect(0, 0, cv.width, cv.height); G.flash -= dt * 0.8; }
}
let last = 0, slowT = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000 || 0); last = ts;
  const behind = G && (G.phase === 'title' || G.phase === 'end'), skip = (window.SAVER && SAVER.on) || document.hidden || (behind && (slowT = (slowT || 0) + dt) < 1 / 15);
  if (!skip) { if (behind) { try { draw(slowT); } catch (e) { console.error(e); } slowT = 0; } else try { draw(dt); } catch (e) { console.error(e); } }
  if (G && AC) {
    const al = G.surv.filter(s => s.alive), dmin = m => Math.min(...al.map(s => Math.hypot(s.x - m.x, s.y - m.y)), 999);
    const who = G.phase === 'plan' ? [cur()].filter(s => s.alive) : al, dm = m => Math.min(...who.map(s => Math.hypot(s.x - m.x, s.y - m.y)), 999);
    const fear = G.phase === 'end' || G.phase === 'howto' || G.phase === 'cover' || G.phase === 'title' ? 0 : Math.max(0, Math.min(1, 1 - (Math.min(dm(G.lis), dm(G.sta)) - 50) / 230));
    ambience(dt, fear);
    const ear = G.phase === 'plan' ? cur() : { x: 640, y: 360 }, dL = Math.hypot(G.lis.x - ear.x, G.lis.y - ear.y), ph = Math.sin(tclock * 1.9);
    // the Listener breathes on its own clock: sniffing when far, a wet rasp nearer, the closest breath right beside you
    const near = Math.max(0, 1 - dL / (G.phase === 'plan' ? 420 : 900)); breathFollow(G.lis.x);
    breathT -= dt; if (breathT <= 0 && LAYER.breath && G.phase !== 'cover' && G.phase !== 'end' && G.phase !== 'title') { if (!breathBuf.mid) loadBreaths(); if (near > 0.04) { const kind = near > 0.72 ? 'close' : near > 0.35 ? 'mid' : 'far'; const d = listenerBreath(kind, 0.25 + near ** 1.1 * 1.1, G.lis.x); breathT = d ? d * 0.8 + 1.5 + Math.random() * 3 : 1; } else breathT = 1.5; }
    beatT -= dt; if (beatT <= 0) { if (fear > 0.03) { if (LAYER.heart) sfx.beat(0.75 + fear * 0.6); G.pulse = 0.35 + fear * 0.65; } beatT = 1.05 - fear * 0.68; }
  }
  if (wt > 0 && wt < 50) { wt -= dt; if (wt <= 0) $('whisper').textContent = ''; }
  requestAnimationFrame(frame);
}
let beatT = 1, breathT = 1;
G = null; newGame(); G.phase = 'title'; buttons();
if (window.NET) NET.init();
requestAnimationFrame(frame);
