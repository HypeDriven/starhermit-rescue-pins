// Rescue Pins — versioned content: tutorial, journey (40 stages, 5 themes),
// daily generator, and an offline validator. Browser + Node.

import { CONTENT_VERSION, makeStreams, mulberry32, solveLevel, createInitialState,
         applyCommand, hashState, legalActions } from './rules.js';

import { JOURNEY } from './journey.js';

export { CONTENT_VERSION };

export const THEMES = [
  // dark skies + pale stone: the castle must read as a bright cutaway against
  // the backdrop, and chamber contents against the stone (design pillar 1).
  { id: 'emerald-keep',   name: 'Emerald Keep',   sky: 0x0d1f16, stone: 0x9aa892, accent: 0x7fe0a8 },
  { id: 'amber-spires',   name: 'Amber Spires',   sky: 0x1f150c, stone: 0xb59a7a, accent: 0xffc46b },
  { id: 'frost-halls',    name: 'Frost Halls',    sky: 0x0d1620, stone: 0x94a8b8, accent: 0x9fd8ff },
  { id: 'ember-depths',   name: 'Ember Depths',   sky: 0x1a0d0d, stone: 0xa88478, accent: 0xff9a6b },
  { id: 'moonlit-towers', name: 'Moonlit Towers', sky: 0x120d20, stone: 0x9a90b8, accent: 0xc4a8ff },
];

// ---------- level helpers ----------
function pin(id, a, b) { return { id, a, b }; }
function V(c, r) { return [c, r]; }

export function getSoapLevel() {
  return {
    id: 'soap-pump', seed: 6201, contentVersion: CONTENT_VERSION, theme: THEMES[2].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { soap: 2 }, '1,0': { water: 2 }, '1,2': { hero: 1 } },
    pump: { cell: '0,2', gate: 'gate' },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // feed the pump
      pin('b', V(1, 0), V(1, 1)), // release drinking water
      pin('c', V(0, 0), V(1, 0)), // mixes both reservoirs if pulled first
      pin('d', V(0, 1), V(1, 1)),
      pin('e', V(0, 2), V(1, 2)),
      pin('gate', V(1, 1), V(1, 2)),
    ],
  };
}

// Dirt that washes out: three units of water must soak the plug above the gate before the rest can pass.
export function getDirtLevel() {
  return {
    id: 'dirt-wash', seed: 6202, contentVersion: CONTENT_VERSION, theme: THEMES[1].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 5 }, '1,2': { hero: 1 } },
    dirt: { cell: '0,1', gate: 'gate', need: 3 },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // send water onto the dirt
      pin('c', V(0, 0), V(1, 0)), // decoy: splits the water so the dirt eats all of it
      pin('d', V(1, 0), V(1, 1)),
      pin('e', V(0, 2), V(1, 2)), // let the washed-through water reach the villager
      pin('f', V(0, 1), V(1, 1)), // wall beside the dirt
      pin('gate', V(0, 1), V(0, 2)),
    ],
  };
}

// A plug that swells: water touching the plug seals the leak below its chamber, so the water spreads on instead of draining away.
export function getPlugLevel() {
  return {
    id: 'plug-swell', seed: 6204, contentVersion: CONTENT_VERSION, theme: THEMES[0].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 2 }, '1,1': { hero: 1 } },
    plug: { cell: '0,1', seal: [[0, 1], [0, 2]] },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // drop the water onto the plug
      pin('f', V(0, 1), V(1, 1)), // wall holding the basin back from the villager
      pin('b', V(1, 1), V(1, 2)), // the villager stands on this pin
      pin('c', V(0, 0), V(1, 0)), // decoy: splits the water first
      pin('e', V(1, 0), V(1, 1)),
    ],
  };
}

