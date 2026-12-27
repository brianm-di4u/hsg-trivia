// WF-7 Wave 8 Batch W8-B08 tests for W6-P-N03 (well_rounded_matches_all_modes_category_totals):
// Well Rounded ('Answer 10 right in every one of the eight categories.', unlocking Title: Local Scholar)
// evaluates combined Trail (stats.cat) + Solo (quizCat) right counts across all 8 categories on both
// trail and quiz intents, matching Trail Record's All modes accuracy view while keeping Trail-only
// stats.cat untouched by solo quizzes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyIntent, cleanRecord, freshRecord } from '../src/js/record.js';
import { createSaveStore } from '../src/js/save.js';
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const TODAY = '2026-12-27';
const ALL_CATS = [
  'Places & Landmarks',
  'Food & Culture',
  'History',
  'Entertainment',
  'Nature & Lakes',
  'Sports',
  'Legends & Oddities',
  'People',
];
const SHOT_DIR = process.env.W8_B08_SHOT_DIR || '';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

function makeMemFixture() {
  let raw = null;
  const storage = () => ({
    getItem: (k) => (k === SAVE_KEY ? raw : null),
    setItem: (k, v) => { if (k === SAVE_KEY) raw = String(v); },
  });
  return {
    read: () => (raw ? JSON.parse(raw) : null),
    tab: () => { const s = createSaveStore({ storage }); s.load(); return s; },
  };
}

