import assert from 'node:assert/strict';
import { createSaveStore, dailyHistory, dailyTaken, liveStreak } from '../src/js/save.js';
import { soloGame } from './helpers.mjs';

const today = '2026-03-02', zero = '2026-03-01', reserved = '2026-02-28';
const damaged = () => ({
  started: { [reserved]: true, '2026-02-29': true },
  results: {
    '2024-02-29': { score: 900, right: 6, marks: '1111110' },
    [zero]: { score: 0, right: 0, marks: '0000000' },
    '2026-02-29': { score: 999, right: 7 },
    '2026-99-99': { score: 999, right: 7 },
  },
  last: '2026-99-99', streak: 44,
});
function fixture(daily) {
  let text = JSON.stringify({ v: 1, daily });
  const store = createSaveStore({ storage: () => ({ getItem: () => text, setItem: (_, v) => { text = v; } }) });
  store.load();
  return store;
}
async function finish(t) {
  await t.page.click('[data-act=daily]:visible');
  t.equal((await t.state()).scene, 'quiz');
  for (let i = 0; i < 7; ++i) {
    await t.game('act', 'answer', 'correct');
    await t.game('act', 'continue');
  }
  t.equal((await t.state()).scene, 'results');
  t.equal(await t.page.locator('#share:visible').count(), 1, 'counted finish');
}
const open = async t => {
  await t.page.click('[data-arg=record]:visible');
  await t.page.waitForSelector('.daily-cal', { timeout: 4000 });
};
const back = t => t.page.click('.record-card [data-arg=title]');
export const tests = [
  { name: 'B07 history counts real dates and never normalizes an invalid day', node: true, run() {
    const h = dailyHistory(damaged(), today);
    assert.deepEqual([h.played, h.best, h.right, h.total], [2, 1, 6, 14]);
    assert.equal(h.calendar.at(-3).started, true);
    assert.equal(h.calendar.at(-2).right, 0);
    assert.equal(h.calendar.at(-1).right, null);
    for (const day of ['2026-02-29', '1900-02-29', '2026-04-31', '2026-99-99', 'junk']) {
      assert.deepEqual(dailyHistory(damaged(), day).calendar, []);
      assert.equal(liveStreak({ last: day, streak: 5 }, day), 0);
    }
    assert.equal(dailyHistory({}, '2000-03-01').calendar.at(-2).date, '2000-02-29');
  } },
  { name: 'B07 invalid locks cannot evict real starts or settle a result', node: true, run() {
    const daily = damaged();
    for (let i = 10; i < 50; i++) daily.started['2999-99-' + i] = true;
    const s = fixture(daily);
    assert.deepEqual(s.data.daily.started, { [reserved]: true });
    assert.equal(dailyTaken(s.data.daily, reserved), true);
    assert.equal(dailyTaken(s.data.daily, '2026-02-29'), false);
    s.commitDailyStart('2100-02-29');
    s.commitQuiz({ kind: 'daily', date: '2026-04-31', score: 5 });
    assert.deepEqual(s.data.daily.started, { [reserved]: true });
    assert.deepEqual(s.data.daily.results, daily.results);
  } },
  { name: 'B07 settlement ignores an impossible latest day and preserves prior results', node: true, run() {
    const s = fixture(damaged());
    const initial = liveStreak(s.data.daily, today);
    s.commitDailyStart(today);
    for (const score of [350, 700]) s.commitQuiz({ kind: 'daily', date: today, score, right: 3, marks: '1110000' });
    const { last, streak, results } = s.data.daily;
    assert.equal(initial, 1);
    assert.deepEqual([last, streak, results[today].score], [today, 2, 350]);
    for (const [date, row] of Object.entries(damaged().results)) assert.deepEqual(results[date], row);
  } },
  { name: 'B07 damaged history keeps Record, journal, Back and the next Daily usable',
    initScript: () => { window.__TEST_DATE__ = '2026-03-02'; },
    async run(t) {
      await soloGame(t);
      const read = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1')));
      const before = { ...await read(), daily: damaged(), journal: { row: reserved }, best: { quick: 450, era: { roaring: 500 } } };
      t.expect(!!before.trail, 'a real saved trip');
      before.settings.timer = 0;
      await t.page.evaluate(data => localStorage.setItem('hs-trivia-v1', JSON.stringify(data)), before);
      await t.reload();
      await open(t);
      const cal = t.page.locator('.daily-cal');
      await cal.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await t.shot('b07-recovery');
      t.expect(/invalid/i.test(await t.page.locator('.record-card [role=status]').first().innerText({ timeout: 2500 })), 'recovery notice');
      const labels = await cal.locator('li').evaluateAll(ls => ls.slice(-3).map(li => li.ariaLabel));
      t.equal(labels, ['Feb 28: started, no result', 'Mar 1: 0 of 7 right', 'Mar 2 (today): not played']);
      await t.page.click('.jfacts-btn[data-arg=row]');
      t.equal(await t.page.locator('.jfacts-btn[data-arg=row]').getAttribute('aria-expanded'), 'true');
      await back(t);
      await finish(t);
      await t.reload();
      const after = await read();
      for (const k of ['trail', 'asked', 'rng', 'journal', 'best']) t.equal(after[k], before[k], k);
      t.equal(after.daily.started[reserved], true);
      t.equal(after.daily.results[today].right, 7);
      t.equal(after.daily.streak, 2);
      t.log(JSON.stringify({ before: before.daily, after: after.daily, labels }));
      await open(t);
      t.equal(await cal.locator('li.on').count(), 2);
      await back(t);
      t.expect(/practice/i.test(await t.page.locator('[data-act=daily]:visible').innerText()), 'no second counted run');
    } },
  { name: 'B07 newer history remains byte intact through Record, Daily and reload',
    initScript: () => { window.__TEST_DATE__ = '2026-03-02'; },
    async run(t) {
      const bytes = JSON.stringify({ v: 70, daily: damaged(), future: 'untouched' }, null, 2);
      await t.page.evaluate(raw => { localStorage.setItem('hs-trivia-v1', raw); localStorage.setItem('hs-trivia-v1.bad', 'original backup'); }, bytes);
      await t.reload();
      await open(t);
      t.equal(await t.page.locator('.daily-cal li.on').count(), 0);
      await back(t);
      await finish(t);
      await t.reload();
      t.equal(await t.page.evaluate(() => ['hs-trivia-v1', 'hs-trivia-v1.bad'].map(k => localStorage.getItem(k))), [bytes, 'original backup']);
    } },
];
