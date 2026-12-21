// W4-B05 (W5-P-N03 / w5p-daily-calendar-status):
// Distinguish untouched, started-without-result, and completed zero-right Daily calendar cells
// visually (including grayscale & dark mode) and by accessible name; align Title & Record
// (including visit locks under denied storage); keep reservations & practice out of totals/streaks.
import assert from 'node:assert/strict';
import { createSaveStore, dailyHistory, dailyTaken, liveStreak } from '../src/js/save.js';
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const TODAY = '2026-12-12';
const STARTED_PAST = '2026-12-11';
const ZERO_DAY = '2026-12-10';
const UNTOUCHED = '2026-12-09';

const seedThreeStates = () => {
  const payload = {
    v: 1,
    settings: { timer: 0, motion: 'reduced', seenCoach: true, theme: 'light' },
    daily: {
      last: ZERO_DAY,
      streak: 1,
      started: { [STARTED_PAST]: true, [TODAY]: true },
      claims: { [STARTED_PAST]: 'c-past', [TODAY]: 'c-today' },
      results: { [ZERO_DAY]: { score: 0, right: 0, marks: '0000000' } },
    },
  };
  const fn = () => {};
  fn.toString = () => `() => {
    window.__TEST_DATE__ = ${JSON.stringify(TODAY)};
    if (!sessionStorage.getItem('w4b05_seeded')) {
      sessionStorage.setItem('w4b05_seeded', '1');
      localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify(payload))});
    }
  }`;
  return fn;
};

const readSave = (page) => page.evaluate((k) => {
  const raw = localStorage.getItem(k);
  return raw ? JSON.parse(raw) : null;
}, SAVE_KEY);

async function inspectRecord(page) {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll('.daily-cal li')].map((li) => {
      const cs = getComputedStyle(li);
      const b = li.querySelector('b');
      const sp = li.querySelector('span');
      const bar = li.querySelector('i');
      return {
        cls: li.className.trim(),
        on: li.classList.contains('on'),
        started: li.classList.contains('started'),
        today: li.classList.contains('today'),
        label: li.getAttribute('aria-label'),
        day: b ? b.textContent.trim() : '',
        mark: sp ? sp.textContent.trim() : '',
        hasBar: !!bar,
        barWidth: bar ? bar.style.width : null,
        bgImage: cs.backgroundImage,
        bgColor: cs.backgroundColor,
        borderStyle: cs.borderTopStyle,
        dayWeight: b ? Number(getComputedStyle(b).fontWeight) : 0,
        markWeight: sp ? Number(getComputedStyle(sp).fontWeight) : 0,
      };
    });
    const rows = Object.fromEntries(
      [...document.querySelectorAll('.rec-list li')].map((li) => [
        li.querySelector('span')?.textContent?.trim() || '',
        li.querySelector('strong')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      ]),
    );
    const calHint = document.querySelector('.daily-cal + p.hint')?.textContent?.trim() || '';
    return { cells, rows, calHint };
  });
}

async function openRecord(t) {
  const btn = t.page.locator('#scene-title [data-act="goto"][data-arg="record"]');
  await btn.scrollIntoViewIfNeeded();
  if (t.viewport === 'mobile') await btn.tap(); else await btn.click();
  await t.page.waitForSelector('.daily-cal', { timeout: 4000 });
}

async function backToTitle(t) {
  const btn = t.page.locator('.record-card [data-act="goto"][data-arg="title"]');
  await btn.scrollIntoViewIfNeeded();
  if (t.viewport === 'mobile') await btn.tap(); else await btn.click();
  await waitFor(t, (s) => s.scene === 'title', 4000, 'returned to Title');
}

