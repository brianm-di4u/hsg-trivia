// WF-7 Wave 8 Batch W8-B07 regression tests for W6-S2-06 (CD-WF0-16):
// 1. help_documents_solo_modes_and_record: How to play (?) opened from Quick 10 or Daily Challenge
//    includes a dedicated Solo modes & Trail Record section documenting Quick 10, Era Express,
//    Daily Challenge scoring/first-try rules, and Trail Record/Passport Journal while preserving
//    all Trail Game rules and returning cleanly to the live quiz on Back.
// 2. solo_results_surface_unlocks_and_record_link: #scene-results keeps 'Play Trail Game' (CD-WF0-16),
//    displays newly earned solo achievement/unlock summaries, exposes a >=44px 'Trail Record' button
//    that opens #scene-record (28-day calendar + earned achievements visible), and returns cleanly
//    to #scene-results on Back and Escape (including across Help detours) without duplicating stats.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const SHOT_DIR = process.env.W8_B07_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B07_SHOT_PREFIX || 'after';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

async function finishQuiz(page, mode, { date = '2026-12-12', seed = 8701, rights = 10 } = {}) {
  await page.evaluate(({ mode, date, seed, rights }) => {
    const g = window.__game;
    g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode, date, seed });
    const total = g.getState().quiz.total;
    for (let i = 0; i < total; i++) {
      g.act('answer', i < rights ? 'correct' : 'wrong');
      g.act('continue');
    }
  }, { mode, date, seed, rights });
}

