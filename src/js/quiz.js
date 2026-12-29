// Quick 10, Era Express and Daily Challenge (PRD §3, AC23–25).
import { makeRng, hash32, todayISO, shuffle } from './util.js';
import { BANK, CATS, ERA_MODES, isDated, pickQuestion, makeQuestion, updateSkill } from './data.js';
import { G } from './game.js';
import { sfx, cancelAnswerCues } from './audio.js';

const MULT = { easy: 1, medium: 1.5, hard: 2 };
export const DAILY_LEN = 7;

export function newQuiz(kind, { era, date } = {}) {
  const total = kind === 'daily' ? DAILY_LEN : 10;
  const startTimer = [0, 10, 20, 30].includes(G.state.settings?.timer) ? G.state.settings.timer : 0;
  const q = { kind, era: era || null, date: kind === 'daily' ? date || (G.today ? G.today() : todayISO()) : null, idx: -1, total, score: 0, streak: 0, bestStreak: 0, skill: 0.35, results: [], ids: [], timer: startTimer };
  if (kind === 'daily') q.ids = dailyIds(q.date);
  else if (kind === 'quick') {
    const c = shuffle(CATS.map((x) => x.id), G.rng);
    q.cats = shuffle([...c, ...c.slice(0, total - c.length)], G.rng);
  }
  G.state.quiz = q; G.state.mode = kind; G.state.question = null;
  next();
}

// C4-10: seven questions were reframed so that they name no 2020s year or price, which would let them into the Daily and move the boards of most dates.
// A Daily is an index into its pool, so these stay out of it (they are still in every other mode).
// Decision 85 also removes newly dated or disputed questions through the normal eligibility checks.
const DAILY_HELD_OUT = new Set(['hs-0225', 'hs-0264', 'hs-0388', 'hs-0396', 'hs-0459', 'hs-0460', 'hs-0466']);

// Seven questions fixed by the date: confirmed items, seven different categories, easy → hard.
export function dailyIds(date, depth = 3) {
  const p = depth > 0 && /^\d{4}-\d\d-\d\d$/.test(date) ? Date.parse(date + 'T12:00:00Z') : NaN;
  const av = isFinite(p) ? new Set(dailyIds(new Date(p - 864e5).toISOString().slice(0, 10), depth - 1)) : 0;
  const r = makeRng(hash32('hs-trivia-daily:' + date));
  const cats = shuffle(CATS.map((c) => c.id), r);
  const ramp = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];
  const out = [];
  for (let k = 0; k < DAILY_LEN; k++) {
    const lasting = (q) => q.category === cats[k] && q.confidence === 'confirmed' && !isDated(q) && !DAILY_HELD_OUT.has(q.id); // S4-10: nothing dated in the Daily
    let pool = BANK.filter((q) => lasting(q) && q.difficulty === ramp[k]);
    if (!pool.length) pool = BANK.filter(lasting);
    let i = r.int(pool.length);
    if (av) for (let t = 0; t < pool.length && av.has(pool[i].id); t++) i = (i + 1) % pool.length;
    out.push(pool[i].id);
  }
  return out;
}

// W6-S3-06: deterministic skill-to-difficulty thresholds for ranked Quick 10 & Era Express runs
// so identical accuracy sequences receive identical difficulty ladders while still adapting after misses.
export const QUIZ_SKILL_TIERS = { easy: 0.42, medium: 0.65 };
export const quizDifficulty = (skill) => (skill < QUIZ_SKILL_TIERS.easy ? 'easy' : skill < QUIZ_SKILL_TIERS.medium ? 'medium' : 'hard');

export function next() {
  const q = G.state.quiz;
  if (!q || q.done) return;
  cancelAnswerCues();
  q.idx++;
  if (q.idx >= q.total) { finish(); return; }
  let src;
  if (q.kind === 'daily') {
    src = BANK.find((b) => b.id === q.ids[q.idx]);
  } else {
    const eras = q.kind === 'era' ? (ERA_MODES.find((m) => m.id === q.era) || ERA_MODES[0]).eras : undefined;
    const exclude = new Set(q.ids);
    for (const r of q.results) if (r && r.id) exclude.add(r.id);
    const category = q.cats?.[q.idx], difficulty = quizDifficulty(q.skill);
    const opt = { eras, difficulty, exclude, recycleTier: true, skill: q.skill };
    src = (category && pickQuestion(G.rng, G.state.asked, { ...opt, category })) || pickQuestion(G.rng, G.state.asked, opt);
    if (src) q.ids.push(src.id);
    G.hooks.seen();
  }
  if (!src) { finish(); return; }
  // The daily uses its own RNG for choice order so every replay that day looks the same.
  const r = q.kind === 'daily' ? makeRng(hash32(q.date + src.id)) : G.rng;
  G.state.question = makeQuestion(src, r, 'quiz');
  if (q.kind === 'daily' && q.idx === 0) {
    const claim = G.hooks.dailyStart(q.date);
    q.practice = !claim?.reserved;
    q.visitOnly = claim?.status === 'visit';
  }
  // W1-S4-05: every card in a solo quiz uses the quiz's starting timer; settings changes apply to the next quiz.
  const tm = q.timer;
  G.state.question.timeMax = tm; G.state.question.timeLeft = tm;
  sfx('ask');
  G.hooks.update();
}

// Called after answer() has marked the question.
export function settle() {
  const q = G.state.quiz; const qq = G.state.question;
  let pts = 0, streakBonus = 0;
  if (qq.correct) {
    q.streak++; q.bestStreak = Math.max(q.bestStreak, q.streak);
    const base = 100 * MULT[qq.difficulty];
    const speed = qq.timeMax ? Math.round(50 * Math.max(0, qq.timeLeft) / qq.timeMax) : 0;
    streakBonus = Math.min(0.5, 0.1 * (q.streak - 1));
    pts = Math.round(base * (1 + streakBonus)) + speed;
  } else { q.streak = 0; G.hooks.haptic?.('miss'); }
  q.skill = updateSkill(q.skill, qq.difficulty, qq.correct);
  q.score += pts;
  q.results.push({ id: qq.id, correct: qq.correct, points: pts, difficulty: qq.difficulty });
  qq.outcome = qq.correct ? [`+${pts} points${q.streak > 1 ? ` · streak ${q.streak} (+${Math.round(streakBonus * 100)}%)` : ''}`] : ['Streak reset'];
  G.hooks.update();
}

function finish() {
  const q = G.state.quiz;
  if (q.done) return;
  q.done = true; G.state.question = null;
  const share = q.results.filter((r) => r.correct).length / q.total;
  const kind = share < 0.7 ? 'consolation' : 'win';
  const tier = kind === 'win' ? (share >= 1 ? 2 : share >= 0.9 ? 1 : 0) : 0;
  if (kind === 'consolation') sfx('consolation', { group: 'result' }); else { sfx('win', { tier, group: 'result' }); G.hooks.haptic?.('win'); } // good, great, perfect (S5-20)
  G.hooks.resultCadence?.({ scene: 'results', kind, tier });
  G.hooks.saveQuiz(q);
  G.hooks.scene('results');
  G.hooks.update();
}

export const shareText = (q) => `Valley of Vapors Trivia Trail — Daily ${q.date}\n${q.results.map((r) => (r.correct ? '●' : '○')).join('')}  ${q.results.filter((r) => r.correct).length}/${q.total} · ${Number(q.score).toLocaleString('en-US')} pts`;
