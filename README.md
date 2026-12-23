# u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/shangenb666/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/shangenb666/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena — watch autonomous bots duel, replay any loss move by move from its seed, and prove your new bot version is actually better, order by order.**

Discipline 1 is sealed-bid delivery orders: 30 orders (1–5 capacity units, ceiling 8–28 points), each bot starts with 24 capacity, bids are hidden, the lowest valid bid wins (cost is 3/unit; a bid must be above cost and at or below the ceiling), equal bids go to Seat 1 by fixed priority, and the whole sequence is played twice with seats swapped. Higher total wins; equal totals draw.

`6 BOTS × 5 SCREENS × 30 ORDERS × 2 PLAYINGS · 90-DUEL ROUND-ROBIN · SEED + LOG HASH ON EVERY DUEL`

## Open it

No build step, no network, no dependencies. Either double-click **`game/index.html`** (classic scripts, so `file://` works in desktop Chrome), or serve it:

```sh
node serve.ts
# then open http://localhost:8080
```

Hand-in (copies `game/` and `screenshots/` to the output directory and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Engine checks (determinism + every duel rule, 995 assertions):

```sh
node tests/duel.test.mjs
```

## The five screens

1. **🏟 Arena** — pick bot A, bot B and a seed; play, pause, step forward/back, scrub. Both bids, the winner, capacity left and running score are visible on every order, with a score/capacity chart and a clickable order log. Seed and log hash sit in a large banner.
2. **⏪ Replay** — reopen any finished duel from its seed and step through all 60 orders; each step states why the order was won or lost (lower bid, Seat-1 tie priority, pass, invalid bid, no valid bid). "Verify determinism" re-runs the duel from the seed and compares hashes.
3. **🏆 Leaderboard** — round-robin of all six built-in bots, every ordered pair (both seat orders) over editable seeds: wins/draws/losses, league points (3/1/0), average score, plus a head-to-head matrix.
4. **🧪 Version comparison** — run version X and version Y (default: Taktik v1 vs Taktik v2) against the same three opponents on the same seeds; see the point difference per opponent and every order whose winner or profit changed.
5. **🛠 Developer** — the bot interface with a copy-paste template, the enforced rules, and JSON export/import of a full duel log. Import re-runs the log from its seed and rejects it if the hash does not reproduce.

## Built-in bots (all deterministic)

| Bot | Strategy |
|---|---|
| **Sprint** | Bids just above cost to win volume; empties its capacity early. |
| **Marge** | Bids for margin — asks ~50% of the headroom between cost and ceiling. |
| **Taktik v1** | Adaptive margin from capacity pressure (capacity per remaining order). |
| **Taktik v2** | v1 + order-quality filter + endgame spend-down + tie-break insurance on big orders. |
| **Zufall-fix** | Seeded pseudo-random margin (uses `state.random`, so replays are exact); passes ~15%. |
| **Sparfuchs** | Hoards capacity, only bids on rich orders or in the endgame. League champion on seeds 11/42/137 (39 points, 13W-0D-2L). |

## Bot interface

A bot is a JavaScript function/object that receives the visible state and returns one integer bid, or `null` to pass. Bidding is sealed: a bot never sees the opponent's bid.

```js
// game/src/bots.js
const myBot = {
  id: 'my-bot',              // unique, kebab-case
  name: 'MyBot',             // shown in the arena
  tagline: 'One-line strategy summary.',
  color: '#2ec4b6',          // UI accent
  bid(state) {
    // state = { seed, playing (1|2), seat (1|2), orderIndex (0-29),
    //           ordersLeft, size (1-5), ceiling (8-28), cost (= 3*size),
    //           capacity (own units left, starts at 24),
    //           score (own points this playing),
    //           random (deterministic in [0,1), derived from the seed) }
    if (state.capacity < state.size) return null; // pass
    return state.cost + 2;   // valid iff cost < bid <= ceiling
  },
};
```

## Add your own bot

1. Define it in `game/src/bots.js` following the template above.
2. Add it to the `BOTS` array at the bottom of that file — it immediately appears in every picker, the leaderboard round-robin and the version comparison.
3. Use `state.random` for any randomness, never `Math.random()`: that is what keeps the same seed producing the identical duel log (and hash).
4. Run `node tests/duel.test.mjs`, then compare your bot against the reference bots on the Version comparison screen before trusting a tuning change.

## Determinism

The order sequence and every bot's `state.random` value derive only from the seed (FNV-1a + mulberry32 in `game/src/engine.js`). Same seed + same two bots ⇒ byte-identical duel log, verified by the 12-hex-digit log hash shown on the Arena and Replay screens and embedded in exported JSON.

## Screenshots

`screenshots/1-arena.jpg` is the cover: Taktik v2 vs Sprint, seed 42, order 18 — Sprint has already spent all 24 capacity. `2-replay.jpg` replays the same duel at playing 2, order 12, with seed and hash in large type. `3-leaderboard.jpg` is the 90-duel round-robin; `4-compare.jpg` shows Taktik v2 beating v1 by 94 points over 9 identical duels each. All four are real renders of the app (`?shot=arena|replay|leaderboard|compare` presets, see `shots.json`).

## Layout

- `game/index.html` + `game/style.css` — the app shell and theme (no external assets)
- `game/src/engine.js` — pure deterministic duel engine (also imported by the tests)
- `game/src/bots.js` — the six reference bots and the `BOTS` registry
- `game/src/app.js` — the five screens, transport controls, chart, export/import
- `tests/duel.test.mjs` — determinism and rules checks
- `main.ts` / `serve.ts` / `vendor/makefun-game.ts` — hand-in program, local server, vendored kit library
- `screenshots/` — the four renders above

Entered on [make.fun](https://make.fun/?ref=xt6z1twn&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards

## License

MIT — see `LICENSE`.
