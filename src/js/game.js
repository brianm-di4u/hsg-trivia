// Trail Game rules engine + AI (MECHANICS §4, §6). All state lives in G.state (serializable);
// static board data lives in board.js. UI and renderer read the state and call these actions.
import { makeRng, clamp } from './util.js';
import { CATS, CAT, pickQuestion, makeQuestion, updateSkill, pickOrdering, pickPostcard, getQ, ERA, EVENTS } from './data.js';
import { NODES, START, TOWER, TRAILHEAD, TRAIL_FORK, TROLLEYS, LANDMARK, DISTRICTS, DISTRICT, reachable, ventPartner, isColdSpring, hops, climbInfo, isLandmarkCat, stampCount } from './board.js';
import { TOKEN_SHAPES, TOKEN_COLORS } from './art.js';
import { sfx, cancelGauge } from './audio.js';
import { AI_LINES } from './voices.js';

export const STAMP_CONTACT_S = 0.3025; // matches .qcard.slammed thump delay (302.5 ms in art.css)
export const STAMP_REDUCED_S = 0.24;   // distinct short post-verdict stamp acknowledgment in Reduced motion

export const G = {
  state: null,
  rng: makeRng(1),
  hooks: { update() {}, announce() {}, dailyStart() {}, moveToken() {}, effect() {}, save() {}, seen() {}, scene() {}, finish() {}, record() { return null; }, say() {}, journalDone() {}, onRoll() {}, cancelAnswer() {} },
  say: null, // the last thing a named opponent said: { pid, text, event }, for the question card
  voiceN: {}, // how many lines each character has spoken per event, so a character walks through their lines
  lastRecord: null, // what the Trail record made of the trip that just ended (earned achievements, personal bests), for the win card
  timers: [],
  paused: false, // set while the tab is hidden or the pause menu is open: no AI or auto-advance timer is armed
};

export const AI_NAMES = { easy: 'Doc Vapor', medium: 'Miss Promenade', hard: 'The Professor' };
export { AI_LINES }; // what each of the six names says, by event: see voices.js
const AI_EXTRA = ['Ticket Taker', 'Trail Boss', 'Lady Tufa'];
const AI_POOL = [AI_NAMES.easy, AI_NAMES.medium, AI_NAMES.hard, ...AI_EXTRA]; // six names for up to six AI seats

// Default name for every seat, never repeating: humans are "Traveler N"; each AI seat takes its level's
// name if still free, else the next unused name in AI_POOL. Other seats' typed names are reserved first.
export function defaultNames(seats) {
  const assigned = new Set();
  const wantedByLater = (idx) => new Set(
    seats.slice(idx + 1).filter((s) => s.kind === 'ai').map((s) => (s.persona && AI_PERSONAS[s.persona] ? s.persona : AI_NAMES[s.level || 'medium']))
  );
  return seats.map((s, i) => {
    if (s.kind !== 'ai') { const n = `Traveler ${i + 1}`; assigned.add(n); return n; }
    const others = new Set(seats.filter((_, j) => j !== i).map((x) => (x.name || '').trim()).filter(Boolean));
    const blocked = (x) => assigned.has(x) || others.has(x);
    const pref = s.persona && AI_PERSONAS[s.persona] ? s.persona : AI_NAMES[s.level || 'medium'];
    const later = wantedByLater(i);
    const pool = [pref, ...AI_POOL.filter((x) => !later.has(x)), ...AI_POOL];
    const n = pool.find((x) => !blocked(x)) || `Traveler ${i + 1}`;
    assigned.add(n); return n;
  });
}
// Chance a computer traveler answers right, by level and question difficulty. S3-09 pulled the tiers together so each level beats the one below it about 65 to 35
// (before: Easy 0.6/0.4/0.25, Hard 0.92/0.8/0.65; Medium is unchanged). Easy also moves at random less often: ECON.AI_EASY_RANDOM_MOVE.
export const AI_ACC = { easy: { easy: 0.72, medium: 0.52, hard: 0.32 }, medium: { easy: 0.8, medium: 0.6, hard: 0.4 }, hard: { easy: 0.82, medium: 0.63, hard: 0.43 } };
// ---------- Ticket economy: every number to retune lives here (S3-02) ----------
export const ECON = {
  START_TICKETS: 3,
  DISTRICT_PAY: { easy: 1, medium: 2, hard: 3 }, // tickets for a right answer on a district space
  LANDMARK_PAY: 2, // tickets for a right answer on a landmark, on top of the stamp
  REROLL_COSTS: [1, 2, 3, 4], // was a flat 1. The n-th re-roll of a trip costs REROLL_COSTS[n]; the last price repeats.
  LIFELINE_COST: 2, // the 50/50 on any question (unchanged)
  SUMMIT_HINT_COST: 4, // was 2: on the Summit question the same 50/50 is the Summit hint
  EXPRESS_HARD: false, // true makes the Express landmark question always a hard one
  EXPRESS_COST: 6, // new: jump to the nearest landmark that has no stamp yet, then answer its question
  TROLLEY_COST: 2, // unchanged
  WAGER_BASE_CAP: 5, WAGER_MAX_CAP: 10, WAGER_HOARD_SHARE: 0.25, // was a flat cap of 5: now the larger of 5 and 25% of the hoard, up to 10
  WAGER_ALL_IN_TARGET: 8, // S3-14: on a trip of this many stamps (the Grand Tour) a traveler may stake the whole hoard at Post Time (0 turns it off: the cap stays at most 10 whatever the hoard)
  SUMMIT_REDRAWS: 1, // S3-07: how many times a human may spin the Summit vane again for another category (0 turns the button off)
  FINAL_LAP_EXPRESS: 3, // S3-03: when the first traveler holds every stamp, the bell rings and each of the others may ride this many free Expresses (0 turns the Final Lap off; before wave 3 there was none)
  AI_EASY_RANDOM_MOVE: 0.15, // how often an Easy computer picks its destination at random instead of the best-scored one (S3-09: was 0.6; retuned from 0.1 so Medium holds clean >55% edge over Easy with surplus spending)
  AI_REROLL_KEEP: 3, // minimum tickets Hard keeps after re-rolling (Medium keeps +AI_MEDIUM_REROLL_EXTRA_KEEP)
  AI_REROLL_CHANCE: { easy: 0, medium: 0.2, hard: 1 }, // bounded landmark-pursuit re-rolls for Medium; Hard stays 1
  AI_MEDIUM_REROLL_EXTRA_KEEP: 3, // extra ticket reserve Medium keeps when re-rolling
  AI_EXPRESS_CHANCE: { easy: 0.3, medium: 0.4, hard: 1 }, // how readily each level buys an Express ticket when it can
  AI_EXPRESS_KEEP: { easy: 5, medium: 0, hard: 0 }, // excess tickets kept after buying paid Express (Easy only drains large >=11 hoards)
  AI_EXPRESS_MIN_HOPS: { easy: 4, medium: 4, hard: 0 }, // minimum weighted hops to missing landmark before Easy/Medium buys paid Express
  AI_HINT_SCOPE: { easy: 'core', medium: 'key', hard: 'landmark-hard' }, // which questions each level pays to 50/50 (Summit always; never routine 1-ticket easy districts)
  AI_HINT_KEEP: { easy: 2, medium: 4, hard: 0 }, // tickets an AI keeps after buying a 50/50
  AI_SUMMIT_HINT_KEEP: { easy: 4, medium: 3, hard: 0 }, // tiered tickets an AI keeps after buying the 4-ticket Summit hint under race pressure
  AI_PERSONA_SWING: 0.1, // S3-04: a named computer traveler is this much more likely to answer right in its strong categories and as much less in its weak ones (0 turns the personalities off; before wave 3 there were none)
  AI_PERSONA_STEER: 6, // S3-04: and its destination score gets this much for an ordinary space of a strong category (0 for none)
};
// S2-14: how hard the questions of a trip run. A player's hidden skill (0.35 to start, up with right answers, down with misses) picks the mix of
// easy, medium and hard; this scales it: Relaxed halves it, Adaptive is the skill itself (what every trip was before), Expert lifts it to between 0.5 and 1.
export const QDIFF = { relaxed: { mul: 0.5, add: 0, label: 'Relaxed' }, adaptive: { mul: 1, add: 0, label: 'Adaptive' }, expert: { mul: 0.5, add: 0.5, label: 'Expert' } };
export const qdiffOf = (t = T()) => (t && QDIFF[t.qdiff] ? t.qdiff : 'adaptive'); // a trip saved before the setting existed is Adaptive
export const questionSkill = (p, t = T()) => { const m = QDIFF[qdiffOf(t)]; return clamp(p.skill * m.mul + m.add, 0, 1); };
// S3-04: what each named computer traveler is good and bad at. The same number of strong and weak categories each, so a level's accuracy over the whole bank is what it was;
// The Professor is even across the board. Keyed by the seat's default name; a seat keeps its persona if the player types another name over it.
export const AI_PERSONAS = {
  'Doc Vapor': { up: ['Sports', 'Nature & Lakes'], down: ['Legends & Oddities', 'Entertainment'] },
  'Miss Promenade': { up: ['History', 'Places & Landmarks'], down: ['Sports', 'Nature & Lakes'] },
  'The Professor': { up: [], down: [] },
  'Ticket Taker': { up: ['Entertainment', 'Food & Culture'], down: ['Sports', 'Places & Landmarks'] },
  'Trail Boss': { up: ['Nature & Lakes', 'Places & Landmarks'], down: ['Entertainment', 'Food & Culture'] },
  'Lady Tufa': { up: ['Legends & Oddities', 'People'], down: ['History', 'Sports'] },
};
// The shift to a persona's chance of a right answer in a category, and the one line that says it (shown on the setup row and in the traveler list).
export const personaShift = (p, cat) => { const ps = p && AI_PERSONAS[p.persona]; return ps && ECON.AI_PERSONA_SWING ? (ps.up.includes(cat) ? ECON.AI_PERSONA_SWING : 0) - (ps.down.includes(cat) ? ECON.AI_PERSONA_SWING : 0) : 0; };
export const personaTrait = (persona) => { const ps = AI_PERSONAS[persona]; if (!ps) return ''; if (!ps.up.length) return 'Even across every category.'; const s = (l) => l.map((c) => CAT[c].short).join(', '); return `Sharp on ${s(ps.up)}. Shaky on ${s(ps.down)}.`; };
const aiChance = (p, diff, cat) => clamp(AI_ACC[p.level][diff] + personaShift(p, cat), 0.05, 0.97);
// ---------- AI pace (S1-03): how long each AI beat lasts ----------
// A wait is scaled by factor, then capped; hop scales the AI token's walk. 'brisk' is the default for a new player.
export const AI_PACE = {
  normal: { factor: 1, cap: Infinity, hop: 1 }, // the old default, labelled Relaxed (about 7 s a turn)
  brisk: { factor: 0.55, cap: Infinity, hop: 0.6 },
  fast: { factor: 1, cap: 220, hop: 0.35 },
};
export const DEFAULT_AI_SPEED = 'brisk';
// S3-11 / W6-S3-07: roughly how long a trip takes. Median rounds recalibrated from tools/econ-sim.mjs (Medium travelers, 300+ games a cell, seeds 1000+; index = travelers - 1).
export const TRIP_ROUNDS = { 4: [24, 19, 17, 16, 15, 14], 6: [36, 29, 26, 25, 24, 23], 8: [51, 42, 40, 37, 36, 33] };
const LEVEL_ROUNDS = { easy: 1.2, medium: 1, hard: 0.8 }; // a table of Easy computers took 43 rounds where Medium took 36, Hard 28 to 29
const TURN_SECONDS = { human: 20, normal: 6.6, brisk: 3.7, fast: 1.5 }; // computer turns are measured (PACE=... tools/econ-sim.mjs); a human turn (roll, choose, answer, read) is a plain guess
// Minutes for a trip: the seats are { kind, level }, the target is 4, 6 or 8.
export function tripMinutes(seats, target, aiSpeed = DEFAULT_AI_SPEED) {
  const n = Math.max(1, Math.min(6, seats.length)); const row = TRIP_ROUNDS[target] || TRIP_ROUNDS[6];
  const levels = seats.filter((s) => s.kind === 'ai').map((s) => LEVEL_ROUNDS[s.level] || 1);
  const rounds = row[n - 1] * (levels.length ? (levels.reduce((a, b) => a + b, 0) + (n - levels.length)) / n : 1);
  const secs = seats.reduce((a, s) => a + (s.kind === 'ai' ? TURN_SECONDS[aiSpeed] || TURN_SECONDS.brisk : TURN_SECONDS.human), 0);
  return (rounds * secs) / 60;
}
export const TARGETS = [{ n: 4, label: 'Day Trip' }, { n: 6, label: 'Weekend' }, { n: 8, label: 'Grand Tour' }];

