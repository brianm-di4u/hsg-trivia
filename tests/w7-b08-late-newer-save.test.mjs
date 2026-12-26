// WF-7 Wave 7 Batch W7-B08 regression test for W6-S6-01:
// Late newer-save transition renders persistent <span data-newer> in #live (surviving follow-up UI.announce() calls
// and canceling pending live-clear timers), immediately updates .save-warn (including on focusin destination changes),
// leaves v2 hs-trivia-v1 and .bad byte-intact, and keeps main.js's hidden-tab keyboard guard intact.
import assert from 'node:assert/strict';
import { soloGame, phase } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const FUTURE = ' {"v":2, "future":[42]} ';
const SENTINEL = 'backup-v1';

async function writeNewerFromSecondTab(page) {
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.evaluate(([k, raw, backup]) => {
      localStorage.setItem(k + '.bad', backup);
      localStorage.setItem(k, raw);
    }, [KEY, FUTURE, SENTINEL]);
  } finally {
    await other.close();
  }
  await page.bringToFront();
  await page.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 3000 });
}

async function assertStorageIntact(page) {
  const pair = await page.evaluate((k) => [localStorage.getItem(k), localStorage.getItem(k + '.bad')], KEY);
  assert.deepEqual(pair, [FUTURE, SENTINEL], 'v2 save and .bad backup remain byte-intact');
}

export const tests = [
  {
    name: 'W6-S6-01 ai-speed toggle after late v2 save preserves persistent [data-newer] live notice past follow-up UI.announce() and renders .save-warn',
    async run(t) {
      await soloGame(t, {
        seed: 7,
        players: [{ name: 'Ada', kind: 'human' }, { name: 'Doc Vapor', kind: 'ai', level: 'easy' }],
        settings: { seenCoach: true, motion: 'reduced', timer: 0 },
      });
      await writeNewerFromSecondTab(t.page);

      const btn = t.page.locator('#panel [data-act="ai-speed"]');
      await btn.waitFor({ state: 'visible', timeout: 3000 });
      await btn.click();

      // Wait for the follow-up UI.announce('AI speed: ...') timer to land in #live.
      await t.page.waitForFunction(() => (document.querySelector('#live')?.textContent || '').includes('AI speed:'), null, { timeout: 3000 });

      const live = await t.page.evaluate(() => ({
        text: document.querySelector('#live')?.textContent || '',
        hasDataNewer: !!document.querySelector('#live [data-newer]'),
        newerText: document.querySelector('#live [data-newer]')?.textContent || '',
      }));
      assert.equal(live.hasDataNewer, true, 'persistent <span data-newer> exists in #live after ai-speed');
      assert.match(live.newerText, /newer version/i, '<span data-newer> explains newer-version memory-only play');
      assert.ok(live.text.includes('newer version') && live.text.includes('AI speed:'),
        `#live keeps both persistent newer-version notice and follow-up announcement (${JSON.stringify(live.text)})`);

      const warnText = await t.page.locator('#panel .save-warn:visible').innerText();
      assert.match(warnText, /newer version/i, '.save-warn immediately visible in #panel');
      await assertStorageIntact(t.page);
      await t.shot('s6-01-late-newer-ai-speed');
    },
  },
  {
    name: 'W6-S6-01 coach-skip after late v2 save preserves persistent [data-newer] live notice past follow-up UI.announce() and renders .save-warn',
    async run(t) {
      await soloGame(t, {
        seed: 11,
        settings: { seenCoach: false, motion: 'reduced', timer: 0 },
      });
      const skip = t.page.locator('[data-act="coach-skip"]');
      await skip.waitFor({ state: 'visible', timeout: 3000 });

      await writeNewerFromSecondTab(t.page);
      await skip.click();

      await t.page.waitForFunction(() => (document.querySelector('#live')?.textContent || '').includes('Tips off'), null, { timeout: 3000 });

      const live = await t.page.evaluate(() => ({
        text: document.querySelector('#live')?.textContent || '',
        hasDataNewer: !!document.querySelector('#live [data-newer]'),
      }));
      assert.equal(live.hasDataNewer, true, 'persistent <span data-newer> exists in #live after coach-skip');
      assert.ok(live.text.includes('newer version') && live.text.includes('Tips off'),
        `#live retains newer-version notice alongside Tips off (${JSON.stringify(live.text)})`);

      const warnText = await t.page.locator('#panel .save-warn:visible').innerText();
      assert.match(warnText, /newer version/i, '.save-warn immediately visible after coach-skip');
      await assertStorageIntact(t.page);
    },
  },
  {
    name: 'W6-S6-01 focusin destination change after late v2 save immediately renders .save-warn and [data-newer] without losing selection',
    async run(t) {
      await soloGame(t, {
        seed: 13,
        settings: { seenCoach: true, motion: 'reduced', timer: 0 },
      });
      await t.game('act', 'roll', 2);
      const st0 = await phase(t, 'choose');
      assert.ok(st0.trail.dests.length >= 2, 'need at least 2 destinations to test focusin selection change');

      await writeNewerFromSecondTab(t.page);

      // Focus the second destination button directly (triggers focusin -> saveTrail({ decision: true }) without caller UI.update()).
      const targetNode = st0.trail.dests[1];
      await t.page.evaluate((node) => {
        const el = document.querySelector(`#panel .dest[data-arg="${node}"]:enabled`);
        if (!el) throw new Error('missing destination button ' + node);
        el.focus({ preventScroll: true });
      }, targetNode);

      await t.page.waitForFunction(() => {
        const warn = document.querySelector('#panel .save-warn');
        const live = document.querySelector('#live [data-newer]');
        return !!warn && warn.textContent.includes('newer version') && !!live && live.textContent.includes('newer version');
      }, null, { timeout: 3000 });

      const after = await t.state();
      assert.equal(after.trail.sel, 1, 'destination selection advanced cleanly to index 1');
      const focusedArg = await t.page.evaluate(() => document.activeElement?.dataset?.arg || null);
      assert.equal(focusedArg, String(targetNode), 'focus stays on the newly selected destination button');
      assert.match(await t.page.locator('#panel .save-warn:visible').innerText(), /newer version/i);
      await assertStorageIntact(t.page);
      await t.shot('s6-01-late-newer-focusin');
    },
  },
  {
    name: 'W6-S6-01 hidden-tab key guard in main.js still ignores keyboard events while document.visibilityState === hidden',
    async run(t) {
      await soloGame(t, {
        seed: 17,
        settings: { sound: true, seenCoach: true, motion: 'reduced', timer: 0 },
      });
      assert.equal((await t.state()).settings.sound, true, 'starts unmuted');

      // Simulate hidden tab visibility and confirm 'm' is ignored by main.js's visibility guard.
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      });
      await t.page.keyboard.press('m');
      assert.equal((await t.state()).settings.sound, true, 'hidden tab ignores m keypress');

      // Restore visible state and confirm 'm' now toggles sound normally.
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      });
      await t.page.keyboard.press('m');
      await t.page.waitForFunction(() => window.__game.getState().settings.sound === false, null, { timeout: 3000 });
      assert.equal((await t.state()).settings.sound, false, 'visible tab accepts m keypress');
    },
  },
];
