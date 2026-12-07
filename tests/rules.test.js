// Unit tests: rules engine — legal actions, invalid reasons, scoring,
// terminal states, serialization round-trip/migration, determinism, fuzz.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, legalActions, explainIllegal, applyCommand, isTerminal,
         scoreBreakdown, serialize, deserialize, hashState, makeStreams, mulberry32,
         solveLevel, solveState, RULES_VERSION } from '../js/rules.js';
import { findLevel, getSoapLevel, getDirtLevel, getCandleLevel, getPlugLevel, getSplitLevel, getVentLevel, getDuckLevel, getGuestLevel, getCushionLevel, getToolsLevel, getExtraLevel, EXTRA_MODES, validateLevel, castleToCode, castleFromCode, checkCastle } from '../js/content.js';

test('packed dirt blocks its gate until enough water has washed it out', () => {
  const level = getDirtLevel();
  const initial = createInitialState(level);
  assert.equal(findLevel(level.id).id, level.id);
  assert.equal(validateLevel(level).ok, true);
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'gate' }).error, 'dirt-packed');
  assert.equal(legalActions(initial).some(action => action.pinId === 'gate'), false);
  // splitting the water first leaves too little: the dirt takes what reaches it and nothing gets through yet
  const split = applyCommand(applyCommand(initial, { type: 'pull', pinId: 'c' }).state, { type: 'pull', pinId: 'a' }).state;
  assert.equal(split.dirt.left, 0);
  assert.equal(split.status, 'active');
  assert.equal(split.chambers['0,2'].water, 1);
  const washed = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.ok(washed.events.some(event => event.type === 'dirt-washed'));
  assert.equal(washed.state.dirt.opened, true);
  assert.equal(washed.state.chambers['0,2'].water, 2);
  const won = applyCommand(deserialize(serialize(washed.state)), { type: 'pull', pinId: 'e' }).state;
  assert.equal(won.status, 'won');
  assert.equal(initial.dirt.opened, false);
});

test('soap water drives the pump only when kept separate from drinking water', () => {
  const level = getSoapLevel();
  const initial = createInitialState(level);
  assert.equal(findLevel(level.id).id, level.id);
  assert.equal(validateLevel(level).ok, true);
  assert.equal(legalActions(initial).some(action => action.pinId === 'gate'), false);
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'gate' }).error, 'pump-locked');
  const spoiled = applyCommand(initial, { type: 'pull', pinId: 'c' }).state;
  assert.deepEqual(isTerminal(spoiled), { done: true, won: false, lost: true, reason: 'water-spoiled' });
  const fed = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.ok(fed.events.some(event => event.type === 'pump-opened'));
  assert.equal(fed.state.stats.moves, 1);
  assert.equal(fed.state.pump.opened, true);
  const restored = deserialize(serialize(fed.state));
  const rescued = applyCommand(restored, { type: 'pull', pinId: 'b' }).state;
  assert.equal(rescued.status, 'won');
  assert.equal(rescued.stats.moves, 2);
  assert.equal(initial.pump.opened, false);
  assert.equal(legalActions(initial).length, 5);
});

const L = (over = {}) => ({
  id: 't', seed: 7, cols: 2, rows: 3, par: 2, contentVersion: 1,
  chambers: { '0,0': { water: 2 }, '1,0': { lava: 1 }, '1,2': { hero: 1 } },
  pins: [
    { id: 'pv', a: [0, 0], b: [0, 1] },
    { id: 'ph', a: [0, 2], b: [1, 2] },
    { id: 'pl', a: [1, 0], b: [1, 1] },
    { id: 'pl2', a: [1, 1], b: [1, 2] },
    { id: 'px', a: [0, 1], b: [1, 1] },
    { id: 'pt', a: [0, 0], b: [1, 0] },
  ],
  ...over,
});
const S = (lvl) => createInitialState(lvl || L(), makeStreams(7));

test('rng is seeded and streams are independent', () => {
  const a = mulberry32(5), b = mulberry32(5);
  assert.equal(a(), b());
  const s1 = makeStreams(9), s2 = makeStreams(9);
  assert.equal(s1.rules(), s2.rules());
  assert.notEqual(s1.rules(), s1.decor());
});

test('legal actions list every remaining pin; none when terminal', () => {
  const s = S();
  assert.deepEqual(legalActions(s).map(a => a.pinId).sort(), ['ph', 'pl', 'pl2', 'pt', 'pv', 'px']);
  const won = applyCommand(applyCommand(s, { type: 'pull', pinId: 'pv' }).state, { type: 'pull', pinId: 'ph' }).state;
  assert.equal(won.status, 'won');
  assert.deepEqual(legalActions(won), []);
});

