// Question bank index, categories, eras and the adaptive picker.
// QUESTIONS and TIMELINE are global consts inlined by the build (see src/index.html).
import { shuffle, weightedPick, clamp } from './util.js';

/* global QUESTIONS, TIMELINE */

// Category colors are a game-derived Okabe–Ito based set (colorblind-aware); every use is paired
// with an icon and a text label, so color is never the only cue. `ink` is the icon/text color on the fill.
export const CATS = [
  // `short` is the destination list's word for a category. 'Places' was 'Landmarks', which read like the stamp space's own label "Landmark" (P-N06).
  { id: 'Places & Landmarks', short: 'Places', icon: 'dome', color: '#0072B2', ink: '#FFFFFF' },
  { id: 'Food & Culture', short: 'Food & Culture', icon: 'smoker', color: '#8C5A2B', ink: '#FFFFFF' },
  { id: 'History', short: 'History', icon: 'document', color: '#C2410C', ink: '#FFFFFF' },
  { id: 'Entertainment', short: 'Entertainment', icon: 'reel', color: '#56B4E9', ink: '#10233A' },
  { id: 'Nature & Lakes', short: 'Nature & Lakes', icon: 'bass', color: '#007A5A', ink: '#FFFFFF' },
  { id: 'Sports', short: 'Sports', icon: 'baseball', color: '#E69F00', ink: '#2A1C00' },
  { id: 'Legends & Oddities', short: 'Legends', icon: 'merman', color: '#5B4A8B', ink: '#FFFFFF' },
  { id: 'People', short: 'People', icon: 'fedora', color: '#CC79A7', ink: '#2A1020' },
];
export const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));

export const ERAS = TIMELINE.eras;
export const ERA = Object.fromEntries(ERAS.map((e) => [e.id, e]));

export const DIFFS = ['easy', 'medium', 'hard'];
export const DIFF_WEIGHT = { easy: 1, medium: 1.4, hard: 1.8 };

export const BANK = QUESTIONS.questions;
const byId = new Map(BANK.map((q) => [q.id, q]));
export const getQ = (id) => byId.get(id);

// Era ids for Era Express: `ancient` is too small for a round, so it rides with `frontier`.
// `short` is the one line the era card shows (S4-16): at most 120 characters, made only of words from the era's own summary in the timeline data.
export const ERA_MODES = [
  { id: 'frontier', label: 'Ancient & Frontier', eras: ['ancient', 'frontier'], short: 'Native peoples and novaculite quarries, the first settlers and cabins, and a Civil War capital.' },
  { id: 'gilded-spa', label: 'Gilded Spa', eras: ['gilded-spa'], short: 'The railroad, Victorian then brick bathhouses, great fires, Oaklawn and the birth of spring training.' },
  { id: 'roaring', label: 'Roaring Spa Town', eras: ['roaring'], short: 'National park status, Bathhouse Row at its peak, the visiting gangsters, the new lakes and World War II.' },
  { id: 'midcentury', label: 'Midcentury Vapors', eras: ['midcentury'], short: 'The GI Revolt, revived casinos, motor hotels, desegregation and the 1967 shutdown.' },
  { id: 'revival', label: 'Revival Years', eras: ['revival'], short: 'Bathhouse closures, Magic Springs, the Clinton years and the Fordyce visitor center.' },
  { id: 'modern', label: 'Modern Spa City', eras: ['modern'], short: 'Crystal Falls, adaptive reuse of the bathhouses, Oaklawn’s casino and the Majestic fire.' },
];
export const eraCount = (mode) => BANK.filter((q) => mode.eras.includes(q.era)).length;

// Which district a question is about (S4-09), read from the question's own words: the landmark stamp asks about its place when the bank has such a question.
// Only the question text is read, never the answer. A district the bank says little about (see the counts in the S4-09 report) falls back to its category.
export const PLACE_RES = {
  row: /bathhouse|bath house|fordyce|quapaw|buckstaff|maurice|superior|ozark|lamar|hale bath|display spring/i,
  bridge: /bridge street|parade|malco|malvern|reserve street/i,
  central: /arlington|central avenue|ohio club|southern club|medical arts/i,
  oaklawn: /oaklawn|racing|derby|thoroughbred|jockey|racetrack|grandstand|paddock/i,
  lakes: /lake (ouachita|hamilton|catherine)|garvan|\bdam\b|fishing|bass/i,
  ballfields: /whittington|ballpark|spring training|baseball|majestic park|fogel|ban johnson/i,
  park: /park avenue|motor court|motel|velda rose|tourist court|mountainaire/i,
};
export const isAbout = (q, place) => !!PLACE_RES[place] && PLACE_RES[place].test(q.question);