export const tests = [
  {
    name: 'W6-S2-06 help_documents_solo_modes_and_record: How to play from Quick 10 and Daily documents solo scoring, first-try Daily rule, and Trail Record/Journal and returns cleanly',
    viewports: ['desktop', 'mobile'],
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      for (const mode of ['quick', 'daily']) {
        await page.evaluate(() => { localStorage.clear(); });
        await t.game('setState', { settings: { timer: 0, motion: 'reduced', seenCoach: true } });
        await t.game('newGame', { mode, date: '2026-12-12', seed: 8702 });
        await waitFor(t, (s) => s.scene === 'quiz' && s.question !== null, 4000, `${mode} live quiz`);
        const qBefore = (await t.state()).question.id;

        await page.locator('#btn-help').click();
        await waitFor(t, (s) => s.scene === 'help', 4000, `${mode} -> help`);

        const help = await page.evaluate(() => {
          const card = document.querySelector('#scene-help .help-card');
          const h3s = [...document.querySelectorAll('#scene-help .help-card h3')].map((h) => h.textContent.trim());
          const text = card ? card.innerText.replace(/\s+/g, ' ').trim() : '';
          return {
            h3s,
            text,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            artCredit: document.querySelector('#art-credit')?.textContent?.trim() || '',
          };
        });

        if (mode === 'quick') {
          await page.evaluate(() => {
            const h = [...document.querySelectorAll('#scene-help h3')].find((el) => /solo modes/i.test(el.textContent));
            if (h) h.scrollIntoView({ block: 'start' });
          });
          await maybeShot(page, `s206-help-${t.viewport}`);
        }

        assert.equal(help.overflowX, false, `${mode} help zero horizontal overflow`);
        assert.ok(help.h3s.some((h) => /solo modes.*trail record/i.test(h)),
          `${mode}: #scene-help has dedicated Solo modes & Trail Record heading (got: ${JSON.stringify(help.h3s)})`);
        assert.match(help.text, /Quick 10/i, `${mode}: Help mentions Quick 10`);
        assert.match(help.text, /Era Express/i, `${mode}: Help mentions Era Express`);
        assert.match(help.text, /Daily Challenge/i, `${mode}: Help mentions Daily Challenge`);
        assert.match(help.text, /100\b.*150\b.*200\b/i, `${mode}: Help states 100/150/200 base scoring`);
        assert.match(help.text, /streak/i, `${mode}: Help states streak bonus`);
        assert.match(help.text, /50%/i, `${mode}: Help states +50% streak cap`);
        assert.match(help.text, /50\b.*(speed|timer)|timer.*50\b/i, `${mode}: Help states timer speed bonus`);
        assert.match(help.text, /first (try|attempt)/i, `${mode}: Help states Daily first-try rule`);
        assert.match(help.text, /practice only/i, `${mode}: Help states Daily replays are practice only`);
        assert.match(help.text, /Trail Record/i, `${mode}: Help documents Trail Record`);
        assert.match(help.text, /Passport journal/i, `${mode}: Help documents Passport journal`);
        assert.match(help.text, /Goal:\s*collect your stamp target/i, `${mode}: existing Trail Game goal preserved`);
        assert.equal(help.artCredit, 'Art: painted with AI image tools for this game.', `${mode}: AI art credit preserved`);

        await page.locator('#scene-help [data-act="back"]').click();
        await waitFor(t, (s) => s.scene === 'quiz', 4000, `${mode} help Back -> quiz`);
        assert.equal((await t.state()).question?.id, qBefore, `${mode}: live quiz question preserved after Help -> Back`);
      }
    },
  },
  {
    name: 'W6-S2-06 solo_results_surface_unlocks_and_record_link: Quick 10 10/10 and Day-7 Daily show unlocks, preserve Play Trail Game, and round-trip Trail Record -> Back/Escape to Results',
    viewports: ['desktop', 'mobile'],
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      // 1. Quick 10 10/10 -> Perfect Ten inline + Trail Record button + round-trip Back/Escape
      await page.evaluate(() => { localStorage.clear(); });
      await finishQuiz(page, 'quick', { seed: 8703, rights: 10 });
      await waitFor(t, (s) => s.scene === 'results', 4000, 'quick 10 results');

      await maybeShot(page, `s206-results-quick-${t.viewport}`);

      const qRes = await page.evaluate(() => {
        const playTrail = document.querySelector('#scene-results [data-act="goto"][data-arg="setup"]');
        const recBtn = document.querySelector('#scene-results [data-act="goto"][data-arg="record"]');
        const earned = document.querySelector('#scene-results .results-earned');
        const tr = playTrail?.getBoundingClientRect();
        const rr = recBtn?.getBoundingClientRect();
        return {
          playTrailText: playTrail?.textContent?.trim() || '',
          playTrailBox: tr ? { w: tr.width, h: tr.height } : null,
          recText: recBtn?.textContent?.trim() || '',
          recBox: rr ? { w: rr.width, h: rr.height } : null,
          earnedText: earned?.textContent?.trim() || '',
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });

      assert.equal(qRes.overflowX, false, 'Quick 10 results zero horizontal overflow');
      assert.equal(qRes.playTrailText, 'Play Trail Game', 'Play Trail Game preserved (CD-WF0-16)');
      assert.ok(qRes.playTrailBox && qRes.playTrailBox.w >= 44 && qRes.playTrailBox.h >= 44, 'Play Trail Game >= 44x44');
      assert.ok(qRes.earnedText.includes('Achievement: Perfect Ten'), `Perfect Ten unlock surfaced on results: ${qRes.earnedText}`);
      assert.equal(qRes.recText, 'Trail Record', `Trail Record button present on results (got ${JSON.stringify(qRes.recText)})`);
      assert.ok(qRes.recBox && qRes.recBox.w >= 44 && qRes.recBox.h >= 44, `Trail Record button >= 44x44 (got ${JSON.stringify(qRes.recBox)})`);

      const savedBefore = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);

      // Click Trail Record -> verify Achievements show Perfect Ten earned & Back targets results
      await page.locator('#scene-results [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'results -> record');

      const recCheck = await page.evaluate(() => ({
        trailOnlyPressed: document.querySelector('[data-act="accuracy"][data-arg="trail"]')?.getAttribute('aria-pressed'),
        hasPerfectTenGot: [...document.querySelectorAll('#scene-record .ach-list li.got')].some((li) => li.textContent.includes('Perfect Ten')),
        backArg: document.querySelector('#scene-record .record-card > .row [data-act="goto"]')?.dataset?.arg || null,
      }));
      assert.equal(recCheck.trailOnlyPressed, 'true', 'Trail only remains default accuracy scope (CD-WF0-16)');
      assert.equal(recCheck.hasPerfectTenGot, true, 'Perfect Ten marked earned in Trail Record');
      assert.equal(recCheck.backArg, 'results', 'Trail Record Back targets results');

      // Detour into Help and back to Record -> Back still targets results
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'record -> help');
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'help -> record');

      await page.locator('#scene-record [data-act="goto"][data-arg="results"]').click();
      await waitFor(t, (s) => s.scene === 'results', 4000, 'record Back -> results');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.key || null), 'goto:record', 'Back restores focus to Trail Record opener');
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY), savedBefore, 'revisiting results does not duplicate quizCat or stats');

      // Re-open Record from Results -> Escape also returns to Results
      await page.locator('#scene-results [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'results -> record (Esc check)');
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.scene === 'results', 4000, 'record Escape -> results');

      // Going to Title clears results caller so Title -> Record -> Back returns to Title
      await page.locator('#scene-results [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'results -> title');
      await page.locator('#scene-title [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'title -> record');
      assert.equal(await page.locator('#scene-record [data-act="goto"][data-arg="title"]').count(), 1, 'Title -> Record Back targets title even with finished quiz in memory');

      // 2. Counted Day-7 Daily Challenge -> Daily Habit + Cover: Emerald + 28-day calendar visible in Trail Record
      const priorDays = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
      const seedSave = {
        v: 1,
        settings: { sound: false, timer: 0, motion: 'reduced', seenCoach: true },
        best: { quick: 0, era: {} },
        daily: { last: '2026-12-11', streak: 6, results: Object.fromEntries(priorDays.map((d) => [d, { right: 5, score: 600, marks: '1111100' }])) },
        trail: null,
        stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 0, summits: 0, fastest: {}, stars: {} },
        ach: {},
        profile: { title: null, cover: null },
        journal: {},
      };
      await page.evaluate(({ k, sv }) => { localStorage.setItem(k, JSON.stringify(sv)); }, { k: SAVE_KEY, sv: seedSave });
      await t.reload();
      await page.evaluate(() => { window.__TEST_DATE__ = '2026-12-12'; });
      await finishQuiz(page, 'daily', { date: '2026-12-12', seed: 8704, rights: 6 });
      await waitFor(t, (s) => s.scene === 'results', 4000, 'daily results');

      await maybeShot(page, `s206-results-daily-${t.viewport}`);

      const dRes = await page.evaluate(() => ({
        earnedText: document.querySelector('#scene-results .results-earned')?.textContent?.trim() || '',
        hasPlayTrail: !!document.querySelector('#scene-results [data-act="goto"][data-arg="setup"]'),
        hasRecord: !!document.querySelector('#scene-results [data-act="goto"][data-arg="record"]'),
      }));
      assert.ok(dRes.earnedText.includes('Achievement: Daily Habit') && dRes.earnedText.includes('Cover: Emerald'),
        `Daily Habit + Cover: Emerald surfaced on Daily results: ${dRes.earnedText}`);
      assert.equal(dRes.hasPlayTrail, true, 'Daily results keeps Play Trail Game');
      assert.equal(dRes.hasRecord, true, 'Daily results exposes Trail Record button');

      await page.locator('#scene-results [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'daily results -> record');
      const calCheck = await page.evaluate(() => ({
        calDays: document.querySelectorAll('#scene-record .daily-cal li').length,
        hasDailyHabitGot: [...document.querySelectorAll('#scene-record .ach-list li.got')].some((li) => li.textContent.includes('Daily Habit')),
      }));
      assert.equal(calCheck.calDays, 28, '28-day Daily calendar visible in Trail Record');
      assert.equal(calCheck.hasDailyHabitGot, true, 'Daily Habit marked earned in Trail Record');
      await page.locator('#scene-record [data-act="goto"][data-arg="results"]').click();
      await waitFor(t, (s) => s.scene === 'results', 4000, 'daily record Back -> results');
    },
  },
];