// A stream to split: the trickle chamber sends half down and half aside, so one pull waters two villagers.
export function getSplitLevel() {
  return {
    id: 'stream-split', seed: 6205, contentVersion: CONTENT_VERSION, theme: THEMES[0].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 2 }, '0,2': { hero: 1 }, '1,0': { hero: 1 } },
    splitter: { cell: '0,0' },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // let the trickle run: half down, half aside
      pin('m', V(0, 1), V(0, 2)), // drop the lower half onto the villager
      pin('b', V(1, 0), V(1, 1)), // the aside villager stands on this pin
    ],
  };
}

// Steam you can steer: water meeting lava at the vent chamber leads steam up and opens the gate to the villager.
export function getVentLevel() {
  return {
    id: 'steam-vent', seed: 6206, contentVersion: CONTENT_VERSION, theme: THEMES[3].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 1 }, '0,1': { lava: 1 }, '1,0': { water: 2 }, '1,2': { hero: 1 } },
    vent: { source: '0,1', gate: 'gate' },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // splash the lava: the steam rises to the vent
      pin('b', V(1, 0), V(1, 1)), // send the second reservoir toward the villager
      pin('gate', V(1, 1), V(1, 2)),
      pin('k', V(0, 1), V(0, 2)), // decoy: drains the lava toward the villager
      { id: 'w1', a: V(0, 1), b: V(1, 1), fixed: true },
      { id: 'w2', a: V(0, 0), b: V(1, 0), fixed: true },
    ],
  };
}

// Ducks on the current: ducks ride the water; missing one never fails the rescue.
export function getDuckLevel() {
  return {
    id: 'duck-current', seed: 6207, contentVersion: CONTENT_VERSION, theme: THEMES[2].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 2 }, '0,2': { hero: 1 } },
    ducks: ['0,1', '1,1'],
    pins: [
      pin('a', V(0, 0), V(0, 1)), // the current runs onto both ducks
      pin('b', V(0, 1), V(0, 2)), // then on to the villager
    ],
  };
}

// A guest with a different need: the guest must stay dry while the villager is rescued.
export function getGuestLevel() {
  return {
    id: 'dry-guest', seed: 6208, contentVersion: CONTENT_VERSION, theme: THEMES[4].id,
    cols: 2, rows: 3, par: 1,
    chambers: { '0,0': { water: 2 }, '0,2': { hero: 1 }, '1,0': { guest: 1 } },
    guests: true,
    pins: [
      pin('a', V(0, 0), V(0, 1)), // the water falls to the villager
      pin('c', V(0, 0), V(1, 0)), // decoy: opens the wall to the guest's ledge
      pin('e', V(1, 0), V(1, 1)),
    ],
  };
}

// Spare water as a cushion: the villager falls two chambers and needs water to land in.
export function getCushionLevel() {
  return {
    id: 'soft-landing', seed: 6209, contentVersion: CONTENT_VERSION, theme: THEMES[1].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { hero: 1 }, '1,0': { water: 2 } },
    fragile: true,
    pins: [
      pin('a', V(0, 0), V(0, 1)), // the villager's drop: two chambers to the floor
      pin('b', V(1, 0), V(1, 1)), // the spare water: it spreads to the foot of the drop
      { id: 'w', a: V(0, 0), b: V(1, 0), fixed: true },
    ],
  };
}

// Hand tools: scoop and set down move water without spending a pin.
export function getToolsLevel() {
  return {
    id: 'hand-tools', seed: 6210, contentVersion: CONTENT_VERSION, theme: THEMES[0].id,
    cols: 2, rows: 2, par: 1,
    chambers: { '0,1': { water: 1 }, '1,1': { hero: 1 } },
    tools: [
      { id: 'scoop', kind: 'scoop', cell: '0,1' },
      { id: 'drop', kind: 'drop', cell: '1,0', after: 'scoop' },
    ],
    pins: [
      { id: 'wall', a: V(0, 1), b: V(1, 1), fixed: true },
      pin('b', V(1, 0), V(1, 1)), // the villager's ceiling: water set down above it falls in
    ],
  };
}

