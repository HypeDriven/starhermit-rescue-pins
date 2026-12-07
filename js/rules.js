// Rescue Pins — deterministic rules engine. No DOM, no THREE. Browser + Node.

export const RULES_VERSION = 1;
export const CONTENT_VERSION = 1;

// ---------- seeded RNG (mulberry32) ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeStreams(seed) {
  // separate streams so cosmetic randomness can never perturb rules
  return {
    rules: mulberry32((seed ^ 0x9E3779B9) >>> 0),
    decor: mulberry32((seed ^ 0x85EBCA6B) >>> 0),
    av: mulberry32((seed ^ 0xC2B2AE35) >>> 0),
  };
}

// ---------- stable hashing (FNV-1a over canonical JSON) ----------
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function hashState(state) {
  const core = {
    chambers: state.chambers,
    pins: state.pins.map(p => p.id),
    pulled: state.pulledPins.slice().sort(), // canonical: order-independent
    tick: state.tick,
    status: state.status,
    stats: state.stats,
  };
  if (state.pump) core.pump = state.pump;
  if (state.dirt) core.dirt = state.dirt;
  if (state.candle) core.candle = state.candle;
  if (state.plug) core.plug = state.plug;
  for (const k of ['splitter', 'vent', 'ducks', 'tools', 'hand', 'fragile']) if (state[k] !== undefined) core[k] = state[k];
  return hashString(stableStringify(core));
}

// ---------- chamber helpers ----------
export function cellKey(c, r) { return c + ',' + r; }

// Pins that only the rules may remove (gates, seals, fixed walls); the player cannot pull them.
function lockedReason(state, id) {
  if (id === state.pump?.gate) return 'pump-locked';
  if (id === state.dirt?.gate) return 'dirt-packed';
  if (id === PLUG_SEAL) return 'plug-swollen';
  if (id === state.vent?.gate) return 'vent-sealed';
  if (state.pins.some(p => p.id === id && p.fixed)) return 'pin-fixed';
  return null;
}

function toolReady(state, t) { return !t.after || state.pulledPins.includes(t.after); }

function emptyCell() { return { water: 0, lava: 0, hero: 0, saved: 0 }; }

// ---------- state creation ----------
// levelDef: { id, seed, cols, rows, chambers: {"c,r": {water,lava,hero}}, pins: [{id,a:[c,r],b:[c,r]}], par }
export function createInitialState(levelDef, streams) {
  if (!levelDef || !Number.isInteger(levelDef.cols) || !Number.isInteger(levelDef.rows)) {
    throw new Error('invalid level definition');
  }
  const chambers = {};
  let heroTotal = 0;
  for (let c = 0; c < levelDef.cols; c++) {
    for (let r = 0; r < levelDef.rows; r++) {
      const src = (levelDef.chambers && levelDef.chambers[cellKey(c, r)]) || {};
      const cell = emptyCell();
      cell.water = src.water | 0;
      cell.lava = src.lava | 0;
      cell.hero = src.hero ? 1 : 0;
      if (levelDef.pump) cell.soap = src.soap | 0;
      if (levelDef.guests) cell.guest = src.guest ? 1 : 0;
      if (levelDef.fragile) cell.fall = 0;
      if (cell.hero) heroTotal++;
      chambers[cellKey(c, r)] = cell;
    }
  }
  if (heroTotal === 0) throw new Error('level has no hero');
  const pins = (levelDef.pins || []).map(p => ({ id: String(p.id), a: p.a.slice(), b: p.b.slice(), ...(p.fixed ? { fixed: true } : {}) }));
  // rules stream is consumed here only if a level needs rules-side randomness; base game does not.
  void (streams && streams.rules);
  return {
    rulesVersion: RULES_VERSION,
    contentVersion: levelDef.contentVersion ?? CONTENT_VERSION,
    levelId: String(levelDef.id),
    seed: levelDef.seed >>> 0,
    cols: levelDef.cols,
    rows: levelDef.rows,
    par: levelDef.par | 0,
    moveLimit: levelDef.moveLimit | 0,
    chambers,
    pins,
    ...(levelDef.pump ? { pump: { ...levelDef.pump, opened: false } } : {}),
    // Packed dirt: `need` units of water reaching `cell` wash it out and free `gate`.
    ...(levelDef.dirt ? { dirt: { cell: levelDef.dirt.cell, gate: levelDef.dirt.gate, need: levelDef.dirt.need | 0, left: levelDef.dirt.need | 0, opened: false } } : {}),
    // A soft plug swells when water touches its chamber and walls off the leak between `seal[0]` and `seal[1]`.
    ...(levelDef.plug ? { plug: { cell: levelDef.plug.cell, seal: levelDef.plug.seal, swollen: false } } : {}),
    // A splitter chamber sends half of its water down and the rest aside, like a trickle.
    ...(levelDef.splitter ? { splitter: { cell: levelDef.splitter.cell } } : {}),
    // A vent chamber: water meeting lava at `source` leads the steam up and frees `gate`.
    ...(levelDef.vent ? { vent: { source: levelDef.vent.source, gate: levelDef.vent.gate, opened: false } } : {}),
    // Rubber ducks ride the water: any water reaching a duck's chamber collects it.
    ...(levelDef.ducks ? { ducks: { cells: levelDef.ducks.slice(), got: [] } } : {}),
    // Hand tools cost no pin: scoop lifts a chamber's water, drop sets it down, sponge soaks it up.
    ...(levelDef.tools ? { tools: levelDef.tools.map(t => ({ ...t })), hand: 0 } : {}),
    ...(levelDef.fragile ? { fragile: true } : {}),
    ...(levelDef.candle ? { candle: { cell: levelDef.candle.cell, lit: true } } : {}),
    pulledPins: [],
    tick: 0,
    status: 'active',
    reason: null,
    heroTotal,
    stats: { invalid: 0, neutralized: 0, savedCount: 0, moves: 0 },
  };
}