export const T = () => G.state.trail;
export const cur = () => T().players[T().turn];
// extra: a second log line (a character's quip), read out together with msg so the live region does not drop either.
const log = (msg, extra) => { const t = T(); t.log.unshift(msg); if (extra) t.log.unshift(extra); if (t.log.length > 30) t.log.length = 30; G.hooks.announce(extra ? msg + ' ' + extra : msg); };

// ---------- opponent voices (S4-01 / W1-S5-02) ----------
const VOICE_GAP = 2; // a hard-question or miss quip is spoken at most once every this many rounds per character, so they do not talk over every turn
// Resolve an AI seat's voice source from its stable persona (falling back to p.name only for legacy persona-less saves).
export const voiceKey = (p) => (p && p.kind === 'ai' ? (p.persona && AI_LINES[p.persona] ? p.persona : AI_LINES[p.name] ? p.name : null) : null);
// A named opponent speaks: returns the log line (or null) and puts a speech bubble over the pawn. Never uses the dice, so a seeded game is unchanged.
function speak(p, event) {
  const vk = voiceKey(p);
  const set = vk && AI_LINES[vk]; const lines = set && set[event]; if (!lines) return null;
  if ((event === 'hard' || event === 'miss') && p.spoke !== undefined && T().round - p.spoke < VOICE_GAP) return null;
  const k = p.id + ':' + event; const n = G.voiceN[k] | 0; G.voiceN[k] = n + 1;
  const text = lines[n % lines.length]; p.spoke = T().round;
  G.say = { pid: p.id, text, event }; G.hooks.say(p, text);
  return `${p.name}: “${text}”`;
}
// When the trip ends every computer traveler has a last word, for the win card.
function closing(t) {
  const out = [];
  for (const p of t.players) {
    const vk = voiceKey(p);
    const set = vk && AI_LINES[vk]; if (!set) continue;
    const event = p.id === t.winner ? 'win' : 'lose'; const k = p.id + ':' + event; const n = G.voiceN[k] | 0; G.voiceN[k] = n + 1;
    out.push({ id: p.id, name: p.name, event, text: set[event][n % set[event].length] });
  }
  return out;
}
const eligible = (p) => stampCount(p) >= T().target;
export const isAI = (p = cur()) => p.kind === 'ai';
// The Trail record only counts what a human seat does (a computer traveler earns nothing for the player).
// Tag each earned action so checkpoint commits and retries apply it at most once (W6-P-N02).
let trailEventSeq = 0;
const trailEvent = (t, p, intent) => ({ kind: 'event', ...intent, actionId: `r${t.round}-t${t.turn}-p${p.id}-${++trailEventSeq}-${intent.ev}` });

// Keep the already chosen action and only its unspent delay across interruptions.
let beats = [], aiPlan = null;
function clearTimers() { for (const b of beats) clearTimeout(b.id); beats = []; G.timers = []; aiPlan = null; }
function ctxOk(c) {
  const t = G.state?.trail;
  return !!c && !!t && G.state.mode === 'trail' && t === c.trip && t.round === c.round && t.turn === c.turn && t.phase === c.phase
    && cur() === c.actor && (c.rollSeq == null || (t.rollSeq || 0) === c.rollSeq)
    && (c.phase !== 'question' || (G.state.question === c.question && G.state.question?.chosen === null));
}
function pruneBeats() {
  if (aiPlan && !ctxOk(aiPlan)) aiPlan = null;
  if (!beats.length) return;
  beats = beats.filter((b) => {
    if (!b.ctx || ctxOk(b.ctx)) return true;
    if (b.id != null) { clearTimeout(b.id); G.timers = G.timers.filter((x) => x !== b.id); b.id = null; }
    if (b.ctx === aiPlan) aiPlan = null;
    return false;
  });
}
function fireBeat(b) {
  b.id = null;
  if (G.state.mode !== 'trail' || G.state.scene !== 'game') return false;
  if (b.ctx && !ctxOk(b.ctx)) { if (aiPlan === b.ctx) aiPlan = null; return false; }
  if (aiPlan === b.ctx) aiPlan = null;
  b.fn();
  return true;
}
function arm(b) {
  b.at = performance.now() + b.left;
  const id = b.id = setTimeout(() => {
    if (G.paused || b.id !== id || !beats.includes(b)) return;
    G.timers = G.timers.filter((x) => x !== id); beats = beats.filter((x) => x !== b);
    fireBeat(b);
  }, b.left);
  G.timers.push(id);
}
function later(ms, fn, ctx = null) {
  const b = { left: ms * (globalThis.__TEST_BEAT_STRETCH || 1), fn, ctx, id: null, at: null };
  beats.push(b); if (!G.paused) arm(b); return b;
}
export function waits() { pruneBeats(); return beats.map((b) => (G.paused || b.at == null ? b.left : Math.max(0, b.at - performance.now()))); }
export function pendingPlan() {
  pruneBeats();
  if (!aiPlan || !ctxOk(aiPlan)) return null;
  const p = aiPlan;
  return { round: p.round, turn: p.turn, actor: p.actor.id, phase: p.phase, kind: p.kind, stage: p.stage || null, target: p.target ?? null, picks: p.picks ? p.picks.slice() : null, ok: p.ok ?? null };
}
const pace = () => AI_PACE[G.state.settings.aiSpeed] || AI_PACE[DEFAULT_AI_SPEED];
const aiDelay = (base) => Math.min(pace().cap, Math.round(base * pace().factor));
export const hopScale = () => pace().hop;
// Run the next waiting AI or auto-advance beat now (a key or a tap while an AI plays); during a walk, finish the walk.
export function skipBeat() {
  const t = G.state && G.state.trail;
  if (G.paused || !t || G.state.mode !== 'trail' || G.state.scene !== 'game' || !isAI()) return false;
  if (t.phase === 'moving') { G.hooks.finish(); return true; }
  pruneBeats();
  const b = beats.slice().sort((x, y) => (x.at ?? Infinity) - (y.at ?? Infinity))[0];
  if (!b) return false;
  clearTimeout(b.id); G.timers = G.timers.filter((x) => x !== b.id); beats = beats.filter((x) => x !== b);
  return fireBeat(b);
}
// Phases that end the turn by themselves after a short pause, with that pause in ms.
const HUMAN_WAIT = 700; // how long a human sees a stuck roll or a sit-out turn before it ends by itself (was 1200); Continue ends it at once
const AUTO_END = { landed: () => (isAI() ? aiDelay(500) : 450), stuck: () => (isAI() ? 1200 : HUMAN_WAIT), skipped: () => (isAI() ? aiDelay(900) : HUMAN_WAIT) };
function armAutoEnd(t) {
  if (G.state.scene !== 'game') return;
  const ctx = { trip: t, phase: t.phase, round: t.round, turn: t.turn, actor: cur() };
  later(AUTO_END[ctx.phase](), () => { if (ctxOk(ctx)) endTurn(); }, ctx);
}