export const tests = [
  {
    name: 'W5-P-N03 dailyHistory separates untouched, started-no-result, and completed zero without inflating totals or inferring expired dates',
    node: true,
    run() {
      const daily = {
        last: ZERO_DAY,
        streak: 1,
        started: { [STARTED_PAST]: true, [TODAY]: true },
        results: {
          [ZERO_DAY]: { score: 0, right: 0, marks: '0000000' },
          '2026-12-05': 'corrupt-non-object',
        },
      };
      const h = dailyHistory(daily, TODAY);
      assert.equal(h.calendar.length, 28);
      assert.equal(h.played, 1, 'only completed results count as played');
      assert.equal(h.best, 1, 'completed 0-right counts for best run');
      assert.equal(h.right, 0);
      assert.equal(h.total, 7, 'started dates add 0 questions to total');
      assert.equal(liveStreak(daily, TODAY), 0, 'started dates do not keep streak alive');

      const byDate = Object.fromEntries(h.calendar.map((c) => [c.date, c]));
      assert.deepEqual(byDate[UNTOUCHED], { date: UNTOUCHED, right: null, total: null, started: false });
      assert.deepEqual(byDate[ZERO_DAY], { date: ZERO_DAY, right: 0, total: 7 });
      assert.deepEqual(byDate[STARTED_PAST], { date: STARTED_PAST, right: null, total: null, started: true });
      assert.deepEqual(byDate[TODAY], { date: TODAY, right: null, total: null, started: true });
      assert.equal(byDate['2026-12-05'].started, false, 'corrupt non-object result is not falsely flagged as started');
      assert.equal(dailyTaken(daily, '2026-12-05'), false, 'corrupt non-object result is not taken');
      assert.equal(byDate['2026-11-15'].started, false, 'unretained older date is never inferred as started');

      // Visit-locked date under denied storage survives disk refresh via store.dailyUsed
      let disk = JSON.stringify({ v: 1, settings: { sound: true }, daily: { last: null, streak: 0, results: {} } });
      let failWrite = true;
      const store = createSaveStore({
        storage: () => ({
          getItem: () => disk,
          setItem: (_, v) => { if (failWrite) throw new Error('denied'); disk = v; },
        }),
      });
      store.load();
      const claim = store.commitDailyStart(TODAY);
      assert.equal(claim.status, 'visit');
      assert.equal(store.dailyUsed(TODAY), true);
      failWrite = false;
      store.updateSettings({ sound: false });
      assert.equal(store.data.daily.started?.[TODAY], undefined, 'disk refresh dropped unpersisted started flag');
      assert.equal(store.dailyUsed(TODAY), true, 'visit lock outlives disk refresh');
      const hVisit = dailyHistory(store.data.daily, TODAY, store.dailyUsed);
      assert.equal(hVisit.calendar.at(-1).started, true, 'dailyHistory with store.dailyUsed preserves visit-locked status');
      assert.equal(hVisit.played, 0, 'visit lock never counts as played');
    },
  },
  {
    name: 'W5-P-N03 Trail Record distinguishes untouched, started-no-result, and completed zero in grayscale & accessible names and stays invariant after practice replay',
    initScript: seedThreeStates(),
    async run(t) {
      // 1) Title agrees with started-today practice-only status and 0 live streak
      const titleBefore = await t.page.evaluate(() => ({
        dailyText: document.querySelector('#scene-title [data-act="daily"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
        dailyPractice: document.querySelector('#scene-title [data-act="daily"]')?.getAttribute('data-daily-practice'),
        foot: document.querySelector('#scene-title .foot')?.textContent?.trim() || '',
      }));
      assert.match(titleBefore.dailyText, /started today.*replay is practice/i, 'Title promises practice only: ' + titleBefore.dailyText);
      assert.equal(titleBefore.dailyPractice, '1');
      assert.match(titleBefore.foot, /Daily streak:\s*0\b/, 'Title streak excludes started days: ' + titleBefore.foot);

      const saveBefore = await readSave(t.page);

      // 2) Open Trail Record and inspect the 3 statuses + today-started
      await openRecord(t);
      const recBefore = await inspectRecord(t.page);
      assert.equal(recBefore.cells.length, 28);
      const untouched = recBefore.cells[24];   // Dec 9
      const zeroDone = recBefore.cells[25];    // Dec 10
      const startedPast = recBefore.cells[26]; // Dec 11
      const startedToday = recBefore.cells[27];// Dec 12

      // Accessible names
      assert.equal(untouched.label, 'Dec 9: not played');
      assert.equal(zeroDone.label, 'Dec 10: 0 of 7 right');
      assert.equal(startedPast.label, 'Dec 11: started, no result');
      assert.equal(startedToday.label, 'Dec 12 (today): started, no result, practice only');

      // Semantic classes & compact non-color text marks
      assert.deepEqual([untouched.on, untouched.started, untouched.mark, untouched.hasBar], [false, false, '', false]);
      assert.deepEqual([zeroDone.on, zeroDone.started, zeroDone.mark, zeroDone.hasBar, zeroDone.barWidth], [true, false, '0', true, '0%']);
      assert.deepEqual([startedPast.on, startedPast.started, startedPast.mark, startedPast.hasBar], [false, true, '—', false]);
      assert.deepEqual([startedToday.on, startedToday.started, startedToday.today, startedToday.mark, startedToday.hasBar], [false, true, true, '—', false]);

      // Grayscale-safe non-color surface/border/weight differentiation
      assert.equal(untouched.bgImage, 'none', 'untouched has plain surface');
      assert.equal(zeroDone.bgImage, 'none', 'completed zero has solid paper fill, not hatch');
      assert.notEqual(zeroDone.bgColor, untouched.bgColor, 'completed zero fill contrasts with untouched');
      assert.ok(zeroDone.dayWeight >= 800 && untouched.dayWeight < zeroDone.dayWeight, 'completed day number is heavier');
      assert.match(startedPast.bgImage, /repeating-linear-gradient/i, 'started past cell has hatched non-color texture');
      assert.equal(startedPast.borderStyle, 'dotted', 'started past cell has dotted border distinct from untouched solid');
      assert.ok(startedPast.markWeight >= 700, 'started dash is bold');
      assert.match(startedToday.bgImage, /repeating-linear-gradient/i, 'started today cell keeps hatched texture');
      assert.equal(startedToday.borderStyle, 'dashed', 'started today keeps dashed today outline');
      assert.match(recBefore.calHint, /dash means you started without a result \(practice only\)/i, 'calendar legend explains dash: ' + recBefore.calHint);

      // Summary totals count ONLY completed results (the single 0/7 day)
      assert.equal(recBefore.rows['Daily Challenge streak'], '0');
      assert.equal(recBefore.rows['Best Daily streak'], '1');
      assert.equal(recBefore.rows['Daily Challenges played'], '1');
      assert.equal(recBefore.rows['Daily answers right'], '0% 0/7');

      // Capture color and grayscale screenshots (Light + Dark) for visual verification
      await t.page.locator('.daily-cal').scrollIntoViewIfNeeded();
      await t.shot('w4b05-cal-light', { wait: false });
      await t.page.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
      await t.shot('w4b05-cal-light-gray', { wait: false });
      await t.page.evaluate(() => { document.documentElement.style.filter = ''; document.body.dataset.theme = 'dark'; });
      await t.shot('w4b05-cal-dark-gray-off', { wait: false });
      await t.page.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
      await t.shot('w4b05-cal-dark-gray', { wait: false });
      await t.page.evaluate(() => { document.documentElement.style.filter = ''; document.body.dataset.theme = 'light'; });

      // 3) Return to Title and run a full 7/7 practice replay of today's Daily
      await backToTitle(t);
      const dailyBtn = t.page.locator('#scene-title [data-act="daily"]');
      await dailyBtn.scrollIntoViewIfNeeded();
      if (t.viewport === 'mobile') await dailyBtn.tap(); else await dailyBtn.click();
      const qzStart = await waitFor(t, (s) => s.scene === 'quiz', 4000, 'practice Daily started');
      assert.equal(qzStart.quiz.kind, 'daily');
      assert.equal(qzStart.quiz.date, TODAY);
      assert.equal(qzStart.quiz.practice, true, 'replay of started today is practice');

      await t.page.evaluate(() => {
        for (let i = 0; i < 7; i++) {
          window.__game.act('answer', 'correct');
          window.__game.act('continue');
        }
      });
      await waitFor(t, (s) => s.scene === 'results', 4000, 'practice Daily finished');
      const resInfo = await t.page.evaluate(() => ({
        practice: !!document.querySelector('#scene-results .practice'),
        share: document.querySelectorAll('#share').length,
      }));
      assert.equal(resInfo.practice, true, 'results confirm practice');
      assert.equal(resInfo.share, 0, 'practice replay has no counted share block');

      // 4) Return to Title -> Record and verify save, totals, labels & cells are completely unchanged
      const titleBtn = t.page.locator('#scene-results [data-act="goto"][data-arg="title"]');
      await titleBtn.scrollIntoViewIfNeeded();
      if (t.viewport === 'mobile') await titleBtn.tap(); else await titleBtn.click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'back on Title after practice');

      const saveAfter = await readSave(t.page);
      assert.deepEqual(saveAfter.daily, saveBefore.daily, 'practice replay writes zero changes to daily save');
      assert.deepEqual(saveAfter.quizCat, saveBefore.quizCat, 'practice replay writes zero changes to quizCat');

      await openRecord(t);
      const recAfter = await inspectRecord(t.page);
      assert.deepEqual(recAfter.rows, recBefore.rows, 'Record totals unchanged after practice replay');
      assert.deepEqual(recAfter.cells.slice(-4), recBefore.cells.slice(-4), 'calendar cells & accessible labels unchanged after practice replay');
      assert.equal(recAfter.calHint, recBefore.calHint);

      t.log(JSON.stringify({ viewport: t.viewport, titleBefore, rows: recAfter.rows, tail: recAfter.cells.slice(-4) }));
    },
  },
  {
    name: 'W5-P-N03 live Daily forfeit and denied-storage visit lock keep Title and Record synchronized',
    initScript: () => { window.__TEST_DATE__ = '2026-12-15'; },
    async run(t) {
      // Fresh day starts untouched in Record
      await openRecord(t);
      const initial = await inspectRecord(t.page);
      assert.equal(initial.cells[27].label, 'Dec 15 (today): not played');
      assert.equal(initial.cells[27].started, false);
      assert.equal(initial.cells[27].on, false);
      assert.equal(initial.rows['Daily Challenges played'], '0');
      assert.equal(initial.rows['Daily answers right'], '—');
      assert.doesNotMatch(initial.calHint, /dash means/i, 'no dash legend when no started-only cells');
      await backToTitle(t);

      // Start counted Daily and forfeit on Q1
      const dailyBtn = t.page.locator('#scene-title [data-act="daily"]');
      await dailyBtn.scrollIntoViewIfNeeded();
      if (t.viewport === 'mobile') await dailyBtn.tap(); else await dailyBtn.click();
      await waitFor(t, (s) => s.scene === 'quiz', 4000, 'counted Daily started');
      await t.page.keyboard.press('Escape');
      await t.page.locator('#modal [data-act="confirm-yes"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'forfeited to Title');

      const titleAfterForfeit = await t.page.locator('#scene-title [data-act="daily"]').innerText();
      assert.match(titleAfterForfeit, /started today.*replay is practice/i);

      await openRecord(t);
      const afterForfeit = await inspectRecord(t.page);
      assert.equal(afterForfeit.cells[27].label, 'Dec 15 (today): started, no result, practice only');
      assert.equal(afterForfeit.cells[27].started, true);
      assert.equal(afterForfeit.cells[27].on, false);
      assert.equal(afterForfeit.cells[27].mark, '—');
      assert.equal(afterForfeit.rows['Daily Challenges played'], '0');
      assert.equal(afterForfeit.rows['Daily Challenge streak'], '0');
      assert.equal(afterForfeit.rows['Daily answers right'], '—');
      await backToTitle(t);

      // Next day under denied storage: start & forfeit -> restore storage -> toggle Sound (refreshes store.data from disk) -> Record & Title still agree
      await t.page.evaluate(() => {
        window.__TEST_DATE__ = '2026-12-16';
        const orig = Storage.prototype.setItem;
        window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
        Storage.prototype.setItem = () => { throw new Error('quota denied'); };
        window.__game.scene('title');
      });
      await dailyBtn.scrollIntoViewIfNeeded();
      if (t.viewport === 'mobile') await dailyBtn.tap(); else await dailyBtn.click();
      await waitFor(t, (s) => s.scene === 'quiz', 4000, 'visit-locked Daily started');
      await t.page.keyboard.press('Escape');
      await t.page.locator('#modal [data-act="confirm-yes"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'forfeited visit-locked Daily');

      // Restore storage and trigger a preference write so store.data reloads from disk (without 2026-12-16 in daily.started)
      await t.page.evaluate(() => { window.__restoreSetItem?.(); });
      await t.page.click('#btn-sound');
      const titleVisit = await t.page.locator('#scene-title [data-act="daily"]').innerText();
      assert.match(titleVisit, /started today.*replay is practice/i, 'Title keeps visit-locked practice status after preference refresh');

      await openRecord(t);
      const afterVisitRefresh = await inspectRecord(t.page);
      assert.equal(afterVisitRefresh.cells[27].label, 'Dec 16 (today): started, no result, practice only');
      assert.equal(afterVisitRefresh.cells[27].started, true);
      assert.equal(afterVisitRefresh.cells[27].mark, '—');
      assert.equal(afterVisitRefresh.rows['Daily Challenges played'], '0');

      t.log(JSON.stringify({ viewport: t.viewport, afterForfeit: afterForfeit.cells[27], afterVisitRefresh: afterVisitRefresh.cells[27] }));
    },
  },
];