// S4-10: a question that names a 2020s year or a dollar price will be wrong within a year or two. The Daily Challenge, which every player sees, leaves these out.
export const isDated = (q) => /\b202\d\b|\$\d/.test([q.question, q.answer, ...q.wrong, q.explanation].join(' '));

// Difficulty weights from a player's skill s in [0,1] (MECHANICS §5).
export function diffWeights(s) {
  return { easy: (1 - s) * (1 - s), medium: 2 * s * (1 - s) + 0.1, hard: s * s };
}

export function updateSkill(s, diff, correct) {
  const w = DIFF_WEIGHT[diff] || 1;
  // Hard misses cost less than easy misses; hard hits gain more.
  s = correct ? s + 0.12 * (1 - s) * w : s - 0.12 * s * (2.4 - w);
  return clamp(s, 0.05, 0.95);
}

// Pick a question. `asked` is the session's used-id array (mutated). Filters: category, eras[],
// Difficulty is a preference unless strict. At the Summit only the chosen hard deck can recycle.
// With recycleTier (solo Quick 10 / Era Express), recycle prior-run `asked` ids inside the requested
// difficulty slice before falling back across tiers only when active-run `exclude` exhausts that tier.
export function pickQuestion(rng, asked, { category, eras, difficulty, strict = false, recycleTier = false, skill = 0.35, pool, place, exclude } = {}) {
  const eligible = pool || BANK.filter((q) => (!category || q.category === category) && (!eras || eras.includes(q.era)));
  const base = strict ? eligible.filter((q) => q.difficulty === difficulty) : eligible;
  if (!base.length) return null;
  const excluded = exclude ? new Set(exclude) : null;
  const used = new Set(asked);
  const want = difficulty || weightedPick(diffWeights(skill), rng);
  const order = { easy: ['easy', 'medium', 'hard'], medium: recycleTier && skill >= 0.54 ? ['medium', 'hard', 'easy'] : ['medium', 'easy', 'hard'], hard: ['hard', 'medium', 'easy'] }[want];
  const pickFrom = (list, diff) => {
    const about = place ? list.filter((q) => isAbout(q, place)) : [];
    const localN = about.length && about.length < list.length ? base.filter((q) => q.difficulty === diff && isAbout(q, place)).length : about.length;
    const extra = about.length && localN < 3 && about.length < list.length ? Math.round(list.length * 0.65) : 0;
    const c = about.length && localN >= 3 ? about : list;
    const i = rng.int(c.length + extra);
    const q = i < c.length ? c[i] : about[i % about.length]; asked.push(q.id); return q;
  };
  const forget = (list, keepEx) => {
    const ids = new Set(list.map((q) => q.id));
    for (let i = asked.length - 1; i >= 0; i--) if (ids.has(asked[i]) && !(keepEx && excluded?.has(asked[i]))) asked.splice(i, 1);
  };
  if (recycleTier && !strict && difficulty) {
    for (const d of order) {
      const slice = base.filter((q) => q.difficulty === d);
      if (!slice.length) continue;
      let fresh = slice.filter((q) => !used.has(q.id) && (!excluded || !excluded.has(q.id)));
      if (!fresh.length) {
        const avail = excluded ? slice.filter((q) => !excluded.has(q.id)) : slice.slice();
        if (!avail.length) continue;
        forget(slice, 1);
        fresh = avail;
      }
      return pickFrom(fresh, d);
    }
    forget(base);
    for (const d of order) {
      const atDiff = base.filter((q) => q.difficulty === d);
      if (atDiff.length) return pickFrom(atDiff, d);
    }
    return null;
  }
  let fresh = base.filter((q) => !used.has(q.id) && (!excluded || !excluded.has(q.id)));
  if (!fresh.length) {
    // Pool exhausted: forget prior-run ids for this pool only, keeping active-run exclusions intact.
    forget(base, 1);
    fresh = excluded ? base.filter((q) => !excluded.has(q.id)) : base.slice();
    if (!fresh.length) {
      forget(base);
      fresh = base.slice();
    }
  }
  for (const d of order) {
    const atDiff = fresh.filter((q) => q.difficulty === d);
    if (!atDiff.length) continue;
    return pickFrom(atDiff, d);
  }
  return null;
}

// Build the on-screen question object (choices shuffled with the seeded RNG).
export function makeQuestion(q, rng, purpose = 'district') {
  const choices = shuffle([q.answer, ...q.wrong.slice(0, 3)], rng);
  return {
    id: q.id, category: q.category, difficulty: q.difficulty, era: q.era, text: q.question,
    choices, correctIndex: choices.indexOf(q.answer), chosen: null, correct: null,
    removed: [], timeLeft: 0, timeMax: 0, purpose,
    explanation: q.explanation, source: q.source, sourceUrl: q.sourceUrl, confidence: q.confidence,
  };
}

