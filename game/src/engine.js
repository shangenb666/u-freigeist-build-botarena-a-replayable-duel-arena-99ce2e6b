// BotArena duel engine (classic script: works from file:// with no build step) — pure, deterministic, no DOM, no network.
//
// Discipline 1: sealed-bid delivery orders.
//   * A duel is exactly 30 orders; each needs 1-5 capacity units and pays
//     at most (its ceiling) 8-28 points.
//   * Each bot starts each playing with 24 capacity units.
//   * Both bots see the order size, the ceiling and their own remaining
//     capacity, then submit one hidden integer bid, or pass (null).
//   * A bid is valid only if it is above the bot's cost (3 points per
//     capacity unit), not above the ceiling, and the bot has enough
//     capacity left. An order with no valid bid goes to nobody.
//   * The lowest valid bid wins; on equal bids the fixed seat priority
//     decides: Seat 1 (the left seat) always wins ties. This is shown in
//     the UI and recorded in every log.
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * The same 30-order sequence is played twice with the seats swapped
//     (so each bot holds Seat 1 once). Higher total score wins the duel;
//     equal totals are a draw.
//
// Determinism: the order sequence and every bot's `state.random` value are
// derived only from the seed, so the same seed + same two bots always
// produce a byte-identical duel log (and therefore the same log hash).

const ORDERS_PER_DUEL = 30;
const START_CAPACITY = 24;
const COST_PER_UNIT = 3;
const SEAT_PRIORITY = 'Seat 1 wins ties (fixed)';

