// Ticket-economy simulation (S3-02, W6-S6-07): plays full Trail Games headless with the real rules engine (src/js/game.js) on virtual
// timers and reports, per row, win share, rounds, stalled count, unspent tickets at the end, ticket-sink usage and guardrail statuses.
// Seat 0 of the HUMAN rows is a "human profile": it plays with the Hard AI's heuristics but its own answer accuracy.
// Usage: node tools/econ-sim.mjs [games per row = 300] [row numbers, comma separated = all] [--check]
// --check (or SIM_CHECK=1): fail non-zero on any breached completion, round-ceiling, or economy guardrail and print explicit pass/warn/fail statuses.
// PACE=normal|brisk|fast node tools/econ-sim.mjs 30 1   reports seconds per AI turn (waits from the rules engine, walks estimated at 245 ms a step).
// ECON='{"EXPRESS_COST":8}' node tools/econ-sim.mjs 200 1   overrides constants in game.js ECON for one run.
// ALL_IN=1 node tools/econ-sim.mjs 300 13,14   seat 0 stakes the most it may at every Post Time (S3-14): the boldest a human could play the wager.
// Every row also reports `postTime`: how many Post Time visits there were per game, the share of them where the hoard was above the usual cap (BASE_CAP), and the biggest hoard seen there.
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = {};
globalThis.QUESTIONS = JSON.parse(fs.readFileSync(REPO + '/data/questions.json', 'utf8'));
globalThis.TIMELINE = JSON.parse(fs.readFileSync(REPO + '/data/timeline-lite.json', 'utf8'));
globalThis.BOARD_GEO = JSON.parse(fs.readFileSync(REPO + '/data/board-geo.json', 'utf8'));
let now = 0, q = [], seq = 0;
globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
const imp = (f) => import(pathToFileURL(REPO + '/src/js/' + f).href);
const Game = await imp('game.js'); const Board = await imp('board.js'); const { makeRng } = await imp('util.js');
const { G, AI_ACC } = Game;
if (process.env.ECON && Game.ECON) { const o = JSON.parse(process.env.ECON); for (const k of Object.keys(o)) Game.ECON[k] = (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? { ...Game.ECON[k], ...o[k] } : o[k]; }
const ORIG = JSON.parse(JSON.stringify(AI_ACC));
const rawArgs = process.argv.slice(2);
const CHECK = rawArgs.includes('--check') || process.env.SIM_CHECK === '1';
const posArgs = rawArgs.filter((a) => !a.startsWith('--'));
const N = +(posArgs[0] || 300);
const ROUND_LIMIT = +(process.env.MAX_ROUNDS || 400);
let hopMs = 0, rolls = 0, SPEED = 'fast', pt = { visits: 0, big: 0, max: 0 };
const HOP_MS = 245; // the average walk step in render.js (170 to 320 ms), scaled by the AI speed's hop factor
function stepHuman(profile) {
  const tr = G.state.trail;
  const p = tr.players[tr.turn];
  if (p.kind !== 'human') return false;
  switch (tr.phase) {
    case 'roll': {
      if (p.lap > 0 && Game.canExpress(p) && (!Game.eligible(p) || Board.hops(p.node, Board.TRAILHEAD, true) >= 3)) { Game.express(); return true; }
      if (!p.lap && Game.canExpress(p)) { Game.express(); return true; }
      if (Game.canTrolley(p)) {
        const opts = Game.trolleyOptions(p);
        const best = opts.slice().sort((a, b) => Game.goalHops(p, a) - Game.goalHops(p, b) || a - b)[0];
        const gain = Game.goalHops(p, p.node) - Game.goalHops(p, best);
        if ((Game.eligible(p) && gain > 0) || (!Game.eligible(p) && gain >= 3) || (p.tickets >= 5 && G.rng.next() < 0.3 && gain > 0)) { Game.trolley(best); return true; }
      }
      Game.roll(); return true;
    }
    case 'choose': {
      const sorted = tr.dests.slice().sort((a, b) => Game.scoreDest(p, b.node) - Game.scoreDest(p, a.node) || a.node - b.node);
      const best = sorted[0]?.node;
      if (!tr.rerolled && p.tickets >= Game.rerollCost(p) + Game.ECON.AI_REROLL_KEEP && best != null) {
        const bn = Board.NODES[best], bt = bn?.type, el = Game.eligible(p);
        const gb = Game.goalHops(p, best), g = Game.goalHops(p, p.node) - gb;
        const tGain = (bt === 'trolley' || bt === 'start') ? (Game.goalHops(p, best) - Math.min(...Board.TROLLEYS.filter((id) => id !== best).map((id) => Game.goalHops(p, id)))) : 0;
        const good = el && (best === Board.TOWER || bt === 'trailhead') || !el && bt === 'landmark' && !p.stamps.includes(bn.cat)
          || bt === 'warp' && (!el || gb - Game.goalHops(p, Board.TRAILHEAD) > 2) || bt === 'vent' && gb > Game.goalHops(p, Board.ventPartner(best))
          || (bt === 'trolley' || bt === 'start') && p.tickets >= Game.ECON.TROLLEY_COST && tGain >= 3;
        if (!good && (g <= 0 || (!Board.NODES[p.node].spur && (g <= 2 || bt === 'jury')))) { Game.reroll(); return true; }
      }
      Game.choose(best); return true;
    }
    case 'question': {
      const qu = G.state.question;
      const lm = ['landmark', 'warpLandmark', 'expressLandmark'].includes(qu.purpose);
      const wantHint = !qu.removed.length && Game.freeTickets(p, qu) >= Game.lifelineCost(qu) && (qu.purpose === 'summit' || (lm && !qu.hadStamp && qu.difficulty === 'hard'));
      if (wantHint) Game.lifeline();
      const acc = profile[qu.difficulty] * (qu.purpose === 'summit' ? 0.9 : 1);
      const a = qu.removed.length ? acc + (1 - acc) / 2 : acc;
      Game.answer(G.rng.next() < a ? 'correct' : 'wrong');
      return true;
    }
    case 'feedback': case 'orderResult': case 'postcard': case 'jury': case 'summit': case 'stuck': case 'skipped':
      return Game.proceed() !== false;
    case 'vent':
      Game.vent(Game.goalHops(p, tr.pending.to) < Game.goalHops(p, p.node)); return true;
    case 'wager': {
      pt.visits++; if (p.tickets > Game.ECON.WAGER_BASE_CAP) pt.big++; pt.max = Math.max(pt.max, p.tickets);
      const behind = tr.players.some((o) => o !== p && Board.stampCount(o) > Board.stampCount(p));
      const amt = process.env.ALL_IN && tr.turn === 0 ? Game.wagerCap(p) : Math.min(Game.wagerCap(p), 4 + (behind ? 1 : 0));
      Game.setWager(amt); return true;
    }
    case 'order': {
      const evs = tr.pending.events, right = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y);
      const ok = G.rng.next() < profile.medium;
      Game.order(ok ? right : [right[1], right[0], right[2]]); return true;
    }
    case 'warp': {
      const opts = tr.pending.options;
      const best = opts.slice().sort((a, b) => Game.goalHops(p, a) - Game.goalHops(p, b) || a - b)[0];
      Game.warp(best); return true;
    }
    case 'pass': Game.pass(); return true;
    default: return false;
  }
}
function runGame(seats, target, seed, ev, qdiff = 'adaptive', humanProfile = null) {
  q = []; now = 0;
  G.rng = makeRng(seed);
  G.state = { settings: { aiSpeed: SPEED, timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
  G.hooks.announce = (m) => { if (/ rolled a /.test(m)) rolls++; if (/re-roll/.test(m)) ev.reroll++; else if (/Express/.test(m)) ev.express++; else if (/hint/.test(m)) ev.hint++; else if (/50\/50/.test(m)) ev.fifty++; else if (/trolley to/.test(m)) ev.trolley++; else if (/wagers/.test(m)) ev.wager++; };
  G.hooks.moveToken = (p, pth, cb, mode) => { hopMs += (mode === 'jump' ? 700 : (pth.length - 1) * HOP_MS) * Game.hopScale(); cb(); };
  G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
  const players = seats.map((l) => (l === 'human' ? { kind: 'human' } : { kind: 'ai', level: l }));
  Game.newTrail({ players, target, qdiff });
  let guard = 0;
  while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
    const tr = G.state.trail;
    if (humanProfile && tr.players[tr.turn].kind === 'human' && stepHuman(humanProfile)) {
      if (G.state.trail.round > ROUND_LIMIT) break;
      continue;
    }
    q.sort((a, b) => a.t - b.t || a.id - b.id);
    const n = q.shift(); if (!n) break; now = n.t;
    if (tr.phase === 'wager') { const p = tr.players[tr.turn]; pt.visits++; if (p.tickets > Game.ECON.WAGER_BASE_CAP) pt.big++; pt.max = Math.max(pt.max, p.tickets); if (process.env.ALL_IN && tr.turn === 0) Game.setWager(Game.wagerCap(p)); }
    n.fn();
    if (G.state.trail.round > ROUND_LIMIT) break;
  }
  const t = G.state.trail;
  return { over: t.phase === 'over', winner: t.winner, rounds: t.round, players: t.players, now };
}
const med = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
function evaluateGuardrails(out, seats, target, n) {
  const checks = [];
  const add = (metric, status, actual, limit, note) => checks.push({ metric, status, actual, limit, note });
  add('completion', out.stalled === 0 ? 'pass' : 'fail', `${out.games}/${n} (stalled=${out.stalled})`, 'stalled === 0', out.stalled ? `${out.stalled} game(s) stalled past ${ROUND_LIMIT} rounds` : 'all games finished');
  const maxRounds = target <= 4 ? 40 : target >= 8 ? 75 : 55;
  add('roundsMedian', out.roundsMedian != null && out.roundsMedian <= maxRounds ? 'pass' : 'fail', out.roundsMedian, `<= ${maxRounds}`, out.roundsMedian == null ? 'no completed games' : `median rounds ${out.roundsMedian}`);
  const maxMedTix = out.endTicketsMedian.reduce((m, v) => (v == null ? m : Math.max(m, v)), 0);
  add('endTicketsMedian', maxMedTix > 12 ? 'fail' : maxMedTix > 8 ? 'warn' : 'pass', maxMedTix, '<= 12 (warn > 8)', `max seat median ${maxMedTix}`);
  const hardOnly = seats.every((s) => s === 'hard');
  if (n >= 50 && !hardOnly) {
    const tr = out.per_game.trolley;
    add('trolley', tr <= 0 ? 'fail' : tr < 0.5 ? 'warn' : 'pass', tr, '> 0 (warn < 0.5)', tr <= 0 ? 'zero trolley utilization' : tr < 0.5 ? 'low trolley utilization' : 'healthy trolley utilization');
  }
  if (out.postTime.visitsPerGame > 0) {
    const h = out.postTime.shareHoardOverCap;
    add('postTimeHoard', h > 85 ? 'fail' : h > 60 ? 'warn' : 'pass', h, '<= 85% (warn > 60%)', `Post Time hoard > base cap ${h}%`);
  }
  const easyOnly = seats.every((s) => s === 'easy');
  const fiftyFail = easyOnly ? 36 : 30;
  const fiftyWarn = easyOnly ? 26 : 22;
  const f = out.per_game.fifty;
  add('fiftySpam', f > fiftyFail ? 'fail' : f > fiftyWarn ? 'warn' : 'pass', f, `<= ${fiftyFail} (warn > ${fiftyWarn})`, `50/50 hints ${f}/game`);
  if (n >= 50 && out.label === 'AI medium mirror') {
    const ok = out.per_game.reroll > 0 && out.per_game.express >= 4.0;
    add('mediumTravel', ok ? 'pass' : 'fail', `reroll=${out.per_game.reroll}, express=${out.per_game.express}`, 'reroll > 0 && express >= 4.0', ok ? 'Medium exercises paid Express & re-rolls' : 'Medium travel economy inactive');
  }
  if (n >= 50 && (out.label.startsWith('AI medium vs hard') || out.label === 'AI easy vs medium')) {
    const w = out.win[1];
    add('tierOrdering', w > 50 && w <= 75 ? 'pass' : 'fail', w, '50 < win[1] <= 75', `${out.label} upper tier win ${w}%`);
  } else if (n >= 50 && out.label === 'AI easy vs hard') {
    const w = out.win[1];
    add('tierOrdering', w > 55 && w < 97 ? 'pass' : 'fail', w, '55 < win[1] < 97', `${out.label} upper tier win ${w}%`);
  }
  const fail = checks.filter((c) => c.status === 'fail').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  const pass = checks.filter((c) => c.status === 'pass').length;
  return { status: fail ? 'fail' : warn ? 'warn' : 'pass', pass, warn, fail, checks };
}
let anyFail = false;
function batch(label, seats, target, n = N, profile = null, qdiff = 'adaptive') {
  for (const l of ['easy', 'medium', 'hard']) Object.assign(AI_ACC[l], ORIG[l]);
  const hasRealHuman = seats.includes('human');
  if (profile && !hasRealHuman) Object.assign(AI_ACC.hard, profile);
  const ev = { reroll: 0, express: 0, hint: 0, fifty: 0, trolley: 0, wager: 0 }; pt = { visits: 0, big: 0, max: 0 };
  let totalNow = 0; hopMs = 0; rolls = 0;
  const wins = seats.map(() => 0); const rounds = []; const tix = seats.map(() => []); const ans = seats.map(() => 0); const cor = seats.map(() => 0); let done = 0;
  for (let i = 0; i < n; i++) {
    const r = runGame(seats, target, 1000 + i, ev, qdiff, hasRealHuman ? profile : null);
    totalNow += r.now; if (!r.over) continue; done++; wins[r.winner]++; rounds.push(r.rounds);
    r.players.forEach((p, k) => { tix[k].push(p.tickets); ans[k] += p.answered; cor[k] += p.correct; });
  }
  const stalled = n - done;
  rounds.sort((a, b) => a - b);
  if (process.env.PACE) {
    const out = { label, speed: SPEED, games: done, stalled, turns: rolls, waitMsPerTurn: rolls ? Math.round(totalNow / rolls) : null, hopMsPerTurn: rolls ? Math.round(hopMs / rolls) : null, secondsPerTurn: rolls ? +((totalNow + hopMs) / rolls / 1000).toFixed(2) : null };
    console.log(JSON.stringify(out));
    if (stalled > 0) { anyFail = true; console.error(`[FAIL] ${label}: completion stalled=${stalled}/${n}`); }
    return out;
  }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const out = {
    label, games: done, stalled,
    win: wins.map((w) => (done ? +(100 * w / done).toFixed(1) : 0)),
    acc: cor.map((c, k) => (ans[k] ? +(100 * c / ans[k]).toFixed(1) : null)),
    roundsMedian: rounds.length ? rounds[Math.floor(rounds.length / 2)] : null,
    endTicketsMedian: tix.map(med),
    endTicketsMean: tix.map((a) => (a.length ? +mean(a).toFixed(1) : null)),
    per_game: Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, done ? +(v / done).toFixed(1) : 0])),
    postTime: { visitsPerGame: done ? +(pt.visits / done).toFixed(1) : 0, shareHoardOverCap: pt.visits ? +(100 * pt.big / pt.visits).toFixed(1) : 0, maxHoard: pt.max },
  };
  if (qdiff !== 'adaptive') out.qdiff = qdiff;
  out.guardrails = evaluateGuardrails(out, seats, target, n);
  console.log(JSON.stringify(out));
  if (stalled > 0) {
    anyFail = true;
    console.error(`[FAIL] ${label}: completion stalled=${stalled}/${n} (exceeded ${ROUND_LIMIT}-round guard)`);
  } else if (CHECK) {
    const tag = out.guardrails.status.toUpperCase();
    const notes = out.guardrails.checks.filter((c) => c.status !== 'pass').map((c) => `${c.metric}=${c.actual} (${c.status}: limit ${c.limit})`).join('; ');
    console.error(`[${tag}] ${label}: pass=${out.guardrails.pass} warn=${out.guardrails.warn} fail=${out.guardrails.fail}${notes ? ' | ' + notes : ''}`);
    if (out.guardrails.fail > 0) anyFail = true;
  }
  return out;
}
const HUMANS = { fan: { easy: 0.85, medium: 0.65, hard: 0.45 }, strong: { easy: 0.92, medium: 0.8, hard: 0.6 }, casual: { easy: 0.75, medium: 0.5, hard: 0.3 }, expert: { easy: 0.97, medium: 0.9, hard: 0.8 } };
const ROWS = [
  () => batch('AI easy mirror', ['easy', 'easy'], 6),
  () => batch('AI medium mirror', ['medium', 'medium'], 6),
  () => batch('AI hard mirror', ['hard', 'hard'], 6),
  () => batch('AI 4p medium', ['medium', 'medium', 'medium', 'medium'], 6),
  () => batch('AI medium mirror target8', ['medium', 'medium'], 8),
  () => batch('AI medium mirror target4', ['medium', 'medium'], 4),
  () => batch('AI medium vs hard', ['medium', 'hard'], 6),
  () => batch('AI easy vs hard', ['easy', 'hard'], 6),
  () => batch('AI easy vs medium', ['easy', 'medium'], 6),
  ...Object.entries(HUMANS).map(([k, acc]) => () => batch('HUMAN ' + k + ' vs Medium AI', ['hard', 'medium'], 6, N, acc)),
  () => batch('HUMAN fan vs Medium AI target8', ['hard', 'medium'], 8, N, HUMANS.fan),
  () => batch('HUMAN strong vs Medium AI target8', ['hard', 'medium'], 8, N, HUMANS.strong),
  () => batch('AI medium vs hard (relaxed)', ['medium', 'hard'], 6, N, null, 'relaxed'),
  () => batch('AI medium vs hard (expert)', ['medium', 'hard'], 6, N, null, 'expert'),
  () => batch('HUMAN casual vs Medium AI (adaptive)', ['human', 'medium'], 6, N, HUMANS.casual, 'adaptive'),
  () => batch('HUMAN casual vs Medium AI (relaxed)', ['human', 'medium'], 6, N, HUMANS.casual, 'relaxed'),
  () => batch('HUMAN casual vs Medium AI (expert)', ['human', 'medium'], 6, N, HUMANS.casual, 'expert'),
];
if (process.env.PACE) { SPEED = process.env.PACE; }
const pick = (posArgs[1] || ROWS.map((_, i) => i).join(',')).split(',').map(Number);
const produced = [];
for (const i of pick) produced.push(ROWS[i]());
if (CHECK && !process.env.PACE && N >= 50) {
  const byLabel = Object.fromEntries(produced.map((r) => [r.label, r]));
  const aiSet = ['AI medium vs hard', 'AI medium vs hard (relaxed)', 'AI medium vs hard (expert)'].map((k) => byLabel[k]).filter(Boolean);
  if (aiSet.length >= 2) {
    const medAcc = aiSet.map((r) => r.acc[0]), hardAcc = aiSet.map((r) => r.acc[1]);
    const medSpread = +(Math.max(...medAcc) - Math.min(...medAcc)).toFixed(1);
    const hardSpread = +(Math.max(...hardAcc) - Math.min(...hardAcc)).toFixed(1);
    const ok = medSpread <= 1.0 && hardSpread <= 1.0;
    console.error(`[${ok ? 'PASS' : 'FAIL'}] QDIFF AI invariance: medAcc=${medAcc.join('/')} (spread ${medSpread}pp <= 1.0pp), hardAcc=${hardAcc.join('/')} (spread ${hardSpread}pp <= 1.0pp)`);
    if (!ok) anyFail = true;
  }
  const cAd = byLabel['HUMAN casual vs Medium AI (adaptive)'];
  const cRx = byLabel['HUMAN casual vs Medium AI (relaxed)'];
  const cEx = byLabel['HUMAN casual vs Medium AI (expert)'];
  if (cAd && cRx) {
    const cSet = cEx ? [cRx, cAd, cEx] : [cRx, cAd];
    const aiAcc = cSet.map((r) => r.acc[1]);
    const aiSpread = +(Math.max(...aiAcc) - Math.min(...aiAcc)).toFixed(1);
    const reliefOk = cRx.win[0] > cAd.win[0] + 5 && (!cEx || cAd.win[0] > cEx.win[0]);
    const accOk = aiSpread <= 3.0;
    const ok = reliefOk && accOk;
    console.error(`[${ok ? 'PASS' : 'FAIL'}] QDIFF Casual-vs-Medium relief: win=${cSet.map((r) => r.win[0]).join('/')} (relaxed ${cRx.win[0]}% > adaptive ${cAd.win[0]}% + 5pp${cEx ? ` > expert ${cEx.win[0]}%` : ''}), medAI_acc=${aiAcc.join('/')} (spread ${aiSpread}pp <= 3.0pp)`);
    if (!ok) anyFail = true;
  }
}
if (anyFail) process.exitCode = 1;