// Mode name -> stage factory for the extra practice stages (each unranked, undo allowed).
export const EXTRA_STAGES = {
  soap: getSoapLevel, dirt: getDirtLevel, candle: getCandleLevel, plug: getPlugLevel,
  split: getSplitLevel, vent: getVentLevel, duck: getDuckLevel, guest: getGuestLevel,
  cushion: getCushionLevel, tools: getToolsLevel,
};
export const EXTRA_MODES = Object.keys(EXTRA_STAGES);
export function getExtraLevel(mode) { return EXTRA_STAGES[mode] ? EXTRA_STAGES[mode]() : null; }

// ---------- castle builder: a 3x3 castle the player lays out, tests and shares as a short code ----------
export const CASTLE = { cols: 3, rows: 3 };
const CASTLE_CELLS = '.wlh'; // empty, water, lava, villager
const CASTLE_EDGES = CASTLE.cols * (CASTLE.rows - 1) + (CASTLE.cols - 1) * CASTLE.rows; // floor pins, then wall pins
const CASTLE_CONTENT = { w: { water: 2 }, l: { lava: 1 }, h: { hero: 1 } };

export function castleToCode(cells, edges) {
  return 'RP1:' + cells.map(x => CASTLE_CELLS.includes(x) && x ? x : '.').join('') + ':' + edges.map(e => (e ? '1' : '0')).join('');
}

export function castleFromCode(code) {
  const m = /^RP1:([.wlh]{9}):([01]{12})$/.exec(String(code || '').trim());
  if (!m) return null;
  return { cells: m[1].split(''), edges: m[2].split('').map(x => x === '1') };
}

// The level a builder layout makes: every chamber above the floor row gets its supporting floor pin automatically.
export function castleLevel(cells, edges) {
  const { cols, rows } = CASTLE;
  const on = edges.slice();
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) if (cells[r * cols + c] !== '.') on[r * cols + c] = true;
  const pins = [];
  const add = (a, b) => pins.push(pin('p' + (pins.length + 1), a, b));
  let i = 0;
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++, i++) if (on[i]) add(V(c, r), V(c, r + 1));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++, i++) if (on[i]) add(V(c, r), V(c + 1, r));
  const chambers = {};
  cells.forEach((x, k) => { if (CASTLE_CONTENT[x]) chambers[(k % cols) + ',' + Math.floor(k / cols)] = { ...CASTLE_CONTENT[x] }; });
  return { id: 'my-castle', seed: 7001, contentVersion: CONTENT_VERSION, theme: THEMES[0].id, cols, rows, par: 1, chambers, pins };
}

// Validate a layout (it must have a villager, be solvable and stay within the pin limit); on success `level.par` is the shortest solution.
export function checkCastle(cells, edges) {
  const level = castleLevel(cells, edges);
  if (!cells.includes('h')) return { ok: false, errors: ['no-villager'], level };
  const v = validateLevel(level);
  if (v.ok) level.par = v.par;
  return { ok: v.ok, errors: v.errors, level };
}

// A small fire to quench: water reaching the candle's chamber puts it out (and is used up); it must be out to win.
export function getCandleLevel() {
  return {
    id: 'candle-quench', seed: 6203, contentVersion: CONTENT_VERSION, theme: THEMES[3].id,
    cols: 2, rows: 3, par: 2,
    chambers: { '0,0': { water: 2 }, '0,2': { hero: 1 } },
    candle: { cell: '0,1' },
    pins: [
      pin('a', V(0, 0), V(0, 1)), // splash onto the candle
      pin('b', V(0, 1), V(0, 2)), // let what is left reach the villager
      pin('c', V(0, 0), V(1, 0)), // decoy: splits the water, the candle drinks the rest
      pin('d', V(1, 0), V(1, 1)),
      pin('w', V(0, 1), V(1, 1)), // wall beside the candle
    ],
  };
}

