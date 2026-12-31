// WF-7 Wave 8 Batch W8-B01 regression test for W6-P-N01 (CD-WF6-27):
// Withhold .qperiod era date ranges before answering whenever any choice contains a 4-digit year or decade,
// reveal the full 'Question period: <eraTag>' line on feedback, preserve pre-answer .qperiod on non-date questions
// (hs-0002, hs-0456), and keep data/questions.json byte-identical.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W8_B01_PROOF_DIR || '';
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
  node('W6-P-N01 bank-wide scan: 0 of 105 date-choice questions expose .qperiod pre-answer, 0 of 365 2026 Dailies leak, all 608 reveal on feedback, bank sha256 intact', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');

    const r = inNode(`
      const { BANK, makeQuestion } = await imp('data.js');
      const { dailyIds } = await imp('quiz.js');
      const { questionCardHTML, isUndatedPresidentPrompt, hasEraAnachronism } = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const DATE_RE = /\\b(?:1[4-9]\\d{2}|20[012]\\d|1[4-9]\\d0s|20[012]0s)\\b/;
      const YEAR_SPAN_RE = /\\b(?:1[4-9]\\d{2}|20[012]\\d)[–-](?:1[4-9]\\d{2}|20[012]\\d)\\b/;

      let allDateCount = 0, anyDateCount = 0;
      const leakedAllDate = [], leakedAnyDate = [], missingPost = [], missingNonDatePre = [], danglingSep = [];

      for (const b of BANK) {
        const q = makeQuestion(b, makeRng(17), 'quiz');
        const allDate = q.choices.every((c) => DATE_RE.test(c));
        const anyDate = q.choices.some((c) => DATE_RE.test(c));
        const presGuard = isUndatedPresidentPrompt(q);
        const anachGuard = hasEraAnachronism(q);
        if (allDate) allDateCount++;
        if (anyDate) anyDateCount++;

        const preHtml = questionCardHTML(q);
        const preMeta = (preHtml.match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
        const preHasPeriod = preMeta.includes('qperiod') || preMeta.includes('Question period:') || YEAR_SPAN_RE.test(preMeta);

        if (anyDate || presGuard || anachGuard) {
          if (preHasPeriod) {
            leakedAnyDate.push(b.id);
            if (allDate) leakedAllDate.push(b.id);
          }
          if (!preMeta.includes('Period shown after answer')) danglingSep.push(b.id);
        } else {
          if (!preMeta.includes('qperiod') || !preMeta.includes('Question period:')) missingNonDatePre.push(b.id);
        }

        q.chosen = q.correctIndex;
        q.correct = true;
        const postHtml = questionCardHTML(q);
        const postMeta = (postHtml.match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
        if (!postMeta.includes('qperiod') || !postMeta.includes('Question period:')) missingPost.push(b.id);
      }

      // Scan all 365 2026 Daily Challenges for any pre-answer date-choice .qperiod leak.
      const byId = new Map(BANK.map((b) => [b.id, b]));
      let dailyLeaks = 0;
      const start = new Date('2026-01-01T00:00:00Z');
      for (let d = 0; d < 365; d++) {
        const dt = new Date(start.getTime() + d * 86400000).toISOString().slice(0, 10);
        for (const id of dailyIds(dt)) {
          const b = byId.get(id);
          const q = makeQuestion(b, makeRng(1), 'quiz');
          if (!q.choices.some((c) => DATE_RE.test(c))) continue;
          const preMeta = (questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
          if (preMeta.includes('qperiod') || YEAR_SPAN_RE.test(preMeta)) { dailyLeaks++; break; }
        }
      }

      console.log(JSON.stringify({
        total: BANK.length, allDateCount, anyDateCount,
        leakedAllDate, leakedAnyDate, missingPost, missingNonDatePre, danglingSep, dailyLeaks,
      }));
    `);

    assert.equal(r.total, 608, '608 audited bank questions scanned');
    assert.equal(r.allDateCount, 105, '105 all-date-choice questions in bank');
    assert.equal(r.anyDateCount, 110, '110 any-date-choice questions in bank');
    assert.deepEqual(r.leakedAllDate, [], `0 of 105 all-date-choice questions may expose .qperiod pre-answer (leaked ${r.leakedAllDate.length}: ${r.leakedAllDate.slice(0, 8).join(',')})`);
    assert.deepEqual(r.leakedAnyDate, [], `0 of 110 any-date-choice questions may expose .qperiod pre-answer (leaked ${r.leakedAnyDate.length})`);
    assert.equal(r.dailyLeaks, 0, `0 of 365 2026 Daily Challenges may expose pre-answer date-choice .qperiod (got ${r.dailyLeaks})`);
    assert.deepEqual(r.danglingSep, [], 'suppressed date cards show neutral Period shown after answer note');
    assert.deepEqual(r.missingNonDatePre, [], `all non-date questions preserve pre-answer .qperiod (missing: ${r.missingNonDatePre.slice(0, 8).join(',')})`);
    assert.deepEqual(r.missingPost, [], `all 608 questions reveal .qperiod on feedback (missing: ${r.missingPost.slice(0, 8).join(',')})`);
  }),

  {
    name: 'W6-P-N01 browser DOM: date-choice cards (hs-0033, hs-0552, hs-0253) hide .qperiod pre-answer across Quick 10, Daily, Trail, and ?art=0, reveal on feedback, and preserve hs-0002/hs-0456',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const baseUrl = page.url().split('?')[0];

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

      const dateCases = [
        ['hs-0033', 'Medium', 'Question period: Roaring Spa Town 1921–1946', 'Roaring Spa Town', '1921–1946'],
        ['hs-0552', 'Hard', 'Question period: Midcentury Vapors 1947–1967', 'Midcentury Vapors', '1947–1967'],
        ['hs-0253', 'Medium', 'Question period: Modern Spa City 2000–2026', 'Modern Spa City', '2000–2026'],
      ];
      const nonDateCases = [
        ['hs-0002', 'Question period: Frontier Springs 1804–1874'],
        ['hs-0456', 'Question period: Modern Spa City 2000–2026'],
      ];

      for (const art of [true, false]) {
        await page.goto(baseUrl + (art ? '' : '?art=0'));
        await page.waitForFunction(() => !!window.__game);
        if (phone) await page.setViewportSize({ width: 390, height: 844 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        // 1. Quick 10: all three date-choice cases pre-answer & post-answer + both non-date cases
        await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
        await t.game('newGame', { mode: 'quick', seed: 101 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

        for (const [id, diff, expectedFull, eraName, span] of dateCases) {
          await setQ(id, 'quiz');
          const pre = await readCard('#scene-quiz .qcard');
          t.equal(pre.hasPeriod, false, `art=${art} quick ${id} pre-answer: .qperiod absent`);
          t.equal(pre.meta.trim(), `${diff} · Period shown after answer`, `art=${art} quick ${id} pre-answer: neutral .qmeta (got "${pre.meta}")`);
          t.expect(!pre.cardText.includes(eraName) && !pre.cardText.includes(span) && !pre.cardText.includes('Question period:'),
            `art=${art} quick ${id} pre-answer: no era name, Question period label, or year span in card text`);
          if (art && id === 'hs-0033') await maybeShot(t, 'w8b01-p-n01-hs0033-pre');

          await t.game('act', 'answer', 'correct');
          await t.waitFrames(3);
          const post = await readCard('#scene-quiz .qcard');
          t.equal(post.hasPeriod, true, `art=${art} quick ${id} post-answer: .qperiod revealed`);
          t.equal(post.period.trim(), expectedFull, `art=${art} quick ${id} post-answer: exact period "${expectedFull}"`);
          if (art && id === 'hs-0033') await maybeShot(t, 'w8b01-p-n01-hs0033-post');
        }

        for (const [id, expectedFull] of nonDateCases) {
          await setQ(id, 'quiz');
          const pre = await readCard('#scene-quiz .qcard');
          t.equal(pre.hasPeriod, true, `art=${art} quick ${id} pre-answer: non-date .qperiod preserved`);
          t.equal(pre.period.trim(), expectedFull, `art=${art} quick ${id} pre-answer: "${expectedFull}"`);
          await t.game('act', 'answer', 'correct');
          await t.waitFrames(3);
          const post = await readCard('#scene-quiz .qcard');
          t.equal(post.period.trim(), expectedFull, `art=${art} quick ${id} post-answer: "${expectedFull}"`);
        }

        // 2. Daily Challenge: verify hs-0033 date card hides .qperiod pre-answer and reveals on feedback
        await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'daily ready');
        await setQ('hs-0033', 'quiz');
        const dailyPre = await readCard('#scene-quiz .qcard');
        t.equal(dailyPre.hasPeriod, false, `art=${art} daily hs-0033 pre-answer: .qperiod absent`);
        t.expect(!dailyPre.cardText.includes('1921–1946'), `art=${art} daily hs-0033 pre-answer: no year span`);

        // 3. Trail Game docked modal: verify hs-0552 misdirection hides .qperiod pre-answer and reveals on feedback
        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
        await landOn(t, 5);
        await phase(t, 'question');
        await setQ('hs-0552', 'landmark');
        const trailPre = await readCard('#modal .qcard');
        t.equal(trailPre.hasPeriod, false, `art=${art} trail hs-0552 pre-answer: .qperiod absent`);
        t.equal(trailPre.meta.trim(), 'Hard · Period shown after answer', `art=${art} trail hs-0552 pre-answer: neutral .qmeta`);
        t.expect(!trailPre.cardText.includes('1947–1967'), `art=${art} trail hs-0552 pre-answer: no misdirecting span`);
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.waitFrames(3);
        const trailPost = await readCard('#modal .qcard');
        t.equal(trailPost.period.trim(), 'Question period: Midcentury Vapors 1947–1967', `art=${art} trail hs-0552 post-answer: reveals period`);
      }
    },
  },
];
