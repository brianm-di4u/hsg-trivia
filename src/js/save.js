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
const ordered = (v) => Array.isArray(v) ? v.map(ordered) : object(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v;
const signature = (v) => JSON.stringify(ordered(v));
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
      signature(q.choices.slice().sort()) !== signature([bank.answer, ...bank.wrong.slice(0, 3)].sort())) return null;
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
  const store = { data: defaults(), ok: true, fresh: true, newer: false, trailDiscarded: false, saveQuarantined: false, pending: { reservation: null, trail: null, settings: {}, quiz: [], progress: [], profile: [] } };
  const cleanEvents = (list) => (Array.isArray(list) ? list.filter((it) => object(it) && it.kind === 'event').map((it) => clone(it)) : []);
  const eventKey = (it) => (typeof it.actionId === 'string' && it.actionId ? 'id:' + it.actionId : 'sig:' + signature(it));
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
    if (!store.newer && isNewerSave(raw)) { store.newer = true; onNewer(); }
    return raw;
  }
  function quarantine() {
    try {
      if (!store.newer && inspect() === observed && !store.newer) storage().setItem(KEY + '.bad', observed);
    } catch { /* quarantine is best effort */ }
  }
  const read = () => {
    if (store.newer) return clone(store.data); // the visit's own state lives in memory only
    const raw = observed = inspect();
    if (store.newer) return clone(store.data);
    if (raw === null) return defaults(); // External clear never falls back to an old cached object.
    let data = null;
    try { data = JSON.parse(raw); } catch { /* truncated or not JSON: handled below */ }
    if (!object(data) || data.v !== 1 || ['settings', 'best', 'daily'].some((k) => own(data, k) && !object(data[k]))) {
      // Unreadable (cut off, wrong shape, other version): keep the raw text for recovery and start from defaults, so
      // the next write replaces the key instead of every write being refused for good.
      if (!store.saveQuarantined || quarantinedRaw !== raw) { store.saveQuarantined = true; quarantinedRaw = raw; quarantine(); }
      return defaults();
    }
    const out = { ...defaults(), ...data };
    if (validTrail(out.trail)) {
      for (const p of out.trail.players) if (p.tickets < 0) {
        p.tickets = 0;
        store.walletRecovered = true;
      }
    }
    out.settings = { ...out.settings };
    out.best = { ...out.best, era: { ...(out.best.era || {}) } };
    out.daily = { ...out.daily, results: { ...(out.daily.results || {}) } };
    // Keep the original result rows for recovery. Only usable days feed statistics.
    const { results, last, started } = out.daily;
    if ((last != null && !validDay(last)) || Object.keys(results).some(d => !validDay(d) || !object(results[d]))) {
      store.dailyRecovered = true;
      refreshStreak(out.daily, completedDays(results));
    }
    if (started && Object.keys(started).some(d => !validDay(d))) store.dailyRecovered = true;
    if (own(data.daily || {}, 'started')) out.daily.started = cleanStarted(data.daily.started);
    if (own(data, 'bestMeta')) out.bestMeta = cleanBestMeta(data.bestMeta);
    if (own(data, 'seen')) out.seen = cleanSeen(data.seen); // absent until the first question is asked: a save from before gains nothing else
    Object.assign(out, cleanRecord(data)); // stats, ach, profile: defaults for a save that predates them, repair for a damaged one
    return out;
  };
  const unavailable = () => { store.ok = false; return { ok: false, reason: 'storage-unavailable' }; };
  const conflict = (current) => {
    store.data = clone(current); // Refresh title/record display without adopting active Trail ownership.
    if (!conflictNotified) { conflictNotified = true; onConflict(); }
    return { ok: false, reason: 'trail-conflict' };
  };
  const write = (next) => {
    if (store.fresh) next = { ...next, settings: { ...FRESH_PROFILE_SETTINGS, ...next.settings } };
    try {
      if (!store.newer) {
        const raw = inspect();
        if (!store.newer && raw !== observed) { store.ok = false; return false; }
        if (!store.newer) storage().setItem(KEY, JSON.stringify(next));
      }
      store.data = clone(next); store.ok = true; store.fresh = false; store.saveQuarantined = false; quarantinedRaw = null; return true;
    }
    catch { store.ok = false; return false; }
  };
  const readOrNull = () => { try { return read(); } catch { store.ok = false; return null; } };
  store.load = () => {
    store.dailyRecovered = false; store.saveQuarantined = false; quarantinedRaw = null;
    const current = readOrNull();
    store.fresh = observed == null;
    if (!current) return unavailable();
    store.data = clone(current); trailBase = group(current); conflictNotified = false;
    store.pending = { reservation: null, trail: null, settings: {}, quiz: [], progress: [], profile: [] };
    // A trip the game could not play is not offered. Its raw text is kept under the .bad key and the live key is replaced by the next trip's first save.
    store.trailDiscarded = !store.newer && !!current.trail && !validTrail(current.trail);
    if (store.trailDiscarded) quarantine();
    return { ok: true };
  };
  store.updateSettings = (changes) => {
    const intent = Object.fromEntries(Object.entries(changes).filter(([k]) => SETTINGS.has(k)));
    Object.assign(store.pending.settings, clone(intent));
    const current = readOrNull(); if (!current) return unavailable();
    const next = { ...current, settings: { ...current.settings, ...store.pending.settings } };
    if (!write(next)) return unavailable();
    store.pending.settings = {};
    return { ok: true };
  };
  store.retryTrailReservation = () => {
    // Retry only the original observed group/token. Never acquire a later foreign slot.
    const pending = store.pending.reservation;
    if (!pending) return { ok: true };
    const current = readOrNull();
    if (!current || pending.expected === null) return unavailable();
    if (signature(group(current)) !== signature(pending.expected)) return conflict(current);
    const next = { ...current, trailGeneration: pending.token };
    if (!write(next)) return unavailable();
    trailBase = group(next); conflictNotified = false; store.pending.reservation = null;
    return { ok: true };
  };
  store.inspectTrail = () => {
    const current = readOrNull();
    // A preview grants no ownership. Under denial show only the last known
    // trip and never authorize an unseen slot on a later successful retry.
    return { expected: current ? group(current) : null, newer: store.newer,
      trip: clone((current || store.data).trail) };
  };
  store.reserveTrail = (offer) => {
    // Called only for a fresh acknowledged user New/Restart intent, not automatic retry.
    const current = readOrNull();
    if (offer && (offer.newer !== store.newer || (current && signature(group(current)) !== signature(offer.expected)))) {
      return { ok: false, reason: 'changed-trip' };
    }
    const expected = offer ? offer.expected : current ? group(current) : trailBase && clone(trailBase);
    store.pending.reservation = { expected, token: newGeneration() };
    store.pending.trail = null;
    store.pending.progress = [];
    conflictNotified = false;
    if (!current) return unavailable();
    return store.retryTrailReservation();
  };
  store.trailGroup = () => (trailBase ? clone(trailBase) : null);
  store.expectedTrailGroup = () => (store.pending.reservation ? clone(store.pending.reservation.expected)
    : store.pending.trail ? clone(store.pending.trail.expected)
    : trailBase ? clone(trailBase) : null);
  store.commitTrail = ({ trail, asked, rng, finish, events, expected, recovery = false }) => {
    // A second delivery of an already acknowledged finish is inert. The
    // generation/content check below also rejects other copies of that trip.
    if (finish && !trailBase?.trail && !store.pending.reservation) return { ok: false, reason: 'no-active-trip' };
    // Recovery and retry must stay bound to their original observed group.
    const hasExpected = expected !== undefined;
    if (recovery && (!hasExpected || !expected)) return { ok: false, reason: 'uncertain-recovery' };
    const wantExpected = hasExpected ? (expected ? clone(expected) : null)
      : store.pending.trail?.expected ? clone(store.pending.trail.expected)
      : trailBase && clone(trailBase);
    if (!wantExpected && !store.pending.reservation) return { ok: false, reason: recovery ? 'uncertain-recovery' : 'reservation-pending' };
    const terminalToken = trail === null ? (store.pending.trail?.terminalToken || newGeneration()) : null;
    // Carry unacknowledged events bound to the same observed checkpoint across retries and follow-up drafts.
    const priorEvents = store.pending.trail && wantExpected && store.pending.trail.expected
      && signature(store.pending.trail.expected) === signature(wantExpected)
      ? store.pending.trail.payload?.events
      : null;
    const mergedEvents = mergeEvents(priorEvents, events);
    const nextPayload = clone({ trail, asked, rng, finish, ...(mergedEvents.length ? { events: mergedEvents } : {}) });
    if (store.pending.reservation) {
      if (hasExpected && (!store.pending.reservation.expected || signature(store.pending.reservation.expected) !== signature(expected))) {
        if (recovery) store.pending.trail = null;
        return { ok: false, reason: 'trail-conflict' };
      }
      store.pending.trail = { payload: nextPayload, expected: wantExpected, terminalToken, ...(recovery ? { recovery: true } : {}) };
      const reserved = store.retryTrailReservation();
      if (!reserved.ok) {
        if (reserved.reason !== 'storage-unavailable') {
          if (recovery) store.pending.trail = null;
          else if (store.pending.trail?.payload) delete store.pending.trail.payload.events;
          store.pending.progress = [];
        }
        return reserved;
      }
      store.pending.trail.expected = clone(trailBase);
    } else {
      if (trailBase === null) return { ok: false, reason: 'reservation-pending' };
      if (signature(wantExpected) !== signature(trailBase)) {
        if (finish || recovery) store.pending.trail = null;
        else if (store.pending.trail?.payload) delete store.pending.trail.payload.events;
        store.pending.progress = [];
        return { ok: false, reason: 'trail-conflict' };
      }
      store.pending.trail = { payload: nextPayload, expected: wantExpected, terminalToken, ...(recovery ? { recovery: true } : {}) };
    }
    const want = store.pending.trail.expected;
    const current = readOrNull(); if (!current) return unavailable();
    if (store.newer && recovery) {
      store.pending.trail = null;
      return { ok: false, reason: 'newer-save' };
    }
    if (signature(group(current)) !== signature(want)) {
      if (finish || recovery) store.pending.trail = null;
      else if (store.pending.trail?.payload) delete store.pending.trail.payload.events;
      store.pending.progress = [];
      return conflict(current);
    }
    const next = { ...current, trail: clone(trail), asked: clone(asked), rng };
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
    if (!write(next)) return unavailable();
    if (recovery && store.newer) {
      store.pending.trail = null;
      return { ok: false, reason: 'newer-save' };
    }
    trailBase = group(next); store.pending.trail = null; store.trailDiscarded = false;
    return { ok: true, earned, best, journal };
  };
  store.discardTrail = () => {
    if (store.newer) return false;
    store.trailDiscarded = true;
    quarantine();
    return true;
  };
  store.adoptTrail = () => {
    const wasNewer = store.newer;
    const current = readOrNull(); if (!current) return null;
    if (store.newer && !wasNewer) { store.data.trail = null; return null; }
    store.data = clone(current);
    if (!current.trail) return null;
    trailBase = group(current); conflictNotified = false; store.pending.reservation = null; store.pending.trail = null; store.pending.progress = [];
    return clone(group(current));
  };
  const claims = new Map();
  // A later successful preference write can refresh data from disk, losing
  // a local-only started mark. The visit lock outlives such refreshes.
  store.dailyUsed = date => claims.has(date) || dailyTaken(store.data.daily, date);
  store.commitQuiz = (intent) => {
    // Only newly completed (including failed, still pending) results, never cached record snapshots.
    store.pending.quiz.push(clone(intent));
    const current = readOrNull(); if (!current) return unavailable();
    const next = clone(current);
    const earned = [];
    let dailyConflict = false;
    for (const q of store.pending.quiz) {
      if (q.kind === 'daily') {
        const claim = claims.get(q.date);
        // Preserve legacy direct score intents on unused dates. A live quiz
        // must still own the date reserved before the first question.
        if (!validDay(q.date) || own(next.daily.results, q.date) ||
            (claim ? next.daily.claims?.[q.date] !== claim || !next.daily.started?.[q.date]
              : q.cats || dailyTaken(next.daily, q.date))) {
          if (q === store.pending.quiz.at(-1)) dailyConflict = true;
          continue;
        }
        next.daily.results[q.date] = { score: q.score, right: q.right, marks: q.marks };
        refreshStreak(next.daily, completedDays(next.daily.results));
      }
      const meta = int(q.right, 0, 99) && int(q.total, 1, 99) && int(q.timer, 0, 600) ? { right: q.right, total: q.total, timer: q.timer } : null;
      if (q.kind === 'quick') { if (q.score > (next.best.quick || 0)) { next.best.quick = q.score; if (meta) next.bestMeta = { ...cleanBestMeta(next.bestMeta), quick: meta }; } }
      if (q.kind === 'era') { if (q.score > (next.best.era[q.era] || 0)) { next.best.era[q.era] = q.score; if (meta) { const bm = cleanBestMeta(next.bestMeta); bm.era[q.era] = meta; next.bestMeta = bm; } } }
      if (q.cats) earned.push(...applyIntent(next, { kind: 'quiz', mode: q.kind, right: q.right, total: q.total,
        cats: q.cats, today: q.today, dailyStreak: next.daily.streak }).earned);
    }
    if (dailyConflict && store.pending.quiz.length === 1) store.data.daily = current.daily;
    else if (!write(next)) return { ...unavailable(), dailyConflict };
    store.pending.quiz = [];
    return { ok: true, earned, dailyConflict };
  };
  // Read-only category totals for completed counted quizzes, including eligible pending runs during blocked storage.
  store.quizCats = () => {
    const out = cleanCategories(store.data.quizCat);
    const results = store.data.daily?.results || {};
    const seenDaily = new Set();
    for (const q of store.pending.quiz) {
      if (!q?.cats) continue;
      if (q.kind === 'daily') {
        const claim = claims.get(q.date);
        if (!validDay(q.date) || own(results, q.date) || seenDaily.has(q.date)) continue;
        if (claim && (store.data.daily?.claims?.[q.date] !== claim || !store.data.daily?.started?.[q.date])) continue;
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
  store.commitDailyStart = (date) => {
    const practice = { ok: true, status: 'practice', reserved: false };
    if (!validDay(date) || store.dailyUsed(date)) return practice;
    const current = readOrNull();
    if (current && dailyTaken(current.daily, date)) {
      store.data.daily = current.daily;
      return practice;
    }
    const local = () => {
      // Lock this visit without acquiring a later healthy slot on retry.
      claims.set(date, null);
      store.data.daily.started = cleanStarted({ ...store.data.daily.started, [date]: true });
      return { ...unavailable(), status: 'visit', reserved: true };
    };
    if (!current) return local();
    const next = clone(current);
    next.daily.started = cleanStarted({ ...next.daily.started, [date]: true });
    const token = newGeneration();
    next.daily.claims = Object.fromEntries(Object.keys(next.daily.started)
      .filter(d => typeof current.daily.claims?.[d] === 'string').map(d => [d, current.daily.claims[d]]));
    if (next.daily.started[date]) next.daily.claims[date] = token;
    if (!write(next)) {
      // Another starter can become visible between read and write.
      const latest = readOrNull();
      if (dailyTaken(latest?.daily, date)) {
        store.data.daily = latest.daily;
        return practice;
      }
      return local();
    }
    claims.set(date, token);
    return { ok: true, status: store.newer ? 'visit' : 'reserved', reserved: true };
  };
  // The questions asked lately (S3-06): its own key, outside the trip's conflict group, so a quiz can record it and no other tab's trip is touched.
  store.commitSeen = (ids) => {
    const current = readOrNull(); if (!current) return unavailable();
    if (!write({ ...current, seen: cleanSeen(ids) })) return unavailable();
    return { ok: true };
  };
  // The Trail record (S3-01 / W6-P-N02): profile cosmetics commit independently without draining Trail events;
  // direct Trail event intents require a matching observed checkpoint so stale tabs or replaced trips never double-count.
  store.commitProgress = (intent) => {
    if (intent?.kind === 'profile') {
      store.pending.profile.push(clone(intent));
      const current = readOrNull(); if (!current) return unavailable();
      const next = clone(current); const earned = [], best = [];
      for (const it of store.pending.profile) { const r = applyIntent(next, it); earned.push(...r.earned); best.push(...r.best); }
      if (!write(next)) return unavailable();
      store.pending.profile = [];
      return { ok: true, earned, best };
    }
    const { expected, ...rest } = intent || {};
    const wantExpected = expected !== undefined ? (expected ? clone(expected) : null) : store.expectedTrailGroup();
    if (!wantExpected) return { ok: false, reason: 'reservation-pending' };
    const wantSig = signature(wantExpected);
    const entry = { intent: clone(rest), expected: wantExpected };
    if (!entry.intent.actionId || !store.pending.progress.some((e) => e.intent?.actionId === entry.intent.actionId && signature(e.expected) === wantSig)) {
      store.pending.progress.push(entry);
    }
    const current = readOrNull(); if (!current) return unavailable();
    const curSig = signature(group(current));
    if (curSig !== wantSig) {
      store.pending.progress = store.pending.progress.filter((e) => signature(e.expected) === curSig);
      return conflict(current);
    }
    store.pending.progress = store.pending.progress.filter((e) => signature(e.expected) === curSig);
    const next = clone(current); const earned = [], best = [];
    for (const e of store.pending.progress) { const r = applyIntent(next, e.intent); earned.push(...r.earned); best.push(...r.best); }
    if (!write(next)) return unavailable();
    store.pending.progress = [];
    return { ok: true, earned, best };
  };
  // On load (C4-08, C4-04): a save that shows an eight-stamp win opens its shut journal pages, and a full journal holds its achievement. Written only when something changed.
  store.settleJournal = (today) => {
    const current = readOrNull(); if (!current) return unavailable();
    const next = clone(current);
    if (!settleJournal(next, today)) return { ok: true, changed: false };
    if (!write(next)) return unavailable();
    return { ok: true, changed: true };
  };
  return store;
}