export const PLUG_SEAL = 'seal';

// ---------- legality ----------
function pinsEqual(p, a, b) {
  return (p.a[0] === a[0] && p.a[1] === a[1] && p.b[0] === b[0] && p.b[1] === b[1]) ||
         (p.a[0] === b[0] && p.a[1] === b[1] && p.b[0] === a[0] && p.b[1] === a[1]);
}

export function isOpen(state, a, b) {
  return !state.pins.some(p => pinsEqual(p, a, b));
}

export function legalActions(state) {
  if (!state || state.status !== 'active') return [];
  const pins = state.pins.filter(p => !lockedReason(state, p.id)).map(p => ({ type: 'pull', pinId: p.id }));
  const tools = (state.tools || []).filter(t => toolReady(state, t) && !state.pulledPins.includes(t.id)).map(t => ({ type: 'pull', pinId: t.id }));
  return pins.concat(tools);
}

// Why a command is illegal, or null if legal.
export function explainIllegal(state, cmd) {
  if (!state) return 'no-state';
  if (!cmd || typeof cmd !== 'object') return 'malformed-command';
  if (state.status !== 'active') return 'game-over';
  if (cmd.type !== 'pull') return 'unknown-command-type';
  if (typeof cmd.pinId !== 'string') return 'missing-pin-id';
  if (state.pulledPins.includes(cmd.pinId)) return 'pin-already-pulled';
  const tool = (state.tools || []).find(t => t.id === cmd.pinId);
  if (tool) return toolReady(state, tool) ? null : 'tool-not-ready';
  if (!state.pins.some(p => p.id === cmd.pinId)) return 'pin-not-found';
  const locked = lockedReason(state, cmd.pinId);
  if (locked) return locked;
  return null;
}

