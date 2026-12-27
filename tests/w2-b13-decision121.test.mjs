import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { cleanRecord, cleanCategories, applyIntent } from '../src/js/record.js';
import { soloGame, moveTo, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const DATE = '2026-12-12';
const ERA_IDS = ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern'];

function makeMemFixture() {
  let raw = null, fail = false;
  const storage = {
    getItem() { if (fail) throw new Error('blocked'); return raw; },
    setItem(_k, v) { if (fail) throw new Error('blocked'); raw = v; },
  };
  return {
    tab() { const s = createSaveStore({ storage: () => storage }); s.load(); return s; },
    block(v) { fail = v; },
    setRaw(v) { raw = v; },
    read() { return raw ? JSON.parse(raw) : null; },
    raw() { return raw; },
  };
}

async function seedSavedTrip(page, name = 'Beth', round = 2) {
  await page.evaluate(({ name, round }) => {
    const g = window.__game;
    g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode: 'trail', players: [{ kind: 'human', name }], target: 4, seed: 297 });
    const stop = g.getState().board.types.indexOf('landmark');
    g.setState({ trail: { round, players: [{ node: stop - 1, stamps: ['History'], tickets: 5 }] } });
    g.act('roll', 1);
    g.act('choose', stop);
    g.act('finishAnim');
  }, { name, round });
}

async function finishQuiz(page, mode, { era = null, date = DATE, seed = 297, pattern = null } = {}) {
  return page.evaluate(({ mode, era, date, seed, pattern }) => {
    const g = window.__game;
    g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode, era, date, seed });
    const cats = {};
    const total = g.getState().quiz.total;
    for (let i = 0; i < total; i++) {
      const q = g.getState().question;
      const right = pattern ? !!pattern[i] : (i % 2 === 0);
      if (q?.category) {
        const pair = cats[q.category] || (cats[q.category] = [0, 0]);
        pair[1]++;
        if (right) pair[0]++;
      }
      g.act('answer', right ? 'correct' : 'wrong');
      g.act('continue');
    }
    return { state: g.getState(), cats };
  }, { mode, era, date, seed, pattern });
}

async function activate(t, selector) {
  const el = t.page.locator(selector);
  await el.scrollIntoViewIfNeeded();
  if (t.viewport === 'mobile') {
    await el.tap();
  } else {
    await waitFor(t, (s) => (s.ui?.keyGuard ?? 0) === 0, 2000, 'keyGuard clear');
    await el.focus();
    await el.press('Enter');
  }
}

