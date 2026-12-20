// Optional same-origin hosted scores adapter (hsg-scores-v1).
// Zero network requests, zero public storage writes, zero player details.
import { ERA_MODES } from './data.js';

const TIMER = [0, 10, 20, 30];
const OPPONENTS = ['human', 'easy', 'medium', 'hard'];
const timerKey = (n) => (n === 0 ? 'off' : String(n));
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const validDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d)
  && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

export function randomId(cryptoObj = globalThis.crypto) {
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  // randomUUID requires a secure context; plain HTTP uses RFC 4122 v4 random bytes.
  const bytes = cryptoObj.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function seats(t) {
  const roles = [];
  if (!Array.isArray(t?.players) || !integer(t.players.length, 1, 6)) return null;
  for (const [index, p] of t.players.entries()) {
    const role = p?.kind === 'human' ? 'human' : p?.kind === 'ai' && p.level !== 'human' ? p.level : null;
    if (!OPPONENTS.includes(role) || p.id !== index) return null;
    roles.push(role);
  }
  return roles;
}

function trailResult(t, history, lastRecord) {
  const field = seats(t);
  if (!field || history.roster !== field.join() || t.phase !== 'over'
      || !integer(t.winner, 0, field.length - 1) || t.winner !== t.turn
      || field[t.winner] !== 'human' || !integer(t.round, 1, 1000000)) return null;
  const difficulty = t.qdiff === undefined ? 'adaptive' : t.qdiff;
  if (![4, 6, 8].includes(t.target) || !['relaxed', 'adaptive', 'expert'].includes(difficulty)
      || difficulty !== history.difficulty || t.target !== history.target) return null;
  const timer = (t.timerMixed === true || history.timer === 'mixed'
    || (t.timerStart !== undefined && !TIMER.includes(t.timerStart))) ? 'mixed' : history.timer;
  if (!['off', '10', '20', '30', 'mixed'].includes(timer)) return null;
  field.splice(t.winner, 1);
  const table = field.sort((a, b) => OPPONENTS.indexOf(a) - OPPONENTS.indexOf(b)).join('-') || 'solo';
  if (!lastRecord || typeof lastRecord.runId !== 'string' || !lastRecord.runId || !lastRecord.snapshot) return null;
  const snap = lastRecord.snapshot;
  if (snap.board !== 'trail' || snap.value !== t.round || snap.runId !== lastRecord.runId
      || snap.dimensions?.stamps !== String(t.target) || snap.dimensions?.difficulty !== difficulty
      || snap.dimensions?.table !== table || snap.dimensions?.timer !== timer) return null;
  return {
    board: 'trail',
    dimensions: { stamps: String(t.target), difficulty, table, timer },
    value: t.round,
    runId: lastRecord.runId,
  };
}

function quizResult(q, history, savedDaily, savedOk) {
  const daily = q.kind === 'daily', total = daily ? 7 : 10;
  if (!['quick', 'era', 'daily'].includes(q.kind) || q.practice || q.done !== true || q.idx !== total
      || q.total !== total || !Array.isArray(q.results) || q.results.length !== total
      || history.count !== total || !['off', '10', '20', '30'].includes(history.timer)) return null;
  const dimensions = { timer: history.timer };
  if (daily) {
    if (q.visitOnly || !history.counted || q.date !== history.date || !validDay(q.date)) return null;
    if (savedOk === false || !savedDaily) return null;
    const marks = q.results.map((r) => (r.correct ? '1' : '0')).join('');
    if (savedDaily.score !== q.score || savedDaily.marks !== marks) return null;
    dimensions.date = q.date;
  } else if (q.kind === 'era') {
    if (!ERA_MODES.some((m) => m.id === q.era)) return null;
    dimensions.era = q.era;
  }
  const cap = (daily ? 1395 : 2700) + (history.timer === 'off' ? 0 : total * 50);
  if (!integer(q.score, 0, cap) || q.score !== q.results.reduce((sum, row) => sum + row.points, 0)) return null;
  return { board: q.kind, dimensions, value: q.score };
}

export function createScores() {
  const histories = new WeakMap(), dates = new Set();
  let host, parent, origin, ready = false, direct = false, pending = null;
  const header = { channel: 'hsg-scores-v1', game: 'trivia' };
  const observe = (h, n) => {
    if (!TIMER.includes(n)) h.invalid = true;
    else if (!h.timer) h.timer = timerKey(n);
    else if (h.timer !== timerKey(n)) h.timer = 'mixed';
  };
  return {
    get ready() { return ready; },
    get direct() { return direct; },
    get pending() { return !!pending; },
    connect(frame, redraw) {
      if (host) return;
      host = frame;
      const loc = host.location;
      if (!['https:', 'http:'].includes(loc.protocol) || !loc.origin || loc.origin === 'null') return;
      if (host.parent === host) {
        direct = loc.hostname === 'www.hsargames.com' && /^\/g\/trivia\/(?:index\.html)?$/.test(loc.pathname);
        return;
      }
      parent = host.parent; origin = loc.origin;
      host.addEventListener('message', (e) => {
        const m = e.data;
        if (e.source !== parent || e.origin !== origin || !m || typeof m !== 'object' || Array.isArray(m)
            || m.channel !== header.channel || m.game !== header.game) return;
        if (m.type === 'ready' && !ready) { ready = true; redraw(); }
        if (m.type === 'closed' && pending) {
          const restore = pending; pending = null; restore();
        }
      });
      try { parent.postMessage({ ...header, type: 'hello' }, origin); } catch { /* local play continues */ }
    },
    beginTrip(t, timer, resumed = false) {
      const difficulty = t.qdiff === undefined ? 'adaptive' : t.qdiff;
      const h = { target: t.target, difficulty, roster: seats(t)?.join(), timer: resumed || t.timerMixed ? 'mixed' : null };
      if (t.timerStart !== undefined && TIMER.includes(t.timerStart)) observe(h, t.timerStart);
      observe(h, timer);
      histories.set(t, h);
    },
    tripTimer(t, timer) {
      const h = histories.get(t);
      if (h && !h.finished && t.phase !== 'over' && t.winner === null) observe(h, timer);
    },
    dailyStart(q, claim) {
      const allowed = !!(claim && claim.ok && claim.reserved && claim.status === 'reserved' && !dates.has(q.date));
      histories.set(q, { date: q.date, counted: allowed, count: 0 });
      if (q.date) dates.add(q.date); // even an interrupted attempt consumes this visit's first chance
    },
    quizQuestion(q, question) {
      if (q.practice) { if (q.date) dates.add(q.date); return; }
      const h = histories.get(q) || { count: 0 };
      if (!h.finished && q.idx === h.count) {
        observe(h, question.timeMax);
        h.count++;
        histories.set(q, h);
      }
    },
    finish(run, opts = {}) {
      if (!run) return;
      const h = histories.get(run);
      if (!h || h.finished) return;
      if (run.kind) {
        h.finished = true;
        if (!h.invalid) h.result = quizResult(run, h, opts.savedDaily, opts.savedOk);
        return;
      }
      if (!h.invalid) {
        const res = trailResult(run, h, opts.lastRecord);
        if (res) { h.result = res; h.finished = true; return; }
      }
      if (!opts.allowRetry) h.finished = true;
    },
    eligible(run) { return ready && !!histories.get(run)?.result; },
    launch(run, restore) {
      const result = run === null ? null : histories.get(run)?.result;
      if (!ready || pending || (run !== null && !result)) return false;
      try {
        if (result && !result.runId) result.runId = randomId(host.crypto);
        pending = restore;
        const payload = result
          ? { ...header, type: 'share', board: result.board, dimensions: { ...result.dimensions }, value: result.value, runId: result.runId }
          : { ...header, type: 'open' };
        parent.postMessage(payload, origin);
        return true;
      } catch { pending = null; return false; }
    },
  };
}

export const scores = createScores();