// ---------- flow simulation ----------
// Rule set (documented contract):
//  - Liquids (water, lava) fall down through open vertical passages and equalize
//    sideways through open horizontal passages (integer halves, fixed scan order).
//  - Heroes fall down through open vertical passages; heroes never move sideways.
//  - Water + lava in one chamber neutralize into inert steam (both removed).
//  - A hero sharing a chamber with lava is lost (level lost).
//  - A hero sharing a chamber with water is rescued (hero leaves the board).
//  - Win when every hero is rescued.
function resolveFlow(state, events) {
  const { cols, rows, chambers } = state;
  const liquids = state.pump ? ['water', 'lava', 'soap'] : ['water', 'lava'];
  let iterations = 0;
  let changed = true;
  while (changed && state.status === 'active') {
    if (++iterations > 500) { // bounded: proves no unbounded loops
      state.status = 'lost';
      state.reason = 'simulation-overflow';
      events.push({ type: 'overflow' });
      return;
    }
    changed = false;

    // Test the whole board first, before a rescue or the pump can consume a fluid.
    if (state.pump) {
      if (Object.values(chambers).some(cell => cell.water > 0 && cell.soap > 0)) {
        state.status = 'lost';
        state.reason = 'water-spoiled';
        events.push({ type: 'lose', reason: state.reason });
        return;
      }
      const tank = chambers[state.pump.cell];
      if (!state.pump.opened && tank.soap > 0) {
        tank.soap--;
        state.pump.opened = true;
        const gate = state.pump.gate;
        state.pins = state.pins.filter(pin => pin.id !== gate);
        state.pulledPins.push(gate);
        events.push({ type: 'pump-opened', pinId: gate });
        changed = true;
      }
    }

    // Packed dirt soaks up water reaching its cell; once washed out its gate pin falls away.
    if (state.dirt && !state.dirt.opened) {
      const wash = chambers[state.dirt.cell];
      if (wash.water > 0) {
        const n = Math.min(wash.water, state.dirt.left);
        wash.water -= n; state.dirt.left -= n;
        changed = true;
        if (state.dirt.left <= 0) {
          state.dirt.opened = true;
          const gate = state.dirt.gate;
          state.pins = state.pins.filter(pin => pin.id !== gate);
          state.pulledPins.push(gate);
          events.push({ type: 'dirt-washed', pinId: gate });
        }
      }
    }

    // A soft plug swells as soon as water touches its chamber and seals the leak.
    if (state.plug && !state.plug.swollen && chambers[state.plug.cell].water > 0) {
      state.plug.swollen = true;
      const [a, b] = state.plug.seal;
      state.pins.push({ id: PLUG_SEAL, a: [...a], b: [...b] });
      events.push({ type: 'plug-swelled', pinId: PLUG_SEAL });
      changed = true;
    }

    // Ducks ride the water: any water in a duck's chamber collects it (a missed duck never fails the rescue).
    if (state.ducks) {
      for (const cellId of state.ducks.cells) {
        if (!state.ducks.got.includes(cellId) && chambers[cellId].water > 0) {
          state.ducks.got.push(cellId);
          events.push({ type: 'duck', cell: cellId });
          changed = true;
        }
      }
    }

    // A candle goes out when water reaches its chamber (one unit is used up); the stage needs it out.
    if (state.candle?.lit) {
      const wick = chambers[state.candle.cell];
      if (wick.water > 0) {
        wick.water--;
        state.candle.lit = false;
        events.push({ type: 'candle-out', cell: state.candle.cell });
        changed = true;
        if (state.stats.savedCount >= state.heroTotal) {
          state.status = 'won';
          state.reason = 'all-rescued';
          events.push({ type: 'win' });
          return;
        }
      }
    }

    // 1. interactions + neutralization, top-to-bottom, left-to-right
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const cell = chambers[cellKey(c, r)];
        if (cell.water > 0 && cell.lava > 0) {
          const n = Math.min(cell.water, cell.lava);
          cell.water -= n; cell.lava -= n;
          state.stats.neutralized += n;
          events.push({ type: 'neutralize', c, r, amount: n });
          changed = true;
          // Steam led to a vent opens its gate.
          if (state.vent && !state.vent.opened && state.vent.source === cellKey(c, r)) {
            state.vent.opened = true;
            const gate = state.vent.gate;
            state.pins = state.pins.filter(pin => pin.id !== gate);
            state.pulledPins.push(gate);
            events.push({ type: 'vent-opened', pinId: gate });
          }
        }
        if (cell.guest && (cell.water > 0 || cell.lava > 0)) {
          state.status = 'lost';
          state.reason = 'guest-soaked';
          events.push({ type: 'lose', c, r });
          return;
        }
        if (cell.hero && cell.lava > 0) {
          state.status = 'lost';
          state.reason = 'hero-burned';
          events.push({ type: 'lose', c, r });
          return;
        }
        if (cell.hero && cell.water > 0) {
          cell.hero = 0; cell.saved = 1;
          state.stats.savedCount++;
          events.push({ type: 'rescued', c, r });
          changed = true;
          if (state.stats.savedCount >= state.heroTotal && !state.candle?.lit) {
            state.status = 'won';
            state.reason = 'all-rescued';
            events.push({ type: 'win' });
            return;
          }
        }
      }
    }

    // 2. gravity, bottom-up so chains settle in one pass
    for (let r = rows - 2; r >= 0; r--) {
      for (let c = 0; c < cols; c++) {
        const from = chambers[cellKey(c, r)];
        const to = chambers[cellKey(c, r + 1)];
        if (!isOpen(state, [c, r], [c, r + 1])) continue;
        if (state.splitter && state.splitter.cell === cellKey(c, r) && from.water > 1) {
          const nc = c + 1 < cols && isOpen(state, [c, r], [c + 1, r]) ? c + 1 : (c > 0 && isOpen(state, [c, r], [c - 1, r]) ? c - 1 : -1);
          if (nc >= 0) {
            const down = Math.ceil(from.water / 2);
            to.water += down; chambers[cellKey(nc, r)].water += from.water - down; from.water = 0;
            changed = true;
            continue;
          }
        }
        for (const k of liquids) {
          if (from[k] > 0) { to[k] += from[k]; from[k] = 0; changed = true; }
        }
        if (from.hero) {
          to.hero = 1; from.hero = 0; changed = true; events.push({ type: 'hero-fall', c, r: r + 1 });
          if (state.fragile) { to.fall = (from.fall | 0) + 1; from.fall = 0; }
        }
        if (from.guest) { to.guest = 1; from.guest = 0; changed = true; }
      }
    }

    // 3. sideways equalization of liquids, left-to-right
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        if (!isOpen(state, [c, r], [c + 1, r])) continue;
        if (state.splitter && (state.splitter.cell === cellKey(c, r) || state.splitter.cell === cellKey(c + 1, r))) continue;
        const left = chambers[cellKey(c, r)];
        const right = chambers[cellKey(c + 1, r)];
        for (const k of liquids) {
          const diff = left[k] - right[k];
          if (diff > 1) { const m = diff >> 1; left[k] -= m; right[k] += m; changed = true; }
          else if (diff < -1) { const m = (-diff) >> 1; right[k] -= m; left[k] += m; changed = true; }
        }
      }
    }
  }
  // Fragile castles: a villager who fell two chambers or more must land in water.
  if (state.fragile && state.status === 'active') {
    for (const cell of Object.values(chambers)) {
      if (cell.hero && cell.fall >= 2 && cell.water === 0) {
        state.status = 'lost';
        state.reason = 'hero-fell';
        events.push({ type: 'lose', reason: state.reason });
        return;
      }
    }
    for (const cell of Object.values(chambers)) cell.fall = 0;
  }
}

