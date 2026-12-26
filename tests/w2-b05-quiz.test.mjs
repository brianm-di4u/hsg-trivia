// WF-7 Wave 2 Batch W2-B05 regression tests for W1-P-N07 (merged W6-S3-05):
// Active-run exclusion prevents repeating questions inside a 10-card Quick 10 or Era Express run across pool exhaustion,
// while preserving adaptive weights, chapter filters, scoring arithmetic, and date-seeded Daily Challenge invariance.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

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

const BANK_DATA = JSON.parse(fs.readFileSync(REPO + 'data/questions.json', 'utf8')).questions;
const BY_ID = new Map(BANK_DATA.map((q) => [q.id, q]));
const FRONTIER_IDS = BANK_DATA.filter((q) => q.era === 'ancient' || q.era === 'frontier').map((q) => q.id);

function expectedScore(results, timer) {
  const MULT = { easy: 1, medium: 1.5, hard: 2 };
  let streak = 0, score = 0;
  for (const r of results) {
    if (r.correct) {
      streak++;
      const base = 100 * MULT[r.difficulty];
      const streakBonus = Math.min(0.5, 0.1 * (streak - 1));
      const speed = timer ? r.speed || 0 : 0;
      score += Math.round(base * (1 + streakBonus)) + speed;
    } else streak = 0;
  }
  return score;
}