export const VALID_TIMERS = [0, 10, 20, 30];
export const timerDim = (v) => (v === 0 ? 'off' : VALID_TIMERS.includes(v) ? String(v) : 'mixed');
export function trailTimer(t = T()) {
  if (!t || t.timerMixed || !VALID_TIMERS.includes(t.timerStart)) return 'mixed';
  return timerDim(t.timerStart);
}
// W1-S4-05: sticky Trail timer provenance — any rule change, reversion, synced edit, or unknown legacy history stays mixed.
export function noteTrailTimer(t, currentTimer) {
  if (!t || t.phase === 'over' || t.winner !== null) return false;
  const had = t.timerMixed === true;
  if (!VALID_TIMERS.includes(t.timerStart) || typeof t.timerMixed !== 'boolean') {
    t.timerMixed = true;
    if (!VALID_TIMERS.includes(t.timerStart)) t.timerStart = null;
  } else if (VALID_TIMERS.includes(currentTimer) && currentTimer !== t.timerStart) {
    t.timerMixed = true;
  }
  return t.timerMixed !== had;
}
const TABLE_ORDER = ['human', 'easy', 'medium', 'hard'];
export function trailTable(t = T()) {
  if (!t || !Array.isArray(t.players) || t.winner == null) return null;
  const others = t.players.filter((p) => p.id !== t.winner)
    .map((p) => (p.kind === 'human' ? 'human' : p.level))
    .filter((role) => TABLE_ORDER.includes(role))
    .sort((a, b) => TABLE_ORDER.indexOf(a) - TABLE_ORDER.indexOf(b));
  return others.length ? others.join('-') : 'solo';
}

// ---------- setup ----------
let rollSeq = 0;
export const nextRollSeq = () => ++rollSeq;
export function newTrail({ players, target = 6, qdiff = 'adaptive' }) {
  clearTimers();
  const seats = (players && players.length ? players : [{ kind: 'human' }, { kind: 'ai', level: 'medium' }]).slice(0, 6);
  const defaults = defaultNames(seats);
  const startTimer = VALID_TIMERS.includes(G.state.settings?.timer) ? G.state.settings.timer : 30;
  G.state.trail = {
    target, qdiff: QDIFF[qdiff] ? qdiff : 'adaptive', timerStart: startTimer, timerMixed: false,
    round: 1, turn: 0, phase: 'roll', roll: null, rollSeq: 0, rerolled: false, dests: [], sel: 0,
    players: seats.map((s, i) => {
      const name = (s.name || '').trim() || defaults[i];
      const persona = s.kind === 'ai' ? (s.persona && AI_PERSONAS[s.persona] ? s.persona : defaults[i]) : undefined;
      return { id: i, name, persona, kind: s.kind === 'ai' ? 'ai' : 'human', level: s.level || 'medium', shape: TOKEN_SHAPES[i], color: TOKEN_COLORS[i],
        node: START, stamps: [], tickets: ECON.START_TICKETS, rerolls: 0, skill: 0.35, skip: false, correct: 0, answered: 0, catStats: {}, streak: 0, ascentSteep: false, ascentPrep: false };
    }),
    pending: null, log: [], winner: null, lastTurnAt: Date.now(),
  };
  G.state.question = null; G.lastRecord = null; G.say = null; G.voiceN = {};
  G.state.mode = 'trail';
  // The departure banner and the standing goal line say what to collect; the log (shown under the turn header on a phone) does not say it a third time (C4-17).
  // A screen reader is told the whole sentence once (K-03): the log line is written without its own announcement.
  T().log.unshift('A new trip begins.'); G.hooks.announce(`A new trip begins. Collect ${target} stamps, then climb to the Mountain Tower.`);
  G.hooks.save();
  beginTurn();
}

function humans() { return T().players.filter((p) => p.kind === 'human').length; }

export function beginTurn() {
  clearTimers();
  const t = T(); const p = cur();
  t.roll = null; t.rollSeq = 0; t.rerolled = false; t.dests = []; t.sel = 0; t.pending = null; G.state.question = null;
  if (p.skip) {
    p.skip = false; log(`${p.name} sits out this turn (Grand Jury).`); t.phase = 'skipped';
    G.hooks.update();
    armAutoEnd(t);
    return;
  }
  t.phase = p.kind === 'human' && humans() >= 2 && G.state.settings.passScreen ? 'pass' : 'roll';
  G.hooks.update();
  aiMaybe();
}

export function pass() { if (!T() || T().phase !== 'pass') return false; clearTimers(); T().phase = 'roll'; G.hooks.update(); return true; }

// ---------- roll and move ----------
export function rollOptions(p, face) {
  const options = reachable(p.node, face, eligible(p));
  if (p.kind === 'ai') options.sort((a, b) => scoreDest(p, b.node) - scoreDest(p, a.node) || a.node - b.node);
  else options.sort((a, b) => NODES[a.node].x - NODES[b.node].x || NODES[a.node].y - NODES[b.node].y || a.node - b.node);
  return options;
}
export function roll(force) {
  const t = T(); if (t.phase !== 'roll') return false;
  clearTimers();
  const p = cur();
  t.roll = force ? clamp(force | 0, 1, 6) : 1 + G.rng.int(6);
  const seq = (t.rollSeq = ++rollSeq);
  t.dests = rollOptions(p, t.roll);
  G.hooks.onRoll?.();
  sfx('gauge', { n: t.roll, replace: true }, () => T() === t && t.rollSeq === seq && ['choose', 'stuck'].includes(t.phase));
  // A computer traveler's list is ordered best first (it takes the first). A human's is ordered across the board, left to right, so that nothing in the
  // order or in the preselected first row hints at the best move, and the arrow keys move across the map the way they read (S2-03).
  t.sel = 0;
  log(`${p.name} ${t.rerolled ? 're-rolled' : 'rolled'} a ${t.roll}.`);
  if (!t.dests.length) {
    t.phase = 'stuck'; log(`No space is exactly ${t.roll} steps away. ${p.name} waits in the steam.`);
    if (p.kind === 'human') G.hooks.save({ decision: true });
    G.hooks.update(); armAutoEnd(t);
    return true;
  }
  t.phase = 'choose';
  if (p.kind === 'human') G.hooks.save({ decision: true });
  G.hooks.update(); aiMaybe();
  return true;
}

// The n-th re-roll of a trip costs REROLL_COSTS[n] (the last price repeats); one re-roll per turn.
export const rerollCost = (p = cur()) => ECON.REROLL_COSTS[Math.min(p.rerolls | 0, ECON.REROLL_COSTS.length - 1)];
export function reroll() {
  const t = T(); const p = cur(); const cost = rerollCost(p);
  if (t.phase !== 'choose' || t.rerolled || p.tickets < cost) return false;
  clearTimers();
  p.tickets -= cost; p.rerolls = (p.rerolls | 0) + 1; t.rerolled = true; t.phase = 'roll'; cancelGauge(); sfx('debit', { cost });
  log(`${p.name} spends ${cost === 1 ? 'a ticket' : cost + ' tickets'} to re-roll.`);
  return roll();
}

export function choose(arg) {
  const t = T(); if (t.phase !== 'choose') return false;
  // arg: a destination node id, or undefined for the currently selected destination.
  const d = arg === undefined ? t.dests[t.sel] : t.dests.find((x) => x.node === arg);
  if (!d) return false;
  clearTimers();
  const p = cur();
  t.phase = 'moving';
  G.hooks.update();
  G.hooks.moveToken(p, d.path, () => { p.node = d.node; resolve(); });
  return true;
}