test('invalid action reasons', () => {
  const s = S();
  assert.equal(explainIllegal(s, null), 'malformed-command');
  assert.equal(explainIllegal(s, { type: 'zap', pinId: 'pv' }), 'unknown-command-type');
  assert.equal(explainIllegal(s, { type: 'pull' }), 'missing-pin-id');
  assert.equal(explainIllegal(s, { type: 'pull', pinId: 'nope' }), 'pin-not-found');
  const s2 = applyCommand(s, { type: 'pull', pinId: 'pv' }).state;
  assert.equal(explainIllegal(s2, { type: 'pull', pinId: 'pv' }), 'pin-already-pulled');
  const won = applyCommand(s2, { type: 'pull', pinId: 'ph' }).state;
  assert.equal(explainIllegal(won, { type: 'pull', pinId: 'ph' }), 'game-over');
});

test('water rescues hero -> win; tick is monotonic', () => {
  let s = S();
  s = applyCommand(s, { type: 'pull', pinId: 'pv' }).state;
  assert.equal(s.tick, 1);
  assert.equal(s.status, 'active');
  s = applyCommand(s, { type: 'pull', pinId: 'ph' }).state;
  assert.equal(s.tick, 2);
  assert.equal(s.status, 'won');
  const t = isTerminal(s);
  assert.deepEqual([t.done, t.won, t.reason], [true, true, 'all-rescued']);
});

test('lava touching hero -> loss', () => {
  let s = S();
  s = applyCommand(s, { type: 'pull', pinId: 'pl' }).state;   // lava falls to 1,1
  s = applyCommand(s, { type: 'pull', pinId: 'pl2' }).state;  // lava falls onto hero
  assert.equal(s.status, 'lost');
  assert.equal(isTerminal(s).reason, 'hero-burned');
});

test('water + lava neutralize into steam', () => {
  const lvl = L({
    chambers: { '0,0': { water: 2 }, '0,1': { lava: 2 }, '0,2': { hero: 1 } },
    pins: [{ id: 'p1', a: [0, 0], b: [0, 1] }, { id: 'p2', a: [0, 1], b: [0, 2] }],
  });
  let s = S(lvl);
  s = applyCommand(s, { type: 'pull', pinId: 'p1' }).state; // 2 water vs 2 lava -> both gone
  assert.equal(s.stats.neutralized, 2);
  assert.equal(s.status, 'active'); // nothing left to rescue the hero with
});

test('move limit challenge ends in loss', () => {
  const lvl = L({ moveLimit: 1 });
  let s = S(lvl);
  s = applyCommand(s, { type: 'pull', pinId: 'pv' }).state;
  assert.equal(s.status, 'lost');
  assert.equal(s.reason, 'move-limit-exceeded');
});

test('score breakdown is integer components', () => {
  let s = S();
  s = applyCommand(s, { type: 'pull', pinId: 'pv' }).state;
  s = applyCommand(s, { type: 'pull', pinId: 'ph' }).state;
  const sb = scoreBreakdown(s);
  assert.equal(sb.saved, 1000);
  assert.ok(Number.isInteger(sb.total));
  assert.ok(sb.efficiency > 0);
  assert.equal(sb.total, sb.saved + sb.neutralized + sb.parBonus + sb.efficiency - sb.invalidPenalty);
  // loss scores no win bonuses
  let s2 = S();
  s2 = applyCommand(s2, { type: 'pull', pinId: 'pl' }).state;
  s2 = applyCommand(s2, { type: 'pull', pinId: 'pl2' }).state;
  const sb2 = scoreBreakdown(s2);
  assert.equal(sb2.parBonus, 0);
  assert.equal(sb2.efficiency, 0);
});

test('serialization round-trip + migration', () => {
  let s = S();
  s = applyCommand(s, { type: 'pull', pinId: 'pv' }).state;
  const back = deserialize(serialize(s));
  assert.equal(hashState(back), hashState(s));
  // migration from v0: missing stats tolerated
  const old = JSON.parse(serialize(s));
  old.v = 0;
  delete old.state.stats;
  const mig = deserialize(old);
  assert.ok(mig.stats);
  // future version rejected
  const fut = JSON.parse(serialize(s));
  fut.v = RULES_VERSION + 1;
  assert.throws(() => deserialize(fut));
});

