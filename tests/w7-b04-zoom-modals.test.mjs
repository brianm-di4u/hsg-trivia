// WF-7 Wave 7 Batch W7-B04 regression tests for W6-P-N03:
// Pressing keyboard 'z' (or 'Z') inside non-blocking map-inspection modals
// (ui.modal === 'trolley' and ui.modal === 'routes', both warp and choose)
// toggles Follow <-> Fit camera without closing the modal, spending tickets,
// or clearing travelPreview, while blocking modals (passport, pause menu,
// confirm) continue ignoring 'z'.
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

export const tests = [
  {
    name: 'W6-P-N03 w6p_n03_zoom_key_in_trolley_and_routes: Z toggles Follow <-> Fit in trolley and routes without closing or clearing travelPreview, while Passport and Pause Menu ignore Z',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      await soloGame(t, {
        seed: 741,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 },
      });

      // Ensure starting in Follow (Close-up) mode at Arlington Lawn (trolley stop 0) with 5 tickets.
      await t.game('setState', { trail: { players: [{ node: 0, tickets: 5 }] } });
      if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
      await waitFor(t, (s) => s.ui.camera === 'follow', 3000, 'follow camera before trolley');
      await t.waitForStable(3000);

      // --- 1. Ride the trolley (ui.modal === 'trolley') ---
      await page.keyboard.press('t');
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley modal open');
      const trBefore = await t.state();
      t.equal(trBefore.ui.camera, 'follow', 'trolley opens in follow camera');
      t.equal(trBefore.ui.travelPreview?.kind, 'trolley', 'trolley travelPreview active before Z');
      const trSelBefore = trBefore.ui.travelPreview?.selected;
      const trTicketsBefore = trBefore.trail.players[0].tickets;

      // Press 'z' -> follow -> fit
      await page.keyboard.press('z');
      await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'Z toggles trolley camera follow -> fit');
      const trMid = await t.state();
      t.equal(trMid.ui.modal, 'trolley', 'trolley modal stays open after first Z');
      t.equal(trMid.trail.players[0].tickets, trTicketsBefore, 'first Z spends 0 tickets');
      t.equal(trMid.ui.travelPreview?.kind, 'trolley', 'trolley travelPreview kind preserved after first Z');
      t.equal(trMid.ui.travelPreview?.selected, trSelBefore, 'trolley travelPreview selection preserved after first Z');
      t.equal((await page.locator('#btn-zoom').innerText()).trim(), 'Close-up', '#btn-zoom updates to Close-up in fit mode');

      // Press 'Z' (uppercase) -> fit -> follow
      await page.keyboard.press('Z');
      await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'Z toggles trolley camera fit -> follow');
      const trAfter = await t.state();
      t.equal(trAfter.ui.modal, 'trolley', 'trolley modal stays open after second Z');
      t.equal(trAfter.trail.players[0].tickets, trTicketsBefore, 'second Z spends 0 tickets');
      t.equal(trAfter.ui.travelPreview?.kind, 'trolley', 'trolley travelPreview kind preserved after second Z');
      t.equal(trAfter.ui.travelPreview?.selected, trSelBefore, 'trolley travelPreview selection preserved after second Z');
      t.equal((await page.locator('#btn-zoom').innerText()).trim(), 'Whole map', '#btn-zoom updates to Whole map in follow mode');

      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');

      // --- 2. Pick a route during Time Warp (ui.modal === 'routes', travelPreview.kind === 'warp') ---
      await t.game('setState', {
        trail: {
          players: [{ stamps: ['Food & Culture', 'History', 'Entertainment', 'Nature & Lakes'], tickets: 5 }],
        },
      });
      const warpNode = (await t.state()).board.types.lastIndexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      await phase(t, 'warp');

      // Open overlapping 'routes' sheet by tapping midpoint of Grand Promenade (6) and Quapaw Baths (5) in fit mode.
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(4000);
      const pt = await page.evaluate(() => {
        const a = window.__game.act('screenOf', 6);
        const b = window.__game.act('screenOf', 5);
        const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        return { x, y, hit: window.__game.act('mapHit', x, y) };
      });
      t.expect(pt.hit && pt.hit.ids.length >= 2, `midpoint of 6 and 5 hits >= 2 warp stops: ${JSON.stringify(pt.hit)}`);
      if (t.viewport === 'mobile') await page.touchscreen.tap(pt.x, pt.y);
      else await page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'routes modal open during warp');

      // Put camera in follow via button/action first so we exercise Follow -> Fit -> Follow inside routes!
      await t.game('act', 'ui', 'zoom');
      await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'routes in follow camera');
      const rtBefore = await t.state();
      t.equal(rtBefore.ui.modal, 'routes', 'routes modal open in follow camera');
      t.equal(rtBefore.ui.travelPreview?.kind, 'warp', 'warp travelPreview active in routes modal');
      const rtSelBefore = rtBefore.ui.travelPreview?.selected;
      const rtTicketsBefore = rtBefore.trail.players[0].tickets;

      // Press 'z' twice: Follow -> Fit -> Follow
      await page.keyboard.press('z');
      await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'Z toggles routes camera follow -> fit');
      const rtMid = await t.state();
      t.equal(rtMid.ui.modal, 'routes', 'routes modal stays open after first Z');
      t.equal(rtMid.trail.players[0].tickets, rtTicketsBefore, 'routes first Z spends 0 tickets');
      t.equal(rtMid.ui.travelPreview?.kind, 'warp', 'warp travelPreview preserved after first Z');
      t.equal(rtMid.ui.travelPreview?.selected, rtSelBefore, 'warp travelPreview selection preserved after first Z');

      await page.keyboard.press('z');
      await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'Z toggles routes camera fit -> follow');
      const rtAfter = await t.state();
      t.equal(rtAfter.ui.modal, 'routes', 'routes modal stays open after second Z');
      t.equal(rtAfter.trail.players[0].tickets, rtTicketsBefore, 'routes second Z spends 0 tickets');
      t.equal(rtAfter.ui.travelPreview?.kind, 'warp', 'warp travelPreview preserved after second Z');
      t.equal(rtAfter.ui.travelPreview?.selected, rtSelBefore, 'warp travelPreview selection preserved after second Z');

      // Close routes and finish warp cleanly to enter roll phase for blocking-modal checks.
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'routes closed');
      await t.game('act', 'warp', 6);
      await t.game('act', 'finishAnim');
      await phase(t, 'roll');

      // --- 3. Blocking modals (Passport and Pause Menu) MUST ignore 'z' ---
      if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
      await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'follow camera before blocking checks');

      await page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open');
      await page.keyboard.press('z');
      await page.waitForTimeout(80);
      const sPass = await t.state();
      t.equal(sPass.ui.modal, 'passport', 'passport stays open after Z');
      t.equal(sPass.ui.camera, 'follow', 'Z is ignored inside Passport modal');
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');

      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'pause menu open');
      await page.keyboard.press('z');
      await page.waitForTimeout(80);
      const sMenu = await t.state();
      t.equal(sMenu.ui.menu, true, 'pause menu stays open after Z');
      t.equal(sMenu.ui.camera, 'follow', 'Z is ignored inside Pause Menu');
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === false, 3000, 'pause menu closed');
    },
  },
];
