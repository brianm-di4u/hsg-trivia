// WF-7 Wave 12 Batch W12-B08 regression test for W6-P-N02:
// Verifies Daily Challenge #scene-results renders liveStreak(daily, qz.date) when saved
// and computes today's unsaved run streak (1 on expired prior streak, prev + 1 on yesterday's
// live streak) annotated as "(not saved)" when Storage.prototype.setItem fails, never echoing
// a stale expired streak (e.g. "Daily streak: 5").
import assert from 'node:assert/strict';

const SAVE_KEY = 'hs-trivia-v1';
const TODAY = '2026-12-30';
const EXPIRED_DAYS = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];
const ACTIVE_DAYS = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];

const makeSeed = (days) => ({
  v: 1,
  settings: { sound: false, volume: 0.5, timer: 0, motion: 'reduced', seenCoach: true, theme: 'light' },
  best: { quick: 0, era: {} },
  daily: {
    last: days.at(-1),
    streak: days.length,
    results: Object.fromEntries(days.map((d) => [d, { score: 600, right: 5, marks: '1111100' }])),
  },
  trail: null,
  stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 0, summits: 0, fastest: {}, stars: {} },
  ach: {},
  profile: { title: null, cover: null },
  journal: {},
});

async function waitFor(t, fn, timeout = 5000, msg = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const s = await t.state();
    if (fn(s)) return s;
    await t.page.waitForTimeout(25);
  }
  throw new Error(`timed out waiting for ${msg}`);
}

async function seedAndReload(t, seed) {
  await t.page.evaluate(({ k, sv }) => {
    if (window.__origSetItem) Storage.prototype.setItem = window.__origSetItem;
    if (window.__origGetItem) Storage.prototype.getItem = window.__origGetItem;
    localStorage.setItem(k, JSON.stringify(sv));
  }, { k: SAVE_KEY, sv: seed });
  await t.reload();
  await waitFor(t, (s) => s.scene === 'title', 4000, 'title after reload');
}

async function blockStorage(page, { blockGet = false } = {}) {
  await page.evaluate((bg) => {
    if (!window.__origSetItem) window.__origSetItem = Storage.prototype.setItem;
    if (!window.__origGetItem) window.__origGetItem = Storage.prototype.getItem;
    Storage.prototype.setItem = function blockedSetItem() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    if (bg) {
      Storage.prototype.getItem = function blockedGetItem() {
        throw new DOMException('Storage blocked', 'SecurityError');
      };
    }
  }, blockGet);
}

async function runDaily(t, { date = TODAY, blockAt = 'none' } = {}) {
  await t.game('newGame', { mode: 'daily', date });
  await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'daily' && s.question !== null, 4000, 'daily start');
  for (let i = 0; i < 7; i++) {
    if ((blockAt === 'before-finish' || blockAt === 'full-before-finish') && i === 6) {
      await blockStorage(t.page, { blockGet: blockAt === 'full-before-finish' });
    }
    await t.game('act', 'answer', i < 5 ? 'correct' : 'wrong');
    await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, `q${i + 1} settled`);
    await t.game('act', 'continue');
    if (i < 6) {
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.idx === i + 1 && s.question?.chosen === null, 3000, `q${i + 2}`);
    }
  }
  await waitFor(t, (s) => s.scene === 'results' && s.quiz?.done === true, 4000, 'daily results');
  return t.page.evaluate(() => {
    const card = document.querySelector('#scene-results .results-card');
    const streakEl = [...(card?.querySelectorAll('p') || [])].find((p) => /Daily streak:/i.test(p.textContent || ''));
    const warnEl = card?.querySelector('.save-warn');
    return {
      streakText: streakEl ? streakEl.textContent.replace(/\s+/g, ' ').trim() : '',
      streakStrong: streakEl?.querySelector('strong')?.textContent?.trim() || '',
      warnText: warnEl ? warnEl.textContent.replace(/\s+/g, ' ').trim() : '',
      hasPractice: !!card?.querySelector('.practice'),
      storage: window.__game.getState().storage,
    };
  });
}