test('property: same version+seed+commands -> identical hashes (replay determinism)', () => {
  for (const seed of [1, 42, 999983]) {
    const lvl = L({ seed });
    const run = () => {
      let s = createInitialState(lvl, makeStreams(seed));
      const hashes = [hashState(s)];
      for (const pid of ['pv', 'ph']) { s = applyCommand(s, { type: 'pull', pinId: pid }).state; hashes.push(hashState(s)); }
      return hashes;
    };
    assert.deepEqual(run(), run());
  }
});

test('fuzz malformed commands: no hang, no NaN, no crash', () => {
  const junk = [undefined, null, 0, '', 'pull', {}, [], { type: {} }, { type: 'pull', pinId: 5 },
                { type: 'pull', pinId: '' }, { type: 'pull', pinId: '\0'.repeat(500) },
                { type: 'pull', pinId: 'pv', extra: { deep: [1, 2, 3] } }];
  for (let i = 0; i < 200; i++) {
    let s = S();
    const rng = mulberry32(i);
    for (let k = 0; k < 12; k++) {
      const cmd = rng() < 0.5 ? junk[Math.floor(rng() * junk.length)]
        : { type: 'pull', pinId: 'p' + Math.floor(rng() * 8) };
      const { state } = applyCommand(s, cmd);
      s = state;
      for (const cell of Object.values(s.chambers)) {
        assert.ok(Number.isFinite(cell.water) && Number.isFinite(cell.lava));
        assert.ok(cell.water >= 0 && cell.lava >= 0);
      }
      assert.ok(['active', 'won', 'lost'].includes(s.status));
    }
  }
});

test('solver bound: impossible level reports exhaustion, does not hang', () => {
  const lvl = L({ chambers: { '0,0': { water: 1 }, '1,2': { hero: 1 } },
                  pins: [{ id: 'p1', a: [0, 0], b: [0, 1] }] }); // water can never cross to col 1
  const res = solveLevel(lvl);
  assert.equal(res.solvable, false);
});

test('solveState finds a winning first move from a deviated mid-game state', () => {
  // Deviating from par (pulling px first, which changes nothing immediately)
  // must still yield a truthful hint: greedily following solveState wins.
  let s = S();
  s = applyCommand(s, { type: 'pull', pinId: 'px' }).state;
  assert.equal(s.status, 'active');
  for (let steps = 0; steps < 8 && s.status === 'active'; steps++) {
    const res = solveState(s);
    assert.ok(res.solvable, 'hint claims no win from a winnable position');
    s = applyCommand(s, { type: 'pull', pinId: res.first }).state;
  }
  assert.equal(s.status, 'won');
});

test('solveState reports no winning line from a lost position', () => {
  const lvl = L(); // lava above hero's shaft: releasing it kills the hero
  let s = S(lvl);
  s = applyCommand(s, { type: 'pull', pinId: 'pl' }).state;
  s = applyCommand(s, { type: 'pull', pinId: 'pl2' }).state;
  assert.equal(s.status, 'lost');
  assert.equal(solveState(s).solvable, false);
});

test('a candle must be put out with water before the stage can be won', () => {
  const level = getCandleLevel();
  const initial = createInitialState(level);
  assert.equal(findLevel(level.id).id, level.id);
  assert.equal(validateLevel(level).ok, true);
  assert.equal(initial.candle.lit, true);
  const out = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.ok(out.events.some(event => event.type === 'candle-out'));
  assert.equal(out.state.candle.lit, false);
  assert.equal(out.state.status, 'active');
  const won = applyCommand(deserialize(serialize(out.state)), { type: 'pull', pinId: 'b' }).state;
  assert.equal(won.status, 'won');
  // splitting the water first leaves the candle drinking the last drop
  const split = applyCommand(applyCommand(initial, { type: 'pull', pinId: 'c' }).state, { type: 'pull', pinId: 'a' }).state;
  assert.equal(split.candle.lit, false);
  assert.equal(solveState(split).solvable, false);
  assert.equal(initial.candle.lit, true);
});

test('a soft plug swells under water, seals its leak and holds the basin', () => {
  const level = getPlugLevel();
  const initial = createInitialState(level);
  assert.equal(findLevel(level.id).id, level.id);
  assert.equal(validateLevel(level).ok, true);
  assert.equal(initial.plug.swollen, false);
  const held = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.ok(held.events.some(event => event.type === 'plug-swelled'));
  assert.equal(held.state.plug.swollen, true);
  assert.equal(held.state.chambers['0,1'].water, 2);
  assert.equal(legalActions(held.state).some(action => action.pinId === 'seal'), false);
  assert.equal(applyCommand(held.state, { type: 'pull', pinId: 'seal' }).error, 'plug-swollen');
  const won = applyCommand(deserialize(serialize(held.state)), { type: 'pull', pinId: 'f' }).state;
  assert.equal(won.status, 'won');
  assert.equal(initial.plug.swollen, false);
});

