// WF-7 Wave 5 Batch W5-B01 regression tests for W6-S3-04:
// Reloading or quitting during vent, order, orderResult (solved & failed), warp, and postcard
// persists earned warps and +1 postcard tickets, restores exact open vent/order/warp decisions,
// prevents undoing failed Time Warps back to choose/order, and rejects tampered special-space saves.
import { soloGame, landOn, phase, H1 } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const readSave = (t) => t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

async function press(t, sel) {
  const b = t.page.locator(sel).first();
  if (t.viewport === 'mobile') { await b.scrollIntoViewIfNeeded(); await b.tap(); }
  else await b.click();
}

async function leaveAndContinue(t, mode) {
  if (mode === 'reload') {
    await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await t.reload();
  } else {
    // Save & quit to title via topbar Home -> Title (or menu)
    await press(t, '#btn-home');
    const quitBtn = t.page.locator('[data-act="goto"][data-arg="title"]:visible');
    if (await quitBtn.count()) await press(t, '[data-act="goto"][data-arg="title"]:visible');
  }
  await press(t, '[data-act="continue-trail"]:visible');
}

export const tests = [
  {
    name: 'W6-S3-04 reload and Save & quit persist vent, order, solved/failed orderResult, warp, and postcard without losing or duplicating rewards',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. VENT: open vent prompt restores exact partner prompt across reload and Save & quit without resetting the roll.
      await soloGame(t, { seed: 71, target: 4, players: [H1], settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      let s0 = await t.state();
      const [vA, vB] = s0.board.vents[0];
      await landOn(t, vA);
      const sVent = await phase(t, 'vent');
      const ventSaved = await readSave(t);
      t.equal(ventSaved.trail.phase, 'vent', 'vent immediately checkpointed in localStorage');
      t.equal(ventSaved.trail.pending.to, vB, 'vent partner persisted');

      for (const mode of ['reload', 'quit']) {
        await leaveAndContinue(t, mode);
        const r = await phase(t, 'vent');
        t.equal(r.trail.players[0].node, vA, `vent (${mode}): stayed on vent node`);
        t.equal(r.trail.pending.to, vB, `vent (${mode}): partner matches`);
        t.equal(r.trail.round, sVent.trail.round, `vent (${mode}): round preserved`);
      }
      // Ride the vent cleanly after restore
      await t.game('act', 'vent', true);
      await t.game('act', 'finishAnim');
      const afterVent = await phase(t, 'roll');
      t.equal(afterVent.trail.players[0].node, vB, 'vent ride works after reload/quit restore');

      // 2. ORDER (with partial pick): restores exact 3 TIMELINE events & partial pick across reload and Save & quit.
      const warpNode = s0.board.types.lastIndexOf('warp'); // node 48
      await landOn(t, warpNode);
      const sOrder = await phase(t, 'order');
      const origEvents = sOrder.trail.pending.events.map((e) => ({ y: e.y, e: e.e }));
      // Tap 1st event to create a partial pick
      await press(t, '#modal [data-act="order-pick"][data-arg="1"]');
      const sPartial = await t.state();
      t.equal(sPartial.trail.pending.picks, [1], 'partial pick recorded');

      for (const mode of ['reload', 'quit']) {
        await leaveAndContinue(t, mode);
        const r = await phase(t, 'order');
        t.equal(r.trail.players[0].node, warpNode, `order (${mode}): stayed on Time Warp node`);
        t.equal(r.trail.pending.events.map((e) => ({ y: e.y, e: e.e })), origEvents, `order (${mode}): exact 3 events restored`);
        t.equal(r.trail.pending.picks, [1], `order (${mode}): partial pick [1] restored`);
      }

      // 3. ORDER RESULT (SOLVED) -> reload/quit preserves earned warp (never drops back to roll)!
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      const solvedSaved = await readSave(t);
      t.equal(solvedSaved.trail.phase, 'warp', 'solved orderResult checkpoints earned warp state');
      await leaveAndContinue(t, 'reload');
      const restoredWarp = await phase(t, 'warp');
      t.equal(restoredWarp.trail.players[0].node, warpNode, 'solved orderResult reload preserves Time Warp node');
      t.equal(restoredWarp.trail.pending.options.length, 8, 'solved orderResult reload preserves all 8 warp options');

      // 4. WARP CHOOSER -> Save & quit and reload keep warp chooser intact, then committing warp works!
      for (const mode of ['quit', 'reload']) {
        await leaveAndContinue(t, mode);
        const rw = await phase(t, 'warp');
        t.equal(rw.trail.pending.options.length, 8, `warp (${mode}): 8 warp options preserved`);
      }
      const chosenLm = restoredWarp.trail.pending.options[0];
      await t.game('act', 'warp', chosenLm);
      await t.game('act', 'finishAnim');
      const qAfterWarp = await phase(t, 'question');
      t.equal(qAfterWarp.trail.players[0].node, chosenLm, 'warp commit works cleanly after reload/quit');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 5. ORDER RESULT (FAILED) -> cannot be undone back to choose or order on reload or Save & quit!
      await landOn(t, warpNode);
      const failOrd = await phase(t, 'order');
      const failRound = failOrd.trail.round;
      const evs = failOrd.trail.pending.events;
      const right = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y);
      await t.game('act', 'order', [right[1], right[0], right[2]]); // deliberately wrong
      const failRes = await phase(t, 'orderResult');
      t.equal(failRes.trail.pending.ok, false, 'failed Time Warp recorded ok=false');
      const failSaved = await readSave(t);
      t.equal(failSaved.trail.phase, 'roll', 'failed orderResult settles to next-turn roll in localStorage');
      t.equal(failSaved.trail.round, failRound + 1, 'failed orderResult advances round in localStorage');

      await leaveAndContinue(t, 'reload');
      const afterFailReload = await phase(t, 'roll');
      t.equal(afterFailReload.trail.round, failRound + 1, 'reloading during failed orderResult cannot undo back to choose/order');
      t.equal(afterFailReload.trail.players[0].node, warpNode, 'remains on Time Warp node on next turn');

      // 6. POSTCARD -> landing checkpoints +1 ticket & post-turn state so reload/quit neither loses nor duplicates the ticket!
      const pcNode = s0.board.types.indexOf('postcard'); // node 9
      const beforePc = await t.state();
      const tixBeforePc = beforePc.trail.players[0].tickets;
      const roundBeforePc = beforePc.trail.round;
      await landOn(t, pcNode);
      const atPc = await phase(t, 'postcard');
      t.equal(atPc.trail.players[0].tickets, tixBeforePc + 1, 'postcard awarded +1 ticket');
      const pcSaved = await readSave(t);
      t.equal(pcSaved.trail.players[0].tickets, tixBeforePc + 1, 'postcard +1 ticket persisted immediately on landing');
      t.equal(pcSaved.trail.round, roundBeforePc + 1, 'postcard post-turn settlement persisted immediately');

      for (const mode of ['quit', 'reload']) {
        await leaveAndContinue(t, mode);
        const afterPc = await phase(t, 'roll');
        t.equal(afterPc.trail.players[0].tickets, tixBeforePc + 1, `postcard (${mode}): +1 ticket preserved, never lost or duplicated`);
        t.equal(afterPc.trail.players[0].node, pcNode, `postcard (${mode}): stayed on postcard node`);
        t.equal(afterPc.trail.round, roundBeforePc + 1, `postcard (${mode}): round settled once`);
      }

      // 7. TAMPER RESISTANCE: restoreDecision() rejects forged vent partner, non-TIMELINE order event, and replaces forged warp options.
      const baseSnap = await readSave(t);
      // 7a. Forged vent partner
      const badVent = structuredClone(baseSnap);
      badVent.trail.players[0].node = vA;
      badVent.trail.phase = 'vent';
      badVent.trail.pending = { kind: 'vent', to: 69, cold: false };
      await t.page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify(d)), [KEY, badVent]);
      await t.reload();
      await press(t, '[data-act="continue-trail"]:visible');
      t.equal((await phase(t, 'roll')).trail.pending, null, 'tampered vent partner rejected');

      // 7b. Forged Time Warp event prose not in TIMELINE.events
      const badOrder = structuredClone(baseSnap);
      badOrder.trail.players[0].node = warpNode;
      badOrder.trail.phase = 'order';
      badOrder.trail.pending = { kind: 'order', events: [{ y: 1800, e: 'Forged event 1' }, { y: 1850, e: 'Forged event 2' }, { y: 1900, e: 'Forged event 3' }], picks: [] };
      await t.page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify(d)), [KEY, badOrder]);
      await t.reload();
      await press(t, '[data-act="continue-trail"]:visible');
      t.equal((await phase(t, 'roll')).trail.pending, null, 'tampered non-TIMELINE order events rejected');

      // 7c. Forged warp options including Tower 69 -> recomputed strictly from warpOptions(p)
      const badWarp = structuredClone(baseSnap);
      badWarp.trail.players[0].node = warpNode;
      badWarp.trail.players[0].stamps = [];
      badWarp.trail.phase = 'warp';
      badWarp.trail.pending = { kind: 'warp', options: [69] };
      await t.page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify(d)), [KEY, badWarp]);
      await t.reload();
      await press(t, '[data-act="continue-trail"]:visible');
      const safeWarp = await phase(t, 'warp');
      t.expect(!safeWarp.trail.pending.options.includes(69) && safeWarp.trail.pending.options.length === 8,
        'tampered warp options replaced with authoritative warpOptions(p)');
    },
  },
];