export const tests = [
  {
    name: 'W6-P-N02 daily_results_streak_resists_stale_storage_failure: expired prior streak + blocked setItem renders streak 1 (not saved) with warning; active yesterday streak renders 6 (not saved); healthy storage persists exact liveStreak',
    viewports: ['desktop'],
    async run(t) {
      // 1) Acceptance check: expired prior streak (last: 2026-12-15, streak: 5), setItem blocked before finishing 2026-12-30 (save.js:484 path).
      await seedAndReload(t, makeSeed(EXPIRED_DAYS));
      const expiredMidFail = await runDaily(t, { date: TODAY, blockAt: 'before-finish' });
      assert.equal(expiredMidFail.hasPractice, false, 'counted Daily run is not flagged practice');
      assert.doesNotMatch(expiredMidFail.streakText, /Daily streak:\s*5\b/, `stale expired streak 5 must never surface (got: ${expiredMidFail.streakText})`);
      assert.equal(expiredMidFail.streakStrong, '1', `expired streak + failed commitQuiz shows streak 1 (got: ${expiredMidFail.streakText})`);
      assert.match(expiredMidFail.streakText, /Daily streak:\s*1\s*\(not saved\)/, `unsaved streak is annotated as not saved (got: ${expiredMidFail.streakText})`);
      assert.match(expiredMidFail.warnText, /not being saved/i, `unsaved-storage warning is shown (got: ${expiredMidFail.warnText})`);
      await t.shot('w12b08-pn02-expired-unsaved', { wait: false });

      // 2) Expired prior streak when both getItem and setItem fail before finish (save.js:459 readOrNull() path).
      await seedAndReload(t, makeSeed(EXPIRED_DAYS));
      const expiredFullFail = await runDaily(t, { date: TODAY, blockAt: 'full-before-finish' });
      assert.equal(expiredFullFail.hasPractice, false, 'full storage failure on finish stays counted (not practice)');
      assert.doesNotMatch(expiredFullFail.streakText, /Daily streak:\s*5\b/, `stale expired streak 5 must never surface on readOrNull failure (got: ${expiredFullFail.streakText})`);
      assert.equal(expiredFullFail.streakStrong, '1', `expired streak + full storage block shows streak 1 (got: ${expiredFullFail.streakText})`);
      assert.match(expiredFullFail.streakText, /Daily streak:\s*1\s*\(not saved\)/, `full-block streak annotated not saved (got: ${expiredFullFail.streakText})`);
      assert.match(expiredFullFail.warnText, /not being saved/i, `unsaved-storage warning shown on full block (got: ${expiredFullFail.warnText})`);

      // 3) Active yesterday streak (last: 2026-12-29, streak: 5) + setItem blocked before finishing 2026-12-30 -> shows 6 (not saved).
      await seedAndReload(t, makeSeed(ACTIVE_DAYS));
      const activeFail = await runDaily(t, { date: TODAY, blockAt: 'before-finish' });
      assert.equal(activeFail.hasPractice, false, 'active yesterday Daily is counted');
      assert.equal(activeFail.streakStrong, '6', `yesterday live streak 5 + today unsaved shows 6 (got: ${activeFail.streakText})`);
      assert.match(activeFail.streakText, /Daily streak:\s*6\s*\(not saved\)/, `active unsaved streak annotated not saved (got: ${activeFail.streakText})`);
      assert.match(activeFail.warnText, /not being saved/i, `unsaved-storage warning shown on active unsaved run (got: ${activeFail.warnText})`);

      // 4) Healthy storage controls: expired streak saves as 1 without "(not saved)"; yesterday streak saves as 6 without "(not saved)".
      await seedAndReload(t, makeSeed(EXPIRED_DAYS));
      const expiredOk = await runDaily(t, { date: TODAY, blockAt: 'none' });
      assert.equal(expiredOk.streakText, 'Daily streak: 1', `saved expired reset shows clean Daily streak: 1 (got: ${expiredOk.streakText})`);
      assert.equal(expiredOk.warnText, '', `no save warning when storage works (got: ${expiredOk.warnText})`);

      await seedAndReload(t, makeSeed(ACTIVE_DAYS));
      const activeOk = await runDaily(t, { date: TODAY, blockAt: 'none' });
      assert.equal(activeOk.streakText, 'Daily streak: 6', `saved active continuation shows clean Daily streak: 6 (got: ${activeOk.streakText})`);
      assert.equal(activeOk.warnText, '', `no save warning when storage works (got: ${activeOk.warnText})`);
      const onDisk = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);
      assert.equal(onDisk?.daily?.streak, 6, 'persisted streak equals 6');
      assert.ok(onDisk?.daily?.results?.[TODAY], 'persisted today Daily result');
    },
  },
];