// ---------- tutorial: one rule at a time, each requires performing the action ----------
function tutorialLevels() {
  return [
    {
      id: 'tut-1', title: 'Pull a pin', theme: THEMES[0].id,
      text: 'Water rescues the villager. Pull the brass pin to let the water fall.',
      level: {
        id: 'tut-1', seed: 101, contentVersion: CONTENT_VERSION, theme: THEMES[0].id, cols: 1, rows: 2, par: 1,
        chambers: { '0,0': { water: 1 }, '0,1': { hero: 1 } },
        pins: [pin('p1', V(0, 0), V(0, 1))],
      },
      mustPull: ['p1'],
    },
    {
      id: 'tut-2', title: 'Keep lava away', theme: THEMES[0].id,
      text: 'Lava is deadly. Route water to the villager while the lava stays sealed above.',
      level: {
        id: 'tut-2', seed: 102, contentVersion: CONTENT_VERSION, theme: THEMES[0].id, cols: 2, rows: 3, par: 2,
        chambers: { '0,0': { water: 2 }, '1,0': { lava: 1 }, '1,2': { hero: 1 } },
        pins: [
          pin('pa', V(0, 0), V(0, 1)), // release water down the left shaft
          pin('pb', V(0, 2), V(1, 2)), // let water flow to the villager
          pin('pc', V(1, 0), V(1, 1)), // lava seal — never pull
          pin('pd', V(1, 1), V(1, 2)), // lava seal — never pull
          pin('pe', V(0, 1), V(1, 1)), // keeps water in the left shaft
        ],
      },
      mustPull: ['pa', 'pb'],
    },
    {
      id: 'tut-3', title: 'Steam safety', theme: THEMES[1].id,
      text: 'Water and lava neutralize into harmless steam. Drop the water onto the lava first — never the other way round.',
      level: {
        id: 'tut-3', seed: 103, contentVersion: CONTENT_VERSION, theme: THEMES[1].id, cols: 1, rows: 3, par: 2,
        chambers: { '0,0': { water: 3 }, '0,1': { lava: 2 }, '0,2': { hero: 1 } },
        pins: [
          pin('pa', V(0, 0), V(0, 1)), // water meets lava -> steam, spare water remains
          pin('pb', V(0, 1), V(0, 2)), // pulling this first drops lava on the villager!
        ],
      },
      mustPull: ['pa', 'pb'],
    },
    {
      id: 'tut-4', title: 'Two villagers', theme: THEMES[1].id,
      text: 'Every villager must be rescued. Share the water between both shafts.',
      level: {
        id: 'tut-4', seed: 104, contentVersion: CONTENT_VERSION, theme: THEMES[1].id, cols: 2, rows: 2, par: 2,
        chambers: { '0,0': { water: 2 }, '0,1': { hero: 1 }, '1,1': { hero: 1 } },
        pins: [
          pin('pa', V(0, 0), V(0, 1)),
          pin('pb', V(0, 0), V(1, 0)),
          pin('pc', V(0, 1), V(1, 1)),
        ],
      },
      mustPull: ['pa', 'pc'],
    },
    {
      id: 'tut-5', title: 'Mastery drill', theme: THEMES[2].id,
      text: 'Combine everything: neutralize the lava first, then send water down.',
      level: {
        id: 'tut-5', seed: 105, contentVersion: CONTENT_VERSION, theme: THEMES[2].id, cols: 2, rows: 3, par: 3,
        chambers: { '1,0': { water: 4 }, '1,1': { lava: 2 }, '0,2': { hero: 1 } },
        pins: [
          pin('pa', V(1, 0), V(1, 1)), // water meets lava -> steam, spare water remains
          pin('pb', V(1, 1), V(1, 2)), // pulling first drops lava toward the villager
          pin('pc', V(0, 2), V(1, 2)), // lets the water flow left to the villager
          pin('pd', V(0, 0), V(0, 1)), // decoy: empty shaft
          pin('pe', V(0, 1), V(0, 2)), // decoy: empty shaft
          pin('pf', V(0, 0), V(1, 0)), // seals the water into the right shaft
          pin('pg', V(0, 1), V(1, 1)), // seals the lava into the right shaft
        ],
      },
      mustPull: ['pa', 'pb', 'pc'],
    },
  ];
}