// ---------- command application ----------
// cmd: { id?: string, type: 'pull', pinId: string }
// Returns { state, events, error }. Never mutates the input state.
export function applyCommand(prev, cmd) {
  const state = JSON.parse(JSON.stringify(prev)); // deep copy (plain JSON data); input state never mutated
  const events = [];
  const why = explainIllegal(state, cmd);
  if (why) {
    state.stats.invalid++;
    return { state, events, error: why };
  }
  const tool = (state.tools || []).find(t => t.id === cmd.pinId);
  state.pulledPins.push(cmd.pinId);
  state.tick++;
  if (tool) {
    // hand tools never spend a pin: no move is counted
    const cell = state.chambers[tool.cell];
    if (tool.kind === 'scoop') { state.hand += cell.water; cell.water = 0; }
    else if (tool.kind === 'drop') { cell.water += state.hand; state.hand = 0; }
    else if (tool.kind === 'sponge') cell.water = 0;
    events.push({ type: 'tool', pinId: tool.id, kind: tool.kind });
  } else {
    state.pins = state.pins.filter(p => p.id !== cmd.pinId);
    state.stats.moves++;
    events.push({ type: 'pull', pinId: cmd.pinId });
  }
  resolveFlow(state, events);
  if (state.status === 'active' && state.moveLimit > 0 && state.stats.moves >= state.moveLimit) {
    state.status = 'lost';
    state.reason = 'move-limit-exceeded';
    events.push({ type: 'lose', reason: state.reason });
  }
  return { state, events, error: null };
}