export const tests = [
  {
    name: 'W6-P-N03 well_rounded_matches_all_modes_category_totals [node]: combined stats.cat + quizCat unlocks Well Rounded on quiz and trail intents without mutating stats.cat',
    node: true,
    run() {
      // 1. Mixed Trail (5 each) + Solo (5 each in 7 cats, 4 in History) -> 8th cat at 9 -> not yet earned.
      const mixed = cleanRecord({
        stats: { cat: Object.fromEntries(ALL_CATS.map((c) => [c, [5, 6]])) },
        quizCat: Object.fromEntries(ALL_CATS.map((c) => [c, c === 'History' ? [4, 5] : [5, 5]])),
      });
      const rNotYet = applyIntent(mixed, { kind: 'quiz', mode: 'quick', right: 1, total: 10, today: TODAY, cats: { Sports: [1, 1] } });
      assert.equal(mixed.ach['well-rounded'], undefined, '7 cats >= 10 and 8th cat at 9 does not unlock Well Rounded');
      assert.equal(rNotYet.earned.includes('well-rounded'), false);

      // Quiz pushes History from 5+4=9 to 5+5=10 -> unlocks Well Rounded & Local Scholar; Trail stats.cat untouched!
      const rQuizUnlock = applyIntent(mixed, { kind: 'quiz', mode: 'quick', right: 5, total: 10, today: TODAY, cats: { History: [1, 2] } });
      assert.deepEqual(mixed.stats.cat.History, [5, 6], 'Trail stats.cat remains untouched by solo quiz');
      assert.deepEqual(mixed.quizCat.History, [5, 7], 'quizCat incremented by solo quiz');
      assert.equal(mixed.ach['well-rounded'], TODAY, 'Well Rounded unlocked when quiz pushes 8th category combined count to 10');
      assert.equal(rQuizUnlock.earned.includes('well-rounded'), true, 'applyIntent reports well-rounded in earned');

      // Wearing Local Scholar title now succeeds.
      applyIntent(mixed, { kind: 'profile', title: 'well-rounded', cover: null });
      assert.equal(mixed.profile.title, 'well-rounded', 'Local Scholar title can be worn once Well Rounded is earned');

      // Idempotent on subsequent quizzes (original earned date preserved, not re-emitted).
      const rRepeat = applyIntent(mixed, { kind: 'quiz', mode: 'quick', right: 8, total: 10, today: '2026-12-28', cats: { History: [2, 2] } });
      assert.equal(mixed.ach['well-rounded'], TODAY, 'original Well Rounded earned date preserved');
      assert.equal(rRepeat.earned.includes('well-rounded'), false, 'Well Rounded is not re-emitted');

      // 2. Mixed Trail + Solo where a Trail trip finishes the 8th category to 10 combined -> unlocks Well Rounded.
      const trailFinish = cleanRecord({
        stats: { cat: Object.fromEntries(ALL_CATS.map((c) => [c, c === 'Sports' ? [4, 5] : [5, 6]])) },
        quizCat: Object.fromEntries(ALL_CATS.map((c) => [c, [5, 5]])),
      });
      const rTrailUnlock = applyIntent(trailFinish, {
        kind: 'trail', won: false, target: 4, rounds: 12, levels: ['medium'],
        cats: { Sports: [1, 1] }, streak: 2, today: TODAY,
      });
      assert.equal(trailFinish.ach['well-rounded'], TODAY, 'Trail intent unlocks Well Rounded using combined stats.cat + quizCat');
      assert.equal(rTrailUnlock.earned.includes('well-rounded'), true);

      // 3. Pure solo quizzes (empty stats.cat) reaching 10 right in all 8 categories unlock Well Rounded.
      const pureSolo = freshRecord();
      const rPure = applyIntent(pureSolo, {
        kind: 'quiz', mode: 'quick', right: 8, total: 10, today: TODAY,
        cats: Object.fromEntries(ALL_CATS.map((c) => [c, [10, 12]])),
      });
      assert.deepEqual(pureSolo.stats.cat, {}, 'pure solo run leaves Trail stats.cat empty');
      assert.equal(pureSolo.ach['well-rounded'], TODAY, 'pure solo quizzes reaching 10 across all 8 categories unlock Well Rounded');
      assert.equal(rPure.earned.includes('well-rounded'), true);

      // 4. End-to-end save store commitQuiz persists Well Rounded cleanly.
      const f = makeMemFixture();
      const s = f.tab();
      s.commitQuiz({
        kind: 'quick', score: 1500, right: 8, total: 10, timer: 0, today: TODAY,
        cats: Object.fromEntries(ALL_CATS.map((c) => [c, [10, 10]])),
      });
      assert.equal(f.read().ach['well-rounded'], TODAY, 'commitQuiz persists Well Rounded to localStorage');
    },
  },
  {
    name: 'W6-P-N03 well_rounded_matches_all_modes_category_totals: finishing a solo quiz that pushes the 8th combined category to 10 unlocks Well Rounded & Local Scholar on Results and Trail Record',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // Probe today's Daily Challenge to learn which 7 categories appear in it, then seed a mixed Trail+Solo save
      // where 7 categories are at 5 Trail + 5 Solo (= 10) and the 8th category (present in today's Daily) is at
      // 5 Trail + 4 Solo (= 9) so answering today's Daily pushes the 8th category to 10 combined right!
      await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true } });
      await t.game('newGame', { mode: 'daily', date: TODAY });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'probe daily Q1');
      const targetCat = (await t.state()).question.category;
      assert.ok(ALL_CATS.includes(targetCat), `Daily Q1 category is one of the 8 bank categories: ${targetCat}`);

      const seededSave = {
        v: 1,
        settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true },
        best: { quick: 1500, era: {} },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        stats: {
          games: 4, wins: 2,
          byLevel: { easy: [1, 2], medium: [1, 2], hard: [0, 0] },
          cat: Object.fromEntries(ALL_CATS.map((c) => [c, [5, 5]])),
          bestStreak: 4, stamps: 12, summits: 2, fastest: { 4: 18 }, stars: {},
        },
        quizCat: Object.fromEntries(ALL_CATS.map((c) => [c, c === targetCat ? [4, 4] : [5, 5]])),
        ach: { 'first-stamp': '2026-12-20' },
        profile: { title: null, cover: null },
        journal: {},
      };

      await t.page.evaluate(([k, sv]) => { localStorage.setItem(k, JSON.stringify(sv)); }, [SAVE_KEY, seededSave]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });

      // Play today's counted Daily Challenge answering all 7 questions right (pushes targetCat from 5+4=9 to 5+5=10).
      await t.game('newGame', { mode: 'daily', date: TODAY });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'daily start');
      for (let i = 0; i < 7; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      await waitFor(t, (s) => s.scene === 'results', 4000, 'daily results');
      await t.waitForStable(4000);

      // 1. #scene-results inline earned callout surfaces Well Rounded + Unlocked Title: Local Scholar.
      const earnedText = await t.page.locator('#scene-results .results-earned').innerText().catch(() => '');
      t.expect(/Well Rounded/.test(earnedText) && /Local Scholar/.test(earnedText),
        `#scene-results surfaces Well Rounded and Local Scholar: ${earnedText}`);

      // 2. Open Trail Record from Results -> verify All modes shows >= 10 right across all 8 rows,
      //    Trail only stays 5/5, Well Rounded is earned, and Local Scholar title is unlocked & wearable.
      await t.page.locator('#scene-results [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');
      await t.waitForStable(4000);

      // Trail-only (default per Decision 121) remains untouched at 5/5 across all 8 categories.
      const trailRows = await t.page.locator('#scene-record .rec-cats li').allInnerTexts();
      t.equal(trailRows.length, 8, 'Trail Record lists all 8 categories');
      t.expect(trailRows.every((r) => /\b5\/5\b/.test(r)), `Trail only keeps stats.cat untouched (5/5): ${trailRows.join(' | ')}`);

      // Switch to All modes -> every category shows >= 10 right.
      await t.page.locator('#scene-record [data-act="accuracy"][data-arg="all"]').click();
      await t.waitForStable(4000);
      const allRows = await t.page.locator('#scene-record .rec-cats li').allInnerTexts();
      const allCounts = allRows.map((r) => {
        const m = /(\d+)\/(\d+)/.exec(r);
        return m ? Number(m[1]) : 0;
      });
      t.expect(allCounts.length === 8 && allCounts.every((n) => n >= 10),
        `All modes shows >= 10 right in all 8 categories: ${allRows.join(' | ')}`);

      // Well Rounded is earned (not "not yet") and Local Scholar is an enabled button in Titles.
      const wrRow = await t.page.evaluate(() => {
        const li = [...document.querySelectorAll('#scene-record .ach-list li')].find((el) => /Well Rounded/.test(el.textContent || ''));
        const titleBtn = document.querySelector('#scene-record [data-act="wear"][data-arg="title:well-rounded"]');
        const titleLocked = [...document.querySelectorAll('#scene-record .wear-row .locked-item')].some((el) => /Local Scholar/.test(el.textContent || ''));
        return {
          cls: li?.className || '',
          text: li?.textContent?.trim() || '',
          hasWearBtn: !!titleBtn && !titleBtn.disabled,
          wearLabel: titleBtn?.textContent?.trim() || '',
          titleLocked,
        };
      });
      t.equal(wrRow.cls, 'got', `Well Rounded row has class 'got': ${wrRow.text}`);
      t.expect(/earned\s+\d{4}-\d{2}-\d{2}/.test(wrRow.text) && !/not yet/i.test(wrRow.text),
        `Well Rounded shows earned date without 'not yet': ${wrRow.text}`);
      t.equal(wrRow.hasWearBtn, true, 'Local Scholar title button is unlocked and enabled');
      t.equal(wrRow.wearLabel, 'Local Scholar', 'Local Scholar wear button label matches');
      t.equal(wrRow.titleLocked, false, 'Local Scholar is no longer locked');

      // Equip Local Scholar and confirm header eyebrow updates.
      if (wrRow.hasWearBtn) {
        const wearLoc = t.page.locator('#scene-record [data-act="wear"][data-arg="title:well-rounded"]');
        await wearLoc.scrollIntoViewIfNeeded();
        await wearLoc.click();
        await t.waitForStable(4000);
        t.equal((await t.page.locator('#scene-record .eyebrow').innerText()).toLowerCase(), 'local scholar', 'wearing Local Scholar updates Record eyebrow');
      }
      await maybeShot(t, 'w8b08-p-n03-record');
    },
  },
];
