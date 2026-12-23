// BotArena built-in bots. Every bot is deterministic: same visible state in,
// same bid out. The only "randomness" available is state.random, which the
// engine derives from the duel seed, so replays are exact.
//
// Bot interface (see the Developer page / README):
//   bid(state) -> integer bid | null (pass)
//   state = { seed, playing, seat, orderIndex, ordersLeft, size, ceiling,
//             cost, capacity, score, random }
// A bid only counts when cost < bid <= ceiling and capacity >= size.

const clampBid = (bid, state) => {
  if (state.capacity < state.size) return null;
  if (state.ceiling <= state.cost) return null; // no profitable bid exists
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(bid)));
};

// Sprint — bids just above cost to win volume. Fills its 24 capacity fast,
// earns 1-2 points per order, and often has nothing left for the late,
// high-ceiling orders.
const sprint = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'Bids low, wins volume, empties early.',
  color: '#ff7847',
  bid(state) {
    return clampBid(state.cost + (state.size >= 4 ? 3 : 2), state);
  },
};

// Marge — bids for margin: asks for roughly 60% of the headroom between
// cost and ceiling. Loses cheap orders to Sprint, keeps capacity for the
// orders that actually pay.
const marge = {
  id: 'marge',
  name: 'Marge',
  tagline: 'Bids for margin, not for volume.',
  color: '#ffd166',
  bid(state) {
    const headroom = state.ceiling - state.cost;
    return clampBid(state.cost + Math.ceil(headroom * 0.5), state);
  },
};

// Taktik v1 — first adaptive version: shades its margin by how much
// capacity it has per remaining order. Plenty of capacity -> bid keener;
// capacity scarce -> demand more margin. No endgame logic, no ceiling
// quality filter.
const taktikV1 = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  tagline: 'Adaptive margin from capacity pressure (v1).',
  color: '#4cc9f0',
  bid(state) {
    if (state.capacity < state.size) return null;
    const pressure = state.capacity / Math.max(1, state.ordersLeft); // units per order
    const share = pressure >= 1.2 ? 0.25 : pressure >= 0.8 ? 0.45 : 0.65;
    return clampBid(state.cost + Math.ceil((state.ceiling - state.cost) * share), state);
  },
};

// Taktik v2 — the tuned version used in the version comparison:
//   * skips poor orders early (low ceiling per unit) to save capacity,
//   * bids keener when capacity would otherwise go unused,
//   * spends leftover capacity aggressively in the endgame,
//   * never bids the bare minimum on big orders (seat-priority insurance:
//     one point above the obvious floor wins the tie-break war).
const taktikV2 = {
  id: 'taktik-v2',
  name: 'Taktik v2',
  tagline: 'Adaptive + quality filter + endgame spend-down (v2).',
  color: '#4361ee',
  bid(state) {
    if (state.capacity < state.size) return null;
    const perUnit = state.ceiling / state.size;
    const pressure = state.capacity / Math.max(1, state.ordersLeft);
    const endgame = state.ordersLeft <= 6;
    // Quality filter: early on, refuse orders paying under 4.6/unit unless
    // capacity is plentiful relative to the orders left.
    if (!endgame && perUnit < 4.6 && pressure < 1.1) return null;
    let share;
    if (endgame) share = pressure >= 1 ? 0.12 : 0.35;
    else if (pressure >= 1.3) share = 0.18;
    else if (pressure >= 0.9) share = 0.38;
    else if (pressure >= 0.6) share = 0.55;
    else share = 0.72;
    let bid = state.cost + Math.ceil((state.ceiling - state.cost) * share);
    if (state.size >= 4 && bid === state.cost + 1) bid += 1;
    return clampBid(bid, state);
  },
};

// Zufall-fix — seeded pseudo-random margin. Uses only state.random, so the
// same seed always reproduces the same "random" bids. Passes ~15% of orders.
const zufallFix = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'Seeded pseudo-random margin — replayable chaos.',
  color: '#b388ff',
  bid(state) {
    if (state.capacity < state.size) return null;
    if (state.random < 0.15) return null;
    const share = 0.1 + state.random * 0.75;
    return clampBid(state.cost + Math.ceil((state.ceiling - state.cost) * share), state);
  },
};

// Sparfuchs — the hoarder. Only bids when the ceiling per unit is rich, or
// when the endgame forces it to spend. Starves against Sprint, feasts when
// the late orders pay.
const sparfuchs = {
  id: 'sparfuchs',
  name: 'Sparfuchs',
  tagline: 'Hoards capacity for rich orders only.',
  color: '#2ec4b6',
  bid(state) {
    if (state.capacity < state.size) return null;
    const perUnit = state.ceiling / state.size;
    if (state.ordersLeft > 8 && perUnit < 5.0) return null;
    const share = state.ordersLeft <= 8 ? 0.4 : 0.58;
    return clampBid(state.cost + Math.ceil((state.ceiling - state.cost) * share), state);
  },
};

const BOTS = [sprint, marge, taktikV1, taktikV2, zufallFix, sparfuchs];

function botById(id) {
  return BOTS.find((bot) => bot.id === id) ?? BOTS[0];
}

// Publish for the browser (window.BotArenaBots) and for Node tests.
const BotArenaBots = { BOTS, botById };
if (typeof module !== 'undefined' && module.exports) module.exports = BotArenaBots;
if (typeof window !== 'undefined') window.BotArenaBots = BotArenaBots;