// ---------- journey generator (deterministic, solver-verified) ----------
// Layout recipe per stage index: params grow difficulty; layouts that fail
// validation are re-rolled with the next sub-seed (bounded, deterministic).
function journeyParams(i) {
  const tier = Math.floor(i / 8);       // 0..4 -> theme
  const j = i % 8;
  return {
    tier, j,
    theme: THEMES[tier].id,
    cols: 1 + Math.min(2, Math.floor((i + 2) / 6)),       // 1 -> 2 -> 3
    rows: Math.min(5, 3 + Math.floor(i / 10)),            // 3 -> 5
    heroes: i >= 24 ? 2 : 1,
    water: 1 + Math.min(3, Math.floor(i / 8) + (j % 2)),  // 1..4
    lava: i < 6 ? 0 : Math.min(3, 1 + Math.floor((i - 6) / 10)), // introduced at stage 7
    mastery: j === 7,                                     // last stage of a theme tests mastery
    challenge: j === 5,                                   // move-limit challenge variant
  };
}

function tryBuildLevel(id, seed, p, variant) {
  const rng = mulberry32((seed ^ Math.imul((variant | 0) + 1, 0x9e3779b1)) >>> 0);
  const { cols, rows } = p;
  const chambers = {};
  const pins = [];
  let pinN = 0;
  const pid = () => 'p' + (++pinN);

  // heroes on the bottom row
  const heroCols = [];
  while (heroCols.length < Math.min(p.heroes, cols)) {
    const c = Math.floor(rng() * cols);
    if (!heroCols.includes(c)) heroCols.push(c);
  }
  for (const c of heroCols) chambers[c + ',' + (rows - 1)] = { hero: 1 };

  // water in top chambers of distinct columns where possible
  let waterLeft = p.water;
  const waterCols = [];
  let guard = 0;
  while (waterLeft > 0 && guard++ < 40) {
    const c = Math.floor(rng() * cols);
    if (waterCols.length < cols && !waterCols.includes(c)) waterCols.push(c);
    const wc = waterCols[waterCols.length - 1];
    const key = wc + ',0';
    chambers[key] = chambers[key] || {};
    chambers[key].water = (chambers[key].water || 0) + 1;
    waterLeft--;
  }

  // lava in upper/mid chambers, never on a hero or on water
  let lavaLeft = p.lava;
  guard = 0;
  while (lavaLeft > 0 && guard++ < 60) {
    const c = Math.floor(rng() * cols);
    const r = Math.floor(rng() * Math.max(1, rows - 2));
    const key = c + ',' + r;
    const cell = chambers[key] = chambers[key] || {};
    if (cell.hero || cell.water) continue;
    cell.lava = (cell.lava || 0) + 1;
    lavaLeft--;
  }

  // Pin only load-bearing passages: every chamber holding water/lava/hero that
  // is not on the bottom row rests on a pin (visual + physical plausibility),
  // plus a few horizontal connectors and decoys. Keeps pin counts small so the
  // solver's search space stays bounded.
  const pinSet = new Set();
  const addPin = (a, b) => {
    const k = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? a + ';' + b : b + ';' + a;
    if (!pinSet.has(k)) { pinSet.add(k); pins.push(pin(pid(), a, b)); }
  };
  for (const [key, cell] of Object.entries(chambers)) {
    const [c, r] = key.split(',').map(Number);
    if (!(cell.water || cell.lava || cell.hero)) continue;
    if (r < rows - 1) addPin(V(c, r), V(c, r + 1));
    // horizontal connector candidates where sideways flow would matter
    if (c < cols - 1 && rng() < 0.45) addPin(V(c, r), V(c + 1, r));
  }
  // ensure at least one bottom-row horizontal pin exists for multi-column levels
  if (cols > 1) {
    const hc = heroCols[0];
    const nc = hc > 0 ? hc - 1 : hc + 1;
    if (rng() < 0.8) addPin(V(hc, rows - 1), V(nc, rows - 1));
  }
  // 1-2 decoy pins on empty passages (misdirection for harder tiers)
  const decoys = p.tier >= 2 ? 2 : p.tier >= 1 ? 1 : 0;
  for (let d = 0; d < decoys; d++) {
    const c = Math.floor(rng() * cols), r = Math.floor(rng() * (rows - 1));
    addPin(V(c, r), V(c, r + 1));
  }

  const level = {
    id, seed, cols, rows, chambers, pins,
    contentVersion: CONTENT_VERSION,
    theme: p.theme,
  };
  if (p.challenge) level.moveLimit = 0; // set after par is known
  return level;
}