export function selectDest(delta) { const t = T(); if (t.phase !== 'choose' || !t.dests.length) return; t.sel = (t.sel + delta + t.dests.length) % t.dests.length; sfx('click'); G.hooks.focusDest?.(); G.hooks.save({ decision: true }); G.hooks.update(); }

// ---------- resolve the landed space ----------
function resolve() {
  clearTimers();
  const t = T(); const p = cur(); const n = NODES[p.node];
  let events = null;
  switch (n.type) {
    case 'cat': return ask(n.cat, 'district');
    case 'landmark': return ask(n.cat, 'landmark');
    case 'vent': t.pending = { kind: 'vent', to: ventPartner(p.node), cold: isColdSpring(p.node) }; t.phase = 'vent'; sfx('page'); break;
    case 'wager': t.pending = { kind: 'wager' }; t.phase = 'wager'; sfx('bugle'); break;
    case 'warp': t.pending = { kind: 'order', events: pickOrdering(G.rng), picks: [] }; t.phase = 'order'; sfx('page'); break;
    case 'postcard': {
      const ev = pickPostcard(G.rng); p.tickets += 1; sfx('page');
      t.pending = { kind: 'postcard', ev }; t.phase = 'postcard'; log(`${p.name} found a postcard: ${ev.y} — ${ev.e}. +1 ticket.`); break;
    }
    case 'jury': t.pending = { kind: 'jury' }; t.phase = 'jury'; sfx('gavel'); break;
    case 'tower': t.pending = { kind: 'summit', cat: CATS[G.rng.int(CATS.length)].id }; t.phase = 'summit'; sfx('bell'); log(`${p.name} reached the Mountain Tower! Summit question time.`); if (p.kind === 'human') events = [trailEvent(t, p, { ev: 'summit' })]; break;
    case 'trail': {
      if (eligible(p) && n.spur) {
        if (n.steep && !p.ascentSteep) return ask(CATS[G.rng.int(CATS.length)].id, 'steepClimb');
        if (!n.steep && !p.ascentPrep) return ask(CATS[G.rng.int(CATS.length)].id, 'spurPrep');
      }
      // Once the per-ascent spur check is spent, resolve as a quick climb step with progress log.
    }
    // falls through
    default: {
      if (eligible(p) && (n.spur || p.node === TRAILHEAD)) {
        const ci = climbInfo(p.node, p.node);
        const remText = `${ci.rem} movement ${ci.rem === 1 ? 'point' : 'points'} to the Mountain Tower`;
        const nextHint = p.node === TRAIL_FORK
          ? ' Both climbs cost 5 (Short Cut 2/space, Peak Trail 1/space).'
          : ci.onlyRetreatOn1
            ? ` Roll 1 returns to ${NODES[ci.retreatTarget].name}; 2+ climbs.`
            : ci.rem === 1
              ? ' Any roll reaches the Tower.'
              : '';
        log(`${p.name} reached ${n.name} — ${remText}.${nextHint}`);
      }
      t.phase = 'landed'; G.hooks.update();
      armAutoEnd(t);
      return;
    }
  }
  if (t.phase === 'postcard') G.hooks.save({ afterAnswer: true });
  else if (p.kind === 'human' && ['summit', 'wager', 'jury', 'vent', 'order'].includes(t.phase)) G.hooks.save({ decision: true, ...(events ? { events } : {}) });
  G.hooks.update(); aiMaybe();
}

function ask(category, purpose, extra = {}, events = null) {
  clearTimers();
  const t = T(); const p = cur();
  const forceDiff = (purpose === 'summit' || purpose === 'steepClimb' || (purpose === 'expressLandmark' && ECON.EXPRESS_HARD)) ? 'hard' : undefined;
  const landmark = ['landmark', 'warpLandmark', 'expressLandmark'].includes(purpose) ? DISTRICTS.find((x) => x.cat === category) : null;
  const q = pickQuestion(G.rng, G.state.asked, { category, skill: questionSkill(p), difficulty: forceDiff, strict: purpose === 'summit' || purpose === 'steepClimb', place: landmark && landmark.key });
  G.hooks.seen();
  G.state.question = makeQuestion(q, G.rng, purpose);
  Object.assign(G.state.question, { hadStamp: p.stamps.includes(category) }, extra);
  const tm = p.kind === 'human' ? G.state.settings.timer : 0;
  if (p.kind === 'human') noteTrailTimer(t, tm);
  G.state.question.timeMax = tm; G.state.question.timeLeft = tm;
  t.phase = 'question';
  if (p.kind === 'human') sfx('ask', { at: purpose === 'wager' ? 0.12 : 0 }); // the question opens with a rising pair of notes, just after the wager chip
  if (p.kind === 'human') G.hooks.save({ inQuestion: true, ...(events?.length ? { events } : {}) }); // a reload brings back this very question
  G.hooks.update(); aiMaybe();
}

export const JURY_CAT = 'History';

export function startPendingQuestion() {
  const t = T(); const pd = t.pending; if (!pd) return;
  if (t.phase === 'jury') return ask(JURY_CAT, 'jury');
  if (t.phase === 'summit') return ask(pd.cat, 'summit');
}

// S3-07: at the Tower a human may spin the vane once more; the new category is never the one just drawn.
export const canRedraw = (p = cur()) => { const t = T(); return t.phase === 'summit' && p.kind === 'human' && (t.pending.redraws | 0) < ECON.SUMMIT_REDRAWS; };
export function summitRedraw() {
  const t = T(); const p = cur(); if (!canRedraw(p)) return false;
  const others = CATS.filter((c) => c.id !== t.pending.cat);
  t.pending.cat = others[G.rng.int(others.length)].id; t.pending.redraws = (t.pending.redraws | 0) + 1;
  log(`${p.name} spins the vane again: ${t.pending.cat}.`); sfx('vane'); G.hooks.save({ decision: true }); G.hooks.update();
  return true;
}

// The usual most a traveler may wager: 5, or a quarter of the hoard when that is more, never above 10 or what they hold.
export const usualWagerCap = (p = cur()) => Math.min(Math.max(0, p.tickets), Math.max(ECON.WAGER_BASE_CAP, Math.min(ECON.WAGER_MAX_CAP, Math.floor(p.tickets * ECON.WAGER_HOARD_SHARE))));
// On a Grand Tour the whole hoard may go in (S3-14); on any other trip it is the usual cap.
export const wagerCap = (p = cur(), t = T()) => (ECON.WAGER_ALL_IN_TARGET && t?.target === ECON.WAGER_ALL_IN_TARGET ? Math.max(0, p.tickets) : usualWagerCap(p));
export function setWager(n) {
  const t = T(); const p = cur(); if (t.phase !== 'wager') return false;
  const w = clamp(n | 0, 0, wagerCap(p));
  t.pending.wager = w; if (p.kind === 'human') sfx('chip'); log(`${p.name} wagers ${w} ticket${w === 1 ? '' : 's'} at Post Time.`);
  ask(CATS[G.rng.int(CATS.length)].id, 'wager', { wager: w });
  return true;
}

// The 50/50 costs 2 tickets; on the Summit question it is the Summit hint, 4 tickets.
export const lifelineCost = (q = G.state.question) => (q && q.purpose === 'summit' ? ECON.SUMMIT_HINT_COST : ECON.LIFELINE_COST);
// The chip is still in the wallet until settlement, but cannot pay the bellhop.
const pledged = q => q.purpose === 'wager' && Number.isSafeInteger(q.wager) && q.wager > 0 ? q.wager : 0;
export const freeTickets = (p, q) => Math.max(0, p.tickets - pledged(q));
export function lifeline() {
  const q = G.state.question; const p = cur();
  if (!q || q.chosen !== null || q.removed.length || freeTickets(p, q) < lifelineCost(q) || G.state.mode !== 'trail') return false;
  const cost = lifelineCost(q); const hint = q.purpose === 'summit';
  p.tickets -= cost; sfx('debit', { cost });
  const wrongs = [0, 1, 2, 3].filter((i) => i !== q.correctIndex);
  const keep = wrongs[G.rng.int(3)];
  q.removed = wrongs.filter((i) => i !== keep);
  if (p.kind === 'human') G.hooks.save({ inQuestion: true });
  log(`${p.name} uses the ${hint ? 'Summit hint' : '50/50'} (${cost} tickets; ${p.tickets} left).`);
  G.hooks.update();
  return true;
}