// ---------- terminal / scoring ----------
export function isTerminal(state) {
  if (state.status === 'won') return { done: true, won: true, lost: false, reason: state.reason };
  if (state.status === 'lost') return { done: true, won: false, lost: true, reason: state.reason };
  return { done: false, won: false, lost: false, reason: null };
}

export function scoreBreakdown(state) {
  const saved = state.stats.savedCount * 1000;
  const neutralized = state.stats.neutralized * 50;
  const overPar = Math.max(0, state.stats.moves - state.par);
  const underPar = Math.max(0, state.par - state.stats.moves);
  const parBonus = state.status === 'won' ? underPar * 150 : 0;
  const efficiency = state.status === 'won' ? Math.max(0, 300 - overPar * 100 - state.stats.invalid * 25) : 0;
  const invalidPenalty = state.stats.invalid * 25;
  const total = Math.max(0, saved + neutralized + parBonus + efficiency - invalidPenalty);
  return { saved, neutralized, parBonus, efficiency, invalidPenalty, total };
}

// ---------- serialization ----------
export function serialize(state) {
  return JSON.stringify({ v: RULES_VERSION, state });
}

export function deserialize(json) {
  const obj = typeof json === 'string' ? JSON.parse(json) : json;
  if (!obj || typeof obj !== 'object' || obj.state === undefined) throw new Error('bad-serialized-state');
  if (obj.v > RULES_VERSION) throw new Error('unsupported-state-version');
  const s = obj.state;
  if (obj.v < RULES_VERSION) s.stats = s.stats || { invalid: 0, neutralized: 0, savedCount: 0, moves: 0 };
  return s;
}

// ---------- solver (used by content validator and hints) ----------
// BFS from an arbitrary mid-game state; returns the first pin of a winning
// line so hints stay truthful even after the player deviates from par.
export function solveState(startState, maxNodes = 60000) {
  const seen = new Set([hashState(startState)]);
  const queue = [{ state: startState, first: null }];
  let nodes = 0;
  while (queue.length) {
    const { state, first } = queue.shift();
    if (++nodes > maxNodes) return { solvable: false, reason: 'node-budget-exceeded' };
    for (const act of legalActions(state)) {
      const { state: next, error } = applyCommand(state, { type: 'pull', pinId: act.pinId });
      if (error) continue;
      const h = hashState(next);
      if (seen.has(h)) continue;
      seen.add(h);
      const f = first || act.pinId;
      if (next.status === 'won') return { solvable: true, first: f, nodes };
      if (next.status === 'active') queue.push({ state: next, first: f });
    }
  }
  return { solvable: false, reason: 'exhausted' };
}

export function solveLevel(levelDef, maxNodes = 60000) {
  const start = createInitialState(levelDef, makeStreams(levelDef.seed >>> 0));
  const seen = new Set([hashState(start)]);
  const queue = [{ state: start, path: [] }];
  let nodes = 0;
  while (queue.length) {
    const { state, path } = queue.shift();
    if (++nodes > maxNodes) return { solvable: false, reason: 'node-budget-exceeded' };
    for (const act of legalActions(state)) {
      const { state: next, error } = applyCommand(state, { type: 'pull', pinId: act.pinId });
      if (error) continue;
      const h = hashState(next);
      if (seen.has(h)) continue;
      seen.add(h);
      const p2 = path.concat(act.pinId);
      if (next.status === 'won') return { solvable: true, solution: p2, nodes };
      if (next.status === 'active') queue.push({ state: next, path: p2 });
    }
  }
  return { solvable: false, reason: 'exhausted' };
}
