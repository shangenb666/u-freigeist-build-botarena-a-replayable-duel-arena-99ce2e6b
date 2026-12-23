// BotArena UI — five screens over the deterministic engine in engine.js.
// The whole duel is computed up front from (seed, botA, botB); the Arena and
// Replay screens are two ways of stepping through that one immutable log,
// which is what makes "replay a loss move by move" exact.

(() => {
'use strict';
// Classic scripts (engine.js, bots.js loaded before this file) so the app
// opens straight from file:// — ES modules would be blocked by CORS there.
const { runDuel, flattenSteps, logHash, START_CAPACITY } = window.BotArenaEngine;
const { BOTS, botById } = window.BotArenaBots;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- shared duel viewer (Arena + Replay) ---------------- */

class DuelViewer {
  constructor(prefix) {
    this.p = prefix;
    this.log = null;
    this.steps = [];
    this.cursor = 0; // 0 = before order 1; k = after k orders (of 60)
    this.timer = null;
  }

  load(seed, botAId, botBId, cursor = 0) {
    this.stop();
    this.log = runDuel(seed, botById(botAId), botById(botBId));
    this.steps = flattenSteps(this.log);
    this.cursor = Math.max(0, Math.min(60, cursor));
    this.render();
  }

  get botA() { return botById(this.log.bots[0].id); }
  get botB() { return botById(this.log.bots[1].id); }

  // State after `cursor` orders, from bot A's perspective. Scores/capacity
  // reset between playings; the running duel total accumulates both.
  stateAt(cursor) {
    const [a, b] = [this.botA.id, this.botB.id];
    if (cursor === 0) {
      return {
        step: null, playing: 1, seat1Id: a,
        score: { [a]: 0, [b]: 0 }, capacity: { [a]: START_CAPACITY, [b]: START_CAPACITY },
        duelTotal: { [a]: 0, [b]: 0 },
      };
    }
    const step = this.steps[cursor - 1];
    const first = this.log.playings[0].score;
    const duelTotal = step.playing === 1
      ? { ...step.scoreAfter }
      : { [a]: first[a] + step.scoreAfter[a], [b]: first[b] + step.scoreAfter[b] };
    return {
      step, playing: step.playing, seat1Id: step.seat1Id,
      score: step.scoreAfter, capacity: step.capacityAfter, duelTotal,
    };
  }

  seedbarHTML() {
    const done = this.cursor >= 60;
    return `<span><span class="k">SEED</span> <span class="v">${esc(this.log.seed)}</span></span>`
      + `<span><span class="k">LOG HASH</span> <span class="v">#${this.log.hash}</span></span>`
      + `<span class="result">${done ? esc(this.log.result) : `${esc(this.botA.name)} vs ${esc(this.botB.name)}`}</span>`;
  }

  botCardHTML(bot, st) {
    const seat = st.seat1Id === bot.id ? 1 : 2;
    const step = st.step;
    let bidChip = '<span class="bid-chip">— sealed —</span>';
    if (step) {
      const bid = step.bids[bot.id];
      const invalid = step.invalid[bot.id];
      if (bid === null || bid === undefined) bidChip = '<span class="bid-chip invalid">PASS</span>';
      else if (invalid) bidChip = `<span class="bid-chip invalid">bid ${bid} ✗</span>`;
      else if (step.winnerId === bot.id) bidChip = `<span class="bid-chip won">bid ${bid} · +${step.profit} ✓</span>`;
      else bidChip = `<span class="bid-chip">bid ${bid}</span>`;
    }
    const cap = st.capacity[bot.id];
    return `<span class="seat-badge ${seat === 1 ? 'priority' : ''}">SEAT ${seat}${seat === 1 ? ' · WINS TIES' : ''}</span>`
      + `<div class="bot-name" style="color:${bot.color}">${esc(bot.name)}</div>`
      + `<div class="bot-tag">${esc(bot.tagline)}</div>`
      + `<div class="score-label">DUEL TOTAL</div>`
      + `<div class="big-score">${st.duelTotal[bot.id]}</div>`
      + `<div class="hint">this playing: ${st.score[bot.id]} pts</div>`
      + bidChip
      + `<div class="cap-bar"><div class="cap-fill" style="width:${(cap / START_CAPACITY) * 100}%;background:${bot.color}"></div></div>`
      + `<div class="cap-label">capacity ${cap} / ${START_CAPACITY}</div>`;
  }

  orderHTML(st) {
    const step = st.step ?? this.steps[0];
    const label = st.step
      ? `PLAYING ${st.playing} OF 2 · ORDER ${step.orderIndex + 1} / 30`
      : 'READY · PLAYING 1 OF 2';
    const units = '▦'.repeat(step.size) + '▢'.repeat(5 - step.size);
    const verdict = st.step
      ? `<p class="why">${esc(step.reason)}</p>`
      : '<p class="why">Bids are sealed. Press Play or Step to reveal order 1.</p>';
    return `<p class="order-title">${label}</p>`
      + `<div class="order-units" aria-hidden="true">${units}</div>`
      + `<div class="order-main">${step.size} units · ceiling ${step.ceiling}</div>`
      + `<div class="order-sub">cost ${step.cost} (3/unit) · valid bid: ${step.cost + 1}–${step.ceiling}`
      + `${step.ceiling <= step.cost ? ' · <b>no profitable bid exists</b>' : ''}</div>`
      + verdict;
  }

  tableHTML() {
    const [a, b] = [this.botA, this.botB];
    const playing = this.cursor === 0 ? 1 : this.steps[this.cursor - 1].playing;
    const rows = this.steps
      .filter((s) => s.playing === playing)
      .map((s) => {
        const idx = (s.playing - 1) * 30 + s.orderIndex + 1;
        const cls = idx === this.cursor ? 'current' : idx > this.cursor ? 'future' : '';
        const fmt = (bot) => {
          const bid = s.bids[bot.id];
          if (bid === null || bid === undefined) return 'pass';
          return s.invalid[bot.id] ? `${bid} ✗` : String(bid);
        };
        const winner = s.winnerId ? botById(s.winnerId).name : '—';
        return `<tr class="clickable ${cls}" data-cursor="${idx}"><td>#${s.orderIndex + 1}</td>`
          + `<td>${s.size}u</td><td>≤${s.ceiling}</td><td>${fmt(a)}</td><td>${fmt(b)}</td>`
          + `<td>${esc(winner)}</td><td>${s.profit ? '+' + s.profit : '·'}</td>`
          + `<td>${s.scoreAfter[a.id]}–${s.scoreAfter[b.id]}</td>`
          + `<td>${s.capacityAfter[a.id]}/${s.capacityAfter[b.id]}</td></tr>`;
      }).join('');
    return `<thead><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>${esc(a.name)} bid</th>`
      + `<th>${esc(b.name)} bid</th><th>Winner</th><th>Profit</th><th>Score</th><th>Capacity</th></tr></thead>`
      + `<tbody>${rows}</tbody>`;
  }

  render() {
    if (!this.log) return;
    const st = this.stateAt(this.cursor);
    $(`${this.p}-seedbar`).innerHTML = this.seedbarHTML();
    const cardA = $(`${this.p}-card-a`);
    const cardB = $(`${this.p}-card-b`);
    cardA.innerHTML = this.botCardHTML(this.botA, st);
    cardB.innerHTML = this.botCardHTML(this.botB, st);
    cardA.style.borderTopColor = this.botA.color;
    cardB.style.borderTopColor = this.botB.color;
    cardA.classList.toggle('winner', !!st.step && st.step.winnerId === this.botA.id);
    cardB.classList.toggle('winner', !!st.step && st.step.winnerId === this.botB.id);
    $(`${this.p}-order`).innerHTML = this.orderHTML(st);
    $(`${this.p}-table`).innerHTML = this.tableHTML();
    $(`${this.p}-scrub`).value = this.cursor;
    $(`${this.p}-progress`).textContent = this.cursor === 0
      ? 'before order 1'
      : `playing ${st.playing}/2 · order ${st.step.orderIndex + 1}/30 · step ${this.cursor}/60`;
    const why = $(`${this.p}-why`);
    if (why) {
      why.textContent = st.step
        ? `Playing ${st.playing}, order ${st.step.orderIndex + 1} (${st.step.size} units, ceiling ${st.step.ceiling}, cost ${st.step.cost}): ${st.step.reason}`
        : 'Step forward to see why each order was won or lost.';
    }
    if (this.onRender) this.onRender(st);
  }

  go(cursor) {
    this.cursor = Math.max(0, Math.min(60, cursor));
    this.render();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const btn = $(`${this.p}-play`);
    if (btn) btn.textContent = '▶ Play';
  }

  togglePlay(intervalMs) {
    if (this.timer) { this.stop(); return; }
    if (this.cursor >= 60) this.go(0);
    $(`${this.p}-play`).textContent = '⏸ Pause';
    this.timer = setInterval(() => {
      if (this.cursor >= 60) { this.stop(); return; }
      this.go(this.cursor + 1);
      if (this.cursor >= 60) this.stop();
    }, intervalMs);
  }

  bindTransport(speedEl) {
    $(`${this.p}-first`).onclick = () => { this.stop(); this.go(0); };
    $(`${this.p}-back`).onclick = () => { this.stop(); this.go(this.cursor - 1); };
    $(`${this.p}-step`).onclick = () => { this.stop(); this.go(this.cursor + 1); };
    $(`${this.p}-last`).onclick = () => { this.stop(); this.go(60); };
    $(`${this.p}-play`).onclick = () => this.togglePlay(speedEl ? Number(speedEl.value) : 800);
    $(`${this.p}-scrub`).oninput = (e) => { this.stop(); this.go(Number(e.target.value)); };
    $(`${this.p}-table`).onclick = (e) => {
      const row = e.target.closest('tr[data-cursor]');
      if (row) { this.stop(); this.go(Number(row.dataset.cursor)); }
    };
  }
}

/* ---------------- Arena chart ---------------- */

function drawChart(viewer) {
  const canvas = $('arena-chart');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const [a, b] = [viewer.botA, viewer.botB];
  const totals = [];
  for (let k = 0; k <= 60; k++) totals.push(viewer.stateAt(k));
  const maxScore = Math.max(40, ...totals.map((t) => Math.max(t.duelTotal[a.id], t.duelTotal[b.id])));
  const x = (k) => 34 + (k / 60) * (W - 48);
  const yScore = (v) => H - 26 - (v / maxScore) * (H - 52);
  const yCap = (v) => H - 26 - (v / START_CAPACITY) * (H - 52) * 0.55;

  ctx.strokeStyle = 'rgba(159,176,216,0.25)';
  ctx.fillStyle = '#9fb0d8';
  ctx.font = '12px system-ui';
  for (const frac of [0, 0.5, 1]) {
    const v = Math.round(maxScore * frac);
    ctx.beginPath(); ctx.moveTo(34, yScore(v)); ctx.lineTo(W - 14, yScore(v)); ctx.stroke();
    ctx.fillText(String(v), 6, yScore(v) + 4);
  }
  // Seat-swap divider after order 30.
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.setLineDash([5, 5]);
  ctx.beginPath(); ctx.moveTo(x(30), 12); ctx.lineTo(x(30), H - 26); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffd166';
  ctx.fillText('seats swap', x(30) + 5, 22);
  ctx.fillStyle = '#9fb0d8';
  ctx.fillText('order 1', x(0), H - 8);
  ctx.fillText('order 30 · playing 2', x(60) - 108, H - 8);

  const line = (bot, pick, y, dashed, width) => {
    ctx.strokeStyle = bot.color;
    ctx.lineWidth = width;
    ctx.setLineDash(dashed ? [4, 4] : []);
    ctx.beginPath();
    totals.forEach((t, k) => {
      const px = x(k);
      const py = y(pick(t, bot.id));
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  };
  line(a, (t, id) => t.duelTotal[id], yScore, false, 3);
  line(b, (t, id) => t.duelTotal[id], yScore, false, 3);
  line(a, (t, id) => t.capacity[id], yCap, true, 1.6);
  line(b, (t, id) => t.capacity[id], yCap, true, 1.6);

  // Cursor marker.
  ctx.strokeStyle = '#eef2ff';
  ctx.beginPath(); ctx.moveTo(x(viewer.cursor), 12); ctx.lineTo(x(viewer.cursor), H - 26); ctx.stroke();
  $('arena-legend').innerHTML =
    `<span class="dot" style="background:${a.color}"></span>${esc(a.name)} duel total (solid) &amp; capacity (dashed)`
    + ` · <span class="dot" style="background:${b.color}"></span>${esc(b.name)} — full 60-order trajectory, white line = cursor`;
}

/* ---------------- Leaderboard ---------------- */

function parseSeeds(text) {
  return text.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
}

function runLeaderboard() {
  const seeds = parseSeeds($('leaderboard-seeds').value);
  const stats = new Map(BOTS.map((bot) => [bot.id, {
    bot, w: 0, d: 0, l: 0, points: 0, scoreSum: 0, duels: 0,
  }]));
  const matrix = new Map(); // "aId>bId" -> wins of a over b
  let duelCount = 0;
  for (const a of BOTS) {
    for (const b of BOTS) {
      if (a === b) continue;
      // Ordered pairs = each pair in both seat orders (a holds Seat 1 in
      // playing 1 here; the a/b-swapped duel is the other seat order).
      for (const seed of seeds) {
        const log = runDuel(seed, a, b);
        duelCount++;
        const sa = stats.get(a.id);
        sa.duels++;
        sa.scoreSum += log.totals[a.id];
        if (log.winnerId === a.id) {
          sa.w++; sa.points += 3;
          matrix.set(`${a.id}>${b.id}`, (matrix.get(`${a.id}>${b.id}`) ?? 0) + 1);
        } else if (log.winnerId === null) {
          sa.d++; sa.points += 1;
        } else {
          sa.l++;
        }
      }
    }
  }
  const rows = [...stats.values()].sort((x, y) =>
    y.points - x.points || (y.scoreSum / y.duels) - (x.scoreSum / x.duels));
  const medals = ['🥇', '🥈', '🥉'];
  $('leaderboard-method').textContent =
    `${BOTS.length} bots · every ordered pair (both seat orders) · seeds ${seeds.join(', ')} · `
    + `${duelCount} duels · each duel = 30 orders played twice with seats swapped. `
    + 'Fully deterministic: re-running with the same seeds reproduces this table exactly.';
  $('leaderboard-table').innerHTML =
    '<thead><tr><th>#</th><th>Bot</th><th>Duels</th><th>W</th><th>D</th><th>L</th>'
    + '<th>League points (3/1/0)</th><th>Avg score</th></tr></thead><tbody>'
    + rows.map((r, i) => `<tr><td><span class="medal">${medals[i] ?? ''}</span> ${i + 1}</td>`
      + `<td><span class="dot" style="background:${r.bot.color}"></span><b>${esc(r.bot.name)}</b></td>`
      + `<td>${r.duels}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td>`
      + `<td><b>${r.points}</b></td><td>${(r.scoreSum / r.duels).toFixed(1)}</td></tr>`).join('')
    + '</tbody>';
  $('leaderboard-matrix').innerHTML =
    '<thead><tr><th>wins vs →</th>' + BOTS.map((b) => `<th>${esc(b.name)}</th>`).join('') + '</tr></thead><tbody>'
    + BOTS.map((a) => `<tr><td><span class="dot" style="background:${a.color}"></span>${esc(a.name)}</td>`
      + BOTS.map((b) => (a === b ? '<td>·</td>' : `<td>${matrix.get(`${a.id}>${b.id}`) ?? 0}</td>`)).join('')
      + '</tr>').join('')
    + '</tbody>';
  $('leaderboard-bots').innerHTML = BOTS.map((bot) =>
    `<div class="roster-card" style="border-top-color:${bot.color}"><b style="color:${bot.color}">${esc(bot.name)}</b>`
    + `<p>${esc(bot.tagline)}</p></div>`).join('');
}

/* ---------------- Version comparison ---------------- */

function runCompare() {
  const x = botById($('compare-x').value);
  const y = botById($('compare-y').value);
  const opponents = ['compare-o1', 'compare-o2', 'compare-o3'].map((id) => botById($(id).value));
  const seeds = parseSeeds($('compare-seeds').value);
  const changed = [];
  let xTotal = 0;
  let yTotal = 0;
  let xWins = 0;
  let yWins = 0;
  const perOpponent = [];

  for (const opp of opponents) {
    let ox = 0;
    let oy = 0;
    for (const seed of seeds) {
      const logX = runDuel(seed, x, opp);
      const logY = runDuel(seed, y, opp);
      ox += logX.totals[x.id];
      oy += logY.totals[y.id];
      if (logX.winnerId === x.id) xWins++;
      if (logY.winnerId === y.id) yWins++;
      // Diff order by order: same seed, same opponent, same seat layout —
      // only the version under test differs.
      for (let p = 0; p < 2; p++) {
        for (let i = 0; i < 30; i++) {
          const ex = logX.playings[p].events[i];
          const ey = logY.playings[p].events[i];
          const winnerX = ex.winnerId === x.id ? 'X' : ex.winnerId === opp.id ? 'opp' : '—';
          const winnerY = ey.winnerId === y.id ? 'Y' : ey.winnerId === opp.id ? 'opp' : '—';
          const profitX = ex.winnerId === x.id ? ex.profit : 0;
          const profitY = ey.winnerId === y.id ? ey.profit : 0;
          if (winnerX.replace('X', 'V') !== winnerY.replace('Y', 'V') || profitX !== profitY) {
            changed.push({
              opp, seed, playing: p + 1, order: i + 1, size: ex.size, ceiling: ex.ceiling,
              bidX: ex.bids[x.id], bidY: ey.bids[y.id], bidOppX: ex.bids[opp.id], bidOppY: ey.bids[opp.id],
              winnerX, winnerY, profitX, profitY,
            });
          }
        }
      }
    }
    perOpponent.push({ opp, ox, oy });
    xTotal += ox;
    yTotal += oy;
  }

  const diff = yTotal - xTotal;
  const duels = opponents.length * seeds.length;
  $('compare-summary').innerHTML =
    `<p class="delta-big">${esc(y.name)} ${diff >= 0 ? '+' : ''}${diff} points vs ${esc(x.name)}`
    + ` <span class="hint">over ${duels} duels each (same ${opponents.length} opponents × seeds ${seeds.join(', ')})</span></p>`
    + '<div class="table-wrap"><table><thead><tr><th>Opponent</th>'
    + `<th>${esc(x.name)} total</th><th>${esc(y.name)} total</th><th>Difference (Y − X)</th></tr></thead><tbody>`
    + perOpponent.map(({ opp, ox, oy }) => `<tr><td><span class="dot" style="background:${opp.color}"></span>${esc(opp.name)}</td>`
      + `<td>${ox}</td><td>${oy}</td><td class="${oy - ox >= 0 ? 'pos' : 'neg'}">${oy - ox >= 0 ? '+' : ''}${oy - ox}</td></tr>`).join('')
    + `<tr><td><b>All opponents</b> (duel wins: X ${xWins}/${duels}, Y ${yWins}/${duels})</td>`
    + `<td><b>${xTotal}</b></td><td><b>${yTotal}</b></td>`
    + `<td class="${diff >= 0 ? 'pos' : 'neg'}"><b>${diff >= 0 ? '+' : ''}${diff}</b></td></tr>`
    + '</tbody></table></div>'
    + `<p class="hint">${changed.length} orders changed winner or profit between versions `
    + `(of ${duels * 60} compared). The table below lists every one.</p>`;

  const fmtBid = (bid) => (bid === null || bid === undefined ? 'pass' : bid);
  $('compare-changed').innerHTML =
    '<thead><tr><th>Opponent</th><th>Seed</th><th>Playing</th><th>Order</th><th>Size/Ceiling</th>'
    + `<th>${esc(x.name)} bid → winner (+profit)</th><th>${esc(y.name)} bid → winner (+profit)</th><th>Δ profit</th></tr></thead><tbody>`
    + changed.map((c) => `<tr><td>${esc(c.opp.name)}</td><td>${esc(c.seed)}</td><td>${c.playing}</td>`
      + `<td>#${c.order}</td><td>${c.size}u / ≤${c.ceiling}</td>`
      + `<td>${fmtBid(c.bidX)} (opp ${fmtBid(c.bidOppX)}) → ${c.winnerX}${c.profitX ? ' +' + c.profitX : ''}</td>`
      + `<td>${fmtBid(c.bidY)} (opp ${fmtBid(c.bidOppY)}) → ${c.winnerY}${c.profitY ? ' +' + c.profitY : ''}</td>`
      + `<td class="${c.profitY - c.profitX >= 0 ? 'pos' : 'neg'}">${c.profitY - c.profitX >= 0 ? '+' : ''}${c.profitY - c.profitX}</td></tr>`).join('')
    + '</tbody>';
}

/* ---------------- Developer: export / import ---------------- */

function setupDeveloper(arena, replay) {
  const status = (msg) => { $('dev-status').textContent = msg; };
  $('dev-export').onclick = () => {
    $('dev-json').value = JSON.stringify(arena.log, null, 2);
    status(`Exported arena duel: seed ${arena.log.seed}, hash #${arena.log.hash}, ${arena.log.result}.`);
  };
  $('dev-download').onclick = () => {
    const blob = new Blob([JSON.stringify(arena.log, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-seed-${arena.log.seed}-${arena.log.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importLog = (text) => {
    let log;
    try {
      log = JSON.parse(text);
    } catch {
      status('Import failed: not valid JSON.');
      return;
    }
    if (log.app !== 'BotArena' || !log.seed || !Array.isArray(log.bots) || log.bots.length !== 2) {
      status('Import failed: not a BotArena duel log (missing app/seed/bots).');
      return;
    }
    const [idA, idB] = log.bots.map((b) => b.id);
    if (!BOTS.some((b) => b.id === idA) || !BOTS.some((b) => b.id === idB)) {
      status(`Import failed: unknown bot id (${idA} / ${idB}) — add that bot to game/src/bots.js first.`);
      return;
    }
    // Re-run from the seed and compare hashes: a genuine log reproduces
    // exactly; a tampered or stale one is caught here.
    const rerun = runDuel(log.seed, botById(idA), botById(idB));
    if (log.hash !== rerun.hash || logHash(log) !== log.hash) {
      status(`Import rejected: hash mismatch (file #${log.hash ?? 'none'} vs re-run #${rerun.hash}). `
        + 'The log was edited or produced by different bot code.');
      return;
    }
    $('replay-a').value = idA;
    $('replay-b').value = idB;
    $('replay-seed').value = log.seed;
    replay.load(log.seed, idA, idB, 60);
    status(`Imported and verified ✓ seed ${log.seed}, hash #${log.hash}, ${log.result}. Opened in Replay.`);
    showScreen('replay');
  };
  $('dev-import').onclick = () => importLog($('dev-json').value);
  $('dev-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    $('dev-json').value = text;
    importLog(text);
  };
}

/* ---------------- Wiring ---------------- */

function fillBotSelect(id, selectedId) {
  $(id).innerHTML = BOTS.map((bot) =>
    `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${esc(bot.name)}</option>`).join('');
}

function showScreen(name) {
  document.querySelectorAll('.tab').forEach((tab) =>
    tab.classList.toggle('active', tab.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((screen) =>
    screen.classList.toggle('active', screen.id === `screen-${name}`));
}

function init() {
  fillBotSelect('arena-a', 'taktik-v2');
  fillBotSelect('arena-b', 'sprint');
  fillBotSelect('replay-a', 'taktik-v2');
  fillBotSelect('replay-b', 'sprint');
  fillBotSelect('compare-x', 'taktik-v1');
  fillBotSelect('compare-y', 'taktik-v2');
  fillBotSelect('compare-o1', 'sprint');
  fillBotSelect('compare-o2', 'marge');
  fillBotSelect('compare-o3', 'zufall-fix');

  const arena = new DuelViewer('arena');
  const replay = new DuelViewer('replay');
  arena.onRender = () => drawChart(arena);
  arena.bindTransport($('arena-speed'));
  replay.bindTransport(null);

  const startArena = (cursor = 0) =>
    arena.load($('arena-seed').value.trim() || '42', $('arena-a').value, $('arena-b').value, cursor);
  $('arena-start').onclick = () => startArena(0);
  $('arena-random').onclick = () => {
    $('arena-seed').value = String(Math.floor(Math.random() * 100000));
    startArena(0);
  };
  $('replay-load').onclick = () =>
    replay.load($('replay-seed').value.trim() || '42', $('replay-a').value, $('replay-b').value, 0);
  $('replay-verify').onclick = () => {
    const again = runDuel(replay.log.seed, replay.botA, replay.botB);
    $('replay-verify-result').textContent = again.hash === replay.log.hash
      ? `✓ re-ran from seed ${replay.log.seed}: identical log, hash #${again.hash}`
      : `✗ mismatch: #${again.hash} vs #${replay.log.hash}`;
  };
  $('leaderboard-run').onclick = runLeaderboard;
  $('compare-run').onclick = runCompare;
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.onclick = () => showScreen(tab.dataset.screen);
  });
  setupDeveloper(arena, replay);

  // Screenshot presets (?shot=arena|replay|leaderboard|compare): fixed
  // seed/bots/cursor so the shipped screenshots are real, reproducible
  // renders of the app itself.
  const shot = new URLSearchParams(location.search).get('shot');
  if (shot === 'replay') {
    showScreen('replay');
    replay.load('42', 'taktik-v2', 'sprint', 42);
    arena.load('42', 'taktik-v2', 'sprint', 18);
  } else if (shot === 'leaderboard') {
    showScreen('leaderboard');
    arena.load('42', 'taktik-v2', 'sprint', 18);
    replay.load('42', 'taktik-v2', 'sprint', 42);
  } else if (shot === 'compare') {
    showScreen('compare');
    arena.load('42', 'taktik-v2', 'sprint', 18);
    replay.load('42', 'taktik-v2', 'sprint', 42);
  } else {
    showScreen('arena');
    arena.load('42', 'taktik-v2', 'sprint', shot === 'arena' ? 18 : 0);
    replay.load('42', 'taktik-v2', 'sprint', 42);
  }
  runLeaderboard();
  runCompare();
}

init();
})();
