import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { soloGame } from './helpers.mjs';

const key = 'hs-trivia-v1', future = ' {"v":2, "future":[42]} ', sentinel = 'backup';
const cases = {
  settings: s => s.updateSettings({ sound: false }),
  seen: s => s.commitSeen(['a']),
  quiz: s => s.commitQuiz({ kind: 'quick', score: 50 }),
  start: s => s.commitDailyStart('2026-10-10'),
  progress: s => s.commitProgress({ kind: 'event', ev: 'summit' }),
  journal: s => s.settleJournal('2026-10-10'),
  reservation: s => s.reserveTrail(),
  adopt: s => s.adoptTrail(),
  retry: s => s.commitTrail({ trail: null, asked: [], rng: 2 })
};
export const tests = [
  { name: 'Late v2 keeps both keys across independent intents and a change just before mutation', node: true, run() {
    for (const [name, act] of Object.entries(cases)) {
      const m = { [key]: '{"v":1,"best":{"quick":99},"stats":{"fastest":{"8":2}}}', [key + '.bad']: sentinel };
      let blocked = false;
      const writes = [];
      const storage = { getItem: k => m[k], setItem(k, v) { if (blocked) throw Error('full'); writes.push(k); m[k] = v; } };
      const s = createSaveStore({ storage: () => storage });
      s.load();
      if (name === 'retry') { blocked = true; act(s); blocked = false; assert.ok(s.pending.trail); }
      m[key] = future;
      act(s);
      assert.equal(s.newer, true, name);
      s.updateSettings({ volume: 0.3 });
      assert.equal(s.data.best.quick, 99);
      assert.equal(s.data.settings.volume, 0.3);
      assert.deepEqual(writes, []);
      assert.deepEqual(m, { [key]: future, [key + '.bad']: sentinel });
    }
    for (const old of ['{"v":1}', '{', '{"v":1,"trail":{}}']) {
      let reads = 0;
      const writes = [];
      const s = createSaveStore({ storage: () => ({ getItem: () => ++reads === 1 ? old : future, setItem: k => writes.push(k) }) });
      s.load(); s.updateSettings({ volume: 0.25 });
      assert.equal(s.newer, true);
      assert.deepEqual(writes, []);
    }
  } },
  { name: 'A late newer save leaves this Trail playable and announces memory-only play', async run(t) {
    await soloGame(t, { settings: { seenCoach: true, motion: 'reduced' } });
    const other = await t.page.context().newPage();
    try {
      await other.goto(t.page.url());
      await other.evaluate(([k, raw, backup]) => { localStorage.setItem(k + '.bad', backup); localStorage.setItem(k, raw); }, [key, future, sentinel]);
      await t.page.bringToFront();
      await t.page.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 3000 });
      await t.page.keyboard.press('m');
      await t.page.waitForFunction(() => document.querySelector('#live').textContent.includes('newer version'), null, { timeout: 3000 });
      assert.match(await t.page.locator('.save-warn:visible').innerText(), /newer version/);
      await t.shot('late-newer');
      await t.game('act', 'roll', 1);
      assert.equal((await t.state()).trail.phase, 'choose');
      await t.game('newGame', { mode: 'daily', date: '2026-10-10' });
      assert.equal((await t.state()).scene, 'quiz');
      await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      assert.deepEqual(await other.evaluate(k => [localStorage.getItem(k), localStorage.getItem(k + '.bad')], key), [future, sentinel]);
    } finally { await other.close(); }
  } }
];
