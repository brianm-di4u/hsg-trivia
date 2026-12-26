// WF-7 Wave 7 Batch W7-B02 regression test for W6-S3-06:
// Quick 10 & Era Express map q.skill deterministically to difficulty tiers (easy < 0.42, medium < 0.65, hard >= 0.65)
// so identical accuracy sequences receive identical difficulty ladders and 0-point RNG spread across seeds,
// while imperfect runs still step down after misses, stay within scores.js caps, and leave Daily Challenge untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const EXPECTED_PERFECT_LADDER = ['easy', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard', 'hard', 'hard', 'hard'];
const EXPECTED_PERFECT_SCORE = 2420;

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-06 quick10_perfect_runs_deterministic_score: 100 Quick 10 & all 6 Era Express chapters have 0-pt RNG spread, adaptive step-downs, and intact Daily', () => {
    const bankHash = crypto.createHash('sha256').update(fs.readFileSync(REPO + 'data/questions.json')).digest('hex');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');

    const r = inNode(`
      const { ERA_MODES, getQ } = await imp('data.js');
      const Game = await imp('game.js');
      const Quiz = await imp('quiz.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const noop = () => {};
      G.hooks = { ...G.hooks, update: noop, announce: noop, dailyStart: () => ({ reserved: true, status: 'reserved' }), seen: noop, scene: noop, saveQuiz: noop, resultCadence: noop };

      function runQuiz(kind, seed, pattern, era = null) {
        G.rng = makeRng(seed);
        G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: kind, quiz: null, question: null };
        Quiz.newQuiz(kind, era ? { era } : {});
        const skills = [];
        for (let i = 0; i < 10; i++) {
          const skBefore = G.state.quiz.skill;
          Game.answer(pattern[i] ? 'correct' : 'wrong');
          Quiz.settle();
          const skAfter = G.state.quiz.skill;
          skills.push({ before: skBefore, after: skAfter, ok: pattern[i] });
          Quiz.next();
        }
        const q = G.state.quiz;
        return {
          score: q.score,
          diffs: q.results.map((x) => x.difficulty),
          ids: q.results.map((x) => x.id),
          skills,
        };
      }

      const allRight = Array(10).fill(true);
      const quickRuns = [];
      for (let seed = 1; seed <= 100; seed++) quickRuns.push(runQuiz('quick', seed, allRight));

      const eraRuns = {};
      for (const m of ERA_MODES) {
        const list = [];
        for (let seed = 1; seed <= 20; seed++) list.push(runQuiz('era', seed, allRight, m.id));
        eraRuns[m.id] = {
          scores: [...new Set(list.map((x) => x.score))],
          ladders: [...new Set(list.map((x) => x.diffs.join(',')))],
          distinctFirstIds: new Set(list.map((x) => x.ids[0])).size,
          allDistinctInRun: list.every((x) => new Set(x.ids).size === 10),
          allInEra: list.every((x) => x.ids.every((id) => m.eras.includes(getQ(id).era))),
        };
      }

      const patterns = {
        allWrong: Array(10).fill(false),
        altRW: [true, false, true, false, true, false, true, false, true, false],
        missQ5: [true, true, true, true, false, true, true, true, true, true],
        fiveThenFive: [true, true, true, true, true, false, false, false, false, false],
      };
      const imperfect = {};
      for (const [name, pat] of Object.entries(patterns)) {
        const runs = [];
        for (let seed = 1; seed <= 20; seed++) runs.push(runQuiz('quick', seed, pat));
        imperfect[name] = {
          scores: [...new Set(runs.map((x) => x.score))],
          ladders: [...new Set(runs.map((x) => x.diffs.join(',')))],
          strictSkillMove: runs[0].skills.every((s) => (s.ok ? s.after > s.before : s.after < s.before)),
        };
      }

      const daily12 = Quiz.dailyIds('2026-12-12');
      const dailyDiffs = daily12.map((id) => getQ(id).difficulty);

      console.log(JSON.stringify({
        quick: {
          scores: [...new Set(quickRuns.map((x) => x.score))],
          min: Math.min(...quickRuns.map((x) => x.score)),
          max: Math.max(...quickRuns.map((x) => x.score)),
          ladders: [...new Set(quickRuns.map((x) => x.diffs.join(',')))],
          distinctFirstIds: new Set(quickRuns.map((x) => x.ids[0])).size,
          allDistinctInRun: quickRuns.every((x) => new Set(x.ids).size === 10),
          strictSkillRise: quickRuns[0].skills.every((s) => s.after > s.before),
        },
        eraRuns,
        imperfect,
        dailyDiffs,
        dailyCount: daily12.length,
      }));
    `);

    // 1. 100 untimed perfect Quick 10 runs -> 0-point spread, single deterministic ladder, within scores.js cap
    assert.equal(r.quick.scores.length, 1, `Quick 10 perfect runs must have 0-pt RNG spread, got min=${r.quick.min} max=${r.quick.max} spread=${r.quick.max - r.quick.min}`);
    assert.equal(r.quick.scores[0], EXPECTED_PERFECT_SCORE, `Quick 10 perfect untimed score === ${EXPECTED_PERFECT_SCORE}`);
    assert.ok(r.quick.scores[0] <= 2700 && r.quick.scores[0] + 500 <= 3200, 'Quick 10 stays within scores.js untimed (2700) and timed (3200) caps');
    assert.deepEqual(r.quick.ladders, [EXPECTED_PERFECT_LADDER.join(',')], 'Quick 10 perfect runs share one deterministic difficulty ladder');
    assert.ok(r.quick.distinctFirstIds >= 10, `Quick 10 still varies sampled questions across seeds (${r.quick.distinctFirstIds} distinct Q1 IDs)`);
    assert.equal(r.quick.allDistinctInRun, true, 'every Quick 10 run deals 10 distinct questions');
    assert.equal(r.quick.strictSkillRise, true, 'skill rises strictly on every correct answer (perf.test.mjs contract)');

    // 2. All 6 Era Express chapters -> 0-point spread across seeds, in-era, distinct IDs
    for (const [eraId, info] of Object.entries(r.eraRuns)) {
      assert.deepEqual(info.scores, [EXPECTED_PERFECT_SCORE], `Era Express ${eraId} perfect runs have 0-pt spread (${JSON.stringify(info.scores)})`);
      assert.deepEqual(info.ladders, [EXPECTED_PERFECT_LADDER.join(',')], `Era Express ${eraId} uses identical deterministic ladder`);
      assert.equal(info.allDistinctInRun, true, `Era Express ${eraId} deals 10 distinct cards`);
      assert.equal(info.allInEra, true, `Era Express ${eraId} stays in chapter`);
      assert.ok(info.distinctFirstIds >= 4, `Era Express ${eraId} samples distinct questions across seeds (${info.distinctFirstIds})`);
    }

    // 3. Imperfect runs step down deterministically after misses and keep strict skill monotonicity
    assert.deepEqual(r.imperfect.allWrong.scores, [0], '0/10 scores 0 across all seeds');
    assert.deepEqual(r.imperfect.allWrong.ladders, [Array(10).fill('easy').join(',')], '0/10 stays easy');
    assert.equal(r.imperfect.allWrong.strictSkillMove, true, '0/10 skill drops strictly on every miss');

    assert.equal(r.imperfect.altRW.scores.length, 1, 'alternating R/W has 0-pt RNG spread');
    const altLadder = r.imperfect.altRW.ladders[0].split(',');
    assert.equal(altLadder[0], 'easy', 'alt R/W Q1 starts easy');
    assert.equal(altLadder[1], 'medium', 'alt R/W Q2 promotes to medium after Q1 hit');
    assert.equal(altLadder[2], 'easy', 'alt R/W Q3 steps back down to easy after Q2 miss');

    assert.equal(r.imperfect.missQ5.scores.length, 1, 'miss-at-Q5 has 0-pt RNG spread');
    const miss5Ladder = r.imperfect.missQ5.ladders[0].split(',');
    assert.equal(miss5Ladder[4], 'hard', 'miss-at-Q5 reaches hard by Q5');
    assert.equal(miss5Ladder[5], 'medium', 'miss-at-Q5 steps down from hard to medium on Q6 after missing Q5');

    assert.equal(r.imperfect.fiveThenFive.scores.length, 1, '5R-then-5W has 0-pt RNG spread');
    const ftfLadder = r.imperfect.fiveThenFive.ladders[0].split(',');
    assert.equal(ftfLadder[4], 'hard', '5R-then-5W reaches hard by Q5');
    assert.equal(ftfLadder[9], 'medium', '5R-then-5W steps back down to medium after consecutive misses');

    // 4. Daily Challenge fixed 7-card ramp untouched
    assert.equal(r.dailyCount, 7, 'Daily Challenge remains 7 cards');
    assert.deepEqual(r.dailyDiffs, ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'], 'Daily Challenge ramp untouched');
  }),

  {
    name: 'W6-S3-06 live browser: Quick 10 & Era Express perfect runs match across distinct seeds and imperfect run steps down',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      async function playRun(mode, seed, pattern, era = null) {
        await t.game('setState', { settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true }, asked: [] });
        await t.game('newGame', era ? { mode, era, seed } : { mode, seed });
        for (let i = 0; i < 10; i++) {
          await t.game('act', 'answer', pattern[i] ? 'correct' : 'wrong');
          await t.game('act', 'continue');
        }
        return waitFor(t, (s) => s.scene === 'results', 4000, `${mode} seed ${seed} results`);
      }

      const allRight = Array(10).fill(true);
      const q1 = await playRun('quick', 101, allRight);
      const q2 = await playRun('quick', 202, allRight);
      t.equal(q1.quiz.score, EXPECTED_PERFECT_SCORE, 'Quick 10 seed 101 perfect untimed score');
      t.equal(q2.quiz.score, q1.quiz.score, 'Quick 10 seed 202 matches seed 101 exactly (0-pt spread)');
      t.equal(q1.quiz.results.map((x) => x.difficulty), EXPECTED_PERFECT_LADDER, 'Quick 10 seed 101 ladder');
      t.equal(q2.quiz.results.map((x) => x.difficulty), EXPECTED_PERFECT_LADDER, 'Quick 10 seed 202 ladder');
      t.expect(JSON.stringify(q1.quiz.results.map((x) => x.id)) !== JSON.stringify(q2.quiz.results.map((x) => x.id)),
        'different seeds draw distinct question IDs inside the same difficulty ladder');

      const e1 = await playRun('era', 303, allRight, 'roaring');
      const e2 = await playRun('era', 404, allRight, 'roaring');
      t.equal(e1.quiz.score, EXPECTED_PERFECT_SCORE, 'Era Express seed 303 perfect untimed score');
      t.equal(e2.quiz.score, e1.quiz.score, 'Era Express seed 404 matches seed 303 exactly (0-pt spread)');
      t.equal(e1.quiz.results.map((x) => x.difficulty), EXPECTED_PERFECT_LADDER, 'Era Express seed 303 ladder');
      t.equal(e2.quiz.results.map((x) => x.difficulty), EXPECTED_PERFECT_LADDER, 'Era Express seed 404 ladder');

      const miss5 = [true, true, true, true, false, true, true, true, true, true];
      const m1 = await playRun('quick', 505, miss5);
      const m2 = await playRun('quick', 606, miss5);
      t.equal(m1.quiz.score, m2.quiz.score, 'imperfect Quick 10 pattern matches identically across seeds');
      t.equal(m1.quiz.results[4].difficulty, 'hard', 'Q5 is hard before miss');
      t.equal(m1.quiz.results[5].difficulty, 'medium', 'Q6 steps down to medium after Q5 miss');
    },
  },
];