// Timeline helpers (Time Warp and Postcards).
export const EVENTS = TIMELINE.events;
// P-N05: the events a Time Warp offers come from one era or two neighbouring ones, so the order is a real puzzle and not a guess at which era is oldest.
// ORDER_MIN_GAP: no two events offered together are closer than this many years, so the repo's own dates always settle one right order; no two read the same.
// (Before: one event from each of three different eras, so a median 33 years between the nearest two, and only distinct years were asked for.)
export const ORDER_MIN_GAP = 5;
// W1-S5-06: exclude event descriptions that disclose an explicit year before the player orders them.
export const hasOrderYear = (ev) => /\b(?:1[5-9]\d{2}|20\d{2})s?\b|'\d{2}s\b|\b\d{4}[–-]\d{2,4}\b/i.test(typeof ev === 'string' ? ev : ev?.e || '');
// W6-S1-01: exclude dangling research-table stubs from Time Warp and Postcards without editing TIMELINE.
const STUB_EV_RE = /^(?:Expedition |Hunter |Population |Census:|Photo of |Larger Victorian|Two minor|Camp at |Six bathhouses|Claims rejected|Rector |(?:Story|Hammond) sells |Court of Claims |Attorney general |Congress (?:voids|ends) )|(?:Rector|Belding) claim|land for Rector|no claimant|\b\d{2}-\d{2}\b|\b\d{4}-(?:0[1-9]|1[0-2])\b|;.*;|>\s*\d|~\d+[–-]\d+|Superior Bathhouse Brewery|First Running of the Tubs|electric cave|Arkansas Activities Association|shot clock|;\s*(?:last V|pop|circuit|gambling)/i;
export const isStandaloneTimelineEvent = (ev) => {
  const s = typeof ev === 'string' ? ev : ev?.e || '';
  if (STUB_EV_RE.test(s)) return false;
  if (!/;\s*[A-Z]/.test(s) || /;\s*(?:Pres\.|Oaklawn J|Ray |Whittington|Bathers|American P)/.test(s)) return true;
  const [a, b] = s.toLowerCase().split(';');
  return (a.match(/[a-z]{6,}/g) || []).some((w) => w !== 'springs' && w !== 'arkansas' && b.includes(w));
};
const dupY = (l) => { const m = new Map(), d = new Set(); for (const e of l) m.has(e.e) ? m.get(e.e) !== e.y && d.add(e.e) : m.set(e.e, e.y); return d; };
const DUP_EV = dupY(EVENTS);
function spacedSubset(pool, n, rng) {
  const got = [];
  for (const e of shuffle(pool, rng).sort((a, b) => a.y - b.y)) {
    if (got.every((g) => Math.abs(g.y - e.y) >= ORDER_MIN_GAP && g.e !== e.e)) got.push(e);
    if (got.length === n) return shuffle(got, rng);
  }
  return null;
}
export function pickOrdering(rng, n = 3, { maxTries = 50, events = EVENTS } = {}) {
  const eras = ERAS.map((e) => e.id).filter((id) => id !== 'ancient');
  const dups = events === EVENTS ? null : dupY(events);
  const okEv = (e) => !hasOrderYear(e) && isStandaloneTimelineEvent(e) && !DUP_EV.has(e.e) && !(dups && dups.has(e.e));
  for (let t = 0; t < maxTries; t++) {
    const i = rng.int(eras.length - 1), got = [];
    for (const e of shuffle(events.filter((e) => e.era === eras[i] || e.era === eras[i + 1]), rng)) {
      if (okEv(e) && got.every((g) => Math.abs(g.y - e.y) >= ORDER_MIN_GAP && g.e !== e.e)) got.push(e);
      if (got.length === n) return got;
    }
  }
  const u = events.filter(okEv);
  // Fallback enforces the same undated, standalone, distinct, minimum-gap, and adjacent-era rules.
  for (const i of shuffle(Array.from({ length: Math.max(0, eras.length - 1) }, (_, j) => j), rng)) {
    const hit = spacedSubset(u.filter((e) => e.era === eras[i] || e.era === eras[i + 1]), n, rng);
    if (hit) return hit;
  }
  return spacedSubset(u.filter((e) => eras.includes(e.era)), n, rng) || spacedSubset(u, n, rng) || [];
}
const POSTCARD_EVENTS = EVENTS.filter(isStandaloneTimelineEvent);
export const pickPostcard = (rng) => POSTCARD_EVENTS[rng.int(POSTCARD_EVENTS.length)];