function hasRisk(level, solutionLen) {
  // a real puzzle: at least one plausible wrong order fails to win
  const rng = mulberry32(level.seed ^ 0x5bd1e995);
  const pinIds = level.pins.map(p => p.id);
  for (let t = 0; t < 8; t++) {
    const order = pinIds.slice();
    for (let k = order.length - 1; k > 0; k--) {
      const m = Math.floor(rng() * (k + 1));
      [order[k], order[m]] = [order[m], order[k]];
    }
    let s = createInitialState(level, makeStreams(level.seed));
    for (const pid of order) {
      if (s.status !== 'active') break;
      s = applyCommand(s, { type: 'pull', pinId: pid }).state;
    }
    if (s.status !== 'won') return true;
  }
  return false;
}

function buildJourneyStage(i) {
  const p = journeyParams(i);
  const baseSeed = 1000 + i * 7919;
  let best = null;
  for (let attempt = 0; attempt < 150; attempt++) {
    const level = tryBuildLevel('journey-' + (i + 1), baseSeed >>> 0, p, attempt);
    if (level.pins.length > 9) continue;
    const res = solveLevel(level);
    if (!res.solvable) continue;
    level.par = res.solution.length;
    if (p.challenge) level.moveLimit = level.par; // move-limit challenge variant
    // harder tiers must punish careless orders
    if (i >= 16 && !hasRisk(level, res.solution.length)) continue;
    best = { level, solution: res.solution };
    break;
  }
  if (!best) throw new Error('failed to generate stage ' + (i + 1));
  best.level.name = THEMES[p.tier].name + ' ' + (p.j + 1);
  best.level.difficulty = {
    tier: p.tier,
    depth: best.level.par,
    branching: best.level.pins.length,
    mastery: p.mastery,
    challenge: !!p.challenge,
  };
  return best.level;
}

/** Runs the journey generator (≈1 s in V8, far longer in the engine's
 * interpreter): tools/gen-levels.mjs writes its output to js/journey.js,
 * which the game ships, and tests/content.test.js checks they agree. */
export function generateJourney() {
  const out = [];
  for (let i = 0; i < 40; i++) out.push(buildJourneyStage(i));
  return out;
}

let _journey = null;
export function getJourney() {
  if (!_journey) _journey = JSON.parse(JSON.stringify(JOURNEY));
  return _journey;
}

let _tutorial = null;
export function getTutorial() {
  if (!_tutorial) _tutorial = tutorialLevels();
  return _tutorial;
}

// ---------- daily challenge: immutable per UTC day ----------
export function dailySeedForDate(date) {
  const d = date ? new Date(date) : new Date();
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000);
}

export function getDailyLevel(daySeed) {
  const seed = (daySeed === undefined ? dailySeedForDate() : daySeed) >>> 0;
  const rng = mulberry32(seed ^ 0x27d4eb2f);
  // rotate through themes and mid-to-high difficulty params
  const tier = Math.floor(rng() * 5);
  const p = {
    tier, theme: THEMES[tier].id,
    cols: 2 + Math.floor(rng() * 2),
    rows: 4 + Math.floor(rng() * 2),
    heroes: rng() < 0.4 ? 2 : 1,
    water: 2 + Math.floor(rng() * 3),
    lava: 1 + Math.floor(rng() * 3),
    mastery: false, challenge: rng() < 0.3,
  };
  for (let attempt = 0; attempt < 120; attempt++) {
    const level = tryBuildLevel('daily-' + seed, seed, p, attempt);
    if (level.pins.length > 9) continue;
    const res = solveLevel(level);
    if (!res.solvable) continue;
    level.par = res.solution.length;
    if (p.challenge) level.moveLimit = level.par;
    level.name = 'Daily ' + new Date(seed * 86400000).toISOString().slice(0, 10);
    level.daily = seed;
    level.difficulty = { tier, depth: level.par, branching: level.pins.length, mastery: false, challenge: !!p.challenge };
    return level;
  }
  // defective days are excluded from ranking, never silently replaced
  return { id: 'daily-' + seed, excluded: true, name: 'Daily (excluded)', seed, contentVersion: CONTENT_VERSION };
}

