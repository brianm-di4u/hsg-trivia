// WF-7 Wave 12 Batch W12-B06 (W6-S3-05 / ui_tilde_formatting_and_anachronism_period_guard / CD-WF6-46):
// 1. Keep data/questions.json, data/timeline-lite.json, and data.js retention (events/130 ~573-ft) untouched.
// 2. Format leading '~' before digits/currency to 'about ' at UI render time in Time Warp and Postcards
//    across all 5 retained '~' events (events/6, 104, 130, 169, 255).
// 3. Extend preAnswerMetadataGuard() with hasEraAnachronism() to withhold pre-answer .qperiod on
//    hs-0475 ('A Civil War fort' in Gilded Spa 1875-1920) and hs-0354 ('Bill Clinton gave it to them'
//    in Roaring Spa Town 1921-1946) while revealing .qperiod post-answer and preserving non-anachronistic cards.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W12_B06_PROOF_DIR || '';
const node = (name, run) => ({ name, node: true, run });
const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const BY_ID = new Map(BANK.map((q) => [q.id, q]));
const EVENTS = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'timeline-lite.json'), 'utf8')).events;
const TILDE_INDICES = [6, 104, 130, 169, 255];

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

async function saveShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  node('W6-S3-05 node: data JSON untouched, events/6,104,130,169,255 retained & UI-formatted to "about ", and hasEraAnachronism() guards hs-0475 & hs-0354', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json untouched');
    assert.equal(sha256('research/trivia-bank.json'), 'de5d70a3036f0b13714c0ca9adffe3920b132cf27a250be32bb815fb84cfc357', 'research/trivia-bank.json untouched');

    const r = inNode(`
      const D = await imp('data.js');
      const U = await imp('ui.js');
      const { makeRng } = await imp('util.js');
      const tildeRows = ${JSON.stringify(TILDE_INDICES)}.map((i) => ({
        i,
        raw: D.EVENTS[i].e,
        retained: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        formatted: typeof U.formatTimelineText === 'function' ? U.formatTimelineText(D.EVENTS[i].e) : null,
      }));
      const anachHits = [];
      const details = {};
      const controls = {};
      for (const b of D.BANK) {
        const q = D.makeQuestion(b, makeRng(17), 'quiz');
        const hit = typeof U.hasEraAnachronism === 'function' ? U.hasEraAnachronism(q) : false;
        if (hit) anachHits.push(b.id);
        if (['hs-0475', 'hs-0354'].includes(b.id)) {
          const preGuard = U.preAnswerMetadataGuard(q);
          const preMeta = (U.questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
          q.chosen = q.correctIndex; q.correct = true;
          const postGuard = U.preAnswerMetadataGuard(q);
          const postMeta = (U.questionCardHTML(q).match(/<div class="qmeta">([\\s\\S]*?)<\\/div>/) || [])[1] || '';
          details[b.id] = { hit, showPre: preGuard.showPeriod, showPost: postGuard.showPeriod, preMeta, postMeta };
        }
        if (['hs-0002', 'hs-0456', 'hs-0326', 'hs-0334', 'hs-0370'].includes(b.id)) {
          controls[b.id] = { hit, showPre: U.preAnswerMetadataGuard(q).showPeriod };
        }
      }
      console.log(JSON.stringify({ tildeRows, anachHits, details, controls }));
    `);

    for (const row of r.tildeRows) {
      assert.equal(row.retained, true, `events/${row.i} retained in data.js (${row.raw})`);
      assert.ok(typeof row.formatted === 'string' && row.formatted.includes('about ') && !row.formatted.includes('~'),
        `events/${row.i} formats '~' to 'about ': got ${JSON.stringify(row.formatted)}`);
    }
    assert.deepEqual(r.anachHits.sort(), ['hs-0354', 'hs-0475'],
      'hasEraAnachronism matches exactly hs-0354 and hs-0475: ' + JSON.stringify(r.anachHits));
    for (const id of ['hs-0354', 'hs-0475']) {
      assert.equal(r.details[id].hit, true, `${id} flagged by hasEraAnachronism`);
      assert.equal(r.details[id].showPre, false, `${id} hides .qperiod pre-answer`);
      assert.ok(!r.details[id].preMeta.includes('qperiod') && r.details[id].preMeta.includes('Period shown after answer'),
        `${id} preMeta hides period: ${r.details[id].preMeta}`);
      assert.equal(r.details[id].showPost, true, `${id} reveals .qperiod post-answer`);
      assert.ok(r.details[id].postMeta.includes('qperiod') && r.details[id].postMeta.includes('Question period:'),
        `${id} postMeta shows full period: ${r.details[id].postMeta}`);
    }
    for (const id of ['hs-0002', 'hs-0456', 'hs-0326', 'hs-0334', 'hs-0370']) {
      assert.equal(r.controls[id].hit, false, `control ${id} not flagged as anachronism`);
      assert.equal(r.controls[id].showPre, true, `control ${id} preserves pre-answer .qperiod`);
    }
  }),

  {
    name: 'W6-S3-05 browser DOM: Postcards & Time Warp render "about " (zero "~") on events/6,104,130,169,255; hs-0475 & hs-0354 withhold .qperiod pre-answer and reveal on feedback',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      await t.page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // 1. Postcards: render all 5 retained '~' events via state and verify 'about ' + zero '~'
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });
      for (const idx of TILDE_INDICES) {
        const ev = EVENTS[idx];
        await t.game('setState', { trail: { phase: 'postcard', pending: { kind: 'postcard', ev } } });
        await t.waitFrames(3);
        const pc = await t.page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          return {
            text: document.querySelector('#modal .pc-text')?.innerText.trim() || '',
            overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
          };
        });
        t.expect(pc.text.includes('about ') && !pc.text.includes('~'),
          `Postcard events/${idx} renders 'about ' without '~': ${pc.text}`);
        t.equal(pc.overflowX, false, `Postcard events/${idx} zero horizontal overflow`);
        if (idx === 130) await saveShot(t, 'w12b06-s305-postcard-130');
      }

      // 2. Time Warp order + orderResult: render 3 '~' events and verify buttons & .order-key
      const warpEvs = [EVENTS[104], EVENTS[130], EVENTS[255]];
      await t.game('setState', { trail: { phase: 'order', pending: { kind: 'order', events: warpEvs, picks: [] } } });
      await t.waitFrames(3);
      const orderBtns = await t.page.locator('#modal .ev .evt').allInnerTexts();
      t.equal(orderBtns.length, 3, '3 Time Warp order event buttons rendered');
      for (const txt of orderBtns) {
        t.expect(txt.includes('about ') && !txt.includes('~'), `Time Warp order button formats '~' -> 'about ': ${txt}`);
      }

      await t.game('setState', { trail: { phase: 'orderResult', pending: { kind: 'order', events: warpEvs, picks: [0, 1, 2], ok: true } } });
      await t.waitFrames(3);
      const keyRows = await t.page.locator('#modal .order-key li').allInnerTexts();
      t.equal(keyRows.length, 3, '3 Time Warp order-key rows rendered');
      for (const txt of keyRows) {
        t.expect(txt.includes('about ') && !txt.includes('~'), `Time Warp order-key formats '~' -> 'about ': ${txt}`);
      }
      await saveShot(t, 'w12b06-s305-warp-result');

      // 3. Era-anachronism period guard: hs-0475 and hs-0354 in Quick 10 & Trail Game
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
      const readCard = (sel) => t.page.evaluate((s) => {
        const card = document.querySelector(s);
        const meta = card?.querySelector('.qmeta')?.innerText || '';
        const periodEl = card?.querySelector('.qmeta .qperiod');
        return { meta, hasPeriod: !!periodEl, period: periodEl?.innerText || '', cardText: card?.innerText || '' };
      }, sel);

      await t.game('newGame', { mode: 'quick', seed: 101 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

      for (const [id, expectedPeriod, span] of [
        ['hs-0475', 'Question period: Gilded Spa 1875–1920', '1875–1920'],
        ['hs-0354', 'Question period: Roaring Spa Town 1921–1946', '1921–1946'],
      ]) {
        await setQ(id, 'quiz');
        const pre = await readCard('#scene-quiz .qcard');
        t.equal(pre.hasPeriod, false, `quick ${id} pre-answer: .qperiod withheld`);
        t.equal(pre.meta.trim(), 'Easy · Period shown after answer', `quick ${id} pre-answer neutral .qmeta (got "${pre.meta}")`);
        t.expect(!pre.cardText.includes(span) && !pre.cardText.includes('Question period:'), `quick ${id} pre-answer omits year span`);
        if (id === 'hs-0475') await saveShot(t, 'w12b06-s305-hs0475-pre');

        await t.game('act', 'answer', 'correct');
        await t.waitFrames(3);
        const post = await readCard('#scene-quiz .qcard');
        t.equal(post.hasPeriod, true, `quick ${id} post-answer: .qperiod revealed`);
        t.equal(post.period.trim(), expectedPeriod, `quick ${id} post-answer: "${expectedPeriod}"`);
        if (id === 'hs-0475') await saveShot(t, 'w12b06-s305-hs0475-post');
      }

      // Trail Game docked modal check for hs-0354
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });
      await landOn(t, 5);
      await phase(t, 'question');
      await setQ('hs-0354', 'landmark');
      const trailPre = await readCard('#modal .qcard');
      t.equal(trailPre.hasPeriod, false, 'trail hs-0354 pre-answer: .qperiod withheld');
      t.equal(trailPre.meta.trim(), 'Easy · Period shown after answer', `trail hs-0354 pre-answer neutral .qmeta (got "${trailPre.meta}")`);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.waitFrames(3);
      const trailPost = await readCard('#modal .qcard');
      t.equal(trailPost.period.trim(), 'Question period: Roaring Spa Town 1921–1946', 'trail hs-0354 post-answer reveals period');
    },
  },
];
