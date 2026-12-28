// WF-7 Wave 9 Batch W9-B02 regression tests for W6-P-N02 (CD-WF1-09):
// Double-detour game -> Settings (timer edit, including 30 -> 10 -> 30 reversion) -> Help -> Back
// flushes dirty trail.timerMixed immediately on Settings -> Help and on Help -> Back, preserving
// sticky mixed-clock provenance in localStorage across reloads and crash recovery.
import { H1, soloGame, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const readSave = (t) => t.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);

async function tapOrClick(t, loc) {
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

export const tests = [
  {
    name: 'W6-P-N02 double_detour_persists_timer_mixed: Settings (timer edit & reversion) -> Help -> Back persists trail.timerMixed immediately and survives reload and crash-quit recovery',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- 1. Single edit: 30 -> 10 -> Help -> Back ---
      await soloGame(t, {
        seed: 912,
        target: 4,
        players: [H1],
        settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true },
      });
      const initSave = await readSave(t);
      t.equal(initSave.trail.timerStart, 30, 'initial saved timerStart === 30');
      t.equal(initSave.trail.timerMixed, false, 'initial saved timerMixed === false');

      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'opened Settings');
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="set"][data-arg="timer=10"]'));
      await tapOrClick(t, t.page.locator('#btn-help'));
      await waitFor(t, (s) => s.scene === 'help', 3000, 'detoured Settings -> Help');

      const onHelpSave = await readSave(t);
      t.equal(onHelpSave.trail.timerMixed, true, 'Settings -> Help flushes timerMixed=true to localStorage immediately');

      await tapOrClick(t, t.page.locator('#scene-help [data-act="back"]'));
      const afterBack = await waitFor(t, (s) => s.scene === 'game', 3000, 'returned Help -> game');
      const afterBackSave = await readSave(t);
      t.equal(afterBack.trail.timerMixed, true, 'in-memory trail.timerMixed === true after Settings -> Help -> Back');
      t.equal(afterBackSave.trail.timerMixed, true, 'localStorage trail.timerMixed === true after Settings -> Help -> Back');
      t.equal(afterBack.trail.timer, 'mixed', 'in-memory trail.timer === "mixed"');

      // --- 2. Reversion 30 -> 10 -> 30 -> Help -> Back + crash-quit + reload + Continue ---
      await soloGame(t, {
        seed: 913,
        target: 4,
        players: [H1],
        settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true },
      });
      t.equal((await readSave(t)).trail.timerMixed, false, 'reversion setup starts timerMixed === false');

      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'opened Settings for reversion');
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="set"][data-arg="timer=10"]'));
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="set"][data-arg="timer=30"]'));
      await tapOrClick(t, t.page.locator('#btn-help'));
      await waitFor(t, (s) => s.scene === 'help', 3000, 'detoured Settings -> Help after reversion');
      await tapOrClick(t, t.page.locator('#scene-help [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'game', 3000, 'returned Help -> game after reversion');

      const revSave = await readSave(t);
      t.equal(revSave.trail.timerMixed, true, 'reverted 30->10->30 keeps localStorage timerMixed=true');
      t.equal(revSave.settings.timer, 30, 'reverted setting persisted as 30 s');

      // Trigger crash recovery (writes turnSnap) -> reload -> Continue your trip.
      await t.page.evaluate(() => window.dispatchEvent(new Event('error')));
      await t.page.locator('#modal [data-act="crash-quit"]').waitFor({ state: 'visible', timeout: 3000 });
      await tapOrClick(t, t.page.locator('#modal [data-act="crash-quit"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'crash-quit returned to Title');

      const crashSave = await readSave(t);
      t.equal(crashSave.trail.timerMixed, true, 'crash-quit preserves sticky timerMixed=true in turnSnap');

      await t.reload();
      await tapOrClick(t, t.page.locator('#scene-title [data-act="continue-trail"]'));
      const resumed = await waitFor(t, (s) => s.scene === 'game' && !!s.trail, 3000, 'resumed after crash-quit reload');
      t.equal(resumed.trail.timerMixed, true, 'resumed trip retains timerMixed === true');
      t.equal(resumed.trail.timer, 'mixed', 'resumed trip reports timer === "mixed"');
      t.equal(resumed.settings.timer, 30, 'resumed settings retain 30 s');

      // --- 3. Unchanged control: game -> Settings (no timer edit) -> Help -> Back keeps pure 30 s ---
      await soloGame(t, {
        seed: 914,
        target: 4,
        players: [H1],
        settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true },
      });
      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'control Settings');
      await tapOrClick(t, t.page.locator('#btn-help'));
      await waitFor(t, (s) => s.scene === 'help', 3000, 'control Help');
      await tapOrClick(t, t.page.locator('#scene-help [data-act="back"]'));
      const ctrl = await waitFor(t, (s) => s.scene === 'game', 3000, 'control back to game');
      const ctrlSave = await readSave(t);
      t.equal(ctrl.trail.timerMixed, false, 'control: unchanged double-detour keeps in-memory timerMixed === false');
      t.equal(ctrlSave.trail.timerMixed, false, 'control: unchanged double-detour keeps localStorage timerMixed === false');
      t.equal(ctrl.trail.timer, '30', 'control: keeps pure 30 s provenance');
    },
  },
];
