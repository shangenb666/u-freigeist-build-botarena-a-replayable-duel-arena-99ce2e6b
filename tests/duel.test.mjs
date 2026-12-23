// BotArena engine checks — run with: node tests/duel.test.mjs
// Verifies determinism (same seed + bots = identical log and hash) and the
// discipline rules (30 orders, size/ceiling ranges, capacity accounting,
// bid validity, seat-priority ties, seats swapped between playings).

import assert from 'node:assert/strict';
import engine from '../game/src/engine.js';
import botsModule from '../game/src/bots.js';

const {
  runDuel, ordersForSeed, flattenSteps, logHash,
  ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT,
} = engine;
const { BOTS, botById } = botsModule;

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// --- Order sequence shape -------------------------------------------------
for (const seed of ['1', '42', '137', '2024', 'hello']) {
  const orders = ordersForSeed(seed);
  ok(orders.length === ORDERS_PER_DUEL, `seed ${seed}: exactly 30 orders`);
  for (const o of orders) {
    ok(o.size >= 1 && o.size <= 5, `seed ${seed}: size ${o.size} in 1..5`);
    ok(o.ceiling >= 8 && o.ceiling <= 28, `seed ${seed}: ceiling ${o.ceiling} in 8..28`);
  }
}
ok(JSON.stringify(ordersForSeed('42')) === JSON.stringify(ordersForSeed('42')),
  'same seed -> same orders');
ok(JSON.stringify(ordersForSeed('42')) !== JSON.stringify(ordersForSeed('43')),
  'different seed -> different orders');

// --- Determinism for every ordered bot pair -------------------------------
for (const a of BOTS) {
  for (const b of BOTS) {
    if (a === b) continue;
    const first = runDuel('42', a, b);
    const second = runDuel('42', a, b);
    ok(JSON.stringify(first) === JSON.stringify(second),
      `${a.id} vs ${b.id}: identical log on re-run`);
    ok(first.hash === second.hash && first.hash === logHash(first),
      `${a.id} vs ${b.id}: stable log hash ${first.hash}`);
  }
}

// --- Rules inside one duel --------------------------------------------------
const log = runDuel('42', botById('taktik-v2'), botById('sprint'));
ok(log.playings.length === 2, 'sequence played twice');
ok(log.playings[0].seat1Id === 'taktik-v2' && log.playings[1].seat1Id === 'sprint',
  'seats swapped in playing 2');
ok(flattenSteps(log).length === 60, '60 order steps total');
for (const playing of log.playings) {
  ok(playing.events.length === 30, `playing ${playing.playing}: 30 events`);
  const spent = { 'taktik-v2': 0, sprint: 0 };
  const earned = { 'taktik-v2': 0, sprint: 0 };
  for (const e of playing.events) {
    ok(e.cost === COST_PER_UNIT * e.size, 'cost is 3 per unit');
    for (const id of ['taktik-v2', 'sprint']) {
      if (e.invalid[id] === null) {
        ok(e.bids[id] > e.cost && e.bids[id] <= e.ceiling,
          `valid bid ${e.bids[id]} within (cost, ceiling]`);
      }
    }
    if (e.winnerId) {
      ok(e.invalid[e.winnerId] === null, 'winner bid was valid');
      ok(e.profit === e.bids[e.winnerId] - e.cost, 'profit = bid - cost');
      const loserId = e.winnerId === 'taktik-v2' ? 'sprint' : 'taktik-v2';
      if (e.invalid[loserId] === null) {
        ok(e.bids[e.winnerId] <= e.bids[loserId], 'lowest valid bid wins');
        if (e.bids[e.winnerId] === e.bids[loserId]) {
          ok(e.winnerId === playing.seat1Id, 'equal bids -> Seat 1 priority');
        }
      }
      spent[e.winnerId] += e.size;
      earned[e.winnerId] += e.profit;
    } else {
      ok(e.invalid['taktik-v2'] !== null && e.invalid.sprint !== null,
        'unawarded order had no valid bid');
      ok(e.profit === 0, 'unawarded order pays nothing');
    }
    for (const id of ['taktik-v2', 'sprint']) {
      ok(e.capacityAfter[id] === START_CAPACITY - spent[id],
        'capacity accounting matches orders won');
      ok(e.capacityAfter[id] >= 0, 'capacity never negative');
      ok(e.scoreAfter[id] === earned[id], 'score accounting matches profits');
    }
  }
  ok(playing.score['taktik-v2'] === earned['taktik-v2'], 'playing score total');
}
ok(log.totals['taktik-v2'] === log.playings[0].score['taktik-v2'] + log.playings[1].score['taktik-v2'],
  'duel total = sum of both playings');
const expectedWinner = log.totals['taktik-v2'] === log.totals.sprint
  ? null
  : (log.totals['taktik-v2'] > log.totals.sprint ? 'taktik-v2' : 'sprint');
ok(log.winnerId === expectedWinner, 'higher total wins, equal totals draw');

// --- A bot that always passes / always bids illegally never wins -----------
const passer = { id: 'passer', name: 'Passer', bid: () => null };
const cheat = { id: 'cheat', name: 'Cheat', bid: (s) => s.ceiling + 5 };
const vsPass = runDuel('7', botById('marge'), passer);
ok(vsPass.totals.passer === 0 && vsPass.winnerId === 'marge', 'passing bot scores 0');
const vsCheat = runDuel('7', cheat, botById('marge'));
ok(vsCheat.totals.cheat === 0, 'above-ceiling bids are invalid and never win');
const atCost = { id: 'at-cost', name: 'AtCost', bid: (s) => s.cost };
ok(runDuel('7', atCost, passer).totals['at-cost'] === 0,
  'bid equal to cost is invalid (must be above cost)');

// --- Tie-break: identical bots, Seat 1 takes every tied order --------------
const mirror = { id: 'mirror', name: 'Mirror', bid: (s) => (s.ceiling > s.cost ? s.cost + 2 : null) };
const mirrorLog = runDuel('99', mirror, { ...mirror, id: 'mirror-2', name: 'Mirror 2' });
for (const playing of mirrorLog.playings) {
  for (const e of playing.events) {
    // While both bids are valid and equal, Seat 1 must win. (Once Seat 1
    // has spent its capacity winning ties, Seat 2 wins unopposed instead.)
    const bothValid = e.invalid.mirror === null && e.invalid['mirror-2'] === null;
    if (bothValid) ok(e.winnerId === playing.seat1Id, 'mirror tie -> Seat 1 wins');
  }
}

console.log(`duel.test.mjs: all ${checks} checks passed`);
console.log(`example: seed 42, Taktik v2 vs Sprint -> ${log.result}, log hash #${log.hash}`);
