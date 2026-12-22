// WF-7 Wave 5 Batch W5-B04 — W6-P-N03:
// (1) Opening 'Which stop?' (ui.modal === 'routes') from an overlapping map tap during
// Time Warp keeps travelPreview active with kind === 'warp' and tracks focused route
// options; (2) clicking 'Save & quit to title' (or #btn-home from an in-game detour)
// clears retired G.state.trail / question / mode so Title -> Settings shows the
// non-active-trip timer note without mutating the saved trip, while Continue your trip
// still resumes the saved trip intact.
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const readSave = (t) => t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);

async function tapOrClick(t, locator) {
  if (t.viewport === 'mobile') {
    await locator.scrollIntoViewIfNeeded();
    await locator.tap();
  } else {
    await locator.click();
  }
}

export const tests = [
  {
    name: 'W6-P-N03 warp_routes_keeps_preview_and_title_settings_clears_retired_trail: Warp routes preserves travelPreview and Save & quit clears retired trail from Title Settings',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- Part 1: Time Warp -> 'Which stop?' (ui.modal === 'routes') keeps travelPreview alive & tracks focus ---
      // 4/4 stamps on Day Trip (excluding Places & Landmarks -> Quapaw Baths node 5)
      // puts both Grand Promenade trailhead (node 6) and Quapaw Baths (node 5) in warpOptions;
      // they sit 45.5 board units apart so tapping their midpoint opens 'Which stop?' on both viewports.
      await soloGame(t, { seed: 95, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', {
        trail: {
          players: [{
            stamps: ['Food & Culture', 'History', 'Entertainment', 'Nature & Lakes'],
          }],
        },
      });
      const s0 = await t.state();
      const warpNode = s0.board.types.lastIndexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      const sWarp = await phase(t, 'warp');
      t.expect(sWarp.ui.travelPreview && sWarp.ui.travelPreview.kind === 'warp', 'warp starts with active warp travelPreview');
      t.expect(sWarp.ui.travelPreview.options.includes(6) && sWarp.ui.travelPreview.options.includes(5),
        `warp options include both trailhead (6) and Quapaw Baths (5): ${sWarp.ui.travelPreview.options.join(',')}`);

      // Switch to fit camera so both stops are in view on mobile too.
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(6000);

      const pt = await t.page.evaluate(() => {
        const a = __game.act('screenOf', 6);
        const b = __game.act('screenOf', 5);
        const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        return { x, y, hit: __game.act('mapHit', x, y) };
      });
      t.expect(pt.hit && pt.hit.ids.length >= 2, `midpoint of nodes 6 and 5 hits >= 2 warp stops: ${JSON.stringify(pt.hit)}`);

      if (t.viewport === 'mobile') await t.page.touchscreen.tap(pt.x, pt.y);
      else await t.page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'Which stop? routes modal opens during warp');

      const sRoutes = await t.state();
      t.expect(sRoutes.ui.travelPreview !== null, 'travelPreview stays active while routes modal is open during Time Warp');
      t.equal(sRoutes.ui.travelPreview?.kind, 'warp', 'travelPreview retains kind === warp during routes modal');

      const routeBtns = await t.page.evaluate(() => [...document.querySelectorAll('#modal [data-act="route"]')].map((b) => Number(b.dataset.arg)));
      t.expect(routeBtns.length >= 2, `Which stop? lists >= 2 warp options: ${routeBtns.join(',')}`);
      t.equal(sRoutes.ui.travelPreview?.selected, routeBtns[0], 'initial focused route option is previewed on map');

      // Move focus to the second route option with ArrowDown -> travelPreview.selected tracks it!
      await t.page.keyboard.press('ArrowDown');
      await waitFor(t, (s) => s.ui.travelPreview?.selected === routeBtns[1], 3000, 'focusing second route option updates travelPreview.selected');
      const sRoutes2 = await t.state();
      t.equal(sRoutes2.ui.travelPreview?.kind, 'warp', 'travelPreview stays kind === warp after moving route focus');
      t.equal(sRoutes2.ui.travelPreview?.selected, routeBtns[1], 'travelPreview tracks second focused route option');

      // Cancel returns to warp chooser with travelPreview still alive; committing warp clears it.
      await tapOrClick(t, t.page.locator('#modal [data-act="close-modal"]'));
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'routes closed back to warp');
      const sAfterCancel = await t.state();
      t.equal(sAfterCancel.ui.travelPreview?.kind, 'warp', 'travelPreview stays warp after closing routes');
      await t.game('act', 'warp', 6);
      await t.game('act', 'finishAnim');
      const sAfterWarp = await phase(t, 'roll');
      t.equal(sAfterWarp.trail.players[0].node, 6, 'warped cleanly to Grand Promenade trailhead (6)');
      t.equal(sAfterWarp.ui.travelPreview, null, 'travelPreview cleared after warp commit');

      // --- Part 2: Save & quit to title clears retired trail/question/mode; Title Settings shows clean timer note ---
      // Verify active Trail -> Settings DOES show the mid-trip warning first.
      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'in-game Settings open');
      const inGameNote = await t.page.locator('#timer-note').innerText();
      t.expect(/marking the trip as mixed/i.test(inGameNote), `in-game Settings warns about mixed trip: ${inGameNote}`);
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'game', 3000, 'returned to Trail Game');

      // Now Menu -> Save & quit to title.
      const nodeBeforeQuit = (await t.state()).trail.players[0].node;
      const roundBeforeQuit = (await t.state()).trail.round;
      await tapOrClick(t, t.page.locator('#panel [data-act="menu"]'));
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'Pause menu open');
      await tapOrClick(t, t.page.locator('#modal [data-act="goto"][data-arg="title"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'returned to Title via Save & quit');

      const sTitle = await t.state();
      t.equal(sTitle.mode, null, 'Save & quit clears G.state.mode to null');
      t.equal(sTitle.trail, null, 'Save & quit clears G.state.trail to null');
      t.equal(sTitle.question, null, 'Save & quit clears G.state.question to null');
      t.equal(await t.page.locator('#scene-title [data-act="continue-trail"]').isVisible(), true, 'Continue your trip remains available on Title');

      const savedBeforeSettings = await readSave(t);
      t.expect(!!savedBeforeSettings?.trail, 'saved trip exists in localStorage');
      t.equal(!!savedBeforeSettings.trail.timerMixed, false, 'saved trip is not mixed before Title Settings edit');

      // Open Title -> Settings: must show non-active-trip note and must not mutate saved trip.
      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Title Settings open');
      const titleNote = await t.page.locator('#timer-note').innerText();
      t.expect(!/marking the trip as mixed/i.test(titleNote), `Title Settings omits active-trip mixed warning: ${titleNote}`);
      t.expect(/Quizzes keep their starting timer/i.test(titleNote), `Title Settings shows general timer note: ${titleNote}`);

      // Change timer to 20 s on Title Settings and verify retired trail is not revived or mutated.
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="set"][data-arg="timer=20"]'));
      const sSettingsAfter = await t.state();
      t.equal(sSettingsAfter.mode, null, 'changing timer in Title Settings keeps mode === null');
      t.equal(sSettingsAfter.trail, null, 'changing timer in Title Settings keeps trail === null');
      const savedAfterTitleSettings = await readSave(t);
      t.equal(!!savedAfterTitleSettings.trail.timerMixed, false, 'Title Settings timer edit did not mutate saved trip in storage');

      // Return to Title and resume via Continue your trip.
      await tapOrClick(t, t.page.locator('#scene-settings [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'returned from Settings to Title');
      await tapOrClick(t, t.page.locator('#scene-title [data-act="continue-trail"]'));
      const sResumed = await phase(t, 'roll');
      t.equal(sResumed.mode, 'trail', 'Continue your trip restores mode === trail');
      t.equal(sResumed.trail.players[0].node, nodeBeforeQuit, 'Continue your trip restores traveler node');
      t.equal(sResumed.trail.round, roundBeforeQuit, 'Continue your trip restores trip round');

      // Also verify #btn-home from in-game Settings -> Title -> Title Settings clears retired trail.
      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'in-game Settings open before Home');
      await tapOrClick(t, t.page.locator('#btn-home'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Home from in-game Settings returns to Title');
      const sAfterHome = await t.state();
      t.equal(sAfterHome.mode, null, 'Home from in-game Settings clears mode === null');
      t.equal(sAfterHome.trail, null, 'Home from in-game Settings clears trail === null');
      await tapOrClick(t, t.page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Title Settings open after Home');
      const noteAfterHome = await t.page.locator('#timer-note').innerText();
      t.expect(!/marking the trip as mixed/i.test(noteAfterHome), `Title Settings after Home omits active-trip warning: ${noteAfterHome}`);
    },
  },
];
