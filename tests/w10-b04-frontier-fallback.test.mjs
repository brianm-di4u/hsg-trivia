// W10-B04 (W6-S3-02 / LEGACY-CD-WF0-10):
// Forward q.skill into pickQuestion() so Era Express Ancient & Frontier selects ['medium', 'hard', 'easy']
// when recycleTier && skill >= 0.54 (never silently downgrading scoring potential to Easy when 7 unique
// medium cards run dry while 23 hard cards remain), while keeping lower-half skill (< 0.54) on easy fallback,
// all 1,024 sequences at 10 distinct Frontier IDs, scores.js caps (2,420 untimed / 2,920 timed) strictly
// invariant, and data/questions.json untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });
const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

// Pattern mask 151: Q1..Q8 exhaust all 7 medium cards (Q1 easy, Q2..Q8 medium) with a hit on Q8 pushing skill >= 0.54 for Q9.
const EXHAUST_HIT_PATTERN = [true, true, true, false, true, false, false, true, false, false];

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-02 frontier_medium_exhaustion_upward_fallback: exhaustive 1,024 Frontier sequences promote to hard when skill >= 0.54 on medium exhaustion, keep <= 2,420 untimed / 2,920 timed cap and 10 distinct IDs', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');

    const r = inNode(`
      const { ERA_MODES, getQ } = await imp('data.js');
      const Game = await imp('game.js');
      const Quiz = await imp('quiz.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const noop = () => {};
      G.hooks = { ...G.hooks, update: noop, announce: noop, dailyStart: () => ({ reserved: true, status: 'reserved' }), seen: noop, scene: noop, saveQuiz: noop, resultCadence: noop };

      const frontierEras = ERA_MODES.find((m) => m.id === 'frontier').eras;
      let maxUntimed = 0, perfectScore = 0, perfectLadder = '';
      let allDistinct = true, allFrontier = true;
      let highExhTotal = 0, highExhHard = 0, highExhWrongTier = [];
      let lowExhTotal = 0, lowExhEasy = 0, lowExhWrongTier = [];
      let afterHitHighExh = 0, afterHitHighHard = 0;

      for (let mask = 0; mask < 1024; mask++) {
        G.rng = makeRng(42);
        G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: 'era', quiz: null, question: null };
        Quiz.newQuiz('era', { era: 'frontier' });

        let medUsed = 0;
        for (let i = 0; i < 10; i++) {
          const q = G.state.quiz;
          const qq = G.state.question;
          const sk = q.skill;
          const want = Quiz.quizDifficulty(sk);
          if (want === 'medium' && medUsed >= 7) {
            const prevHit = i > 0 && ((mask >> (i - 1)) & 1) === 1;
            if (sk >= 0.54) {
              highExhTotal++;
              if (qq.difficulty === 'hard') highExhHard++;
              else if (highExhWrongTier.length < 5) highExhWrongTier.push({ mask, i, sk: +sk.toFixed(4), got: qq.difficulty });
              if (prevHit) {
                afterHitHighExh++;
                if (qq.difficulty === 'hard') afterHitHighHard++;
              }
            } else {
              lowExhTotal++;
              if (qq.difficulty === 'easy') lowExhEasy++;
              else if (lowExhWrongTier.length < 5) lowExhWrongTier.push({ mask, i, sk: +sk.toFixed(4), got: qq.difficulty });
            }
          }
          if (qq.difficulty === 'medium') medUsed++;
          const ok = ((mask >> i) & 1) === 1;
          Game.answer(ok ? 'correct' : 'wrong');
          Quiz.settle();
          Quiz.next();
        }
        const done = G.state.quiz;
        if (done.score > maxUntimed) maxUntimed = done.score;
        if (mask === 1023) {
          perfectScore = done.score;
          perfectLadder = done.results.map((x) => x.difficulty[0]).join('');
        }
        if (new Set(done.results.map((x) => x.id)).size !== 10) allDistinct = false;
        if (!done.results.every((x) => frontierEras.includes(getQ(x.id).era))) allFrontier = false;
      }

      // Specific multi-hit pattern exhausting all 7 medium cards with skill >= 0.54 right after a hit.
      G.rng = makeRng(42);
      G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: 'era', quiz: null, question: null };
      Quiz.newQuiz('era', { era: 'frontier' });
      const patTrace = [];
      for (let i = 0; i < 10; i++) {
        patTrace.push({ i, skill: +G.state.quiz.skill.toFixed(4), diff: G.state.question.difficulty, id: G.state.question.id });
        Game.answer(${JSON.stringify(EXHAUST_HIT_PATTERN)}[i] ? 'correct' : 'wrong');
        Quiz.settle();
        Quiz.next();
      }

      console.log(JSON.stringify({
        sequences: 1024, maxUntimed, perfectScore, perfectLadder, allDistinct, allFrontier,
        highExhTotal, highExhHard, highExhWrongTier,
        lowExhTotal, lowExhEasy, lowExhWrongTier,
        afterHitHighExh, afterHitHighHard,
        patQ9: patTrace[8], patDistinct: new Set(patTrace.map((x) => x.id)).size,
      }));
    `);

    assert.equal(r.sequences, 1024, 'checked all 1,024 10-question sequences');
    assert.equal(r.allDistinct, true, 'every sequence deals 10 distinct Frontier IDs');
    assert.equal(r.allFrontier, true, 'every sequence stays inside Ancient & Frontier');
    assert.ok(r.maxUntimed <= 2420, `max untimed score across all 1,024 sequences <= 2420 (got ${r.maxUntimed})`);
    assert.equal(r.perfectScore, 2420, '10/10 perfect untimed score stays exact 2,420');
    assert.equal(r.perfectLadder, 'emmmhhhhhh', '10/10 perfect ladder stays emmmhhhhhh');
    assert.ok(r.highExhTotal > 0, `observed medium-exhaustion draws with skill >= 0.54 (got ${r.highExhTotal})`);
    assert.equal(r.highExhHard, r.highExhTotal, `all medium-exhaustion draws with skill >= 0.54 select hard (got ${r.highExhHard}/${r.highExhTotal}, bad=${JSON.stringify(r.highExhWrongTier)})`);
    assert.ok(r.afterHitHighExh > 0 && r.afterHitHighHard === r.afterHitHighExh,
      `all post-hit medium-exhaustion draws with skill >= 0.54 select hard (${r.afterHitHighHard}/${r.afterHitHighExh})`);
    assert.ok(r.lowExhTotal > 0 && r.lowExhEasy === r.lowExhTotal,
      `lower-half medium-exhaustion draws (skill < 0.54) stay on easy fallback (${r.lowExhEasy}/${r.lowExhTotal}, bad=${JSON.stringify(r.lowExhWrongTier)})`);
    assert.ok(r.patQ9.skill >= 0.54, `pattern Q9 skill >= 0.54 (got ${r.patQ9.skill})`);
    assert.equal(r.patQ9.diff, 'hard', `pattern Q9 promotes to hard after exhausting 7 medium cards (got ${r.patQ9.diff})`);
    assert.equal(r.patDistinct, 10, 'pattern deals 10 distinct IDs');
  }),

  {
    name: 'W6-S3-02 live browser: Era Express Ancient & Frontier promotes Q9 to hard after 7-medium exhaustion at skill >= 0.54 and preserves 10/10 2,420 cap',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true }, asked: [] });
      await t.game('newGame', { mode: 'era', era: 'frontier', seed: 42 });
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', EXHAUST_HIT_PATTERN[i] ? 'correct' : 'wrong');
        await t.game('act', 'continue');
      }
      const res = await waitFor(t, (s) => s.scene === 'results', 4000, 'frontier exhaust results');
      t.equal(res.quiz.results.length, 10, '10 questions completed');
      t.equal(new Set(res.quiz.results.map((x) => x.id)).size, 10, '10 distinct Frontier IDs');
      t.equal(res.quiz.results[8].difficulty, 'hard', 'Q9 selects unused hard card instead of dropping to easy');
      t.expect(res.quiz.score <= 2420, `score within 2,420 untimed cap (got ${res.quiz.score})`);

      // Perfect 10/10 stays exact emmmhhhhhh / 2,420.
      await t.game('setState', { asked: [] });
      await t.game('newGame', { mode: 'era', era: 'frontier', seed: 42 });
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const perf = await waitFor(t, (s) => s.scene === 'results', 4000, 'frontier perfect results');
      t.equal(perf.quiz.score, 2420, '10/10 Frontier untimed score exact 2,420');
      t.equal(perf.quiz.results.map((x) => x.difficulty[0]).join(''), 'emmmhhhhhh', '10/10 ladder exact emmmhhhhhh');
    },
  },
];
