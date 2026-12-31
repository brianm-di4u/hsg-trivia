// WF-7 Wave 9 Batch W9-B03 regression test for W6-S1-05 (LEGACY-CD-WF0-10, CD-WF6-27):
// Extends preAnswerMetadataGuard() to withhold pre-answer .qperiod on undated U.S. president-choice
// prompts (hs-0003, hs-0362, hs-0574), reveals full .qperiod on feedback, preserves pre-answer
// .qperiod on non-temporal questions (hs-0002, hs-0456), and keeps data/questions.json byte-identical.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W9_B03_PROOF_DIR || '';
const node = (name, run) => ({ name, node: true, run });

const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const BY_ID = new Map(BANK.map((q) => [q.id, q]));

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document = { querySelector: () => null, body: { dataset: {} }, addEventListener() {} };
    globalThis.performance = globalThis.performance || { now: () => 0 };
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  node('W6-S1-05 w6s1_president_period_preanswer_guard node scan: hs-0003, hs-0362, hs-0574 hide .qperiod pre-answer and reveal on feedback across bank & 365 Dailies while hs-0002/hs-0456 keep pre-answer .qperiod', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');

    const r = inNode(`
      const { BANK, makeQuestion } = await imp('data.js');
      const { dailyIds } = await imp('quiz.js');
      const { questionCardHTML, preAnswerMetadataGuard, hasDateChoice, isUndatedPresidentPrompt, hasEraAnachronism } = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const TARGETS = new Set(['hs-0003', 'hs-0362', 'hs-0574']);
      const CONTROLS = new Set(['hs-0002', 'hs-0456', 'hs-0297', 'hs-0326', 'hs-0573']);
      const suppressedNonDate = [];
      const presSuppressed = [];
      const targetDetails = {};
      const controlDetails = {};
      const missingPost = [];

      for (const b of BANK) {
        const q = makeQuestion(b, makeRng(17), 'quiz');
        const guardPre = preAnswerMetadataGuard(q);
        const preMeta = (questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
        const dateChoice = hasDateChoice(q);
        if (!dateChoice && !guardPre.showPeriod) suppressedNonDate.push(b.id);
        if (!dateChoice && isUndatedPresidentPrompt(q) && !hasEraAnachronism(q) && !guardPre.showPeriod) presSuppressed.push(b.id);
        q.chosen = q.correctIndex;
        q.correct = true;
        const postMeta = (questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
        if (!postMeta.includes('qperiod') || !postMeta.includes('Question period:')) missingPost.push(b.id);
        if (TARGETS.has(b.id)) targetDetails[b.id] = { showPre: guardPre.showPeriod, preMeta, postMeta };
        if (CONTROLS.has(b.id)) controlDetails[b.id] = { showPre: guardPre.showPeriod, preMeta, postMeta };
      }

      // Check all 365 2026 Dailies for zero pre-answer .qperiod leaks on target presidential prompts
      const byId = new Map(BANK.map((b) => [b.id, b]));
      let dailyTargetAppearances = 0, dailyTargetLeaks = 0;
      const start = new Date('2026-01-01T00:00:00Z');
      for (let d = 0; d < 365; d++) {
        const dt = new Date(start.getTime() + d * 86400000).toISOString().slice(0, 10);
        for (const id of dailyIds(dt)) {
          if (!TARGETS.has(id)) continue;
          dailyTargetAppearances++;
          const q = makeQuestion(byId.get(id), makeRng(1), 'quiz');
          const preMeta = (questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
          if (preMeta.includes('qperiod') || !preMeta.includes('Period shown after answer')) dailyTargetLeaks++;
        }
      }

      console.log(JSON.stringify({ suppressedNonDate, presSuppressed, targetDetails, controlDetails, missingPost, dailyTargetAppearances, dailyTargetLeaks }));
    `);

    assert.deepEqual(r.presSuppressed.sort(), ['hs-0003', 'hs-0362', 'hs-0574'],
      'exactly hs-0003, hs-0362, hs-0574 suppressed by undated president guard: ' + JSON.stringify(r.presSuppressed));
    assert.deepEqual(r.suppressedNonDate.sort(), ['hs-0003', 'hs-0354', 'hs-0362', 'hs-0475', 'hs-0574'],
      'exactly hs-0003, hs-0354, hs-0362, hs-0475, hs-0574 suppressed among non-date questions: ' + JSON.stringify(r.suppressedNonDate));
    assert.deepEqual(r.missingPost, [], 'all 608 questions reveal .qperiod post-answer');
    assert.ok(r.dailyTargetAppearances > 0, `target questions appear in 2026 Dailies (${r.dailyTargetAppearances})`);
    assert.equal(r.dailyTargetLeaks, 0, '0 of 365 2026 Dailies leak pre-answer .qperiod on target presidential questions');
    for (const id of ['hs-0003', 'hs-0362', 'hs-0574']) {
      assert.equal(r.targetDetails[id].showPre, false, `${id} showPeriod is false pre-answer`);
      assert.ok(r.targetDetails[id].preMeta.includes('Period shown after answer') && !r.targetDetails[id].preMeta.includes('qperiod'),
        `${id} preMeta hides period: ${r.targetDetails[id].preMeta}`);
      assert.ok(r.targetDetails[id].postMeta.includes('qperiod') && r.targetDetails[id].postMeta.includes('Question period:'),
        `${id} postMeta reveals full period: ${r.targetDetails[id].postMeta}`);
    }
    for (const id of ['hs-0002', 'hs-0456', 'hs-0297', 'hs-0326', 'hs-0573']) {
      assert.equal(r.controlDetails[id].showPre, true, `${id} keeps pre-answer .qperiod`);
      assert.ok(r.controlDetails[id].preMeta.includes('qperiod') && r.controlDetails[id].preMeta.includes('Question period:'),
        `${id} preMeta preserves period: ${r.controlDetails[id].preMeta}`);
    }
  }),

  {
    name: 'W6-S1-05 w6s1_president_period_preanswer_guard browser DOM: Quick 10 and Trail Game withhold .qperiod on hs-0003, hs-0362, hs-0574 pre-answer, reveal on feedback, and keep hs-0002/hs-0456 intact',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const setQ = async (id, purpose = 'quiz') => {
        const q = BY_ID.get(id);
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices: [q.answer, ...q.wrong.slice(0, 3)],
            correctIndex: 0, chosen: null, correct: null, removed: [],
            purpose, explanation: q.explanation, source: q.source, confidence: q.confidence || null,
          },
        });
        await t.waitFrames(3);
      };
      const readCard = (sel) => page.evaluate((s) => {
        const card = document.querySelector(s);
        const meta = card?.querySelector('.qmeta')?.innerText || '';
        const periodEl = card?.querySelector('.qmeta .qperiod');
        const period = periodEl?.innerText || '';
        const cardText = card?.innerText || '';
        return { meta, hasPeriod: !!periodEl, period, cardText };
      }, sel);

      const presCases = [
        ['hs-0003', 'Easy', 'Question period: Frontier Springs 1804–1874', '1804–1874'],
        ['hs-0362', 'Easy', 'Question period: Modern Spa City 2000–2026', '2000–2026'],
        ['hs-0574', 'Hard', 'Question period: Roaring Spa Town 1921–1946', '1921–1946'],
      ];
      const controlCases = [
        ['hs-0002', 'Question period: Frontier Springs 1804–1874'],
        ['hs-0456', 'Question period: Modern Spa City 2000–2026'],
      ];

      // 1. Quick 10
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 101 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

      for (const [id, diff, expectedFull, span] of presCases) {
        await setQ(id, 'quiz');
        const pre = await readCard('#scene-quiz .qcard');
        t.equal(pre.hasPeriod, false, `quick ${id} pre-answer: .qperiod absent`);
        t.equal(pre.meta.trim(), `${diff} · Period shown after answer`, `quick ${id} pre-answer: neutral .qmeta (got "${pre.meta}")`);
        t.expect(!pre.cardText.includes(span) && !pre.cardText.includes('Question period:'), `quick ${id} pre-answer: no year span`);
        if (id === 'hs-0362') await maybeShot(t, 'w9b03-s105-hs0362-pre');

        await t.game('act', 'answer', 'correct');
        await t.waitFrames(3);
        const post = await readCard('#scene-quiz .qcard');
        t.equal(post.hasPeriod, true, `quick ${id} post-answer: .qperiod revealed`);
        t.equal(post.period.trim(), expectedFull, `quick ${id} post-answer: exact period "${expectedFull}"`);
        if (id === 'hs-0362') await maybeShot(t, 'w9b03-s105-hs0362-post');
      }

      for (const [id, expectedFull] of controlCases) {
        await setQ(id, 'quiz');
        const pre = await readCard('#scene-quiz .qcard');
        t.equal(pre.hasPeriod, true, `quick ${id} pre-answer: non-temporal .qperiod preserved`);
        t.equal(pre.period.trim(), expectedFull, `quick ${id} pre-answer: "${expectedFull}"`);
      }

      // 2. Trail Game docked question modal (hs-0574)
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await landOn(t, 5);
      await phase(t, 'question');
      await setQ('hs-0574', 'landmark');
      const trailPre = await readCard('#modal .qcard');
      t.equal(trailPre.hasPeriod, false, 'trail hs-0574 pre-answer: .qperiod absent');
      t.equal(trailPre.meta.trim(), 'Hard · Period shown after answer', `trail hs-0574 pre-answer: neutral .qmeta (got "${trailPre.meta}")`);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.waitFrames(3);
      const trailPost = await readCard('#modal .qcard');
      t.equal(trailPost.period.trim(), 'Question period: Roaring Spa Town 1921–1946', 'trail hs-0574 post-answer: reveals full period');
    },
  },
];