test('every extra practice stage is valid, findable and solvable', () => {
  for (const mode of EXTRA_MODES) {
    const level = getExtraLevel(mode);
    assert.equal(validateLevel(level).ok, true, mode);
    assert.equal(findLevel(level.id).id, level.id, mode);
  }
});

test('a trickle splitter sends half down and half aside', () => {
  const initial = createInitialState(getSplitLevel());
  const run = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.equal(run.state.stats.savedCount, 1);
  assert.equal(run.state.chambers['0,1'].water, 1);
  assert.equal(applyCommand(run.state, { type: 'pull', pinId: 'm' }).state.status, 'won');
});

test('steam from water meeting lava at the vent opens its gate', () => {
  const initial = createInitialState(getVentLevel());
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'gate' }).error, 'vent-sealed');
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'w1' }).error, 'pin-fixed');
  const open = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.ok(open.events.some(event => event.type === 'vent-opened'));
  assert.equal(applyCommand(open.state, { type: 'pull', pinId: 'b' }).state.status, 'won');
});

test('ducks are collected by water and never fail the rescue', () => {
  const initial = createInitialState(getDuckLevel());
  const run = applyCommand(initial, { type: 'pull', pinId: 'a' });
  assert.equal(run.state.ducks.got.length, 2);
  assert.equal(applyCommand(run.state, { type: 'pull', pinId: 'b' }).state.status, 'won');
  const direct = createInitialState({ ...getDuckLevel(), ducks: ['1,2'] });
  assert.equal(applyCommand(applyCommand(direct, { type: 'pull', pinId: 'a' }).state, { type: 'pull', pinId: 'b' }).state.status, 'won');
});

test('a guest who gets wet loses the stage', () => {
  const initial = createInitialState(getGuestLevel());
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'a' }).state.status, 'won');
  const soaked = applyCommand(initial, { type: 'pull', pinId: 'c' }).state;
  assert.equal(soaked.status, 'lost');
  assert.equal(soaked.reason, 'guest-soaked');
});

test('a long fall needs water at the bottom', () => {
  const initial = createInitialState(getCushionLevel());
  const dropped = applyCommand(initial, { type: 'pull', pinId: 'a' }).state;
  assert.equal(dropped.status, 'lost');
  assert.equal(dropped.reason, 'hero-fell');
  const cushioned = applyCommand(initial, { type: 'pull', pinId: 'b' }).state;
  assert.equal(cushioned.chambers['0,2'].water, 1);
  assert.equal(applyCommand(cushioned, { type: 'pull', pinId: 'a' }).state.status, 'won');
});

test('hand tools move water without spending a pin and replay deterministically', () => {
  const initial = createInitialState(getToolsLevel());
  assert.equal(applyCommand(initial, { type: 'pull', pinId: 'drop' }).error, 'tool-not-ready');
  const scooped = applyCommand(initial, { type: 'pull', pinId: 'scoop' }).state;
  assert.equal(scooped.hand, 1);
  assert.equal(scooped.stats.moves, 0);
  const dropped = applyCommand(deserialize(serialize(scooped)), { type: 'pull', pinId: 'drop' }).state;
  assert.equal(dropped.chambers['1,0'].water, 1);
  const won = applyCommand(dropped, { type: 'pull', pinId: 'b' }).state;
  assert.equal(won.status, 'won');
  assert.equal(won.stats.moves, 1);
  assert.equal(hashState(initial), hashState(createInitialState(getToolsLevel())));
});

test('the castle builder makes solvable castles and a share code round-trips', () => {
  const cells = ['w', '.', '.', '.', '.', '.', 'h', '.', '.'];
  const edges = Array(12).fill(false);
  const good = checkCastle(cells, edges);
  assert.equal(good.ok, true);
  assert.equal(good.level.par, 1);
  const code = castleToCode(cells, edges);
  assert.deepEqual(castleFromCode(code), { cells, edges });
  assert.equal(castleFromCode('nonsense'), null);
  assert.equal(checkCastle(['w', '.', '.', '.', '.', '.', '.', '.', '.'], edges).ok, false); // no villager
  assert.equal(checkCastle(['l', '.', '.', '.', '.', '.', 'h', '.', '.'], edges).ok, false); // lava reaches the villager
  assert.equal(checkCastle(cells, Array(12).fill(true)).ok, false); // too many pins
});
