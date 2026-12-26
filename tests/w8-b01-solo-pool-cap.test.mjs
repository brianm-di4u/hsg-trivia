// WF-7 Wave 8 Batch W8-B01 regression test for W6-S3-01:
// Tier-first prior-run seen recycling keeps Quick 10 & Era Express difficulty ladders deterministic
// (emmmhhhhhh, 2,420 untimed pts) across 6 consecutive replays of every era and adversarial G.state.asked
// histories while preserving 10 distinct IDs per run, safe within-run fallback on Frontier's 7-medium pool,
// tightened scores.js caps (2,420 untimed / 2,920 timed), and untouched Daily Challenge draws/caps.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const EXPECTED_LADDER = ['easy', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard', 'hard', 'hard', 'hard'];
const EXPECTED_LADDER_STR = 'emmmhhhhhh';
const EXPECTED_SCORE = 2420;
const EXPECTED_DAILY_2026_12_12 = ['hs-0427', 'hs-0394', 'hs-0503', 'hs-0130', 'hs-0087', 'hs-0231', 'hs-0302'];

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
  node('W6-S3-01 era_express_deterministic_ladder_across_replays & quick10_seen_pool_no_inflation_or_deflation: 6 consecutive 10/10 runs per era, adversarial seen pools, and scores.js 2,420/2,920 caps', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');

    const r = inNode(`
      const { BANK, ERA_MODES, getQ } = await imp('data.js');
      const Game = await imp('game.js');
      const Quiz = await imp('quiz.js');
      const { createScores } = await imp('scores.js');
      const { SEEN_MAX } = await imp('save.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const noop = () => {};
      const hooks = {
        ...G.hooks, update: noop, announce: noop,
        dailyStart: () => ({ reserved: true, status: 'reserved' }),
        seen: noop, scene: noop, saveQuiz: noop, resultCadence: noop,
      };

      // 1. Six consecutive 10/10 Era Express runs per era with persistent G.state.asked (up to SEEN_MAX).
      const eraReplays = {};
      for (const m of ERA_MODES) {
        G.rng = makeRng(101);
        G.hooks = hooks;
        G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: 'era', quiz: null, question: null };
        const runs = [];
        for (let run = 0; run < 6; run++) {
          if (G.state.asked.length > SEEN_MAX) G.state.asked = G.state.asked.slice(-SEEN_MAX);
          Quiz.newQuiz('era', { era: m.id });
          for (let i = 0; i < 10; i++) {
            Game.answer('correct');
            Quiz.settle();
            Quiz.next();
          }
          const q = G.state.quiz;
          runs.push({
            run: run + 1,
            score: q.score,
            ladder: q.results.map((x) => x.difficulty[0]).join(''),
            distinct: new Set(q.results.map((x) => x.id)).size,
            allInEra: q.results.every((x) => m.eras.includes(getQ(x.id).era)),
          });
        }
        eraReplays[m.id] = runs;
      }

      // 2. Frontier multi-miss pattern requesting >7 medium cards in one run falls back cleanly without repeating IDs.
      const multiMissPat = [true, true, false, true, true, false, false, false, false, false];
      G.rng = makeRng(303);
      G.hooks = hooks;
      G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: 'era', quiz: null, question: null };
      Quiz.newQuiz('era', { era: 'frontier' });
      for (let i = 0; i < 10; i++) {
        Game.answer(multiMissPat[i] ? 'correct' : 'wrong');
        Quiz.settle();
        Quiz.next();
      }
      const frontierMultiMiss = {
        distinct: new Set(G.state.quiz.results.map((x) => x.id)).size,
        count: G.state.quiz.results.length,
        score: G.state.quiz.score,
        allFrontier: G.state.quiz.results.every((x) => ['ancient', 'frontier'].includes(getQ(x.id).era)),
      };

      // 3. Three adversarial G.state.asked states (timer = 0).
      const runAdv = (kind, askedInit, era = null) => {
        G.rng = makeRng(77);
        G.hooks = hooks;
        G.state = { settings: { timer: 0, sound: false }, asked: askedInit.slice(-SEEN_MAX), scene: 'quiz', mode: kind, quiz: null, question: null };
        Quiz.newQuiz(kind, era ? { era } : {});
        for (let i = 0; i < 10; i++) {
          Game.answer('correct');
          Quiz.settle();
          Quiz.next();
        }
        const q = G.state.quiz;
        return {
          score: q.score,
          ladder: q.results.map((x) => x.difficulty[0]).join(''),
          distinct: new Set(q.results.map((x) => x.id)).size,
          allInPool: !era || q.results.every((x) => ['ancient', 'frontier'].includes(getQ(x.id).era)),
        };
      };

      const allHard = BANK.filter((q) => q.difficulty === 'hard').map((q) => q.id);
      const med192Easy208 = [
        ...BANK.filter((q) => q.difficulty === 'medium').map((q) => q.id),
        ...BANK.filter((q) => q.difficulty === 'easy').slice(0, 208).map((q) => q.id),
      ];
      const frontierEM = BANK.filter((q) => ['ancient', 'frontier'].includes(q.era) && q.difficulty !== 'hard').map((q) => q.id);

      const adversarial = {
        allHardCount: allHard.length,
        medEasyCount: med192Easy208.length,
        frontierEMCount: frontierEM.length,
        allHard206_quick10: runAdv('quick', allHard),
        med192Easy208_quick10: runAdv('quick', med192Easy208),
        frontierEM19_eraFrontier: runAdv('era', frontierEM, 'frontier'),
      };

      // 4. scores.js boundary validation (2,420 untimed / 2,920 timed for quick & era; 1,395 / 1,745 for daily).
      const checkEligible = (mode, timer, score) => {
        const listeners = [];
        const frame = {
          location: { protocol: 'https:', origin: 'https://www.hsargames.com', hostname: 'www.hsargames.com', pathname: '/g/trivia/' },
          parent: { postMessage() {} },
          addEventListener(ev, fn) { if (ev === 'message') listeners.push(fn); },
        };
        const sc = createScores();
        sc.connect(frame, noop);
        for (const fn of listeners) {
          fn({ source: frame.parent, origin: frame.location.origin, data: { channel: 'hsg-scores-v1', game: 'trivia', type: 'ready' } });
        }
        const total = mode === 'daily' ? 7 : 10;
        const q = {
          kind: mode, total, idx: total, score, done: true, date: '2026-12-12', era: 'frontier',
          practice: false, visitOnly: false,
          results: Array.from({ length: total }, (_, i) => ({ points: i ? 0 : score, correct: i === 0 && score > 0 })),
        };
        if (mode === 'daily') sc.dailyStart(q, { ok: true, reserved: true, status: 'reserved' });
        for (q.idx = 0; q.idx < total; q.idx++) sc.quizQuestion(q, { timeMax: timer });
        q.idx = total;
        const marks = q.results.map((x) => (x.correct ? '1' : '0')).join('');
        sc.finish(q, { savedDaily: { score, marks }, savedOk: true });
        return sc.eligible(q);
      };

      const caps = {
        quick_off_2420: checkEligible('quick', 0, 2420),
        quick_off_2421: checkEligible('quick', 0, 2421),
        quick_off_2700: checkEligible('quick', 0, 2700),
        quick_30_2920: checkEligible('quick', 30, 2920),
        quick_30_2921: checkEligible('quick', 30, 2921),
        quick_30_3200: checkEligible('quick', 30, 3200),
        era_off_2420: checkEligible('era', 0, 2420),
        era_off_2421: checkEligible('era', 0, 2421),
        era_off_2700: checkEligible('era', 0, 2700),
        era_30_2920: checkEligible('era', 30, 2920),
        era_30_2921: checkEligible('era', 30, 2921),
        daily_off_1395: checkEligible('daily', 0, 1395),
        daily_off_1396: checkEligible('daily', 0, 1396),
        daily_30_1745: checkEligible('daily', 30, 1745),
        daily_30_1746: checkEligible('daily', 30, 1746),
      };

      const daily12 = Quiz.dailyIds('2026-12-12');
      console.log(JSON.stringify({ eraReplays, frontierMultiMiss, adversarial, caps, daily12 }));
    `);

    // Assert Check 1: all 6 eras x 6 consecutive replays
    for (const [eraId, runs] of Object.entries(r.eraReplays)) {
      assert.equal(runs.length, 6, `${eraId}: 6 consecutive runs completed`);
      for (const run of runs) {
        assert.equal(run.ladder, EXPECTED_LADDER_STR, `${eraId} run ${run.run}: ladder must stay ${EXPECTED_LADDER_STR} (got ${run.ladder}, score ${run.score})`);
        assert.equal(run.score, EXPECTED_SCORE, `${eraId} run ${run.run}: untimed 10/10 score must stay ${EXPECTED_SCORE} (got ${run.score})`);
        assert.equal(run.distinct, 10, `${eraId} run ${run.run}: 10 distinct question IDs`);
        assert.equal(run.allInEra, true, `${eraId} run ${run.run}: all IDs belong to chapter`);
      }
    }

    // Assert Frontier multi-miss safety
    assert.equal(r.frontierMultiMiss.count, 10, 'Frontier multi-miss completes 10 cards');
    assert.equal(r.frontierMultiMiss.distinct, 10, 'Frontier multi-miss deals 10 distinct IDs');
    assert.equal(r.frontierMultiMiss.allFrontier, true, 'Frontier multi-miss stays in chapter');
    assert.ok(r.frontierMultiMiss.score <= EXPECTED_SCORE, 'Frontier multi-miss stays <= 2,420');

    // Assert Check 2: 3 adversarial seen pools
    assert.equal(r.adversarial.allHardCount, 206, '206 hard IDs in bank');
    assert.equal(r.adversarial.medEasyCount, 400, '192 medium + 208 easy = 400 IDs');
    assert.equal(r.adversarial.frontierEMCount, 19, '19 frontier easy+medium IDs');
    for (const [label, res] of [
      ['allHard206_quick10', r.adversarial.allHard206_quick10],
      ['med192Easy208_quick10', r.adversarial.med192Easy208_quick10],
      ['frontierEM19_eraFrontier', r.adversarial.frontierEM19_eraFrontier],
    ]) {
      assert.equal(res.ladder, EXPECTED_LADDER_STR, `${label}: ladder must be ${EXPECTED_LADDER_STR} (got ${res.ladder})`);
      assert.equal(res.score, EXPECTED_SCORE, `${label}: score must be ${EXPECTED_SCORE} (got ${res.score})`);
      assert.equal(res.distinct, 10, `${label}: 10 distinct IDs`);
      assert.equal(res.allInPool, true, `${label}: all IDs in mode pool`);
    }

    // Assert scores.js tightened caps & Daily invariance
    assert.equal(r.caps.quick_off_2420, true, 'quick untimed 2,420 accepted');
    assert.equal(r.caps.quick_off_2421, false, 'quick untimed 2,421 rejected');
    assert.equal(r.caps.quick_off_2700, false, 'quick untimed forged 2,700 rejected');
    assert.equal(r.caps.quick_30_2920, true, 'quick timed 2,920 accepted');
    assert.equal(r.caps.quick_30_2921, false, 'quick timed 2,921 rejected');
    assert.equal(r.caps.quick_30_3200, false, 'quick timed forged 3,200 rejected');
    assert.equal(r.caps.era_off_2420, true, 'era untimed 2,420 accepted');
    assert.equal(r.caps.era_off_2421, false, 'era untimed 2,421 rejected');
    assert.equal(r.caps.era_off_2700, false, 'era untimed forged 2,700 rejected');
    assert.equal(r.caps.era_30_2920, true, 'era timed 2,920 accepted');
    assert.equal(r.caps.era_30_2921, false, 'era timed 2,921 rejected');
    assert.equal(r.caps.daily_off_1395, true, 'daily untimed 1,395 unchanged');
    assert.equal(r.caps.daily_off_1396, false, 'daily untimed 1,396 rejected');
    assert.equal(r.caps.daily_30_1745, true, 'daily timed 1,745 unchanged');
    assert.equal(r.caps.daily_30_1746, false, 'daily timed 1,746 rejected');
    assert.deepEqual(r.daily12, EXPECTED_DAILY_2026_12_12, 'Daily Challenge 2026-12-12 draw unchanged');
  }),

  {
    name: 'W6-S3-01 live browser: 6 consecutive Frontier replays and adversarial seen pools keep exact emmmhhhhhh ladder and 2,420 untimed score',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true }, asked: [] });
      await t.seed(101);

      // 6 consecutive Frontier runs with persistent asked across runs
      for (let run = 1; run <= 6; run++) {
        await t.game('newGame', { mode: 'era', era: 'frontier' });
        for (let i = 0; i < 10; i++) {
          await t.game('act', 'answer', 'correct');
          await t.game('act', 'continue');
        }
        const done = await waitFor(t, (s) => s.scene === 'results', 4000, `frontier run ${run} results`);
        t.equal(done.quiz.score, EXPECTED_SCORE, `frontier run ${run}: score === ${EXPECTED_SCORE}`);
        t.equal(done.quiz.results.map((x) => x.difficulty), EXPECTED_LADDER, `frontier run ${run}: exact ladder`);
        t.equal(new Set(done.quiz.results.map((x) => x.id)).size, 10, `frontier run ${run}: 10 distinct IDs`);
      }

      // Adversarial pre-filled seen pool: all 206 hard IDs in Quick 10, and all 19 frontier easy+medium IDs in Frontier
      const allHard = BANK.filter((q) => q.difficulty === 'hard').map((q) => q.id);
      await t.game('setState', { asked: allHard });
      await t.game('newGame', { mode: 'quick', seed: 77 });
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const qHard = await waitFor(t, (s) => s.scene === 'results', 4000, 'allHard quick10 results');
      t.equal(qHard.quiz.score, EXPECTED_SCORE, 'allHard206 Quick 10 scores exact 2,420');
      t.equal(qHard.quiz.results.map((x) => x.difficulty), EXPECTED_LADDER, 'allHard206 Quick 10 keeps emmmhhhhhh ladder');

      const frontierEM = BANK.filter((q) => ['ancient', 'frontier'].includes(q.era) && q.difficulty !== 'hard').map((q) => q.id);
      await t.game('setState', { asked: frontierEM });
      await t.game('newGame', { mode: 'era', era: 'frontier', seed: 77 });
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const fEM = await waitFor(t, (s) => s.scene === 'results', 4000, 'frontierEM results');
      t.equal(fEM.quiz.score, EXPECTED_SCORE, 'frontierEM19 Era Express scores exact 2,420 (no 2,700 inflation)');
      t.equal(fEM.quiz.results.map((x) => x.difficulty), EXPECTED_LADDER, 'frontierEM19 Era Express keeps emmmhhhhhh ladder');
    },
  },
];
