// WF-7 Wave 7 Batch W7-B08 regression test for W6-S6-04:
// Benign ResizeObserver loop ErrorEvents on window leave Trail gameplay uninterrupted (ui.crash === false),
// while genuine uncaught runtime errors still open the blocking crash recovery dialog (ui.crash === true).
import assert from 'node:assert/strict';
import { soloGame, phase } from './helpers.mjs';

export const tests = [
  {
    name: 'W6-S6-04 benign ResizeObserver loop ErrorEvents leave active Trail Game uninterrupted with ui.crash === false',
    async run(t) {
      await soloGame(t, { seed: 23, settings: { seenCoach: true, motion: 'reduced', timer: 0 } });

      await t.page.evaluate(() => {
        window.dispatchEvent(new ErrorEvent('error', {
          message: 'ResizeObserver loop completed with undelivered notifications.',
        }));
        window.dispatchEvent(new ErrorEvent('error', {
          message: 'ResizeObserver loop limit exceeded',
        }));
      });
      await t.waitFrames(3);

      assert.equal(await t.page.locator('#modal [data-act="crash-reload"]').count(), 0, 'crash recovery dialog does not open');
      const st = await t.state();
      assert.equal(st.ui.crash, false, 'ui.crash remains false after benign ResizeObserver loop ErrorEvents');
      assert.equal(await t.page.evaluate(() => document.querySelector('#modal').hidden), true, '#modal stays hidden');
      assert.equal(await t.page.evaluate(() => document.querySelector('#panel').inert), false, '#panel stays interactive');

      // Gameplay remains fully functional: rolling transitions cleanly to choose.
      await t.game('act', 'roll', 2);
      const ch = await phase(t, 'choose');
      assert.ok(ch.trail.dests.length >= 1, 'player can continue rolling and choosing destinations');
      assert.equal(ch.ui.crash, false, 'ui.crash remains false during continued play');
      await t.shot('s6-04-resizeobserver-ignored');
    },
  },
  {
    name: 'W6-S6-04 genuine uncaught runtime error still displays the blocking crash recovery dialog with ui.crash === true',
    allowConsoleErrors: true,
    async run(t) {
      await soloGame(t, { seed: 29, settings: { seenCoach: true, motion: 'reduced', timer: 0 } });

      await t.page.evaluate(() => {
        setTimeout(() => { throw new Error('W6-S6-04 genuine uncaught runtime error'); }, 0);
      });

      const reloadBtn = t.page.locator('#modal [data-act="crash-reload"]');
      const quitBtn = t.page.locator('#modal [data-act="crash-quit"]');
      await reloadBtn.waitFor({ state: 'visible', timeout: 4000 });
      await quitBtn.waitFor({ state: 'visible', timeout: 4000 });

      const st = await t.state();
      assert.equal(st.ui.crash, true, 'ui.crash becomes true on genuine uncaught error');
      assert.match(await t.page.locator('#modal').innerText(), /Something went wrong/, 'blocking crash dialog explains error');
      assert.equal(await t.page.evaluate(() => document.querySelector('#modal').classList.contains('blocking')), true, 'crash modal is blocking');
      await t.shot('s6-04-genuine-crash-dialog', { wait: false });
    },
  },
];