export const tests = [
  node('W1-P-N07 200 sequential Quick 10 and Era Express rounds each deal 10 distinct in-pool IDs with intact arithmetic', () => {
    const r = inNode(`
      const { BANK, ERA_MODES, pickQuestion } = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const { dailyIds } = await imp('quiz.js');
      const rng = makeRng(42);
      const summary = {};
      for (const mode of [{ id: 'quick', eras: undefined }, ...ERA_MODES.map((m) => ({ id: m.id, eras: m.eras }))]) {
        const allowed = new Set(BANK.filter((q) => !mode.eras || mode.eras.includes(q.era)).map((q) => q.id));
        const asked = [];
        let repeats = 0, outOfPool = 0, totalCards = 0;
        for (let round = 0; round < 200; round++) {
          const runIds = new Set();
          for (let i = 0; i < 10; i++) {
            const q = pickQuestion(rng, asked, { eras: mode.eras, skill: 0.35 + (i % 4) * 0.15, exclude: runIds });
            if (!q) throw new Error('null pick in ' + mode.id);
            if (!allowed.has(q.id)) outOfPool++;
            if (runIds.has(q.id)) repeats++;
            runIds.add(q.id);
            totalCards++;
          }
        }
        summary[mode.id] = { poolSize: allowed.size, rounds: 200, totalCards, repeats, outOfPool };
      }
      const daily = dailyIds('2026-12-12');
      console.log(JSON.stringify({ summary, daily }));
    `);
    for (const [id, s] of Object.entries(r.summary)) {
      assert.equal(s.repeats, 0, `${id} had in-run repeats: ${JSON.stringify(s)}`);
      assert.equal(s.outOfPool, 0, `${id} drew outside its pool: ${JSON.stringify(s)}`);
      assert.equal(s.totalCards, 2000, `${id} dealt 2000 cards`);
    }
    assert.equal(r.daily.length, 7, 'Daily has 7 questions');
    assert.equal(new Set(r.daily).size, 7, 'Daily IDs distinct');
  }),

  {
    name: 'W1-P-N07 era-reset-unique-ten: 5 consecutive Frontier runs seed 1, 1-unseen chapter boundaries, and Daily invariance',
    viewports: ['desktop'],
    async run(t) {
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', seenCoach: true }, asked: [] });
      await t.seed(1);
      const runs = [];
      for (let run = 0; run < 5; run++) {
        await t.game('newGame', { mode: 'era', era: 'frontier' });
        for (let i = 0; i < 10; i++) {
          const s = await t.state();
          t.equal(s.scene, 'quiz', `run ${run + 1} q ${i + 1} in quiz scene`);
          await t.game('act', 'answer', 'correct');
          await t.game('act', 'continue');
        }
        const done = await waitFor(t, (x) => x.scene === 'results', 3000, `frontier run ${run + 1} results`);
        const ids = done.quiz.results.map((x) => x.id);
        t.equal(ids.length, 10, `run ${run + 1} has 10 results`);
        t.equal(new Set(ids).size, 10, `run ${run + 1} has 10 distinct IDs: ${ids.join(',')}`);
        t.expect(ids.every((id) => FRONTIER_IDS.includes(id)), `run ${run + 1} all IDs in ancient/frontier`);
        t.equal(done.quiz.score, expectedScore(done.quiz.results, 0), `run ${run + 1} untimed perfect score matches formula`);
        t.equal(done.quiz.bestStreak, 10, `run ${run + 1} best streak is 10`);
        runs.push(ids);
      }
      // Under W6-S3-01 tier-first recycling, Frontier (12e/7m/23h) holds exact emmmhhhhhh ladders across all 5 runs:
      // runs 1..4 exhaust all 7 medium & all 23 hard plus 4 easy (34 distinct), and run 5 draws 1 unseen easy + 9 recycled.
      const priorFour = new Set(runs.slice(0, 4).flat());
      t.equal(priorFour.size, 34, 'first 4 runs cover 34 distinct Frontier cards (4 easy + all 7 medium + all 23 hard)');
      const run5FromPrior = runs[4].filter((id) => priorFour.has(id));
      t.equal(run5FromPrior.length, 9, 'run 5 recycles 9 prior-run medium/hard cards alongside 1 unseen easy card');

      // Every other chapter starting with only 1 unseen easy card (Q1 tier) draws that card first and deals 10 distinct chapter cards.
      const chapters = [
        ['gilded-spa', ['gilded-spa']],
        ['roaring', ['roaring']],
        ['midcentury', ['midcentury']],
        ['revival', ['revival']],
        ['modern', ['modern']],
      ];
      for (const [eraId, eraList] of chapters) {
        const pool = BANK_DATA.filter((q) => eraList.includes(q.era)).map((q) => q.id);
        const soleUnseen = pool.find((id) => BY_ID.get(id).difficulty === 'easy');
        await t.game('setState', { asked: pool.filter((id) => id !== soleUnseen) });
        await t.seed(13);
        await t.game('newGame', { mode: 'era', era: eraId });
        for (let i = 0; i < 10; i++) {
          await t.game('act', 'answer', i % 2 === 0 ? 'correct' : 'wrong');
          await t.game('act', 'continue');
        }
        const done = await waitFor(t, (x) => x.scene === 'results', 3000, `${eraId} boundary results`);
        const ids = done.quiz.results.map((x) => x.id);
        t.equal(ids[0], soleUnseen, `${eraId} starts with the sole unseen easy card`);
        t.equal(new Set(ids).size, 10, `${eraId} deals 10 distinct cards across rollover`);
        t.expect(ids.every((id) => pool.includes(id)), `${eraId} stays strictly inside its chapter pool`);
        t.equal(done.quiz.score, expectedScore(done.quiz.results, 0), `${eraId} score arithmetic intact`);
      }

      // Fixed Daily Challenge order and scoring remain deterministic and independent of asked history.
      await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
      const d1 = await t.state();
      const dailyOrder = d1.quiz.ids.slice();
      const firstChoices = d1.question.choices.slice();
      t.equal(dailyOrder.length, 7, 'daily has 7 cards');
      t.equal(new Set(dailyOrder).size, 7, 'daily cards distinct');
      for (let i = 0; i < 7; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const dDone = await waitFor(t, (x) => x.scene === 'results', 3000, 'daily results');
      t.equal(dDone.quiz.score, expectedScore(dDone.quiz.results, 0), 'daily score arithmetic intact');
      await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
      const d2 = await t.state();
      t.equal(d2.quiz.ids, dailyOrder, 'daily order identical on replay');
      t.equal(d2.question.choices, firstChoices, 'daily choice order identical on replay');
    },
  },

  {
    name: 'W1-P-N07 w6s3-chapter-repeat: preloaded Frontier seed 6 rollover and UI replay across desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', seenCoach: true }, asked: FRONTIER_IDS.slice(1) });
      await t.seed(6);
      await t.game('newGame', { mode: 'era', era: 'frontier' });

      // Play the first two cards via real UI interaction across the rollover boundary (card 1 = last unseen, card 2 = first rolled-over).
      const firstTwo = [];
      for (let i = 0; i < 2; i++) {
        const s = await waitFor(t, (x) => x.scene === 'quiz' && x.question && x.question.chosen === null, 3000, `card ${i + 1}`);
        firstTwo.push(s.question.id);
        await t.page.locator(`.ans[data-arg="${s.question.correctIndex}"]`).click();
        await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, `card ${i + 1} feedback`);
        t.expect((await t.page.locator('.fb .expl').innerText()).length > 5, `card ${i + 1} explanation visible`);
        await t.page.locator('[data-act="quiz-next"]').click();
      }
      t.equal(firstTwo[0], FRONTIER_IDS[0], 'card 1 is the sole unseen Frontier card');
      t.expect(firstTwo[1] !== firstTwo[0] && FRONTIER_IDS.includes(firstTwo[1]), 'card 2 rolls over without repeating card 1');

      for (let i = 2; i < 10; i++) {
        await t.game('act', 'answer', i % 3 === 0 ? 'wrong' : 'correct');
        await t.game('act', 'continue');
      }
      const done = await waitFor(t, (x) => x.scene === 'results', 3000, 'seed 6 frontier results');
      const ids = done.quiz.results.map((x) => x.id);
      t.equal(ids.length, 10, '10 cards completed');
      t.equal(new Set(ids).size, 10, 'all 10 IDs distinct after rollover: ' + ids.join(','));
      t.expect(ids.every((id) => FRONTIER_IDS.includes(id) && ['ancient', 'frontier'].includes(BY_ID.get(id).era)), 'all in chapter');
      t.equal(done.quiz.score, expectedScore(done.quiz.results, 0), 'score arithmetic holds');

      // Replay button starts a fresh 10-card run and plays its first two cards cleanly without repeating.
      await t.page.locator('[data-act="era-start"]').click();
      const replayIds = [];
      for (let i = 0; i < 2; i++) {
        const s = await waitFor(t, (x) => x.scene === 'quiz' && x.question && x.question.chosen === null, 3000, `replay card ${i + 1}`);
        replayIds.push(s.question.id);
        await t.page.locator(`.ans[data-arg="${s.question.correctIndex}"]`).click();
        await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, `replay card ${i + 1} feedback`);
        await t.page.locator('[data-act="quiz-next"]').click();
      }
      t.equal(new Set(replayIds).size, 2, 'replay first two cards distinct');
    },
  },
];