// ---------- answering ----------
export function answer(choice) {
  const q = G.state.question; if (!q || q.chosen !== null) return false;
  let i = choice;
  if (choice === 'correct') i = q.correctIndex;
  else if (choice === 'wrong') i = [0, 1, 2, 3].find((k) => k !== q.correctIndex && !q.removed.includes(k));
  else if (choice === 'timeout') i = -1;
  if (i !== -1 && (i < 0 || i > 3 || q.removed.includes(i))) return false;
  q.chosen = i; q.correct = i === q.correctIndex;
  // a run of right answers climbs: the cue is told how many in a row this one makes
  const run = (G.state.mode === 'trail' ? cur().streak : (G.state.quiz && G.state.quiz.streak) || 0) + 1;
  // A right answer rings higher for a harder question; a run reaching 3 or 5 adds a chime to it (for a person, not a computer traveler).
  const person = G.state.mode !== 'trail' || cur().kind === 'human';
  sfx(q.correct ? 'correct' : i === -1 ? 'timeout' : 'wrong', { streak: run, tier: ['easy', 'medium', 'hard'].indexOf(q.difficulty), group: 'answer' });
  if (G.state.mode !== 'trail') {
    if (q.correct && person && (run === 3 || run === 5)) sfx('streak', { n: run, at: 0.34, group: 'answer' });
    return true; // quiz modes settle in quiz.js
  }
  clearTimers();
  const t = T(); const p = cur(); const ai = p.kind === 'ai';
  const pendingRecords = [];
  p.answered++;
  if (q.correct) {
    p.correct++; p.streak++; p.bestStreak = Math.max(p.bestStreak | 0, p.streak);
    if (q.purpose !== 'summit' && (p.streak === 5 || p.streak === 10)) pendingRecords.push({ ev: 'streak', n: p.streak });
  } else p.streak = 0;
  const cs = p.catStats[q.category] || (p.catStats[q.category] = [0, 0]); cs[1]++; if (q.correct) cs[0]++;
  p.skill = updateSkill(p.skill, q.difficulty, q.correct);
  const out = [], ticketsBefore = p.tickets;
  const pay = ECON.DISTRICT_PAY[q.difficulty];
  let earnedNewStamp = false, earnedFinalLap = false;
  switch (q.purpose) {
    case 'district':
      if (q.correct) { p.tickets += pay; out.push(`+${pay} ticket${pay > 1 ? 's' : ''}`); }
      break;
    case 'landmark': case 'warpLandmark': case 'expressLandmark': {
      const cat = q.landmarkCat || NODES[p.node].cat;
      if (q.correct) {
        p.tickets += ECON.LANDMARK_PAY;
        if (isLandmarkCat(cat) && !p.stamps.includes(cat)) {
          const dist = DISTRICTS.find((d) => d.cat === cat);
          const wasEligible = eligible(p);
          p.stamps.push(cat);
          earnedNewStamp = true;
          out.push(`Stamp earned: ${dist.stamp}!`);
          const unlock = finalLap(p, wasEligible);
          if (unlock) {
            if (unlock.bell) earnedFinalLap = true;
            out.push(unlock.text);
          }
          pendingRecords.push({ ev: 'stamp', count: stampCount(p), d: dist.key });
        }
        out.push(`+${ECON.LANDMARK_PAY} tickets`);
      } else if (!p.stamps.includes(cat)) out.push(ai ? 'No stamp this time.' : 'No stamp this time. Land here again to retry.');
      break;
    }
    case 'wager': {
      const w = pledged(q);
      if (q.correct) { const win = q.difficulty === 'hard' ? w * 2 : w; p.tickets += win; out.push(w ? `Won ${win} ticket${win === 1 ? '' : 's'}` : 'No wager, no loss'); if (w) pendingRecords.push({ ev: 'wager', won: win }); }
      else {
        const lost = Math.min(w, p.tickets); // a legacy card may already have spent part of the stake
        p.tickets -= lost;
        out.push(lost ? `Lost ${lost} ticket${lost === 1 ? '' : 's'}` : w ? 'No ticket lost' : 'No wager, no loss');
      }
      break;
    }
    case 'jury':
      if (!q.correct) { p.skip = true; out.push(ai ? `${p.name} sits out next turn` : 'Sit out your next turn'); } else out.push('Case dismissed!');
      break;
    case 'summit':
      if (q.correct) {
        t.winner = p.id;
        const humanLost = ai && t.players.some((x) => x.kind === 'human');
        out.push(humanLost ? `${p.name} reached the Mountain Tower first!` : ai ? `${p.name} conquered the Mountain Tower!` : 'You conquered the Mountain Tower!');
      } else {
        const lost = Math.min(1, p.tickets);
        p.tickets -= lost;
        out.push(`${lost ? '−1 ticket' : 'No ticket lost'} · Back to Grand Promenade trailhead`);
      }
      break;
    case 'steepClimb':
      p.ascentSteep = true;
      if (q.correct) {
        if (p.node === 63) out.push('Footing held! +1 uphill stride to Short Cut (1 pt to Tower)');
        else { p.tickets += 1; out.push('Footing steady · +1 ticket for the Summit'); }
      } else out.push('No retreat · keep climbing');
      break;
    case 'spurPrep':
      p.ascentPrep = true;
      if (q.correct) { p.tickets += 1; out.push('+1 ticket · Summit prep'); }
      else out.push('No knockback · keep climbing');
      break;
    default:
  }
  if (q.correct && out.length === 0) out.push('Well done');
  // Stage post-verdict audio beats so stamp, earnings, Final Lap bell, streak chime, and achievement banners never collide.
  const reduced = !!G.view?.reduced;
  const earnedTickets = q.correct && person && p.tickets > ticketsBefore;
  const hasStreak = q.correct && person && (run === 3 || run === 5);
  const stampAt = earnedNewStamp ? (reduced ? STAMP_REDUCED_S : STAMP_CONTACT_S) : 0;
  const coinAt = earnedNewStamp ? (reduced ? 0.44 : 0.52) : 0.34;
  const bellAt = earnedNewStamp ? (person ? (reduced ? 0.62 : 0.72) : (reduced ? 0.44 : 0.52)) : 0.34;
  const streakAt = earnedNewStamp
    ? (earnedFinalLap ? (reduced ? 0.86 : 0.96) : (reduced ? 0.64 : 0.74))
    : (earnedTickets ? 0.56 : 0.34);
  if (earnedNewStamp) G.hooks.effect('stamp', p);
  if (earnedTickets) sfx('coin', { at: coinAt, k: 2 ** ((Math.min(4, p.tickets - ticketsBefore) - 1) * 2 / 12), group: 'answer' });
  if (earnedFinalLap) sfx('bell', { at: bellAt, group: 'answer' });
  if (hasStreak) sfx('streak', { n: run, at: streakAt, group: 'answer' });
  const lastCueAt = Math.max(0, stampAt, earnedTickets ? coinAt : 0, earnedFinalLap ? bellAt : 0, hasStreak ? streakAt : 0);
  const toastDelayMs = lastCueAt > 0 ? Math.round((lastCueAt + 0.22) * 1000) : 0;
  const events = p.kind === 'human' && pendingRecords.length ? pendingRecords.map((intent) => trailEvent(t, p, intent)) : null;
  q.outcome = out;
  const ev = p.kind !== 'ai' ? null : out.some((o) => o.startsWith('Stamp earned')) ? 'stamp' : q.purpose === 'summit' ? (q.correct ? null : 'summitMiss') : q.correct ? (q.difficulty === 'hard' ? 'hard' : null) : 'miss';
  if (!q.correct) G.hooks.effect('miss', p, q.purpose);
  log(`${p.name} ${q.correct ? 'answered correctly' : i === -1 ? 'ran out of time' : 'missed'} (${q.category}). ${out.join(' · ')}`, ev && speak(p, ev));
  t.phase = 'feedback';
  const saved = (q.purpose === 'summit' && q.correct)
    ? G.hooks.save({ terminal: true, finish: finishRecord(t), ...(events ? { events, toastDelayMs } : {}) })
    : G.hooks.save({ afterAnswer: true, ...(events ? { events, toastDelayMs } : {}) }); // a reload cannot undo this answer
  if (p.kind === 'human' && earnedNewStamp && saved?.ok && saved.journal?.length) {
    q.journalOpened = saved.journal.slice();
  }
  G.hooks.update(); aiMaybe();
  return true;
}

