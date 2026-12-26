// WF-7 Wave 8 Batch W8-B01 regression test for W6-S1-01 (CD-WF6-27):
// Withhold .qbanner and .qcap before answering whenever art.name shares a distinctive non-generic
// location token (excluding the, hot, springs, avenue, street) with q.choices[q.correctIndex] absent
// from q.text; reveal the matched painting and 'Illustration · <District>' caption on feedback while
// keeping non-spoiler banners (hs-0002, hs-0456) visible pre-answer and data/questions.json untouched.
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

const SPOILER_CASES = [
  ['hs-0280', 'Illustration · Oaklawn', 'oaklawn'],
  ['hs-0470', 'Illustration · Oaklawn', 'oaklawn'],
  ['hs-0368', 'Illustration · Bridge Street', 'bridge'],
  ['hs-0497', 'Illustration · Bridge Street', 'bridge'],
  ['hs-0111', 'Illustration · Central Avenue', 'central'],
  ['hs-0321', 'Illustration · Park Avenue', 'park'],
  ['hs-0028', 'Illustration · Central Avenue', 'central'],
];

const NON_SPOILER_CASES = [
  ['hs-0002', 'Illustration · Central Avenue'],
  ['hs-0456', 'Illustration · The Ballfields'],
];

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document = { querySelector: () => null, body: { dataset: {} }, addEventListener() {} };
    globalThis.performance = globalThis.performance || { now: () => 0 };
    globalThis.ASSET_MANIFEST = JSON.parse(fs.readFileSync('assets/manifest.json', 'utf8'));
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
  node('W6-S1-01 bank-wide scan: 0 of 608 questions leak a distinctive art.name location token into the correct answer pre-answer, all 7 spoiler IDs reveal on feedback, bank sha256 intact', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');

    const r = inNode(`
      const { BANK, makeQuestion } = await imp('data.js');
      const { questionCardHTML } = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const GENERIC = new Set(['the', 'hot', 'springs', 'avenue', 'street']);
      const toks = (s) => (String(s || '').toLowerCase().match(/[a-z0-9]+/g) || []);
      const leakedPre = [], suppressedPre = [], missingPost = [];

      for (const b of BANK) {
        const q = makeQuestion(b, makeRng(19), 'quiz');
        const preHtml = questionCardHTML(q);
        const preCapMatch = preHtml.match(/<span class="qcap">Illustration · ([^<]+)<\\/span>/);
        if (preCapMatch) {
          const capName = preCapMatch[1];
          const artToks = toks(capName).filter((t) => !GENERIC.has(t));
          const qToks = new Set(toks(q.text));
          const aToks = new Set(toks(q.choices[q.correctIndex]));
          if (artToks.some((t) => aToks.has(t) && !qToks.has(t))) leakedPre.push({ id: b.id, capName });
        } else {
          suppressedPre.push(b.id);
        }

        q.chosen = q.correctIndex;
        q.correct = true;
        const postHtml = questionCardHTML(q);
        if (!/<div class="qbanner">/.test(postHtml) || !/<span class="qcap">Illustration · [^<]+<\\/span>/.test(postHtml)) {
          missingPost.push(b.id);
        }
      }
      console.log(JSON.stringify({ total: BANK.length, leakedPre, suppressedPre, missingPost }));
    `);

    assert.equal(r.total, 608, 'all 608 questions scanned');
    assert.deepEqual(r.leakedPre, [], `0 questions may leak distinctive location tokens via pre-answer .qcap (leaked ${r.leakedPre.length}: ${JSON.stringify(r.leakedPre)})`);
    assert.deepEqual(r.suppressedPre.slice().sort(), SPOILER_CASES.map(([id]) => id).sort(),
      `exact 7 spoiler questions omit pre-answer .qbanner (got ${JSON.stringify(r.suppressedPre)})`);
    assert.deepEqual(r.missingPost, [], `all 608 questions show matched .qbanner on feedback (missing: ${r.missingPost.slice(0, 8).join(',')})`);
  }),

  {
    name: 'W6-S1-01 pre_answer_art_no_spoiler: 7 spoiler IDs omit .qbanner/.qcap pre-answer and reveal matched art on feedback in Quick 10 & Trail while hs-0002/hs-0456 keep pre-answer banners',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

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

      const readBanner = (sel) => page.evaluate((s) => {
        const card = document.querySelector(s);
        const banner = card?.querySelector('.qbanner');
        const img = banner?.querySelector('img.qart');
        const cap = banner?.querySelector('.qcap')?.innerText || '';
        return {
          hasArtClass: !!card?.classList.contains('has-art'),
          hasBanner: !!banner,
          cap,
          imgSrc: img?.getAttribute('src') || '',
          imgLoaded: !!img && img.complete && img.naturalWidth > 0,
        };
      }, sel);

      // 1. Quick 10 with art enabled: check all 7 spoiler IDs + 2 non-spoiler controls
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 101 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

      for (const [id, expectedCap, leakedToken] of SPOILER_CASES) {
        await setQ(id, 'quiz');
        const pre = await readBanner('#scene-quiz .qcard');
        t.equal(pre.hasBanner, false, `quick ${id} pre-answer: .qbanner omitted (leaked token "${leakedToken}")`);
        t.equal(pre.cap, '', `quick ${id} pre-answer: .qcap absent`);
        t.equal(pre.hasArtClass, false, `quick ${id} pre-answer: .has-art absent when banner omitted`);
        if (id === 'hs-0280') await maybeShot(t, 'w8b01-s1-01-hs0280-pre');

        await t.game('act', 'answer', 'correct');
        await waitFor(t, (s) => s.art.pending === 0 && s.question?.chosen !== null, 5000, `quick ${id} feedback art decoded`);
        await t.waitFrames(3);
        const post = await readBanner('#scene-quiz .qcard');
        t.equal(post.hasBanner, true, `quick ${id} post-answer: .qbanner revealed`);
        t.equal(post.cap, expectedCap, `quick ${id} post-answer: exact caption "${expectedCap}"`);
        t.equal(post.imgLoaded, true, `quick ${id} post-answer: banner image decoded cleanly (${post.imgSrc})`);
        if (id === 'hs-0280') await maybeShot(t, 'w8b01-s1-01-hs0280-post');
      }

      for (const [id, expectedCap] of NON_SPOILER_CASES) {
        await setQ(id, 'quiz');
        await waitFor(t, (s) => s.art.pending === 0, 5000, `quick ${id} non-spoiler art decoded`);
        await t.waitFrames(2);
        const pre = await readBanner('#scene-quiz .qcard');
        t.equal(pre.hasBanner, true, `quick ${id} pre-answer: non-spoiler .qbanner preserved`);
        t.equal(pre.cap, expectedCap, `quick ${id} pre-answer: caption "${expectedCap}"`);
      }

      // 2. Trail Game docked modal: verify representative Oaklawn & Bridge Street spoilers omit pre-answer and reveal post-answer
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await landOn(t, 5);
      await phase(t, 'question');
      for (const [id, expectedCap] of [['hs-0280', 'Illustration · Oaklawn'], ['hs-0368', 'Illustration · Bridge Street']]) {
        await t.game('setState', { trail: { phase: 'question' } });
        await setQ(id, 'landmark');
        const pre = await readBanner('#modal .qcard');
        t.equal(pre.hasBanner, false, `trail ${id} pre-answer: .qbanner omitted`);
        t.equal(pre.cap, '', `trail ${id} pre-answer: .qcap absent`);
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await waitFor(t, (s) => s.art.pending === 0, 5000, `trail ${id} feedback art decoded`);
        await t.waitFrames(3);
        const post = await readBanner('#modal .qcard');
        t.equal(post.hasBanner, true, `trail ${id} post-answer: .qbanner revealed`);
        t.equal(post.cap, expectedCap, `trail ${id} post-answer: exact caption "${expectedCap}"`);
      }
    },
  },
];
