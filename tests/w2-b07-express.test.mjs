// WF-7 Wave 2 Batch W2-B07 regression tests for W2-P-N02 (merged W6-S2-08, W6-S3-15):
// Final Lap free Express offer displays destination, landmark question, and remaining free rides (3, 2, 1)
// in both the action button and the roster, consumes one credit and zero tickets per ride, survives save & resume,
// restores the 6-ticket fare at zero credits, and keeps solo Final Lap free of rival offers.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W2_B07_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W2-P-N02 w2p-express-balance: 0-ticket rival sees 3, 2, 1 free rides + landmark question across save/resume, then 6-ticket fare disabled',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { target: 4, seed: 31, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, passScreen: false, timer: 0 } });
      const s0 = await t.state();
      const lands = Object.keys(s0.board.landmarks);
      const lastNode = s0.board.landmarks[lands[3]];
      const adj = (await t.game('act', 'adj', lastNode))[0];

      // Ada has 3/4 stamps, Bo has 0 stamps and 0 tickets. Ada earns her 4th stamp to ring the Final Lap bell.
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ stamps: lands.slice(0, 3), tickets: 3 }, { stamps: [], tickets: 0 }] } });
      await moveTo(t, adj, 1, lastNode);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');

      // Now it's Bo's turn with 3 free rides and 0 tickets.
      await waitFor(t, (s) => s.trail?.turn === 1 && s.trail?.phase === 'roll', 4000, 'Bo turn with 3 free rides');

      for (const expectedLeft of [3, 2, 1]) {
        const sBefore = await t.state();
        t.equal(sBefore.trail.players[1].lap, expectedLeft, `Bo has ${expectedLeft} free rides before use`);
        t.equal(sBefore.trail.players[1].tickets, 0, `Bo still has 0 tickets before ride ${expectedLeft}`);

        const expBtn = t.page.locator('#panel [data-act="express"]');
        const label = (await expBtn.innerText()).replace(/\s+/g, ' ').trim();
        const aria = await expBtn.ariaSnapshot();
        const rosterText = (await t.page.locator('#panel .players .pl').nth(1).innerText()).replace(/\s+/g, ' ').trim();
        const rideRe = expectedLeft === 1 ? /1 free ride\b/i : new RegExp(`${expectedLeft} free rides\\b`, 'i');

        t.expect(await expBtn.isEnabled(), `Express enabled at 0 tickets with ${expectedLeft} left`);
        t.expect(/Express to .+/i.test(label), `Express names destination (${expectedLeft} left): ${label}`);
        t.expect(/free, Final Lap/i.test(label) && rideRe.test(label), `Express shows ${expectedLeft} free ride(s) left: ${label}`);
        t.expect(/landmark question/i.test(label), `Express states landmark question follows: ${label}`);
        t.expect(rideRe.test(aria) && /landmark question/i.test(aria), `Accessible name includes count & landmark question: ${aria}`);
        t.expect(rideRe.test(rosterText), `Roster distinguishes ${expectedLeft} free ride(s): ${rosterText}`);

        if (expectedLeft === 3) await maybeShot(t, 'w2b07-express-3left');
        if (expectedLeft === 1) await maybeShot(t, 'w2b07-express-1left');

        // Use one free ride, miss the landmark question so Bo stays unqualified with 0 stamps and 0 tickets.
        await expBtn.click();
        await t.game('act', 'finishAnim');
        const qState = await phase(t, 'question');
        t.equal(qState.question.purpose, 'expressLandmark', `ride ${expectedLeft} opens expressLandmark question`);
        t.equal(qState.trail.players[1].lap, expectedLeft - 1, `ride ${expectedLeft} consumed exactly 1 credit`);
        t.equal(qState.trail.players[1].tickets, 0, `ride ${expectedLeft} charged 0 tickets`);
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        await t.game('act', 'continue');

        // Ada takes a quick turn, then save & reload before Bo's next turn to verify lap balance persists.
        await waitFor(t, (s) => s.trail?.turn === 0 && s.trail?.phase === 'roll', 4000, 'Ada turn after Bo');
        if (expectedLeft === 3) {
          // Save & reload across turns to confirm Bo's remaining 2 free rides survive resume.
          await t.reload();
          await t.game('act', 'ui', 'continue-trail');
          await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 4000, 'resumed trip');
          t.equal((await t.state()).trail.players[1].lap, 2, 'Bo keeps 2 free rides across save & resume');
        }
        // Advance Ada's turn cleanly back to Bo (land on Postcard to avoid extra question).
        const stAda = await t.state();
        const pcNode = stAda.board.types.indexOf('postcard');
        const pcAdj = (await t.game('act', 'adj', pcNode))[0];
        await moveTo(t, pcAdj, 1, pcNode);
        await phase(t, 'postcard');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.trail?.turn === 1 && s.trail?.phase === 'roll', 4000, `Bo next turn (${expectedLeft - 1} left)`);
      }

      // After all 3 free rides are spent, Bo has 0 credits and 0 tickets -> paid 6-ticket fare returns and is disabled.
      const sZero = await t.state();
      t.equal(sZero.trail.players[1].lap, 0, 'Bo has 0 free rides remaining');
      t.equal(sZero.trail.players[1].tickets, 0, 'Bo still has 0 tickets');
      const paidBtn = t.page.locator('#panel [data-act="express"]');
      const paidLabel = (await paidBtn.innerText()).replace(/\s+/g, ' ').trim();
      const rosterZero = (await t.page.locator('#panel .players .pl').nth(1).innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Express to .+ · 6 tickets · landmark question/i.test(paidLabel), 'Paid 6-ticket fare returns at 0 credits: ' + paidLabel);
      t.expect(!(await paidBtn.isEnabled()), 'Paid Express is disabled at 0 tickets');
      t.expect(!/free ride/i.test(rosterZero), 'Roster clears free ride badge at 0 credits: ' + rosterZero);
    },
  },
  {
    name: 'W2-P-N02 w6s2-remaining-free-rides & w6s3-free-express: 6-ticket rival spends 0 tickets on 3 free rides across resume, then sees enabled 6-ticket fare, and solo announces climb alone',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // Part A: Multiplayer rival holding 6 tickets and needing 4 stamps spends 3 free rides without touching tickets, then sees enabled 6-ticket fare.
      await soloGame(t, { target: 4, seed: 37, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, passScreen: false, timer: 0 } });
      const s0 = await t.state();
      const lands = Object.keys(s0.board.landmarks);
      const lastNode = s0.board.landmarks[lands[3]];
      const adj = (await t.game('act', 'adj', lastNode))[0];

      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ stamps: lands.slice(0, 3), tickets: 3 }, { stamps: [], tickets: 6 }] } });
      await moveTo(t, adj, 1, lastNode);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail?.turn === 1 && s.trail?.phase === 'roll', 4000, 'Bo turn with 6 tickets');

      for (const expectedLeft of [3, 2, 1]) {
        const expBtn = t.page.locator('#panel [data-act="express"]');
        const label = (await expBtn.innerText()).replace(/\s+/g, ' ').trim();
        const rideRe = expectedLeft === 1 ? /1 free ride\b/i : new RegExp(`${expectedLeft} free rides\\b`, 'i');
        t.expect(rideRe.test(label) && /landmark question/i.test(label), `6-ticket rival sees ${expectedLeft} free ride(s): ${label}`);
        await expBtn.click();
        await t.game('act', 'finishAnim');
        await phase(t, 'question');
        t.equal((await t.state()).trail.players[1].tickets, 6, `tickets untouched on free ride ${expectedLeft}`);
        t.equal((await t.state()).trail.players[1].lap, expectedLeft - 1, `lap decremented to ${expectedLeft - 1}`);
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.trail?.turn === 0 && s.trail?.phase === 'roll', 4000, 'Ada turn');

        if (expectedLeft === 2) {
          await t.reload();
          await t.game('act', 'ui', 'continue-trail');
          await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 4000, 'resumed trip');
          t.equal((await t.state()).trail.players[1].lap, 1, '1 free ride survives resume');
          t.equal((await t.state()).trail.players[1].tickets, 6, '6 tickets survive resume');
        }
        const pcNode = (await t.state()).board.types.indexOf('postcard');
        const pcAdj = (await t.game('act', 'adj', pcNode))[0];
        await moveTo(t, pcAdj, 1, pcNode);
        await phase(t, 'postcard');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.trail?.turn === 1 && s.trail?.phase === 'roll', 4000, 'Bo back on roll');
      }

      const paidBtn = t.page.locator('#panel [data-act="express"]');
      const paidLabel = (await paidBtn.innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Express to .+ · 6 tickets · landmark question/i.test(paidLabel), '6-ticket fare shown after 3 free rides: ' + paidLabel);
      t.expect(await paidBtn.isEnabled(), 'Paid 6-ticket Express is enabled for 6-ticket rival');
      t.equal((await t.state()).trail.players[1].tickets, 6, 'all 6 tickets preserved through 3 free rides');

      // Part B: Solo qualification announces own mountain climb without mentioning rivals.
      await soloGame(t, { target: 4, seed: 39, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { phase: 'roll', players: [{ stamps: lands.slice(0, 3), tickets: 3 }] } });
      await moveTo(t, adj, 1, lastNode);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const lapMsg = (await t.page.locator('.qcard .fb .lap').innerText()).trim();
      t.expect(/Mountain Trail is open/i.test(lapMsg) && !/everyone else|free Express/i.test(lapMsg), 'solo announces climb alone: ' + lapMsg);
    },
  },
];