// Continue from feedback / postcard / order result etc.
export function proceed() {
  const t = T(); const p = cur(); const q = G.state.question;
  if (t.phase === 'feedback') {
    clearTimers();
    G.hooks.cancelAnswer?.();
    if (q && q.purpose === 'summit') {
      if (q.correct) {
        const humanLost = p.kind === 'ai' && t.players.some((x) => x.kind === 'human');
        t.phase = 'over'; G.state.question = null; t.final = closing(t);
        if (humanLost) {
          sfx('consolation', { group: 'result' }, () => T() === t && t.phase === 'over');
          G.hooks.resultCadence?.({ scene: 'win', kind: 'consolation', tier: 0 });
        } else {
          G.hooks.effect('win', p);
          sfx('win', { tier: 2, group: 'result' }, () => T() === t && t.phase === 'over');
          G.hooks.resultCadence?.({ scene: 'win', kind: 'win', tier: 2 });
        }
        G.hooks.scene('win'); G.hooks.update(); return;
      }
      G.state.question = null; t.phase = 'moving'; G.hooks.update();
      G.hooks.moveToken(p, [p.node, TRAILHEAD], () => {
        p.node = TRAILHEAD;
        p.ascentSteep = false;
        p.ascentPrep = false;
        const rem = hops(TRAILHEAD, TOWER, true);
        log(`${p.name} returns to ${NODES[TRAILHEAD].name} — ${rem} movement points to the Mountain Tower.`);
        endTurn();
      }, 'summitReturn');
      return;
    }
    if (q && q.purpose === 'steepClimb' && q.correct && p.node === 63) {
      G.state.question = null; t.phase = 'moving'; G.hooks.update();
      G.hooks.moveToken(p, [63, 64], () => {
        p.node = 64;
        log(`${p.name} strides uphill to ${NODES[64].name} — 1 movement point to the Mountain Tower. Any roll reaches the Tower.`);
        endTurn();
      });
      return;
    }
    G.state.question = null; return endTurn();
  }
  if (t.phase === 'postcard') { clearTimers(); return endTurn(); }
  if (t.phase === 'stuck' || t.phase === 'skipped') { clearTimers(); return endTurn(); } // Continue: the wait for the next turn is cut short
  if (t.phase === 'orderResult') {
    clearTimers();
    if (t.pending.ok) {
      t.pending = { kind: 'warp', options: warpOptions(p) }; t.phase = 'warp';
      if (p.kind === 'human') G.hooks.save({ decision: true });
      G.hooks.update(); aiMaybe(); return;
    }
    return endTurn();
  }
  if (t.phase === 'jury' || t.phase === 'summit') { clearTimers(); return startPendingQuestion(); }
  return false;
}

// ---------- special spaces ----------
export function vent(ride) {
  const t = T(); const p = cur(); if (t.phase !== 'vent') return false;
  clearTimers();
  const cold = isColdSpring(p.node);
  if (!ride) { log(cold ? `${p.name} stays put by the cold spring.` : `${p.name} stays put by the vent.`); endTurn(); return true; }
  const to = t.pending.to;
  log(cold ? `${p.name} rides the cold spring to ${NODES[to].name} in ${DISTRICT[NODES[to].district].name}.` : `${p.name} rides the steam to ${NODES[to].name} in ${DISTRICT[NODES[to].district].name}.`);
  t.phase = 'moving'; G.hooks.update();
  G.hooks.effect(cold ? 'ripple' : 'steam', p);
  G.hooks.moveToken(p, [p.node, to], () => { p.node = to; endTurn(); }, cold ? 'coldSpring' : 'thermal');
  return true;
}

export function orderPick(idx) {
  const t = T(); if (t.phase !== 'order') return false;
  const pd = t.pending; if (idx < 0 || idx > 2) return false;
  const at = pd.picks.indexOf(idx);
  if (at >= 0) {
    if (pd.picks.length >= 3) return false;
    pd.picks.splice(at, 1);
  } else pd.picks.push(idx);
  sfx('click');
  if (pd.picks.length === 3) finishOrder(pd.picks);
  else { if (cur().kind === 'human') G.hooks.save({ decision: true }); G.hooks.update(); }
  return true;
}
export function order(arr) {
  const t = T(); if (t.phase !== 'order') return false;
  t.pending.picks = arr.slice(0, 3); finishOrder(t.pending.picks); return true;
}
function finishOrder(picks) {
  clearTimers();
  const t = T(); const p = cur(); const evs = t.pending.events;
  const ok = picks.every((ix, k) => k === 0 || evs[picks[k - 1]].y < evs[ix].y);
  t.pending.ok = ok; t.phase = 'orderResult';
  sfx(ok ? 'correct' : 'wrong', { streak: 1 });
  log(ok ? `${p.name} put history in order — time warp!` : `${p.name} scrambled the timeline.`);
  if (ok) { if (p.kind === 'human') G.hooks.save({ warpEarned: true, events: [trailEvent(t, p, { ev: 'warp' })] }); }
  else G.hooks.save({ afterAnswer: true });
  G.hooks.update(); aiMaybe();
}
export function warpOptions(p = cur()) {
  const opts = DISTRICTS.filter((d) => !p.stamps.includes(d.cat)).map((d) => LANDMARK[d.cat]);
  return eligible(p) ? [TRAILHEAD, ...opts] : (opts.length ? opts : [TRAILHEAD]);
}
export function warp(nodeId) {
  const t = T(); const p = cur(); if (t.phase !== 'warp') return false;
  clearTimers();
  const opts = t.pending.options; const to = opts.includes(nodeId) ? nodeId : opts[0];
  t.phase = 'moving'; G.hooks.update();
  log(`${p.name} warps to ${NODES[to].name}.`);
  G.hooks.moveToken(p, [p.node, to], () => {
    p.node = to;
    if (NODES[to].type === 'landmark') ask(NODES[to].cat, 'warpLandmark', { landmarkCat: NODES[to].cat });
    else endTurn();
  }, 'warp');
  return true;
}

export function trolleyOptions(p = cur()) { return TROLLEYS.filter((id) => id !== p.node); }
export function canTrolley(p = cur()) { return T().phase === 'roll' && TROLLEYS.includes(p.node) && p.tickets >= ECON.TROLLEY_COST; }
export function trolley(nodeId) {
  const t = T(); const p = cur(); if (!canTrolley(p)) return false;
  clearTimers();
  const opts = trolleyOptions(p); const to = opts.includes(nodeId) ? nodeId : opts[0];
  p.tickets -= ECON.TROLLEY_COST; sfx('debit', { cost: ECON.TROLLEY_COST });
  log(`${p.name} rides the trolley to ${NODES[to].name} (${ECON.TROLLEY_COST} tickets).`);
  t.phase = 'moving'; G.hooks.update();
  G.hooks.moveToken(p, [p.node, to], () => { p.node = to; endTurn(); }, 'trolley');
  return true;
}

// Nearest landmark this traveler still needs a stamp from, starting at `node`: { id, spaces }, or null.
export function nearestStampFrom(node, p = cur()) {
  const left = DISTRICTS.filter((d) => !p.stamps.includes(d.cat)).map((d) => LANDMARK[d.cat]).filter((id) => id !== node);
  if (!left.length) return null;
  const id = left.reduce((best, x) => (hops(node, x, false) < hops(node, best, false) ? x : best), left[0]);
  return { id, spaces: hops(node, id, false) };
}
// Express ticket: from the roll, jump to the nearest missing landmark (or Grand Promenade trailhead when qualified off-spur with a leftover Final Lap free ride).
export function expressTarget(p = cur()) {
  if (eligible(p)) return p.lap > 0 && p.node !== TRAILHEAD && !NODES[p.node].spur ? TRAILHEAD : null;
  const n = nearestStampFrom(p.node, p); return n ? n.id : null;
}
// How far the nearest landmark this traveler has no stamp for is, in spaces (the same reckoning the Express ticket and the computer travelers use): { id, spaces }, or null.
export function nearestStamp(p = cur()) { return nearestStampFrom(p.node, p); }
// W2-S5-03: Separate this roll's exact legal stamp opportunities from future nearest-stamp planning.
export function rollOpportunities(dests, p = cur()) {
  const list = Array.isArray(dests) ? dests : [];
  const available = [];
  const held = [];
  let hasVent = false;
  let hasWarp = false;
  let hasTrolley = false;
  for (const d of list) {
    const id = typeof d === 'number' ? d : d.node;
    const n = NODES[id];
    if (!n) continue;
    if (n.type === 'landmark') {
      if (p && Array.isArray(p.stamps) && p.stamps.includes(n.cat)) held.push(id);
      else available.push(id);
    } else if (n.type === 'vent') hasVent = true;
    else if (n.type === 'warp') hasWarp = true;
    else if (n.type === 'trolley' || n.type === 'start') hasTrolley = true;
  }
  const nearest = p && !eligible(p) ? nearestStamp(p) : null;
  const nearestReachable = !!nearest && list.some((d) => (typeof d === 'number' ? d : d.node) === nearest.id);
  return { available, held, hasVent, hasWarp, hasTrolley, nearest, nearestReachable };
}
export const expressCost = (p = cur()) => (p.lap > 0 ? 0 : ECON.EXPRESS_COST); // a traveler holding the Final Lap ride pays nothing
export function canExpress(p = cur()) { return T().phase === 'roll' && p.tickets >= expressCost(p) && expressTarget(p) !== null; }
// S3-03 / W1-S5-07 / W6-S2-04: when a traveler crosses the stamp target, announce that the Mountain Trail is open from Grand Promenade to the Tower.
// The first qualifier also rings the Final Lap bell so trailing rivals may ride free Expresses; subsequent qualifiers still receive the open-trail callout without a second bell.
function finalLap(p, wasEligible = false) {
  const t = T();
  if (wasEligible || !eligible(p)) return null;
  const ai = p.kind === 'ai', go = ai ? 'Grand Promenade to the Tower!' : 'climb from Grand Promenade to the Tower!';
  if (ECON.FINAL_LAP_EXPRESS > 0 && !t.lapBell) {
    t.lapBell = true;
    const others = t.players.filter((o) => o !== p && !eligible(o));
    if (!others.length) return { text: `The Final Lap bell rings: ${ai ? p.name + '’s' : 'the'} Mountain Trail is open — ${go}`, bell: true };
    others.forEach((o) => { o.lap = ECON.FINAL_LAP_EXPRESS; });
    const rides = ECON.FINAL_LAP_EXPRESS === 1 ? 'one free Express' : ECON.FINAL_LAP_EXPRESS + ' free Expresses';
    return { text: `The Final Lap bell rings: everyone else may ride ${rides}. ${ai ? p.name + '’s' : 'Your'} Mountain Trail is open — ${go}`, bell: true };
  }
  return { text: `Mountain Trail open${ai ? ' for ' + p.name : ''}: ${go}`, bell: false };
}
export function express() {
  const t = T(); const p = cur(); if (!canExpress(p)) return false;
  clearTimers();
  const to = expressTarget(p);
  const cost = expressCost(p); const free = p.lap > 0; if (free) p.lap--;
  p.tickets -= cost; sfx(free ? 'pass' : 'debit', free ? { left: p.lap } : { cost });
  const events = p.kind === 'human' ? [trailEvent(t, p, { ev: 'express' })] : null;
  log(free ? `${p.name} rides the free Final Lap Express to ${NODES[to].name} (${p.lap} free ${p.lap === 1 ? 'ride' : 'rides'} left).` : `${p.name} buys an Express ticket (${cost} tickets) to ${NODES[to].name}.`);
  t.phase = 'moving'; G.hooks.update();
  G.hooks.moveToken(p, [p.node, to], () => {
    p.node = to;
    if (NODES[to].type === 'landmark') ask(NODES[to].cat, 'expressLandmark', { landmarkCat: NODES[to].cat }, events);
    else endTurn(events);
  }, 'express');
  return true;
}