// ---------- offline validator ----------
export function validateLevel(level) {
  const errors = [];
  if (!level || typeof level !== 'object') return { ok: false, errors: ['not-an-object'] };
  if (level.excluded) return { ok: true, errors: [], excluded: true };
  if (!level.id) errors.push('missing-id');
  if (!Number.isInteger(level.cols) || level.cols < 1 || level.cols > 5) errors.push('bad-cols');
  if (!Number.isInteger(level.rows) || level.rows < 2 || level.rows > 7) errors.push('bad-rows');
  if (!Number.isInteger(level.seed)) errors.push('bad-seed');
  if (level.contentVersion !== CONTENT_VERSION) errors.push('stale-content-version');
  if (!THEMES.some(t => t.id === level.theme)) errors.push('unknown-theme');
  if (!level.chambers || typeof level.chambers !== 'object') errors.push('missing-chambers');
  if (!Array.isArray(level.pins)) errors.push('missing-pins');
  if (errors.length) return { ok: false, errors };

  // structural checks
  let heroes = 0;
  const seen = new Set();
  for (const [key, cell] of Object.entries(level.chambers)) {
    const [c, r] = key.split(',').map(Number);
    if (!(c >= 0 && c < level.cols && r >= 0 && r < level.rows)) { errors.push('chamber-out-of-bounds:' + key); continue; }
    if (seen.has(key)) errors.push('duplicate-chamber:' + key);
    seen.add(key);
    for (const k of ['water', 'lava', 'soap', 'guest']) {
      if (cell[k] !== undefined && (!Number.isInteger(cell[k]) || cell[k] < 0 || cell[k] > 9)) errors.push('bad-cell-value:' + key);
    }
    if (cell.soap && !level.pump) errors.push('soap-needs-pump:' + key);
    if (cell.hero) heroes++;
    if (cell.hero && cell.lava) errors.push('hero-in-lava:' + key);
  }
  if (heroes === 0) errors.push('no-hero');
  const pinIds = new Set();
  for (const p of level.pins) {
    if (!p.id || pinIds.has(p.id)) { errors.push('bad-pin-id'); continue; }
    pinIds.add(p.id);
    const ok = [p.a, p.b].every(v => Array.isArray(v) && v.length === 2 &&
      v[0] >= 0 && v[0] < level.cols && v[1] >= 0 && v[1] < level.rows);
    if (!ok) { errors.push('pin-out-of-bounds:' + p.id); continue; }
    const dc = Math.abs(p.a[0] - p.b[0]), dr = Math.abs(p.a[1] - p.b[1]);
    if (dc + dr !== 1) errors.push('pin-not-adjacent:' + p.id);
  }
  if (level.pins.length > 9) errors.push('too-many-pins'); // bounded duration
  if (level.plug) {
    const [c, r] = String(level.plug.cell).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-plug-cell');
    const s = level.plug.seal;
    const ok = Array.isArray(s) && s.length === 2 && s.every(p => Array.isArray(p) && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 0 && p[0] < level.cols && p[1] >= 0 && p[1] < level.rows);
    if (!ok || Math.abs(s[0][0] - s[1][0]) + Math.abs(s[0][1] - s[1][1]) !== 1) errors.push('bad-plug-seal');
  }
  if (level.splitter) {
    const [c, r] = String(level.splitter.cell).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-splitter-cell');
  }
  if (level.vent) {
    const [c, r] = String(level.vent.source).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-vent-cell');
    if (!pinIds.has(level.vent.gate)) errors.push('bad-vent-gate');
  }
  if (level.ducks && !(Array.isArray(level.ducks) && level.ducks.every(k => level.chambers[k] !== undefined || /^\d+,\d+$/.test(k)))) errors.push('bad-ducks');
  if (level.tools) {
    const ids = new Set();
    for (const t of level.tools) {
      if (!['scoop', 'drop', 'sponge'].includes(t.kind) || typeof t.id !== 'string' || pinIds.has(t.id) || ids.has(t.id)) errors.push('bad-tool:' + t.id);
      ids.add(t.id);
      if (t.after && !level.tools.some(o => o.id === t.after)) errors.push('bad-tool-after:' + t.id);
    }
  }
  if (level.candle) {
    const [c, r] = String(level.candle.cell).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-candle-cell');
  }
  if (level.pump) {
    const [c, r] = String(level.pump.cell).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-pump-cell');
    if (!pinIds.has(level.pump.gate)) errors.push('bad-pump-gate');
  }
  if (level.dirt) {
    const [c, r] = String(level.dirt.cell).split(',').map(Number);
    if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < level.cols && r >= 0 && r < level.rows)) errors.push('bad-dirt-cell');
    if (!pinIds.has(level.dirt.gate)) errors.push('bad-dirt-gate');
    if (!Number.isInteger(level.dirt.need) || level.dirt.need < 1 || level.dirt.need > 9) errors.push('bad-dirt-need');
  }
  if (errors.length) return { ok: false, errors };

  // initial state must be physically plausible: every content cell above the
  // bottom row must rest on a pin (nothing may float before the first pull)
  for (const [key, cell] of Object.entries(level.chambers)) {
    const [c, r] = key.split(',').map(Number);
    if (!(cell.water || cell.lava || cell.hero || cell.soap || cell.guest) || r >= level.rows - 1) continue;
    const supported = level.pins.some(p =>
      (p.a[0] === c && p.a[1] === r && p.b[0] === c && p.b[1] === r + 1) ||
      (p.b[0] === c && p.b[1] === r && p.a[0] === c && p.a[1] === r + 1));
    if (!supported) errors.push('floating-content:' + key);
  }

  // reachability + no soft lock: a winning pull order must exist
  const res = solveLevel(level);
  if (!res.solvable) { errors.push('unsolvable:' + (res.reason || '')); return { ok: false, errors }; }
  if (!Number.isInteger(level.par) || level.par < 1) errors.push('bad-par');

  // solution replay must win (guards against solver/content drift)
  let s = createInitialState(level, makeStreams(level.seed));
  for (const pid of res.solution) s = applyCommand(s, { type: 'pull', pinId: pid }).state;
  if (s.status !== 'won') errors.push('solution-does-not-win');
  if (level.moveLimit && res.solution.length > level.moveLimit) errors.push('solution-exceeds-move-limit');

  return { ok: errors.length === 0, errors, solution: res.solution, par: res.solution.length };
}

// ---------- lookup ----------
export function findLevel(id) {
  if (id === 'soap-pump') return getSoapLevel();
  if (id === 'dirt-wash') return getDirtLevel();
  if (id === 'plug-swell') return getPlugLevel();
  if (id === 'candle-quench') return getCandleLevel();
  for (const make of Object.values(EXTRA_STAGES)) { const lv = make(); if (lv.id === id) return lv; }
  for (const t of getTutorial()) if (t.level.id === id) return t.level;
  for (const l of getJourney()) if (l.id === id) return l;
  if (typeof id === 'string' && id.startsWith('daily-')) {
    return getDailyLevel(parseInt(id.slice(6), 10));
  }
  return null;
}

/** The Daily's theme without generating it (getDailyLevel's tier is its rng's first draw). */
export function dailyTheme(daySeed) {
  const rng = mulberry32(((daySeed >>> 0) ^ 0x27d4eb2f) >>> 0);
  return THEMES[Math.floor(rng() * 5)].id;
}