export const tests = [
  {
    name: 'W2-B13 Node: cleanRecord, quizCat bounds, Trail achievements isolation, blocked storage overlay, and newer save safety',
    node: true,
    run() {
      // 1. Legacy v1 save without quizCat never fabricates historical quiz counts
      const legacy = cleanRecord({
        stats: { games: 3, wins: 1, cat: { History: [1, 2], 'Mineral Springs & Bathhouses': [9, 10] } },
        ach: { 'first-stamp': '2026-11-12' },
        journal: { row: '2026-11-12' },
      });
      assert.equal(Object.hasOwn(legacy, 'quizCat'), false, 'legacy save keeps quizCat absent');
      assert.deepEqual(legacy.stats.cat.History, [1, 2]);

      // 2. cleanCategories bounds, enforces total >= right, rejects __proto__
      const cleaned = cleanCategories({
        __proto__: [9, 9],
        History: [5, 2],
        Sports: [-3, 9e9],
        Bad: 'nope',
      });
      assert.equal(Object.hasOwn(cleaned, '__proto__'), false);
      assert.deepEqual(cleaned.History, [5, 5]);
      assert.deepEqual(cleaned.Sports, [0, 1e6]);
      assert.equal(Object.hasOwn(cleaned, 'Bad'), false);

      // 3. Quiz category pairs never alter stats.cat, and combined Trail+Quiz totals unlock well-rounded (W6-P-N03)
      const rec = cleanRecord({
        stats: {
          cat: {
            History: [9, 10],
            'Mineral Springs & Bathhouses': [10, 10],
            'Nature & Geology': [10, 10],
            'Places & Landmarks': [10, 10],
            'Legends & Oddities': [10, 10],
            Entertainment: [10, 10],
            Sports: [10, 10],
            People: [10, 10],
          },
        },
      });
      const res = applyIntent(rec, { kind: 'quiz', mode: 'quick', right: 8, total: 10, today: DATE, cats: { History: [5, 5] } });
      assert.deepEqual(rec.stats.cat.History, [9, 10], 'Trail stats.cat untouched by quiz');
      assert.deepEqual(rec.quizCat.History, [5, 5], 'quizCat updated');
      assert.equal(rec.ach['well-rounded'], DATE, 'well-rounded unlocks from combined Trail+Quiz totals (W6-P-N03)');
      assert.equal(res.earned.includes('well-rounded'), true, 'quiz intent emits well-rounded when 8th category reaches 10 combined');

      // 4. Raw numerator/denominator combination (never averaged percentages)
      const combine = (tPair, qPair) => {
        const r = tPair[0] + qPair[0], n = tPair[1] + qPair[1];
        return [r, n, Math.round((100 * r) / n)];
      };
      assert.deepEqual(combine([1, 2], [2, 3]), [3, 5, 60]);
      assert.deepEqual(combine([1, 2], [3, 4]), [4, 6, 67]);
      assert.deepEqual(combine([1, 2], [2, 2]), [3, 4, 75]);
      assert.deepEqual(combine([1, 2], [1, 2]), [2, 4, 50]);
      assert.deepEqual(combine([1, 2], [1, 1]), [2, 3, 67]);

      // 5. Blocked storage visit overlay: counts completed Quick/Daily once, excludes practice, no duplicate on recovery
      const f = makeMemFixture();
      f.block(true);
      const s = f.tab();
      assert.equal(s.ok, false);
      const q1 = s.commitQuiz({ kind: 'quick', score: 1200, right: 6, total: 10, timer: 0, today: DATE, cats: { History: [2, 3] } });
      assert.equal(q1.ok, false);
      const dStart1 = s.commitDailyStart(DATE);
      assert.equal(dStart1.reserved, true);
      assert.equal(dStart1.status, 'visit');
      const d1 = s.commitQuiz({ kind: 'daily', date: DATE, score: 900, right: 5, total: 7, timer: 0, today: DATE, marks: '1111100', cats: { History: [1, 1], Sports: [1, 2] } });
      assert.equal(d1.ok, false);
      // Second Daily on same date during blocked visit is practice -> not reserved
      const dStart2 = s.commitDailyStart(DATE);
      assert.equal(dStart2.reserved, false);
      assert.deepEqual(s.quizCats().History, [3, 4], 'blocked storage overlay sums pending eligible quizzes');
      assert.deepEqual(s.quizCats().Sports, [1, 2]);
      // Recover storage and commit another Quick -> flushes pending once without doubling
      f.block(false);
      const q2 = s.commitQuiz({ kind: 'quick', score: 800, right: 4, total: 10, timer: 0, today: DATE, cats: { History: [1, 2] } });
      assert.equal(q2.ok, true);
      // Note: pending Daily with null claim is skipped if storage recovered and another tab took it; here slot was free so commitQuiz wrote it or skipped via claim === null check
      assert.equal(s.pending.quiz.length, 0);
      assert.deepEqual(s.quizCats(), f.read().quizCat, 'after recovery, quizCats matches committed data with zero duplication');

      // 6. Newer save remains untouched on disk
      const newerBytes = JSON.stringify({ v: 7, future: 'keep' });
      const fNew = makeMemFixture();
      fNew.setRaw(newerBytes);
      const sNew = fNew.tab();
      assert.equal(sNew.newer, true);
      sNew.commitQuiz({ kind: 'quick', score: 1000, right: 5, total: 10, timer: 0, today: DATE, cats: { History: [3, 4] } });
      assert.equal(fNew.raw(), newerBytes, 'newer save untouched on disk');
      assert.deepEqual(sNew.quizCats().History, [3, 4], 'newer-save visit tracks in-memory quizCats');
    },
  },
  {
    name: 'W2-B13 Play Trail Game on all 9 solo postcards enters guarded setup, preserves save on Back/Cancel, and blocks stale two-tab replacement',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      await seedSavedTrip(t.page, 'Beth', 2);
      const savedBefore = await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
      assert.ok(savedBefore && JSON.parse(savedBefore).trail.round === 2, 'saved trip seeded');

      const modes = [
        { mode: 'quick', era: null, label: 'Quick 10', replay: true, copy: false, practice: false },
        ...ERA_IDS.map((era) => ({ mode: 'era', era, label: `Era:${era}`, replay: true, copy: false, practice: false })),
        { mode: 'daily', era: null, label: 'Daily counted', replay: false, copy: true, practice: false },
        { mode: 'daily', era: null, label: 'Daily practice', replay: false, copy: false, practice: true },
      ];

      for (const m of modes) {
        await finishQuiz(t.page, m.mode, { era: m.era, date: DATE, seed: 297 });
        await waitFor(t, (s) => s.scene === 'results', 4000, `${m.label} results`);

        // Verify Play Trail Game precedes .review in DOM and existing actions survive
        const card = await t.page.evaluate(() => {
          const actions = document.querySelector('#scene-results .results-actions');
          const review = document.querySelector('#scene-results .review');
          const playTrail = document.querySelector('#scene-results [data-act="goto"][data-arg="setup"]');
          const titleBtn = document.querySelector('#scene-results [data-act="goto"][data-arg="title"]');
          const replayBtn = document.querySelector('#scene-results [data-act="quick"], #scene-results [data-act="era-start"]');
          const copyBtn = document.querySelector('#scene-results [data-act="copy-share"]');
          const practiceNote = document.querySelector('#scene-results .practice');
          const beforeReview = !!(actions && review && (actions.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING));
          return {
            beforeReview,
            playTrailText: playTrail?.textContent?.trim(),
            hasTitle: !!titleBtn,
            hasReplay: !!replayBtn,
            hasCopy: !!copyBtn,
            hasPractice: !!practiceNote,
            reviewRows: review ? review.querySelectorAll('li').length : 0,
            rect: playTrail ? playTrail.getBoundingClientRect().toJSON() : null,
          };
        });
        assert.equal(card.beforeReview, true, `${m.label}: results-actions precedes .review`);
        assert.equal(card.playTrailText, 'Play Trail Game', `${m.label}: exact label`);
        assert.equal(card.hasTitle, true, `${m.label}: Title preserved`);
        assert.equal(card.hasReplay, m.replay, `${m.label}: replay availability`);
        assert.equal(card.hasCopy, m.copy, `${m.label}: Daily Copy availability`);
        assert.equal(card.hasPractice, m.practice, `${m.label}: practice marking`);
        assert.ok(card.reviewRows >= 7, `${m.label}: full review list preserved`);
        assert.ok(card.rect.width >= 44 && card.rect.height >= 44, `${m.label}: >= 44x44 box`);

        // One activation reaches Plan your trip (setup)
        await activate(t, '#scene-results [data-act="goto"][data-arg="setup"]');
        await waitFor(t, (s) => s.scene === 'setup', 4000, `${m.label} -> setup`);

        // Verify saved trip untouched simply by entering setup
        const afterSetup = await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
        assert.equal(JSON.parse(afterSetup).trail.round, 2, `${m.label}: trip intact in setup`);
        assert.equal(JSON.parse(afterSetup).trailGeneration, JSON.parse(savedBefore).trailGeneration, `${m.label}: trailGeneration intact`);

        // On representative modes (Quick, first Era, Daily counted, Daily practice): test Back return + guarded Cancel
        if (m.mode !== 'era' || m.era === 'frontier') {
          const quizCatBeforeBack = JSON.parse(afterSetup).quizCat;
          await activate(t, '#scene-setup [data-act="goto"][data-arg="results"]');
          await waitFor(t, (s) => s.scene === 'results', 4000, `${m.label} Back -> results`);
          const focusedKey = await t.page.evaluate(() => document.activeElement?.dataset?.key || null);
          assert.equal(focusedKey, 'goto:setup', `${m.label}: focus returned to Play Trail Game`);
          const afterBack = JSON.parse(await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY));
          assert.deepEqual(afterBack.quizCat, quizCatBeforeBack, `${m.label}: revisiting results does not duplicate quizCat`);

          // Re-enter setup and trigger guarded replacement -> Cancel
          await activate(t, '#scene-results [data-act="goto"][data-arg="setup"]');
          await waitFor(t, (s) => s.scene === 'setup', 4000, `${m.label} re-enter setup`);
          await activate(t, '#scene-setup [data-act="start-trail"]');
          await t.page.waitForSelector('#modal [data-act="confirm-no"]:visible', { timeout: 4000 });
          const promptText = await t.page.locator('#modal').textContent();
          assert.ok(promptText.includes('Beth') && promptText.includes('round 2'), `${m.label}: confirm identifies Beth round 2: ${promptText}`);
          assert.equal(await t.page.evaluate(() => document.activeElement?.dataset?.act), 'confirm-no', `${m.label}: Cancel focused`);
          await activate(t, '#modal [data-act="confirm-no"]');
          await t.page.waitForFunction(() => document.getElementById('modal').hidden, null, { timeout: 4000 });
          assert.equal(await t.page.evaluate(() => document.activeElement?.dataset?.act), 'start-trail', `${m.label}: focus returns to Start the trip`);
          const afterCancel = await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
          assert.equal(JSON.parse(afterCancel).trailGeneration, JSON.parse(savedBefore).trailGeneration, `${m.label}: trip intact after Cancel`);
        }
      }

      // W1-B09 coordination: concurrent second-tab trip change while replacement dialog is open from Play Trail Game
      const tabB = await t.page.context().newPage();
      try {
        await tabB.goto(t.page.url());
        await finishQuiz(t.page, 'quick', { seed: 301 });
        await waitFor(t, (s) => s.scene === 'results', 4000, 'quick results for 2-tab test');
        await activate(t, '#scene-results [data-act="goto"][data-arg="setup"]');
        await waitFor(t, (s) => s.scene === 'setup', 4000, 'setup for 2-tab test');
        await activate(t, '#scene-setup [data-act="start-trail"]');
        await t.page.waitForSelector('#modal [data-act="confirm-no"]:visible', { timeout: 4000 });

        // Tab B writes a new saved trip ("Scout", round 3)
        await seedSavedTrip(tabB, 'Scout', 3);
        const scoutBytes = await tabB.evaluate((k) => localStorage.getItem(k), SAVE_KEY);

        // Tab A confirms the STALE dialog (which was for Beth round 2)
        await activate(t, '#modal [data-act="confirm-yes"]');
        await t.page.waitForFunction(() => {
          const m = document.getElementById('modal');
          return !m.hidden && m.textContent.includes('Scout') && m.textContent.includes('round 3');
        }, null, { timeout: 4000 });
        assert.equal(await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY), scoutBytes, 'stale confirmation never overwrites Scout');
        assert.equal(await t.page.evaluate(() => document.activeElement?.dataset?.act), 'confirm-no', 're-prompt focuses Cancel');

        // Cancel and return to Title -> Continue resumes Scout round 3
        await activate(t, '#modal [data-act="confirm-no"]');
        await t.page.waitForFunction(() => document.getElementById('modal').hidden, null, { timeout: 4000 });
        await t.page.locator('#btn-home').click();
        await waitFor(t, (s) => s.scene === 'title', 4000, 'title after cancel');
        await activate(t, '#scene-title [data-act="continue-trail"]');
        await waitFor(t, (s) => s.scene === 'game', 4000, 'resumed Scout trip');
        const resumed = await t.state();
        assert.equal(resumed.trail.round, 3, 'resumed round 3');
        assert.equal(resumed.trail.players[0].name, 'Scout', 'resumed Scout');
      } finally {
        await tabB.close();
      }
    },
  },
  {
    name: 'W2-B13 Accuracy scope arithmetic, exclusions, Win->Record->Win return, audio cues, ceremony non-replay, and blocked storage',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      // Seed legacy v1 save: History 1/2 in Trail, NO quizCat, prior best.quick = 1500
      await t.page.evaluate((k) => {
        const legacy = {
          v: 1,
          settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true },
          best: { quick: 1500, era: {} },
          daily: { last: null, streak: 0, results: {} },
          trail: null,
          stats: { games: 1, wins: 0, byLevel: { easy: [0, 0], medium: [0, 1], hard: [0, 0] }, cat: { History: [1, 2] }, bestStreak: 1, stamps: 1, summits: 0, fastest: {}, stars: {} },
          ach: { 'first-stamp': '2026-11-12' },
          profile: { title: null, cover: null },
          journal: { row: '2026-11-12', bridge: '2026-11-12', central: '2026-11-12', oaklawn: '2026-11-12', lakes: '2026-11-12', ballfields: '2026-11-12', hollow: '2026-11-12', park: '2026-11-12' },
        };
        localStorage.setItem(k, JSON.stringify(legacy));
      }, SAVE_KEY);
      await t.reload();

      // Verify legacy save without quizzes: Trail only & All modes both show History 1/2 (no fabricated historical quiz counts)
      await activate(t, '#scene-title [data-act="goto"][data-arg="record"]');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record open');
      const readCat = (cat) => t.page.locator('.rec-cats li').filter({ hasText: cat }).innerText();
      assert.equal(await t.page.locator('[data-act=accuracy][data-arg=trail]').getAttribute('aria-pressed'), 'true', 'Trail only selected initially');
      assert.equal(await t.page.locator('[data-act=accuracy][data-arg=all]').getAttribute('aria-pressed'), 'false');
      assert.ok((await readCat('History')).includes('50%') && (await readCat('History')).includes('1/2'), 'legacy Trail only 1/2');
      await activate(t, '[data-act=accuracy][data-arg=all]');
      assert.ok((await readCat('History')).includes('50%') && (await readCat('History')).includes('1/2'), 'legacy All modes does not fabricate old Quick counts');
      await activate(t, '.record-card [data-act=goto][data-arg=title]');
      await waitFor(t, (s) => s.scene === 'title', 4000, 'back to title');
      assert.equal(await t.page.evaluate(() => document.activeElement?.dataset?.key), 'goto:record', 'focus returned to Trail Record on Title');

      // Complete counted Quick 10, Era Express, and counted Daily; tally exact bank categories
      const expectedQuiz = {};
      const addCats = (cats) => {
        for (const [c, p] of Object.entries(cats)) {
          const cur = expectedQuiz[c] || (expectedQuiz[c] = [0, 0]);
          cur[0] += p[0];
          cur[1] += p[1];
        }
      };
      addCats((await finishQuiz(t.page, 'quick', { seed: 401 })).cats);
      addCats((await finishQuiz(t.page, 'era', { era: 'roaring', seed: 402 })).cats);
      addCats((await finishQuiz(t.page, 'daily', { date: DATE, seed: 403 })).cats);

      // Practice Daily (same date) must add NOTHING
      const prac = await finishQuiz(t.page, 'daily', { date: DATE, seed: 404 });
      assert.equal(prac.state.quiz.practice, true, 'second Daily is practice');

      // Abandoned Quick 10 (3 answers then quit) must add NOTHING
      await t.page.evaluate(() => {
        const g = window.__game;
        g.newGame({ mode: 'quick', seed: 405 });
        for (let i = 0; i < 3; i++) { g.act('answer', 'correct'); g.act('continue'); }
      });
      await activate(t, '#scene-quiz [data-act="quiz-quit"]');
      await t.page.waitForSelector('#modal [data-act="confirm-yes"]:visible', { timeout: 4000 });
      await activate(t, '#modal [data-act="confirm-yes"]');
      await waitFor(t, (s) => s.scene === 'title', 4000, 'quit abandoned quiz');

      // Reload and verify raw pair arithmetic, non-color selected state, and audio cue hygiene
      await t.reload();
      await activate(t, '#scene-title [data-act="goto"][data-arg="record"]');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record after reload');

      assert.equal(await t.page.locator('[data-act=accuracy][data-arg=trail]').getAttribute('aria-pressed'), 'true', 'Trail only opens by default after reload');
      assert.ok((await readCat('History')).includes('50%') && (await readCat('History')).includes('1/2'), 'Trail only stays 1/2');

      // Sound on: duplicate click on already-selected Trail only emits 0 cues; switching to All modes emits 1 click cue
      const clicksBefore = await t.page.evaluate(() => window.__game.getState().audio.log.filter((e) => e.name === 'click').length);
      await activate(t, '[data-act=accuracy][data-arg=trail]');
      const clicksAfterDup = await t.page.evaluate(() => window.__game.getState().audio.log.filter((e) => e.name === 'click').length);
      assert.equal(clicksAfterDup, clicksBefore, 'duplicate scope tap emits zero extra cues');

      await activate(t, '[data-act=accuracy][data-arg=all]');
      const clicksAfterSwitch = await t.page.evaluate(() => window.__game.getState().audio.log.filter((e) => e.name === 'click').length);
      assert.equal(clicksAfterSwitch, clicksBefore + 1, 'accepted scope toggle emits single paper tap');

      // Non-color selected state on All modes
      const decoAll = await t.page.locator('[data-act=accuracy][data-arg=all]').evaluate((el) => ({
        pressed: el.getAttribute('aria-pressed'),
        deco: getComputedStyle(el).textDecorationLine,
      }));
      assert.equal(decoAll.pressed, 'true');
      assert.ok(decoAll.deco.includes('underline'), 'selected scope has non-color underline');

      // Verify EVERY category in All modes matches exact raw sums (Trail + counted Quizzes)
      const savedData = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.deepEqual(savedData.quizCat, expectedQuiz, 'persisted quizCat matches exact counted runs');
      for (const [cat, qPair] of Object.entries(expectedQuiz)) {
        const tPair = savedData.stats.cat[cat] || [0, 0];
        const r = tPair[0] + qPair[0], n = tPair[1] + qPair[1];
        const pctStr = Math.round((100 * r) / n) + '%';
        const txt = await readCat(cat);
        assert.ok(txt.includes(pctStr) && txt.includes(`${r}/${n}`), `${cat}: expected ${pctStr} ${r}/${n}, got ${txt}`);
      }

      // Toggle back to Trail only with sound OFF -> restores 1/2 and emits 0 audio cues
      await t.page.evaluate(() => window.__game.setState({ settings: { sound: false } }));
      const playedMutedBefore = await t.page.evaluate(() => window.__game.getState().audio.played);
      await activate(t, '[data-act=accuracy][data-arg=trail]');
      const playedMutedAfter = await t.page.evaluate(() => window.__game.getState().audio.played);
      assert.equal(playedMutedAfter, playedMutedBefore, 'sound off emits zero cues on scope toggle');
      assert.ok((await readCat('History')).includes('50%') && (await readCat('History')).includes('1/2'), 'Trail only restored to 1/2');
      assert.equal((await t.state()).ui.ceremony, false, 'ceremony does not replay on toggle');

      // Win -> Open the Trail record -> Back (and Escape) returns to Win, NOT Title; AI answers excluded
      await soloGame(t, {
        seed: 297,
        target: 4,
        players: [{ kind: 'human', name: 'Ada' }, { kind: 'ai', level: 'hard' }],
        settings: { motion: 'reduced', timer: 0, seenCoach: true },
      });
      await t.game('setState', {
        trail: {
          players: [
            { stamps: ['History', 'Entertainment', 'Sports', 'People'], catStats: { History: [1, 1] } },
            { catStats: { History: [5, 5], Sports: [4, 4] } },
          ],
        },
      });
      await moveTo(t, 68, 1, 69);
      for (const op of ['continue', 'answer', 'continue']) await t.game('act', op, 'correct');
      await waitFor(t, (s) => s.scene === 'win', 4000, 'human win scene');

      // Verify AI catStats (5/5 History, 4/4 Sports) were NOT added to stats.cat (only human Ada's History + Summit)
      const afterWin = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.ok((afterWin.stats.cat.Sports?.[1] || 0) === 0, 'AI Sports answers excluded from human Trail stats.cat');

      await activate(t, '#scene-win [data-act="goto"][data-arg="record"]');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record from win');
      assert.equal(await t.page.locator('[data-act=accuracy][data-arg=trail]').getAttribute('aria-pressed'), 'true', 'record from win opens on Trail only');
      await activate(t, '[data-act=accuracy][data-arg=all]');
      await activate(t, '[data-act=accuracy][data-arg=trail]');
      await activate(t, '.record-card [data-act=goto][data-arg=win]');
      await waitFor(t, (s) => s.scene === 'win', 4000, 'Back from Record returns to Win');
      assert.equal(await t.page.evaluate(() => document.activeElement?.dataset?.key), 'goto:record', 'focus restored to Open the Trail record on Win');

      // Escape from Record opened from Win also returns to Win
      await activate(t, '#scene-win [data-act="goto"][data-arg="record"]');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record from win (Escape check)');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.scene === 'win', 4000, 'Escape from Record returns to Win');

      // Storage denied in live browser: completed Quick + counted Daily appear in All modes, practice excluded
      await t.page.addInitScript(() => {
        const deny = () => { throw new Error('blocked'); };
        Storage.prototype.getItem = deny;
        Storage.prototype.setItem = deny;
      });
      await t.reload();
      const deniedQuick = await finishQuiz(t.page, 'quick', { seed: 410 });
      const deniedDaily = await finishQuiz(t.page, 'daily', { date: DATE, seed: 411 });
      const deniedPrac = await finishQuiz(t.page, 'daily', { date: DATE, seed: 412 });
      assert.equal(deniedDaily.state.quiz.practice, false, 'first Daily in denied visit counts');
      assert.equal(deniedPrac.state.quiz.practice, true, 'second Daily in denied visit is practice');
      await activate(t, '#scene-results [data-act="goto"][data-arg="title"]');
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title under denied storage');
      await activate(t, '#scene-title [data-act="goto"][data-arg="record"]');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record under denied storage');
      assert.ok((await t.page.locator('.rec-cats .cat-v small').allTextContents()).every((x) => x.includes('no answers')), 'Trail only empty under denied storage');
      await activate(t, '[data-act=accuracy][data-arg=all]');
      const combinedDenied = {};
      for (const bag of [deniedQuick.cats, deniedDaily.cats]) {
        for (const [c, p] of Object.entries(bag)) {
          const cur = combinedDenied[c] || (combinedDenied[c] = [0, 0]);
          cur[0] += p[0]; cur[1] += p[1];
        }
      }
      for (const [cat, p] of Object.entries(combinedDenied)) {
        const txt = await readCat(cat);
        assert.ok(txt.includes(`${p[0]}/${p[1]}`), `denied storage All modes ${cat}: expected ${p[0]}/${p[1]}, got ${txt}`);
      }
    },
  },
  {
    name: 'W2-B13 / W1-B04 w3s2-postcard-actions: 4.5:1 text, 3:1 focus, 44px boxes, Android edges, rotation, 320-430px & 130% text',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const checkControls = async (selectors, label, { android = false } = {}) => {
        const res = await t.page.evaluate(({ selectors, android }) => {
          const toRgb = (str) => {
            const c = document.createElement('canvas'); c.width = c.height = 1;
            const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = str; ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data];
          };
          const relLum = ([r, g, b]) => {
            const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const ratio = (a, b) => { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
          const solidBg = (el) => {
            let cur = el;
            while (cur) {
              const cs = getComputedStyle(cur);
              if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) {
                const m = cs.backgroundImage.match(/rgb\([^)]+\)/g);
                if (m && m.length) return toRgb(m[Math.floor(m.length / 2)]);
              }
              const bg = toRgb(cs.backgroundColor);
              if (bg[3] > 200) return bg;
              cur = cur.parentElement;
            }
            return toRgb(getComputedStyle(document.body).backgroundColor);
          };
          const vw = window.innerWidth;
          const out = [];
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const fg = toRgb(cs.color);
            const bg = solidBg(el);
            const textContrast = ratio(fg, bg);
            // Focus ring contrast: focus-ink vs focus-paper and vs page surface
            const rootCs = getComputedStyle(document.body);
            const focusInk = toRgb(rootCs.getPropertyValue('--focus-ink').trim() || '#14203b');
            const focusPaper = toRgb(rootCs.getPropertyValue('--focus-paper').trim() || '#fffcf1');
            const focusContrast = Math.min(ratio(focusInk, focusPaper), ratio(focusInk, solidBg(el.closest('.page-card') || document.body)));
            out.push({
              sel,
              text: el.textContent.trim(),
              w: Math.round(r.width * 10) / 10,
              h: Math.round(r.height * 10) / 10,
              left: Math.round(r.left * 10) / 10,
              rightGap: Math.round((vw - r.right) * 10) / 10,
              textContrast: Math.round(textContrast * 100) / 100,
              focusContrast: Math.round(focusContrast * 100) / 100,
              overflowX: el.scrollWidth > el.clientWidth + 1,
            });
          }
          const page = document.querySelector('.page:not([hidden])');
          return {
            controls: out,
            pageOverflowX: page ? page.scrollWidth > page.clientWidth + 1 : false,
            android,
          };
        }, { selectors, android });

        assert.equal(res.pageOverflowX, false, `${label}: zero horizontal page overflow`);
        assert.equal(res.controls.length, selectors.length, `${label}: all expected controls present`);
        for (const c of res.controls) {
          assert.ok(c.w >= 44 && c.h >= 44, `${label} ${c.text}: box ${c.w}x${c.h} < 44`);
          assert.ok(c.textContrast >= 4.5, `${label} ${c.text}: text contrast ${c.textContrast} < 4.5`);
          assert.ok(c.focusContrast >= 3.0, `${label} ${c.text}: focus contrast ${c.focusContrast} < 3.0`);
          if (android) {
            assert.ok(c.left >= 24 && c.rightGap >= 24, `${label} ${c.text}: Android edge clearance left=${c.left} rightGap=${c.rightGap}`);
          }
        }
        return res;
      };

      const configs = t.viewport === 'desktop'
        ? [
          { w: 1280, h: 800, theme: 'light', scale: 1, android: false, tag: 'desktop-light' },
          { w: 1280, h: 800, theme: 'dark', scale: 1.3, android: false, tag: 'desktop-dark-130' },
        ]
        : [
          { w: 320, h: 568, theme: 'light', scale: 1.3, android: true, tag: '320-light-130-android' },
          { w: 390, h: 844, theme: 'dark', scale: 1, android: false, tag: '390-dark' },
          { w: 430, h: 932, theme: 'light', scale: 1.15, android: true, tag: '430-light-115-android' },
          { w: 568, h: 320, theme: 'light', scale: 1, android: false, tag: '568x320-landscape' },
        ];

      for (const cfg of configs) {
        await t.page.setViewportSize({ width: cfg.w, height: cfg.h });
        await t.page.evaluate(({ theme, scale, android }) => {
          document.documentElement.classList.toggle('android', android);
          document.documentElement.style.setProperty('--edge-guard', android ? '24px' : '0px');
          window.__game.setState({ settings: { theme, textScale: scale, motion: 'reduced', timer: 0, seenCoach: true } });
        }, cfg);

        await finishQuiz(t.page, 'quick', { seed: 297 });
        await waitFor(t, (s) => s.scene === 'results', 4000, `${cfg.tag} quick results`);
        const quickRes = await checkControls([
          '#scene-results [data-act="goto"][data-arg="title"]',
          '#scene-results [data-act="goto"][data-arg="setup"]',
          '#scene-results [data-act="quick"]',
        ], `${cfg.tag} Quick`, { android: cfg.android });
        t.log(`${cfg.tag} Quick:`, JSON.stringify(quickRes.controls));
        if (cfg.tag === 'desktop-light' || cfg.tag === '320-light-130-android' || cfg.tag === '390-dark') {
          await t.shot(`w2b13-results-${cfg.tag}`, { wait: false });
        }

        // Also check Record Accuracy by category controls
        await activate(t, '#scene-results [data-act="goto"][data-arg="title"]');
        await waitFor(t, (s) => s.scene === 'title', 4000, `${cfg.tag} title`);
        await activate(t, '#scene-title [data-act="goto"][data-arg="record"]');
        await waitFor(t, (s) => s.scene === 'record', 4000, `${cfg.tag} record`);
        await t.page.locator('.rec-scope').scrollIntoViewIfNeeded();
        const recRes = await checkControls([
          '[data-act="accuracy"][data-arg="all"]',
          '[data-act="accuracy"][data-arg="trail"]',
        ], `${cfg.tag} Record scope`, { android: cfg.android });
        t.log(`${cfg.tag} Record:`, JSON.stringify(recRes.controls));
        if (cfg.tag === 'desktop-light' || cfg.tag === '320-light-130-android' || cfg.tag === '390-dark') {
          await t.shot(`w2b13-record-${cfg.tag}`, { wait: false });
        }
      }
    },
  },
];