// ---------- the Trail record: a finished trip is written once, when the Summit question is won ----------
// A trip counts when a human seat is in it; a win is a human seat winning. Each computer level at the table is a game against that level.
function finishRecord(t) {
  const humans = t.players.filter((x) => x.kind === 'human');
  if (!humans.length) return null;
  const w = t.players[t.winner];
  const rankable = !!w && w.kind === 'human' && !t.damaged && w.node === TOWER && TARGETS.some((x) => x.n === t.target) && stampCount(w) >= t.target
    && t.players.every((p, i) => p.id === i && Array.isArray(p.stamps) && p.stamps.every(isLandmarkCat) && new Set(p.stamps).size === p.stamps.length);
  const cats = {};
  for (const h of humans) for (const [c, a] of Object.entries(h.catStats || {})) { const r = cats[c] || (cats[c] = [0, 0]); r[0] += a[0]; r[1] += a[1]; }
  return { kind: 'trail', won: w?.kind === 'human', rankable, target: t.target, rounds: t.round,
    difficulty: qdiffOf(t), table: trailTable(t), timer: trailTimer(t),
    levels: [...new Set(t.players.filter((x) => x.kind === 'ai').map((x) => x.level))], cats, streak: Math.max(...humans.map((h) => Math.max(h.bestStreak | 0, h.streak | 0))) };
}

// ---------- turn end ----------
export function endTurn(events = null) {
  const t = T(); if (t.phase === 'over') return;
  clearTimers();
  G.state.question = null; t.pending = null;
  t.turn = (t.turn + 1) % t.players.length;
  if (t.turn === 0) t.round++;
  if (t.players.length > 1) sfx('turn', { me: t.players[t.turn].kind === 'human' });
  G.hooks.save(events?.length ? { events } : undefined);
  beginTurn();
}

// ---------- AI ----------
export function goalHops(p, node) {
  if (eligible(p)) return hops(node, TOWER, true);
  const goals = DISTRICTS.filter((d) => !p.stamps.includes(d.cat)).map((d) => LANDMARK[d.cat]);
  return goals.length ? Math.min(...goals.map((gl) => hops(node, gl, false))) : hops(node, TOWER, true);
}

function pickTravelStop(p, opts, forWarp = false) {
  const el = eligible(p);
  const missing = el ? [] : DISTRICTS.filter((d) => !p.stamps.includes(d.cat));
  const rank = (id) => {
    const d = goalHops(p, id);
    if (el) return [d, 0, 0, id];
    const n = NODES[id];
    let ps = n.cat ? personaShift(p, n.cat) : 0;
    if (!forWarp && missing.length) {
      const nearest = missing.filter((m) => hops(id, LANDMARK[m.cat], false) === d);
      if (nearest.length) ps = Math.max(...nearest.map((m) => personaShift(p, m.cat)));
    }
    let nextD = 0;
    if (forWarp && n.type === 'landmark') {
      const rem = missing.filter((m) => LANDMARK[m.cat] !== id);
      nextD = (stampCount(p) + 1 >= T().target || !rem.length)
        ? hops(id, TRAILHEAD, true)
        : Math.min(...rem.map((m) => hops(id, LANDMARK[m.cat], false)));
    }
    return [d, -ps, nextD, id];
  };
  return opts.slice().sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return 0;
  })[0];
}

const trolleyGain = (p, node) => goalHops(p, node) - Math.min(...TROLLEYS.filter((id) => id !== node).map((id) => goalHops(p, id)));

export function scoreDest(p, node) {
  const n = NODES[node];
  const el = eligible(p);
  if (node === TOWER) return el ? 1000 : -5;
  let s = 0, dn = node;
  if (n.type === 'landmark') s = !el && !p.stamps.includes(n.cat) ? 120 : (el ? 14 : 18);
  else if (n.spur) s = el ? 200 - hops(node, TOWER, el) * 10 + (node === 63 ? (p.ascentSteep ? -4 : 4) : 0) : 0;
  else if (n.type === 'warp') {
    if (!el) s = 60;
    else {
      const gain = goalHops(p, node) - goalHops(p, TRAILHEAD);
      s = gain > 2 ? Math.min(55, 15 + gain * 4) : 10;
    }
  } else if (n.type === 'vent') {
    const to = ventPartner(node);
    const gain = goalHops(p, node) - goalHops(p, to);
    if (gain > 0) { s = el ? 15 : 45; dn = to; } else s = 8;
  } else if (n.type === 'wager') s = el ? 10 : (p.tickets >= 3 ? 25 : 5);
  else if (n.type === 'postcard') s = el ? 14 : 20;
  else if (n.type === 'cat') s = 15 + (!el && personaShift(p, n.cat) > 0 ? ECON.AI_PERSONA_STEER : 0);
  else if (n.type === 'jury') s = -40;
  else if (n.type === 'trailhead') s = el ? 120 : 12;
  else if ((n.type === 'trolley' || n.type === 'start') && p.tickets >= ECON.TROLLEY_COST) {
    const gain = trolleyGain(p, node);
    s = gain >= 3 ? (el ? 15 + gain * 5 : Math.min(48, 22 + gain * 4))
      : p.level === 'easy' && p.tickets >= 5 && gain >= 1 ? 28 : 5;
  } else s = 5;
  // Prefer ending nearer a missing landmark (or the tower once eligible).
  s -= goalHops(p, dn) * (el ? 6 : 2);
  return s;
}

function aiChooseIndex(p) {
  const t = T();
  if (p.level === 'easy' && G.rng.next() < ECON.AI_EASY_RANDOM_MOVE) return G.rng.int(t.dests.length);
  return 0; // dests are pre-sorted by score
}

function aiAnswerCorrect(p, diff, mult = 1) { return G.rng.next() < AI_ACC[p.level][diff] * mult; }

