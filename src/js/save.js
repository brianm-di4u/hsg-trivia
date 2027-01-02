// Intent-scoped v1 persistence. A preference never writes a cached progress snapshot.
import { NODES, LANDMARK, isLandmarkCat, stampCount, ventPartner, isColdSpring } from './board.js';
import { TOKEN_SHAPES, TOKEN_COLORS } from './art.js';
import { TARGET_SIZES, freshRecord, cleanRecord, cleanCategories, applyIntent, settleJournal } from './record.js';
const KEY = 'hs-trivia-v1';
const clone = (v) => JSON.parse(JSON.stringify(v));
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
const defaults = () => ({ v: 1, settings: {}, best: { quick: 0, era: {} }, daily: { last: null, streak: 0, results: {} }, trail: null, ...freshRecord() });
// The ids of the questions asked most recently, across trips and quizzes, so a new game does not start by repeating them (S3-06).
export const SEEN_MAX = 400;
const cleanSeen = (v) => (Array.isArray(v) ? v.filter((id) => typeof id === 'string' && id.length <= 40).slice(-SEEN_MAX) : []);
// What the best Quick 10 and each best Era Express chapter was made of: { right, total, timer }, so a score is read with its answer timer (S3-12).
// A separate key, absent until a best is set; a save from before has none and shows the points alone.
const cleanMeta1 = (m) => (object(m) && int(m.right, 0, 99) && int(m.total, 1, 99) && int(m.timer, 0, 600) ? { right: m.right, total: m.total, timer: m.timer } : null);
export const cleanBestMeta = (v) => {
  const out = { quick: object(v) ? cleanMeta1(v.quick) : null, era: {} };
  if (object(v) && object(v.era)) for (const k of Object.keys(v.era)) { const m = cleanMeta1(v.era[k]); if (m && k.length <= 20) out.era[k] = m; }
  return out;
};
const tKey = (t) => (t === 0 ? 'off' : t === 10 || t === 20 || t === 30 ? '' + t : '');
export const cleanBestByTimer = (v) => {
  const out = {};
  if (object(v)) for (const k of ['off', '10', '20', '30']) {
    const b = v[k]; if (!object(b)) continue;
    const era = {};
    if (object(b.era)) for (const id of Object.keys(b.era)) if (id.length <= 20 && int(b.era[id], 1, 1e6)) era[id] = b.era[id];
    const quick = int(b.quick, 1, 1e6) ? b.quick : 0;
    if (quick || Object.keys(era).length) out[k] = { quick, era };
  }
  return out;
};
const ordered = (v) => Array.isArray(v) ? v.map(ordered) : object(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v;
const sig = (v) => JSON.stringify(ordered(v));
const group = (data) => Object.fromEntries(['trail', 'asked', 'rng', 'trailGeneration'].filter((k) => own(data, k)).map((k) => [k, clone(data[k])]));
// A saved trip is only adopted if the game can draw and play it: anything else is set aside rather than crash the page.
const PHASES = new Set(['pass', 'roll', 'choose', 'moving', 'landed', 'stuck', 'skipped', 'question', 'feedback', 'vent', 'wager', 'order', 'orderResult', 'warp', 'postcard', 'jury', 'summit', 'over']);
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const validPlayer = (p) => object(p) && int(p.node, 0, NODES.length - 1) && (p.kind === 'human' || p.kind === 'ai') && typeof p.name === 'string'
  && Array.isArray(p.stamps) && p.stamps.every(isLandmarkCat)
  && num(p.tickets) && num(p.skill) && num(p.correct) && num(p.answered) && num(p.streak) && object(p.catStats) && (p.kind !== 'ai' || ['easy', 'medium', 'hard'].includes(p.level))
  && (!own(p, 'ascentSteep') || typeof p.ascentSteep === 'boolean') && (!own(p, 'ascentPrep') || typeof p.ascentPrep === 'boolean');
export const validTrail = (t) => object(t) && TARGET_SIZES.includes(t.target) && int(t.round, 1, 1e6) && Array.isArray(t.players) && t.players.length >= 1 && t.players.length <= 6
  && t.players.every((p, i) => validPlayer(p) && p.id === i && new Set(p.stamps).size === p.stamps.length
    && (!own(p, 'rerolls') || int(p.rerolls, 0, 1e6))) && int(t.turn, 0, t.players.length - 1) && PHASES.has(t.phase) && Array.isArray(t.log) && Array.isArray(t.dests)
  && (t.pending === null || object(t.pending))
  && (!own(t, 'winner') || t.winner === null || (t.phase === 'over' && int(t.winner, 0, t.players.length - 1) && stampCount(t.players[t.winner]) >= t.target));
export const canonicalCosmetics = (t) => validTrail(t) && t.players.every((p, i) => p.shape === TOKEN_SHAPES[i] && p.color === TOKEN_COLORS[i]);
export function repairTrailCosmetics(t) {
  if (!validTrail(t)) return false;
  let repaired = false;
  t.players.forEach((p, i) => {
    const shape = TOKEN_SHAPES[i], color = TOKEN_COLORS[i];
    if (p.shape !== shape || p.color !== color) {
      p.shape = shape;
      p.color = color;
      repaired = true;
    }
  });
  return repaired;
}
export const validOpenQuestion = (q) => object(q) && typeof q.id === 'string' && typeof q.category === 'string' && typeof q.text === 'string' && ['easy', 'medium', 'hard'].includes(q.difficulty)
  && Array.isArray(q.choices) && q.choices.length === 4 && q.choices.every((c) => typeof c === 'string') && int(q.correctIndex, 0, 3)
  && Array.isArray(q.removed) && [0, 2].includes(q.removed.length) && new Set(q.removed).size === q.removed.length
  && q.removed.every(i => int(i, 0, 3) && i !== q.correctIndex) && q.chosen === null
  && [0, 10, 20, 30].includes(q.timeMax) && num(q.timeLeft) && q.timeLeft >= 0 && q.timeLeft <= q.timeMax;

// Restore only decisions already offered to a person. Never deserialize route
// paths or trust saved question prose, scoring fields or a paid hint's answer.
export function restoreDecision(t, rules) {
  const p = t.players[t.turn], at = NODES[p.node], pd = t.pending;
  const q = t.question;
  delete t.question;
  if (p.kind !== 'human' || p.skip) return null;
  if (['choose', 'stuck'].includes(t.phase)) {
    if (!int(t.roll, 1, 6) || typeof t.rerolled !== 'boolean' || (t.rerolled && !p.rerolls) || pd) return null;
    const options = rules.rollOptions(p, t.roll);
    if ((t.phase === 'choose') !== !!options.length || !int(t.sel, 0, Math.max(0, options.length - 1))) return null;
    t.dests = options;
    return { question: null };
  }
  const summit = at.type === 'tower' && stampCount(p) >= t.target && pd?.kind === 'summit' && own(LANDMARK, pd.cat)
    && int(pd.redraws ?? 0, 0, rules.ECON.SUMMIT_REDRAWS);
  if (t.phase === 'summit' ? summit : ['jury', 'wager'].includes(t.phase) && at.type === t.phase && pd?.kind === t.phase) {
    return { question: null };
  }
  if (t.phase === 'vent') {
    const partner = ventPartner(p.node);
    if (at.type !== 'vent' || pd?.kind !== 'vent' || partner === null || pd.to !== partner) return null;
    t.pending = { kind: 'vent', to: partner, cold: isColdSpring(p.node) };
    return { question: null };
  }
  if (t.phase === 'order') {
    if (at.type !== 'warp' || pd?.kind !== 'order' || !Array.isArray(pd.events) || pd.events.length !== 3 || !Array.isArray(pd.picks) || pd.picks.length > 2) return null;
    if (!pd.picks.every((i) => int(i, 0, 2)) || new Set(pd.picks).size !== pd.picks.length) return null;
    const catalog = Array.isArray(rules.EVENTS) ? rules.EVENTS : [];
    const matched = pd.events.map((ev) => (object(ev) ? catalog.find((c) => c.y === ev.y && c.e === ev.e) : null));
    if (matched.some((m) => !m) || new Set(matched.map((m) => m.y)).size !== 3 || new Set(matched.map((m) => m.e)).size !== 3) return null;
    t.pending = { kind: 'order', events: matched.map((m) => ({ ...m })), picks: pd.picks.slice() };
    return { question: null };
  }
  if (t.phase === 'warp') {
    if (at.type !== 'warp' || pd?.kind !== 'warp') return null;
    const opts = typeof rules.warpOptions === 'function' ? rules.warpOptions(p) : [];
    if (!opts.length) return null;
    t.pending = { kind: 'warp', options: opts };
    return { question: null };
  }
  if (t.phase !== 'question' || !validOpenQuestion(q)) return null;
  const bank = rules.getQ(q.id);
  if (!bank || q.category !== bank.category || q.choices[q.correctIndex] !== bank.answer ||
      sig(q.choices.slice().sort()) !== sig([bank.answer, ...bank.wrong.slice(0, 3)].sort())) return null;
  const extra = {};
  switch (q.purpose) {
    case 'summit':
      if (!summit || bank.category !== pd.cat || bank.difficulty !== 'hard') return null;
      break;
    case 'wager': {
      // The stake was capped before a hint was bought. Older builds allowed
      // spending reserved tickets. Their existing loss is capped at settlement.
      const av = p.tickets + (q.removed.length ? rules.lifelineCost(q) : 0);
      if (at.type !== 'wager' || pd?.kind !== 'wager' || q.wager !== pd.wager ||
          !int(q.wager, 0, rules.wagerCap({ tickets: av }, t))) return null;
      extra.wager = q.wager;
      if (pd.housePurse === true && !q.wager && !av) extra.housePurse = true;
      else delete pd.housePurse;
      break;
    }
    case 'jury': {
      // Grand Jury routes to History; tolerate legacy in-flight Legends & Oddities saves from prior builds.
      const juryCat = rules.JURY_CAT || 'History';
      if (at.type !== 'jury' || pd?.kind !== 'jury' || (bank.category !== juryCat && bank.category !== 'Legends & Oddities')) return null;
      break;
    }
    case 'district':
      if (at.type !== 'cat' || at.cat !== bank.category) return null;
      t.pending = null;
      break;
    case 'landmark': case 'expressLandmark': case 'warpLandmark':
      if (at.type !== 'landmark' || at.cat !== bank.category || (q.landmarkCat && q.landmarkCat !== at.cat)) return null;
      if (q.purpose !== 'landmark') extra.landmarkCat = at.cat;
      t.pending = null;
      break;
    case 'steepClimb':
      if (!at.spur || !at.steep || stampCount(p) < t.target || p.ascentSteep || bank.difficulty !== 'hard') return null;
      t.pending = null;
      break;
    case 'spurPrep':
      if (!at.spur || at.steep || at.type !== 'trail' || stampCount(p) < t.target || p.ascentPrep) return null;
      t.pending = null;
      break;
    default: return null;
  }
  return { question: { id: bank.id, text: bank.question, explanation: bank.explanation, category: bank.category,
    era: bank.era, difficulty: bank.difficulty, confidence: bank.confidence, source: bank.source, sourceUrl: bank.sourceUrl,
    correctIndex: q.correctIndex, choices: q.choices.slice(), chosen: null, correct: null, purpose: q.purpose,
    removed: q.removed.slice(), timeLeft: q.timeLeft, timeMax: q.timeMax, hadStamp: p.stamps.includes(bank.category), ...extra } };
}
const SETTINGS = new Set(['sound', 'effects', 'music', 'ambience', 'softSteam', 'volume', 'timer', 'motion', 'textScale', 'theme', 'passScreen', 'aiSpeed', 'seenCoach', 'haptics']);
// A brand-new profile gets the Brisk AI speed written with its first save. A save from before this setting existed has no aiSpeed: that player played at Normal and keeps it.
export const FRESH_PROFILE_SETTINGS = { aiSpeed: 'brisk', seenCoach: false }; // seenCoach false: a brand-new player gets the first-run tips; a save without the key is not a newcomer
let fallbackGeneration = 0;
const generation = () => globalThis.crypto?.randomUUID?.() || ('trip-' + Date.now().toString(36) + '-' + (++fallbackGeneration) + '-' + Math.random().toString(36).slice(2));
// Date.parse accepts Feb 29 in an ordinary year by rolling it into March.
// Round-trip in UTC so local time and daylight saving never change a calendar key.
const validDay = (day) => {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
};
const previousDay = (day) => {
  if (!validDay(day) || day === '0001-01-01') return null;
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const completedDays = (results) => Object.keys(results).filter(d => validDay(d) && object(results[d])).sort();
function refreshStreak(daily, days) {
  daily.last = days.at(-1) || null;
  daily.streak = days.length ? 1 : 0;
  for (let i = days.length - 1; i > 0 && previousDay(days[i]) === days[i - 1]; i--) daily.streak++;
}
// The streak as a player should see it on `today`: the stored one while the last Daily was today or yesterday, otherwise 0 (P-N02).
// The stored value is left alone; the next result recomputes it from the dated results.
export const liveStreak = (daily, today) => {
  const n = (daily && daily.streak) | 0;
  return n > 0 && validDay(today) && validDay(daily.last) && (daily.last === today || daily.last === previousDay(today)) ? n : 0;
};

// S3-13: what the Daily Challenge history shows, worked out from the dated results alone (nothing extra is saved, so a save from before has it all):
// the longest run of consecutive days, the answers right out of the answers given, and the last 28 days ending `today`, oldest first.
export const DAILY_CALENDAR_DAYS = 28;
export const dailyHistory = (daily, today, used = null) => {
  const results = daily && object(daily.results) ? daily.results : {};
  const days = completedDays(results);
  let best = 0, run = 0, prev = null;
  for (const d of days) { run = prev && previousDay(d) === prev ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  let right = 0, total = 0;
  const of = (r) => { const total = typeof r.marks === 'string' && r.marks.length ? r.marks.length : 7; return { right: Math.max(0, Math.min(total, Number.isFinite(r.right) ? r.right : 0)), total }; };
  for (const d of days) { const o = of(results[d]); right += o.right; total += o.total; }
  const calendar = [];
  let d = validDay(today) ? today : null;
  for (let i = 0; d && i < DAILY_CALENDAR_DAYS; i++, d = previousDay(d)) {
    calendar.unshift(object(results[d]) ? { date: d, ...of(results[d]) }
      : { date: d, right: null, total: null, started: !!(dailyTaken(daily, d) || (used && used(d))) });
  }
  return { best, played: days.length, right, total, calendar };
};

// S6-18: the days whose Daily Challenge was started, kept beside the results (a save from before has none): a Daily played again after its first run,
// finished or not, is practice and is not counted. At most DAILY_STARTED_MAX days are kept, the newest.
const DAILY_STARTED_MAX = 30;
const cleanStarted = (v) => Object.fromEntries((object(v) ? Object.keys(v).filter((d) => validDay(d) && v[d] === true).sort().slice(-DAILY_STARTED_MAX) : []).map((d) => [d, true]));
export const dailyTaken = (daily, date) => !!daily && validDay(date) && ((object(daily.results) && object(daily.results[date])) || (object(daily.started) && daily.started[date] === true));

// A readable save whose version number is higher than this build knows: left exactly as it is, for the newer build to find again (C4-01).
// Damaged, truncated or wrong-shaped text is not this case and is set aside as before.
export const isNewerSave = (raw) => {
  if (typeof raw !== 'string') return false;
  let data = null;
  try { data = JSON.parse(raw); } catch { return false; }
  return object(data) && Number.isInteger(data.v) && data.v > 1;
};

export function createSaveStore({ storage = () => window.localStorage, newGeneration = generation, onConflict = () => {}, onNewer = () => {} } = {}) {
  let trailBase = null, conflictNotified = false, quarantinedRaw = null;
  // newer: the stored save carries a version this build does not know (C4-01). It is never written over: this visit plays from defaults held in memory.
  const S = { data: defaults(), ok: true, fresh: true, newer: false, trailDiscarded: false, saveQuarantined: false, walletRecovered: false, pending: { reservation: null, trail: null, settings: {}, quiz: [], progress: [], profile: [] } };
  const cleanEvents = (list) => (Array.isArray(list) ? list.filter((it) => object(it) && it.kind === 'event').map((it) => clone(it)) : []);
  const eventKey = (it) => (typeof it.actionId === 'string' && it.actionId ? 'id:' + it.actionId : 'sig:' + sig(it));
  const mergeEvents = (prev, next) => {
    const out = cleanEvents(prev);
    const seen = new Set(out.map(eventKey));
    for (const it of cleanEvents(next)) {
      const k = eventKey(it);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(it);
    }
    return out;
  };
  // Check even between the initial read and quarantine/write. Keep this visit's
  // state if another tab upgrades the save while this game is running.
  let observed;
  function inspect() {
    const raw = storage().getItem(KEY);
    if (!S.newer && isNewerSave(raw)) { S.newer = true; onNewer(); }
    return raw;
  }
  function quarantine() {
    try {
      if (!S.newer && inspect() === observed && !S.newer) storage().setItem(KEY + '.bad', observed);
    } catch { /* quarantine is best effort */ }
  }
  const read = () => {
    if (S.newer) return clone(S.data); // the visit's own state lives in memory only
    const raw = observed = inspect();
    if (S.newer) return clone(S.data);
    if (raw === null) return defaults(); // External clear never falls back to an old cached object.
    let data = null;
    try { data = JSON.parse(raw); } catch { /* truncated or not JSON: handled below */ }
    if (!object(data) || data.v !== 1 || ['settings', 'best', 'daily'].some((k) => own(data, k) && !object(data[k]))) {
      // Unreadable (cut off, wrong shape, other version): keep the raw text for recovery and start from defaults, so
      // the next write replaces the key instead of every write being refused for good.
      if (!S.saveQuarantined || quarantinedRaw !== raw) { S.saveQuarantined = true; quarantinedRaw = raw; quarantine(); }
      return defaults();
    }
    const out = { ...defaults(), ...data };
    if (validTrail(out.trail)) {
      for (const p of out.trail.players) if (p.tickets < 0) {
        p.tickets = 0;
        S.walletRecovered = true;
      }
    }
    out.settings = { ...out.settings };
    out.best = { ...out.best, era: { ...(out.best.era || {}) } };
    out.daily = { ...out.daily, results: { ...(out.daily.results || {}) } };
    // Keep the original result rows for recovery. Only usable days feed statistics.
    const { results, last, started } = out.daily;
    if ((last != null && !validDay(last)) || Object.keys(results).some(d => !validDay(d) || !object(results[d]))) {
      S.dailyRecovered = true;
      refreshStreak(out.daily, completedDays(results));
    }
    if (started && Object.keys(started).some(d => !validDay(d))) S.dailyRecovered = true;
    if (own(data.daily || {}, 'started')) out.daily.started = cleanStarted(data.daily.started);
    if (own(data, 'bestMeta')) out.bestMeta = cleanBestMeta(data.bestMeta);
    if (own(data, 'bestByTimer')) out.bestByTimer = cleanBestByTimer(data.bestByTimer);
    if (own(data, 'seen')) out.seen = cleanSeen(data.seen); // absent until the first question is asked: a save from before gains nothing else
    Object.assign(out, cleanRecord(data)); // stats, ach, profile: defaults for a save that predates them, repair for a damaged one
    return out;
  };
  const unav = () => { S.ok = false; return { ok: false, reason: 'storage-unavailable' }; };
  const conflict = (cur) => {
    S.data = clone(cur); // Refresh title/record display without adopting active Trail ownership.
    if (!conflictNotified) { conflictNotified = true; onConflict(); }
    return { ok: false, reason: 'trail-conflict' };
  };
  const write = (next) => {
    if (S.fresh) next = { ...next, settings: { ...FRESH_PROFILE_SETTINGS, ...next.settings } };
    try {
      if (!S.newer) {
        const raw = inspect();
        if (!S.newer && raw !== observed) { S.ok = false; return false; }
        if (!S.newer) storage().setItem(KEY, JSON.stringify(next));
      }
      S.data = clone(next); S.ok = true; S.fresh = false; S.saveQuarantined = false; quarantinedRaw = null; return true;
    }
    catch { S.ok = false; return false; }
  };
  const rd = () => { try { return read(); } catch { S.ok = false; return null; } };
  S.load = () => {
    S.dailyRecovered = false; S.saveQuarantined = false; S.walletRecovered = false; quarantinedRaw = null;
    const cur = rd();
    S.fresh = observed == null;
    if (!cur) return unav();
    S.data = clone(cur); trailBase = group(cur); conflictNotified = false;
    S.pending = { reservation: null, trail: null, settings: {}, quiz: [], progress: [], profile: [] };
    // A trip the game could not play is not offered. Its raw text is kept under the .bad key and the live key is replaced by the next trip's first save.
    S.trailDiscarded = !S.newer && !!cur.trail && !validTrail(cur.trail);
    if (S.trailDiscarded) quarantine();
    return { ok: true };
  };
  S.updateSettings = (changes) => {
    const intent = Object.fromEntries(Object.entries(changes).filter(([k]) => SETTINGS.has(k)));
    Object.assign(S.pending.settings, clone(intent));
    const cur = rd(); if (!cur) return unav();
    const next = { ...cur, settings: { ...cur.settings, ...S.pending.settings } };
    if (!write(next)) return unav();
    S.pending.settings = {};
    return { ok: true };
  };
  S.retryTrailReservation = () => {
    // Retry only the original observed group/token. Never acquire a later foreign slot.
    const pending = S.pending.reservation;
    if (!pending) return { ok: true };
    const cur = rd();
    if (!cur || pending.expected === null) return unav();
    if (sig(group(cur)) !== sig(pending.expected)) return conflict(cur);
    const next = { ...cur, trailGeneration: pending.token };
    if (!write(next)) return unav();
    trailBase = group(next); conflictNotified = false; S.pending.reservation = null;
    return { ok: true };
  };
  S.inspectTrail = () => {
    const cur = rd();
    // A preview grants no ownership. Under denial show only the last known
    // trip and never authorize an unseen slot on a later successful retry.
    return { expected: cur ? group(cur) : null, newer: S.newer,
      trip: clone((cur || S.data).trail) };
  };
  S.reserveTrail = (offer) => {
    // Called only for a fresh acknowledged user New/Restart intent, not automatic retry.
    const cur = rd();
    if (offer && (offer.newer !== S.newer || (cur && sig(group(cur)) !== sig(offer.expected)))) {
      return { ok: false, reason: 'changed-trip' };
    }
    const expected = offer ? offer.expected : cur ? group(cur) : trailBase && clone(trailBase);
    S.pending.reservation = { expected, token: newGeneration() };
    S.pending.trail = null;
    S.pending.progress = [];
    conflictNotified = false;
    if (!cur) return unav();
    return S.retryTrailReservation();
  };
  S.trailGroup = () => (trailBase ? clone(trailBase) : null);
  S.expectedTrailGroup = () => (S.pending.reservation ? clone(S.pending.reservation.expected)
    : S.pending.trail ? clone(S.pending.trail.expected)
    : trailBase ? clone(trailBase) : null);
  S.commitTrail = ({ trail, asked, rng, finish, events, expected, recovery = false }) => {
    // A second delivery of an already acknowledged finish is inert. The
    // generation/content check below also rejects other copies of that trip.
    if (finish && !trailBase?.trail && !S.pending.reservation) return { ok: false, reason: 'no-active-trip' };
    // Recovery and retry must stay bound to their original observed group.
    const hasExpected = expected !== undefined;
    if (recovery && (!hasExpected || !expected)) return { ok: false, reason: 'uncertain-recovery' };
    const wantExpected = hasExpected ? (expected ? clone(expected) : null)
      : S.pending.trail?.expected ? clone(S.pending.trail.expected)
      : trailBase && clone(trailBase);
    if (!wantExpected && !S.pending.reservation) return { ok: false, reason: recovery ? 'uncertain-recovery' : 'reservation-pending' };
    const terminalToken = trail === null ? (S.pending.trail?.terminalToken || newGeneration()) : null;
    // Carry unacknowledged events bound to the same observed checkpoint across retries and follow-up drafts.
    const priorEvents = S.pending.trail && wantExpected && S.pending.trail.expected
      && sig(S.pending.trail.expected) === sig(wantExpected)
      ? S.pending.trail.payload?.events
      : null;
    const mergedEvents = mergeEvents(priorEvents, events);
    const nextPayload = clone({ trail, asked, rng, finish, ...(mergedEvents.length ? { events: mergedEvents } : {}) });
    if (S.pending.reservation) {
      if (hasExpected && (!S.pending.reservation.expected || sig(S.pending.reservation.expected) !== sig(expected))) {
        if (recovery) S.pending.trail = null;
        return { ok: false, reason: 'trail-conflict' };
      }
      S.pending.trail = { payload: nextPayload, expected: wantExpected, terminalToken, ...(recovery ? { recovery: true } : {}) };
      const reserved = S.retryTrailReservation();
      if (!reserved.ok) {
        if (reserved.reason !== 'storage-unavailable') {
          if (recovery) S.pending.trail = null;
          else if (S.pending.trail?.payload) delete S.pending.trail.payload.events;
          S.pending.progress = [];
        }
        return reserved;
      }
      S.pending.trail.expected = clone(trailBase);
    } else {
      if (trailBase === null) return { ok: false, reason: 'reservation-pending' };
      if (sig(wantExpected) !== sig(trailBase)) {
        if (finish || recovery) S.pending.trail = null;
        else if (S.pending.trail?.payload) delete S.pending.trail.payload.events;
        S.pending.progress = [];
        return { ok: false, reason: 'trail-conflict' };
      }
      S.pending.trail = { payload: nextPayload, expected: wantExpected, terminalToken, ...(recovery ? { recovery: true } : {}) };
    }
    const want = S.pending.trail.expected;
    const cur = rd(); if (!cur) return unav();
    if (S.newer && recovery) {
      S.pending.trail = null;
      return { ok: false, reason: 'newer-save' };
    }
    if (sig(group(cur)) !== sig(want)) {
      if (finish || recovery) S.pending.trail = null;
      else if (S.pending.trail?.payload) delete S.pending.trail.payload.events;
      S.pending.progress = [];
      return conflict(cur);
    }
    const next = { ...cur, trail: clone(trail), asked: clone(asked), rng };
    if (terminalToken) next.trailGeneration = terminalToken;
    const earned = [], best = [], journal = [];
    for (const ev of mergedEvents) {
      const r = applyIntent(next, ev);
      earned.push(...r.earned);
      best.push(...r.best);
      if (r.journal?.length) journal.push(...r.journal);
    }
    if (terminalToken && finish) {
      const r = applyIntent(next, finish);
      earned.push(...r.earned);
      best.push(...r.best);
      if (r.journal?.length) journal.push(...r.journal);
    }
    if (!write(next)) return unav();
    if (recovery && S.newer) {
      S.pending.trail = null;
      return { ok: false, reason: 'newer-save' };
    }
    trailBase = group(next); S.pending.trail = null; S.trailDiscarded = false; S.walletRecovered = false;
    return { ok: true, earned, best, journal };
  };
  S.discardTrail = () => {
    if (S.newer) return false;
    S.trailDiscarded = true; S.walletRecovered = false;
    quarantine();
    return true;
  };
  S.adoptTrail = () => {
    const wasNewer = S.newer;
    const cur = rd(); if (!cur) return null;
    if (S.newer && !wasNewer) { S.data.trail = null; return null; }
    S.data = clone(cur);
    if (!cur.trail) return null;
    trailBase = group(cur); conflictNotified = false; S.pending.reservation = null; S.pending.trail = null; S.pending.progress = [];
    return clone(group(cur));
  };
  const claims = new Map();
  // A later successful preference write can refresh data from disk, losing
  // a local-only started mark. The visit lock outlives such refreshes.
  S.dailyUsed = date => claims.has(date) || dailyTaken(S.data.daily, date);
  S.commitQuiz = (intent) => {
    // Only newly completed (including failed, still pending) results, never cached record snapshots.
    S.pending.quiz.push(clone(intent));
    const cur = rd(); if (!cur) return unav();
    const next = clone(cur);
    const earned = [];
    let dailyConflict = false;
    for (const q of S.pending.quiz) {
      if (q.kind === 'daily') {
        const claim = claims.get(q.date);
        // Preserve legacy direct score intents on unused dates. A live quiz
        // must still own the date reserved before the first question.
        if (!validDay(q.date) || own(next.daily.results, q.date) ||
            (claim ? next.daily.claims?.[q.date] !== claim || !next.daily.started?.[q.date]
              : q.cats || dailyTaken(next.daily, q.date))) {
          if (q === S.pending.quiz.at(-1)) dailyConflict = true;
          continue;
        }
        next.daily.results[q.date] = { score: q.score, right: q.right, marks: q.marks };
        refreshStreak(next.daily, completedDays(next.daily.results));
      }
      const m = cleanMeta1(q), tk = tKey(q.timer), e = q.era;
      if (q.kind === 'quick' && q.score > (next.best.quick || 0)) { next.best.quick = q.score; if (m) next.bestMeta = { ...cleanBestMeta(next.bestMeta), quick: m }; }
      if (q.kind === 'era' && q.score > (next.best.era[e] || 0)) { next.best.era[e] = q.score; if (m) { const bm = cleanBestMeta(next.bestMeta); bm.era[e] = m; next.bestMeta = bm; } }
      if (tk && (q.kind === 'quick' || (q.kind === 'era' && e && e.length <= 20)) && int(q.score, 1, 1e6)) {
        const bt = cleanBestByTimer(next.bestByTimer), b = bt[tk] || (bt[tk] = { quick: 0, era: {} }), bm = next.bestMeta;
        if (q.kind === 'quick') b.quick = Math.max(b.quick, bm?.quick && tKey(bm.quick.timer) === tk ? next.best.quick | 0 : 0, q.score);
        else b.era[e] = Math.max(b.era[e] || 0, bm?.era?.[e] && tKey(bm.era[e].timer) === tk ? next.best.era[e] | 0 : 0, q.score);
        next.bestByTimer = bt;
      }
      if (q.cats) earned.push(...applyIntent(next, { kind: 'quiz', mode: q.kind, right: q.right, total: q.total,
        cats: q.cats, today: q.today, dailyStreak: next.daily.streak }).earned);
    }
    if (dailyConflict && S.pending.quiz.length === 1) S.data.daily = cur.daily;
    else if (!write(next)) return { ...unav(), dailyConflict };
    S.pending.quiz = [];
    return { ok: true, earned, dailyConflict };
  };
  // Read-only category totals for completed counted quizzes, including eligible pending runs during blocked storage.
  S.quizCats = () => {
    const out = cleanCategories(S.data.quizCat);
    const results = S.data.daily?.results || {};
    const seenDaily = new Set();
    for (const q of S.pending.quiz) {
      if (!q?.cats) continue;
      if (q.kind === 'daily') {
        const claim = claims.get(q.date);
        if (!validDay(q.date) || own(results, q.date) || seenDaily.has(q.date)) continue;
        if (claim && (S.data.daily?.claims?.[q.date] !== claim || !S.data.daily?.started?.[q.date])) continue;
        seenDaily.add(q.date);
      }
      for (const [cat, pair] of Object.entries(cleanCategories(q.cats))) {
        const prev = out[cat] || [0, 0];
        out[cat] = [Math.min(1e6, prev[0] + pair[0]), Math.min(1e6, prev[1] + pair[1])];
      }
    }
    return out;
  };
  // The first question of a counted Daily was shown: today's Daily is taken from now on, so another run is practice (S6-18).
  S.commitDailyStart = (date) => {
    const practice = { ok: true, status: 'practice', reserved: false };
    if (!validDay(date) || S.dailyUsed(date)) return practice;
    const cur = rd();
    if (cur && dailyTaken(cur.daily, date)) {
      S.data.daily = cur.daily;
      return practice;
    }
    const local = () => {
      // Lock this visit without acquiring a later healthy slot on retry.
      claims.set(date, null);
      S.data.daily.started = cleanStarted({ ...S.data.daily.started, [date]: true });
      return { ...unav(), status: 'visit', reserved: true };
    };
    if (!cur) return local();
    const next = clone(cur);
    next.daily.started = cleanStarted({ ...next.daily.started, [date]: true });
    const token = newGeneration();
    next.daily.claims = Object.fromEntries(Object.keys(next.daily.started)
      .filter(d => typeof cur.daily.claims?.[d] === 'string').map(d => [d, cur.daily.claims[d]]));
    if (next.daily.started[date]) next.daily.claims[date] = token;
    if (!write(next)) {
      // Another starter can become visible between read and write.
      const latest = rd();
      if (dailyTaken(latest?.daily, date)) {
        S.data.daily = latest.daily;
        return practice;
      }
      return local();
    }
    claims.set(date, token);
    return { ok: true, status: S.newer ? 'visit' : 'reserved', reserved: true };
  };
  // The questions asked lately (S3-06): its own key, outside the trip's conflict group, so a quiz can record it and no other tab's trip is touched.
  S.commitSeen = (ids) => {
    const cur = rd(); if (!cur) return unav();
    if (!write({ ...cur, seen: cleanSeen(ids) })) return unav();
    return { ok: true };
  };
  // The Trail record (S3-01 / W6-P-N02): profile cosmetics commit independently without draining Trail events;
  // direct Trail event intents require a matching observed checkpoint so stale tabs or replaced trips never double-count.
  S.commitProgress = (intent) => {
    if (intent?.kind === 'profile') {
      S.pending.profile.push(clone(intent));
      const cur = rd(); if (!cur) return unav();
      const next = clone(cur); const earned = [], best = [];
      for (const it of S.pending.profile) { const r = applyIntent(next, it); earned.push(...r.earned); best.push(...r.best); }
      if (!write(next)) return unav();
      S.pending.profile = [];
      return { ok: true, earned, best };
    }
    const { expected, ...rest } = intent || {};
    const wantExpected = expected !== undefined ? (expected ? clone(expected) : null) : S.expectedTrailGroup();
    if (!wantExpected) return { ok: false, reason: 'reservation-pending' };
    const wantSig = sig(wantExpected);
    const entry = { intent: clone(rest), expected: wantExpected };
    if (!entry.intent.actionId || !S.pending.progress.some((e) => e.intent?.actionId === entry.intent.actionId && sig(e.expected) === wantSig)) {
      S.pending.progress.push(entry);
    }
    const cur = rd(); if (!cur) return unav();
    const curSig = sig(group(cur));
    if (curSig !== wantSig) {
      S.pending.progress = S.pending.progress.filter((e) => sig(e.expected) === curSig);
      return conflict(cur);
    }
    S.pending.progress = S.pending.progress.filter((e) => sig(e.expected) === curSig);
    const next = clone(cur); const earned = [], best = [];
    for (const e of S.pending.progress) { const r = applyIntent(next, e.intent); earned.push(...r.earned); best.push(...r.best); }
    if (!write(next)) return unav();
    S.pending.progress = [];
    return { ok: true, earned, best };
  };
  // On load (C4-08, C4-04): a save that shows an eight-stamp win opens its shut journal pages, and a full journal holds its achievement. Written only when something changed.
  S.settleJournal = (today) => {
    const cur = rd(); if (!cur) return unav();
    const next = clone(cur);
    if (!settleJournal(next, today)) return { ok: true, changed: false };
    if (!write(next)) return unav();
    return { ok: true, changed: true };
  };
  return S;
}
