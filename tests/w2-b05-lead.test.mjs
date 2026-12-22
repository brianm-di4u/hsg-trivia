// WF-7 Wave 2 Batch W2-B05 regression tests for W1-S3-04 (merged W6-S2-06) & W1-S2-11 w6s3-weighted-climb UI:
// Qualified lead comparison by minimum weighted movement to Tower (clearing ties regardless of tickets),
// per-climber remaining movement display, stage-accurate objective & Passport guidance, Help overshoot/branch rules,
// and pre-target guidance retention.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, phase, soloGame, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const PROOF_DIR = process.env.W2_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function roster(t) {
  return t.page.evaluate(() => [...document.querySelectorAll('#panel .pl')].map((el) => ({
    ahead: !!el.querySelector('.lead'),
    leadText: el.querySelector('.lead')?.textContent?.trim() || '',
    tied: !!el.querySelector('.climb-tie'),
    dist: el.querySelector('.climb-dist')?.textContent?.trim() || '',
    text: el.textContent.replace(/\s+/g, ' ').trim(),
  })));
}

export const tests = [
  {
    name: 'W1-S3-04 tower-climb-lead: closer climber leads despite fewer tickets, equal distance clears lead, excess reaches Summit without winning, pre-target works',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 51, target: 4, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });

      // 1. Pre-target guidance still works: stamps + tickets govern lead, nearest missing stamp shows, objective asks for 4 stamps.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', players: [{ node: 0, stamps: ALL.slice(0, 1), tickets: 1 }, { node: 0, stamps: [], tickets: 9 }] },
      });
      await t.waitForStable(4000);
      let r = await roster(t);
      t.equal(r.map((x) => x.ahead), [true, false], 'pre-target: more stamps outweighs tickets');
      t.equal(await t.page.locator('#panel .nearest').count(), 1, 'pre-target nearest missing stamp shows');
      t.expect(/Collect 4 stamps/.test(await t.page.locator('#panel .objective').innerText()), 'pre-target objective asks for stamps');

      // 2. Qualified table: A has 0 tickets at Peak Trail 68 (1 pt left), B has 1 ticket at trailhead 6 (8 pts left).
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 0 }, { node: 6, stamps: ALL.slice(0, 4), tickets: 1 }] },
      });
      await t.waitForStable(4000);
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [true, false], 'A at 68 (1 pt left, 0 tickets) leads B at 6 (8 pts left, 1 ticket)');
      t.expect(/1 pt to Tower/.test(r[0].dist) && /1 movement point/.test(r[0].text), 'A displays 1 movement point to Tower: ' + r[0].text);
      t.expect(/8 pts to Tower/.test(r[1].dist) && /8 movement points/.test(r[1].text), 'B displays 8 movement points to Tower: ' + r[1].text);
      t.expect(/1 movement point left/i.test(await t.page.locator('#panel .objective').innerText()), 'objective updates to 1 movement point left at 68');
      await maybeShot(t, 'w2b05-lead-68vs6');

      // Passport reflects remaining climb movement points when opened on 68.
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (x) => x.ui.modal === 'passport', 3000, 'passport open');
      const ppText = await t.page.locator('#modal .passport').innerText();
      t.expect(/1 movement point left/i.test(ppText) && /Short Cut costs 2/i.test(ppText), 'Passport shows weighted climb status: ' + ppText);
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (x) => x.ui.modal === null, 3000, 'passport closed');

      // 3. Place B at Short Cut 64 (also 1 pt left, 1 ticket vs A's 0 tickets) -> equal distance clears unique lead.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 0 }, { node: 64, stamps: ALL.slice(0, 4), tickets: 1 }] },
      });
      await t.waitForStable(4000);
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [false, false], 'equal climb distance (1 vs 1) clears unique lead despite ticket gap');
      t.equal(r.map((x) => x.tied), [true, true], 'both tied climbers show tied marker without .lead');

      // 4. Roll 4 (> 1) for A at 68 and choose Tower 69 -> excess absorbed, reaches Summit card without winning.
      await t.game('act', 'roll', 4);
      const s4 = await phase(t, 'choose');
      t.expect(s4.trail.dests.includes(69), 'excess roll 4 from 68 reaches Tower 69');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      const sum = await phase(t, 'summit');
      t.equal(sum.trail.winner, null, 'arriving at Tower with excess movement never wins automatically');

      // 5. Help screen documents Peak Trail 1/space, Short Cut 2/space, and Tower overshoot absorption.
      await t.game('scene', 'help');
      const helpText = await t.page.locator('#scene-help').innerText();
      t.expect(/Peak Trail costs 1/i.test(helpText) && /Short Cut costs 2/i.test(helpText) && /Mountain Tower absorbs extra movement/i.test(helpText),
        'Help explains branch costs and Tower overshoot');
    },
  },

  {
    name: 'W1-S3-04 w6s2-compare-climbers & tower-branch-recovery: tied at fork 62, 63 vs 66 tie, next roll shifts lead, miss returns to 6 with 8 pts',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 61, target: 4, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });

      // 1. Two qualified travelers at fork 62 with different balances (6 vs 1) -> both 5 pts left, no unique lead.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 6 }, { node: 62, stamps: ALL.slice(0, 4), tickets: 1 }] },
      });
      await t.waitForStable(4000);
      let r = await roster(t);
      t.equal(r.map((x) => x.ahead), [false, false], 'both at fork 62 (5 pts each): no unique lead');
      t.expect(/5 pts to Tower/.test(r[0].dist) && /5 pts to Tower/.test(r[1].dist), 'both display 5 pts to Tower');
      t.expect(/Trail fork · 5 movement points/i.test(await t.page.locator('#panel .objective').innerText()), 'objective shows Trail fork · 5 movement points');

      // 2. Traveler A rolls 2 and takes Short Cut 63 (3 pts left) -> resolve capped steepClimb check (miss keeps A at 63) -> A leads B (5 pts left).
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('act', 'choose', 63);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.turn === 1 && x.trail.phase === 'roll', 4000, 'B turn after A lands on 63');
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [true, false], 'A at 63 (3 pts) leads B at 62 (5 pts)');

      // 3. Traveler B rolls 2 and takes Peak Trail 66 (3 pts left) -> resolve capped spurPrep check -> tied again (3 vs 3), lead clears!
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('act', 'choose', 66);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.turn === 0 && x.trail.phase === 'roll', 4000, 'A turn after B lands on 66');
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [false, false], 'A at 63 (3 pts) and B at 66 (3 pts) are tied: no unique lead');
      t.expect(/3 movement points left/i.test(await t.page.locator('#panel .objective').innerText()) && /Roll 1 returns/i.test(await t.page.locator('#panel .objective').innerText()),
        'A objective at 63 warns roll 1 returns to Trail fork');
      await maybeShot(t, 'w2b05-tied-63vs66');

      // 4. A rolls 1 at 63 -> forced retreat to 62 (5 pts left) -> resolve A's once-per-ascent spurPrep -> B at 66 (3 pts left) takes the lead!
      await t.game('act', 'roll', 1);
      const s63 = await phase(t, 'choose');
      t.equal(s63.trail.dests, [62], 'A at 63 rolling 1 can only return to 62');
      await t.game('act', 'choose', 62);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.turn === 1 && x.trail.phase === 'roll', 4000, 'B turn after A retreats to 62');
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [false, true], 'B at 66 (3 pts) now leads A at 62 (5 pts)');

      // 5. B rolls 1 at 66 -> 67 (Uphill, 2 pts) and 65 (Return, 4 pts), chooses 67 via UI -> remains leader at 2 pts.
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const b67 = t.page.locator('#panel .dest[data-arg="67"]');
      const b65 = t.page.locator('#panel .dest[data-arg="65"]');
      t.expect(/Uphill.*2 movement points/.test(await b67.innerText()), '67 shows Uphill + 2 movement points');
      t.expect(/Return.*4 movement points/.test(await b65.innerText()), '65 shows Return + 4 movement points');
      if (t.viewport === 'mobile') await b67.tap(); else await b67.click();
      await waitFor(t, (x) => x.trail.turn === 0 && x.trail.phase === 'roll', 4000, 'A turn after B reaches 67');
      r = await roster(t);
      t.equal(r.map((x) => x.ahead), [false, true], 'B at 67 (2 pts) leads A at 62 (5 pts)');
      t.expect(/2 pts to Tower/.test(r[1].dist), 'B shows 2 pts to Tower');

      // 6. Branch recovery: A reaches Tower from 64 with 6 tickets, misses -> returns to 6 with 8 pts, 4 stamps, 5 tickets, fresh roll works.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', players: [{ node: 64, stamps: ALL.slice(0, 4), tickets: 6 }, { node: 67, stamps: ALL.slice(0, 4), tickets: 1 }] },
      });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      await waitFor(t, (x) => x.trail.players[0].node === 6 && x.trail.players[0].tickets === 5, 4000, 'A returned to 6 with 5 tickets');
      // Switch back to A's turn to inspect post-miss objective and fresh roll
      await t.game('setState', { trail: { turn: 0, phase: 'roll' } });
      await t.waitForStable(4000);
      t.expect(/8 movement points/i.test(await t.page.locator('#panel .objective').innerText()), 'post-miss trailhead objective reads 8 movement points');
      await t.game('act', 'roll', 1);
      const freshRoll = await phase(t, 'choose');
      t.expect(freshRoll.trail.dests.includes(60), 'fresh roll from 6 offers spur entry 60');
    },
  },
];
