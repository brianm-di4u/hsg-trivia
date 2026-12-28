// WF-7 Wave 9 Batch W9-B07 regression test for W6-S3-04 (LEGACY-CD-WF0-10):
// Quick 10 deals a balanced 8-category spread across every 10-question run (all 8 categories
// once + 2 distinct bonus categories shuffled per run, max 2 per category, 0 runs with 4+
// same-category cards), while preserving deterministic quizDifficulty(q.skill) ladders,
// 10 unique question IDs per run, unmodified data/questions.json, and unchanged 365-day Daily output.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const EXPECTED_PERFECT_LADDER = 'emmmhhhhhh';
const EXPECTED_PERFECT_SCORE = 2420;
const EXPECTED_DAILY_2026_12_12 = ['hs-0427', 'hs-0394', 'hs-0503', 'hs-0130', 'hs-0087', 'hs-0231', 'hs-0302'];

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-04 quick10_balanced_category_spread: 200 all-correct and 200 mixed-accuracy Quick 10 runs each deal 10 unique IDs across 8 categories (max 2/cat), preserving difficulty ladder and 365-day Daily', () => {
    const bankHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched (LEGACY-CD-WF0-10)');

    const r = inNode(`
      const { CATS, getQ } = await imp('data.js');
      const Game = await imp('game.js');
      const Quiz = await imp('quiz.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const noop = () => {};
      G.hooks = { ...G.hooks, update: noop, announce: noop, dailyStart: () => ({ reserved: true, status: 'reserved' }), seen: noop, scene: noop, saveQuiz: noop, resultCadence: noop };

      function runBatch(pattern, seedBase) {
        let minDistinctCats = 99, maxPerCat = 0, runsFourPlus = 0, dupIdRuns = 0;
        const catTotals = Object.fromEntries(CATS.map((c) => [c.id, 0]));
        const ladders = new Set(), scores = new Set();
        const firstCats = new Set();
        for (let i = 0; i < 200; i++) {
          G.rng = makeRng(seedBase + i);
          G.state = { settings: { timer: 0, sound: false }, asked: [], scene: 'quiz', mode: 'quick', quiz: null, question: null };
          Quiz.newQuiz('quick');
          for (let k = 0; k < 10; k++) {
            Game.answer(pattern[k] ? 'correct' : 'wrong');
            Quiz.settle();
            Quiz.next();
          }
          const q = G.state.quiz;
          const ids = q.results.map((x) => x.id);
          if (new Set(ids).size !== 10) dupIdRuns++;
          ladders.add(q.results.map((x) => x.difficulty[0]).join(''));
          scores.add(q.score);
          const counts = {};
          ids.forEach((id, idx) => {
            const c = getQ(id).category;
            counts[c] = (counts[c] || 0) + 1;
            catTotals[c]++;
            if (idx === 0) firstCats.add(c);
          });
          const vals = Object.values(counts);
          const hi = Math.max(...vals);
          minDistinctCats = Math.min(minDistinctCats, vals.length);
          maxPerCat = Math.max(maxPerCat, hi);
          if (hi >= 4) runsFourPlus++;
        }
        return {
          minDistinctCats, maxPerCat, runsFourPlus, dupIdRuns,
          ladders: [...ladders], scores: [...scores],
          firstCatVariety: firstCats.size,
          catTotals,
        };
      }

      const allRight = Array(10).fill(true);
      const mixed = [true, false, true, true, false, true, false, true, true, false];
      const perfectBatch = runBatch(allRight, 1);
      const mixedBatch = runBatch(mixed, 501);

      // Verify all 365 days of 2026 Daily Challenge remain 7 distinct categories, exact ramp, and unchanged 2026-12-12 IDs.
      let dailyErrors = 0;
      const d = new Date('2026-01-01T12:00:00Z');
      const wantRamp = 'eemmmhh';
      for (let day = 0; day < 365; day++) {
        const iso = d.toISOString().slice(0, 10);
        const ids = Quiz.dailyIds(iso);
        const cats = new Set(ids.map((id) => getQ(id).category));
        const ramp = ids.map((id) => getQ(id).difficulty[0]).join('');
        if (ids.length !== 7 || new Set(ids).size !== 7 || cats.size !== 7 || ramp !== wantRamp) dailyErrors++;
        d.setUTCDate(d.getUTCDate() + 1);
      }
      const daily12 = Quiz.dailyIds('2026-12-12');

      console.log(JSON.stringify({ perfectBatch, mixedBatch, dailyErrors, daily12 }));
    `);

    for (const [label, b] of [['perfect', r.perfectBatch], ['mixed', r.mixedBatch]]) {
      assert.equal(b.dupIdRuns, 0, `${label}: 0 runs with duplicate question IDs`);
      assert.ok(b.minDistinctCats >= 7, `${label}: every run covers >= 7 distinct categories (got min ${b.minDistinctCats})`);
      assert.equal(b.minDistinctCats, 8, `${label}: every Quick 10 run covers all 8 distinct categories (got min ${b.minDistinctCats})`);
      assert.ok(b.maxPerCat <= 2, `${label}: at most 2 questions per category in any run (got max ${b.maxPerCat})`);
      assert.equal(b.runsFourPlus, 0, `${label}: 0/200 runs with 4+ same-category questions (got ${b.runsFourPlus})`);
      assert.equal(b.ladders.length, 1, `${label}: deterministic difficulty ladder across all 200 seeds (${JSON.stringify(b.ladders)})`);
      assert.equal(b.scores.length, 1, `${label}: 0-pt score spread across all 200 seeds (${JSON.stringify(b.scores)})`);
      assert.equal(b.firstCatVariety, 8, `${label}: Q1 shuffles across all 8 categories`);
      const counts = Object.values(b.catTotals);
      const ratio = Math.max(...counts) / Math.min(...counts);
      assert.ok(ratio < 1.35, `${label}: category totals balanced across 200 runs (ratio ${ratio.toFixed(2)}, counts=${JSON.stringify(b.catTotals)})`);
    }

    assert.deepEqual(r.perfectBatch.ladders, [EXPECTED_PERFECT_LADDER], 'perfect Quick 10 keeps emmmhhhhhh ladder');
    assert.deepEqual(r.perfectBatch.scores, [EXPECTED_PERFECT_SCORE], 'perfect Quick 10 keeps 2,420 untimed score');
    assert.equal(r.dailyErrors, 0, 'all 365 days of 2026 Daily Challenge remain valid (7 distinct categories, eemmmhh ramp)');
    assert.deepEqual(r.daily12, EXPECTED_DAILY_2026_12_12, 'Daily Challenge 2026-12-12 draw unchanged');
  }),
];