function schedulePlan(plan) {
  if (!plan) return;
  aiPlan = plan;
  later(aiDelay(plan.delay), () => { if (ctxOk(plan)) plan.run(); }, plan);
}
function aiHintAllowed(level, q, node) {
  if (q.purpose === 'summit') return true;
  const lm = ['landmark', 'warpLandmark', 'expressLandmark'].includes(q.purpose);
  if (q.purpose === 'spurPrep' || (q.purpose === 'steepClimb' && node === 64) || (lm && q.hadStamp)) return false;
  const scope = ECON.AI_HINT_SCOPE[level];
  if (scope === 'any') return true;
  if (scope === 'landmark-hard') return lm && q.difficulty === 'hard';
  if (scope === 'landmark') return lm;
  if (scope === 'core') return lm || q.difficulty === 'hard';
  if (scope === 'key') return lm || ['wager', 'jury', 'steepClimb'].includes(q.purpose) || q.difficulty === 'hard';
  if (scope === 'non-easy') return lm || ['wager', 'jury', 'steepClimb'].includes(q.purpose) || q.difficulty !== 'easy';
  return false;
}
function decideAI(t, p) {
  const base = { trip: t, round: t.round, turn: t.turn, actor: p, phase: t.phase, rollSeq: t.rollSeq || 0, question: t.phase === 'question' ? G.state.question : null };
  const mk = (kind, delay, run, ex) => ({ ...base, kind, delay, run, ...ex });
  switch (t.phase) {
    case 'roll': {
      if (p.lap > 0 && canExpress(p) && (!eligible(p) || hops(p.node, TRAILHEAD, true) >= 3)) return mk('express', 800, () => express());
      const maxOther = t.players.reduce((m, o) => (o === p ? m : Math.max(m, stampCount(o))), -1);
      const baseExp = ECON.AI_EXPRESS_CHANCE[p.level] || 0;
      const expChance = p.level === 'medium' && baseExp > 0
        ? (maxOther > stampCount(p) ? 0.75 : maxOther >= 0 && stampCount(p) > maxOther ? 0.2 : baseExp)
        : baseExp;
      const expKeep = (ECON.AI_EXPRESS_KEEP && ECON.AI_EXPRESS_KEEP[p.level]) || 0;
      const expMinHops = (ECON.AI_EXPRESS_MIN_HOPS && ECON.AI_EXPRESS_MIN_HOPS[p.level]) || 0;
      if (!p.lap && expChance > 0 && canExpress(p) && p.tickets >= ECON.EXPRESS_COST + expKeep
        && (!expMinHops || goalHops(p, p.node) >= expMinHops)
        && (expChance >= 1 || G.rng.next() < expChance)) return mk('express', 800, () => express());
      if (canTrolley(p)) {
        const opts = trolleyOptions(p);
        const best = pickTravelStop(p, opts, false);
        const gain = goalHops(p, p.node) - goalHops(p, best);
        if (eligible(p)) {
          if (gain > 0 && p.tickets >= ECON.TROLLEY_COST) {
            return mk('trolley', 800, () => trolley(best), { target: best });
          }
        } else if (gain >= 3 && p.tickets >= ECON.TROLLEY_COST) {
          return mk('trolley', 800, () => trolley(best), { target: best });
        } else if (p.level === 'easy' && gain >= 1 && p.tickets >= 5) {
          return mk('trolley', 800, () => trolley(best), { target: best });
        } else if (p.tickets >= 5 && G.rng.next() < 0.3 && gain > 0) {
          return mk('trolley', 800, () => trolley(best), { target: best });
        }
      }
      return mk('roll', 800, () => roll());
    }
    case 'choose': {
      const rrChance = ECON.AI_REROLL_CHANCE ? (ECON.AI_REROLL_CHANCE[p.level] || 0) : (p.level === 'hard' ? 1 : 0);
      const rrKeep = ECON.AI_REROLL_KEEP + (p.level === 'medium' ? (ECON.AI_MEDIUM_REROLL_EXTRA_KEEP ?? 2) : 0);
      if (!t.rerolled && rrChance > 0 && p.tickets >= rerollCost(p) + rrKeep) {
        const best = t.dests[0]?.node, bn = NODES[best], bt = bn?.type, el = eligible(p);
        let wantRR = false;
        if (bn && (p.level === 'hard' || !el)) {
          if (p.level !== 'hard') wantRR = scoreDest(p, best) < 15;
          else {
            const gb = goalHops(p, best), g = goalHops(p, p.node) - gb;
            const good = el && (best === TOWER || bt === 'trailhead') || !el && bt === 'landmark' && !p.stamps.includes(bn.cat)
              || bt === 'warp' && (!el || gb - goalHops(p, TRAILHEAD) > 2) || bt === 'vent' && gb > goalHops(p, ventPartner(best))
              || (bt === 'trolley' || bt === 'start') && p.tickets >= ECON.TROLLEY_COST && trolleyGain(p, best) >= 3;
            wantRR = !good && (g <= 0 || (!NODES[p.node].spur && (g <= 2 || bt === 'jury')));
          }
        }
        if (wantRR && (rrChance >= 1 || G.rng.next() < rrChance)) return mk('reroll', 700, () => reroll());
      }
      const idx = aiChooseIndex(p), target = t.dests[idx]?.node;
      return mk('choose', 900, () => {
        t.sel = idx; G.hooks.update();
        schedulePlan(mk('choose', 350, () => { t.sel = idx; choose(target); }, { stage: 'commit', idx, target }));
      }, { stage: 'highlight', idx, target });
    }
    case 'question': {
      const q = G.state.question;
      const pickWrong = () => { const w = [0, 1, 2, 3].filter((k) => k !== q.correctIndex && !q.removed.includes(k)); return w[G.rng.int(w.length)]; };
      // With two wrong answers struck out an AI that did not know still has a coin-flip: acc + (1 - acc) / 2.
      const reply = () => { const acc = aiChance(p, q.difficulty, q.category) * (q.purpose === 'summit' ? 0.9 : 1); const a = q.removed.length ? acc + (1 - acc) / 2 : acc; answer(G.rng.next() < a ? q.correctIndex : pickWrong()); };
      // An AI buys the 50/50 (the Summit hint on the Summit question) where its level's scope says so, if it can pay and still keep its reserve.
      const lm = ['landmark', 'warpLandmark', 'expressLandmark', 'summit'].includes(q.purpose);
      const soloLeader = p.level === 'medium' && t.players.length > 1 && t.players.every((o) => o === p || stampCount(o) < t.target);
      const summitKeep = ECON.AI_SUMMIT_HINT_KEEP ? (ECON.AI_SUMMIT_HINT_KEEP[p.level] ?? ECON.AI_HINT_KEEP[p.level]) : ECON.AI_HINT_KEEP[p.level];
      const hintReserve = q.purpose === 'summit'
        ? summitKeep + (soloLeader ? 2 : 0)
        : ECON.AI_HINT_KEEP[p.level] + (p.level === 'easy' && !lm ? 2 : 0);
      const wantsHint = !q.removed.length && freeTickets(p, q) >= lifelineCost(q) + hintReserve
        && aiHintAllowed(p.level, q, p.node);
      if (wantsHint) return mk('question-hint', 700, () => { lifeline(); schedulePlan(mk('question-reply', 800, reply, { stage: 'reply' })); }, { stage: 'hint' });
      return mk('question-reply', 1400, reply, { stage: 'reply' });
    }
    case 'feedback': return mk('proceed', 2600, () => proceed());
    case 'vent': { const ride = goalHops(p, t.pending.to) < goalHops(p, p.node); return mk('vent', 900, () => vent(ride), { ride }); }
    case 'wager': {
      const baseCap = { easy: 1, medium: 2, hard: 4 }[p.level];
      const behind = t.players.some((o) => o !== p && stampCount(o) > stampCount(p));
      const surplus = p.level === 'easy' || (p.level === 'medium' && behind)
        ? (p.tickets >= 12 ? 2 : p.tickets >= 8 ? 1 : 0) : 0;
      const amount = Math.min(wagerCap(p), baseCap + surplus + (p.level === 'hard' && behind ? 1 : 0));
      return mk('wager', 900, () => setWager(amount), { amount });
    }
    case 'order': {
      const evs = t.pending.events, right = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y), ok = aiAnswerCorrect(p, 'medium');
      const picks = ok ? right : [right[1], right[0], right[2]];
      return mk('order', 1500, () => order(picks), { ok, picks });
    }
    case 'orderResult': case 'postcard': return mk('proceed', 1800, () => proceed());
    case 'warp': {
      const opts = t.pending.options;
      const target = p.level === 'easy' && G.rng.next() < ECON.AI_EASY_RANDOM_MOVE
        ? opts[G.rng.int(opts.length)]
        : pickTravelStop(p, opts, true);
      return mk('warp', 900, () => warp(target), { target });
    }
    case 'jury': case 'summit': return mk('proceed', 1300, () => proceed());
    case 'pass': return mk('pass', 300, () => pass());
    default: return null;
  }
}
export function aiMaybe() {
  const t = T(); if (!t || G.state.mode !== 'trail' || G.state.scene !== 'game') return;
  const p = cur(); if (p.kind !== 'ai') return;
  pruneBeats();
  if (aiPlan && ctxOk(aiPlan) && beats.some((b) => b.ctx === aiPlan)) return;
  schedulePlan(decideAI(t, p));
}

export function stopAI() { clearTimers(); }
export function setPaused(on) {
  if (G.paused === on) return;
  G.paused = on;
  if (on) {
    const now = performance.now();
    for (const b of beats) { clearTimeout(b.id); b.id = null; if (b.at != null) b.left = Math.max(0, b.at - now); b.at = null; }
    G.timers = [];
  } else { pruneBeats(); for (const b of beats) arm(b); }
}
// Only a fresh board may need to select its first action.
export function resume() {
  const t = T(); if (!t || G.state.mode !== 'trail' || G.state.scene !== 'game') return;
  pruneBeats(); if (beats.length) return;
  if (AUTO_END[t.phase]) armAutoEnd(t);
  aiMaybe();
}
// Test hook: empirical accuracy of the AI answer rule for a level over n draws per difficulty.
// With a persona's name it also gives the rate on medium questions in each category (S3-04).
export function aiAccuracySample(level, n = 400, persona = null) {
  const p = { level, persona }; const out = {};
  for (const d of ['easy', 'medium', 'hard']) { let c = 0; for (let i = 0; i < n; i++) if (aiAnswerCorrect(p, d)) c++; out[d] = c / n; }
  if (persona) { out.cat = {}; for (const cat of CATS) { let c = 0; for (let i = 0; i < n; i++) if (G.rng.next() < aiChance(p, 'medium', cat.id)) c++; out.cat[cat.id] = c / n; } }
  return out;
}
export { eligible, CAT, ERA, EVENTS, getQ, NODES };