/** FNV-1a 32-bit hash of a string, as an unsigned integer. */
function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, seedable PRNG returning floats in [0, 1). */
function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 orders for a seed: [{ index, size 1-5, ceiling 8-28 }]. */
function ordersForSeed(seed) {
  const rng = mulberry32(hashString(`botarena:orders:${seed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21),
    });
  }
  return orders;
}

/**
 * One deterministic pseudo-random value in [0, 1) for a bot on one order.
 * Derived from seed + playing + seat + order, so a bot that uses
 * `state.random` (e.g. Zufall-fix) is still perfectly replayable.
 */
function botRandom(seed, playing, seat, orderIndex) {
  const rng = mulberry32(hashString(`botarena:bot:${seed}:${playing}:${seat}:${orderIndex}`));
  return rng();
}

/** Why a bid is invalid, or null when it is valid. Pass (null) is separate. */
function invalidReason(bid, order, capacity) {
  if (bid === null || bid === undefined) return 'passed';
  if (!Number.isInteger(bid)) return 'not an integer bid';
  const cost = COST_PER_UNIT * order.size;
  if (bid <= cost) return `bid ${bid} is not above cost ${cost}`;
  if (bid > order.ceiling) return `bid ${bid} exceeds ceiling ${order.ceiling}`;
  if (capacity < order.size) return `only ${capacity} capacity left, order needs ${order.size}`;
  return null;
}

function askBot(bot, state) {
  // A bot is a function (state) => integer bid | null (pass). A throwing or
  // misbehaving bot simply passes; the duel itself never crashes.
  try {
    const bid = bot.bid(state);
    return bid === undefined ? null : bid;
  } catch {
    return null;
  }
}

/**
 * Play one playing of the sequence. `seat1Bot` holds Seat 1 (tie priority),
 * `seat2Bot` holds Seat 2. Returns per-order events keyed by bot id.
 */
function playOnce({ seed, playing, orders, seat1Bot, seat2Bot }) {
  const bots = [seat1Bot, seat2Bot];
  const capacity = { [seat1Bot.id]: START_CAPACITY, [seat2Bot.id]: START_CAPACITY };
  const score = { [seat1Bot.id]: 0, [seat2Bot.id]: 0 };
  const events = [];

  for (const order of orders) {
    const cost = COST_PER_UNIT * order.size;
    const bids = {};
    const validity = {};
    bots.forEach((bot, seatIdx) => {
      const state = {
        seed,
        playing,
        seat: seatIdx + 1,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost,
        capacity: capacity[bot.id],
        score: score[bot.id],
        random: botRandom(seed, playing, seatIdx + 1, order.index),
      };
      bids[bot.id] = askBot(bot, state);
      validity[bot.id] = invalidReason(bids[bot.id], order, capacity[bot.id]);
    });

    const valid = bots.filter((bot) => validity[bot.id] === null);
    let winner = null;
    let profit = 0;
    let reason;
    if (valid.length === 0) {
      reason = 'No valid bid — the order goes to nobody.';
    } else if (valid.length === 1) {
      winner = valid[0];
      const loser = bots.find((bot) => bot !== winner);
      reason = `${winner.name} wins unopposed: ${loser.name} ${validity[loser.id]}.`;
    } else if (bids[seat1Bot.id] === bids[seat2Bot.id]) {
      winner = seat1Bot;
      reason = `Equal bids at ${bids[winner.id]} — fixed seat priority gives the order to Seat 1 (${winner.name}).`;
    } else {
      winner = bids[seat1Bot.id] < bids[seat2Bot.id] ? seat1Bot : seat2Bot;
      const loser = bots.find((bot) => bot !== winner);
      reason = `${winner.name} wins with the lower bid (${bids[winner.id]} vs ${bids[loser.id]}).`;
    }

    if (winner) {
      profit = bids[winner.id] - cost;
      capacity[winner.id] -= order.size;
      score[winner.id] += profit;
    }

    events.push({
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bids: { ...bids },
      invalid: { ...validity },
      winnerId: winner ? winner.id : null,
      profit,
      capacityAfter: { ...capacity },
      scoreAfter: { ...score },
      reason,
    });
  }
  return { playing, seat1Id: seat1Bot.id, seat2Id: seat2Bot.id, events, score: { ...score } };
}

/** Short hash of a duel log (canonical JSON without the hash field). */
function logHash(log) {
  const { hash, ...rest } = log;
  const canonical = JSON.stringify(rest);
  const a = hashString(canonical);
  const b = hashString(`botarena:hash2:${canonical.length}:${canonical}`);
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, 12);
}

/**
 * Run a full duel: the seed's 30 orders played twice, seats swapped.
 * `botA` holds Seat 1 in playing 1, `botB` holds Seat 1 in playing 2.
 * Returns the complete, JSON-serialisable duel log.
 */
function runDuel(seed, botA, botB) {
  const orders = ordersForSeed(seed);
  const playings = [
    playOnce({ seed, playing: 1, orders, seat1Bot: botA, seat2Bot: botB }),
    playOnce({ seed, playing: 2, orders, seat1Bot: botB, seat2Bot: botA }),
  ];
  const totals = {
    [botA.id]: playings[0].score[botA.id] + playings[1].score[botA.id],
    [botB.id]: playings[0].score[botB.id] + playings[1].score[botB.id],
  };
  const winnerId = totals[botA.id] === totals[botB.id]
    ? null
    : (totals[botA.id] > totals[botB.id] ? botA.id : botB.id);
  const log = {
    app: 'BotArena',
    version: 1,
    discipline: 'sealed-bid delivery orders',
    seed: String(seed),
    seatPriority: SEAT_PRIORITY,
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    orders,
    playings,
    totals,
    winnerId,
    result: winnerId === null
      ? `Draw ${totals[botA.id]}–${totals[botB.id]}`
      : `${winnerId === botA.id ? botA.name : botB.name} wins ${totals[winnerId]}–${totals[winnerId === botA.id ? botB.id : botA.id]}`,
  };
  log.hash = logHash(log);
  return log;
}

/** Flatten a log into 60 steps (playing 1 orders 1-30, then playing 2). */
function flattenSteps(log) {
  const steps = [];
  for (const playing of log.playings) {
    for (const event of playing.events) {
      steps.push({ playing: playing.playing, seat1Id: playing.seat1Id, ...event });
    }
  }
  return steps;
}

// Publish for the browser (window.BotArenaEngine) and for Node tests
// (CommonJS), so the exact same file is what ships and what is tested.
const BotArenaEngine = {
  ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT, SEAT_PRIORITY,
  hashString, mulberry32, ordersForSeed, botRandom, invalidReason,
  logHash, runDuel, flattenSteps,
};
if (typeof module !== 'undefined' && module.exports) module.exports = BotArenaEngine;
if (typeof window !== 'undefined') window.BotArenaEngine = BotArenaEngine;
