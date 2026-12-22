// WF-7 Wave 5 Batch W5-B08 regression tests for W6-S6-02:
// Toast protection and timer suspension across Settings/Help detours, G.paused, and document.hidden,
// plus pause-and-visibility-aware first-run coach elapsed accumulator.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

export const tests = [
  {
    name: 'W6-S6-02 toast_and_coach_pause_on_hide_or_detour: Settings detour and document.hidden pause coach window and delayed achievement toast so toast & sfx(achieve) fire once on return',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      // Install adjustable Date.now offset so we can simulate 22+ seconds in Settings/hidden cleanly.
      await page.evaluate(() => {
        const realDateNow = Date.now.bind(Date);
        window.__dateOffset = 0;
        Date.now = () => realDateNow() + window.__dateOffset;
      });

      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, {
        players: [H1],
        target: 6,
        seed: 508,
        settings: { motion: 'reduced', seenCoach: false, sound: true, effects: true, timer: 0 },
      });
      await phase(t, 'roll');
      await page.locator('.coach[data-tip="goal"]').waitFor({ timeout: 3000 });
      // Wait a couple of frames so coachSeen = true and coachAt is initialized on the visible board.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      const countAchieve = async () => (await t.state()).audio.log.filter((c) => c.name === 'achieve').length;
      const ach0 = await countAchieve();

      // --- Part 1: Settings detour with queued 1500 ms delayed achievement + 22 s coach clock jump ---
      await t.game('act', 'toastAchievements', ['first-stamp'], { delayMs: 1500 });
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open');

      // Advance simulated wall clock by 22 s (> 20 s COACH_WAIT_MS) AND wait > 1500 ms real time in Settings.
      await page.evaluate(() => { window.__dateOffset += 22000; });
      await page.waitForTimeout(1850);

      const inSettings = await page.evaluate(() => ({
        toastOn: document.querySelector('#toast')?.classList.contains('on') || false,
        toastText: document.querySelector('#toast')?.textContent || '',
      }));
      t.equal(inSettings.toastOn, false, 'delayed achievement does not pop while in Settings');
      t.equal(await countAchieve(), ach0, 'sfx(achieve) is not fired or dropped while in Settings');

      // Return to Trail Game via Done button.
      await page.locator('#scene-settings [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && !s.ui.held, 3000, 'returned to game');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      // Turn-1 coach tip must still be visible with its remaining window intact.
      const coachAfterSettings = await page.evaluate(() => ({
        tip: document.querySelector('.coach')?.dataset?.tip || null,
        step: window.__game.getState().coach.step,
      }));
      t.equal(coachAfterSettings.tip, 'goal', 'Turn-1 coach tip remains visible after 22s Settings detour');
      t.equal(coachAfterSettings.step, 0, 'coach step did not expire during Settings detour');

      // Achievement toast must now appear and play sfx('achieve') exactly once.
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'),
        null,
        { timeout: 3500 },
      );
      await page.waitForTimeout(120);
      t.equal(await countAchieve(), ach0 + 1, 'sfx(achieve) fires exactly once upon visible board return');

      // --- Part 2: document.hidden = true with a new 1500 ms delayed achievement + 25 s clock jump ---
      // Let first toast settle or retire cleanly via Help detour / fresh queue; test hidden directly.
      await t.game('act', 'toastAchievements', ['perfect-ten'], { delayMs: 1500 });
      await setHidden(page, true);
      await page.evaluate(() => { window.__dateOffset += 25000; });
      await page.waitForTimeout(1850);

      const whileHidden = await page.evaluate(() => ({
        toastOn: document.querySelector('#toast')?.classList.contains('on') || false,
        toastText: document.querySelector('#toast')?.textContent || '',
      }));
      t.equal(whileHidden.toastOn, false, 'achievement toast is suspended while document.hidden === true');
      t.equal(await countAchieve(), ach0 + 1, 'no silent sfx(achieve) while document.hidden === true');

      // Restore tab visibility -> coach still alive, paused first toast finishes or second toast appears & chimes once.
      await setHidden(page, false);
      await waitFor(t, (s) => !s.ui.held && s.audio.state === 'running', 4000, 'visible and audio running');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      const coachAfterHide = await page.evaluate(() => ({
        tip: document.querySelector('.coach')?.dataset?.tip || null,
        step: window.__game.getState().coach.step,
      }));
      t.equal(coachAfterHide.tip, 'goal', 'Turn-1 coach tip remains visible after 25s hidden tab');
      t.equal(coachAfterHide.step, 0, 'coach step did not expire while tab was hidden');

      // Wait for Perfect Ten to render on the visible board and play sfx('achieve') once.
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Perfect Ten'),
        null,
        { timeout: 7500 },
      );
      await page.waitForTimeout(150);
      t.equal(await countAchieve(), ach0 + 2, 'queued Perfect Ten achievement chimes exactly once after unhide');

      // --- Part 3: Help detour also protects achievements, and visible unpaused time still expires coach ---
      await t.game('act', 'toastAchievements', ['streak5'], { delayMs: 300 });
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 3000, 'help open');
      await page.waitForTimeout(600);
      t.equal(await page.evaluate(() => document.querySelector('#toast')?.classList.contains('on') || false), false, 'Help detour protects queued achievement toast');
      t.equal(await countAchieve(), ach0 + 2, 'no achieve chime during Help detour');
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && !s.ui.held, 3000, 'back from help');
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Hot Streak'),
        null,
        { timeout: 7500 },
      );
      await page.waitForTimeout(120);
      t.equal(await countAchieve(), ach0 + 3, 'Hot Streak chimes once after leaving Help');

      // Visible unpaused 25 s advance still expires Turn-1 coach normally.
      await page.evaluate(() => { window.__dateOffset += 25000; });
      await waitFor(t, (s) => s.coach.step === 1, 2000, 'visible unpaused coach expires after 20s');
      t.equal((await t.state()).coach.step, 1, 'coach advances normally when visible and unpaused');
    },
  },
];
