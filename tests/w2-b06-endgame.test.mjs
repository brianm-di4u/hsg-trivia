// WF-7 Wave 2 Batch W2-B06 regression tests for W1-S5-07 (merged W5-S1-08):
// Endgame messages accurately reflect actual Time Warp destinations (missing landmark vs all-8-stamps Grand Promenade trailhead),
// solo vs multiplayer Final Lap bell messages and catch-up Express credits, and eligible climb Short Cut / Tower rules.
import { soloGame, moveTo, landOn, phase, waitFor, H1, H2 } from './helpers.mjs';

const H3 = { kind: 'human', name: 'Cy' };

export const tests = [
  {
    name: 'W1-S5-07 Time Warp predicts Grand Promenade trailhead and ends turn with all 8 stamps, and predicts landmark question when missing one',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 25, target: 8, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      const warpNode = s0.board.types.indexOf('warp');
      const allCats = Object.keys(s0.board.landmarks);
      const sevenStamps = allCats.slice(0, 7);
      const missingCat = allCats[7];
      const missingNode = s0.board.landmarks[missingCat];

      // --- Case 1: Missing 1 stamp (7 of 8) ---
      await t.game('setState', { trail: { players: [{ stamps: sevenStamps }] } });
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      const res7 = (await t.page.locator('#modal').innerText()).replace(/\s+/g, ' ');
      t.expect(/choose a landmark to warp to/i.test(res7), '7 stamps orderResult predicts landmark: ' + res7);
      t.expect(!/trailhead/i.test(res7), '7 stamps orderResult does not claim trailhead: ' + res7);
      await t.game('act', 'continue');
      let s = await phase(t, 'warp');
      t.equal(s.trail.pending.options, [missingNode], '7 stamps offers missing landmark');
      const chooser7 = (await t.page.locator('#modal').innerText()).replace(/\s+/g, ' ');
      t.expect(/Warp to a landmark/i.test(chooser7) && /answer its question/i.test(chooser7), '7 stamps warp chooser predicts landmark question: ' + chooser7);
      await t.page.locator('#modal [data-act="warp"]').first().click();
      await t.game('act', 'finishAnim');
      s = await phase(t, 'question');
      t.equal(s.trail.players[0].node, missingNode, 'warped to missing landmark');
      t.equal(s.question.purpose, 'warpLandmark', 'missing stamp opens landmark question');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // --- Case 2: All 8 stamps (full passport) ---
      const after8 = await t.state();
      t.equal(after8.trail.players[0].stamps.length, 8, 'player now holds all 8 stamps');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      const res8 = (await t.page.locator('#modal').innerText()).replace(/\s+/g, ' ');
      t.expect(/Grand Promenade trailhead/i.test(res8), '8 stamps orderResult predicts Grand Promenade trailhead: ' + res8);
      t.expect(/turn ends there/i.test(res8), '8 stamps orderResult states turn ends there: ' + res8);
      t.expect(!/choose a landmark to warp to/i.test(res8), '8 stamps orderResult does not promise a landmark: ' + res8);
      await t.shot('w2b06-warp-full-result');

      await t.game('act', 'continue');
      s = await phase(t, 'warp');
      t.equal(s.trail.pending.options, [s0.board.trailhead], '8 stamps offers only Grand Promenade trailhead (node 6)');
      const chooser8 = (await t.page.locator('#modal').innerText()).replace(/\s+/g, ' ');
      t.expect(/Warp to the trailhead/i.test(chooser8), '8 stamps warp heading names trailhead: ' + chooser8);
      t.expect(/Grand Promenade trailhead/i.test(chooser8), '8 stamps warp copy names Grand Promenade trailhead: ' + chooser8);
      t.expect(/8 movement points to Tower/i.test(chooser8), '8 stamps warp row shows 8 movement points to Tower: ' + chooser8);
      t.equal(await t.page.locator('#modal [data-act="warp"] canvas').first().getAttribute('data-icon'), 'trailhead', '8 stamps warp row uses trailhead icon, not landmark rim');
      t.expect(/no landmark question|turn ends there/i.test(chooser8), '8 stamps warp copy clarifies no landmark question / turn ends: ' + chooser8);
      t.expect(!/Pick a landmark you don’t have yet/i.test(chooser8), '8 stamps warp does not promise an unstamped landmark: ' + chooser8);
      t.expect(!/You’ll answer its question right away/i.test(chooser8), '8 stamps warp does not promise an immediate question: ' + chooser8);
      await t.shot('w2b06-warp-full-chooser');

      const roundBefore = s.trail.round;
      await t.page.locator('#modal [data-act="warp"]').first().click();
      await t.game('act', 'finishAnim');
      s = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.round === roundBefore + 1, 4000, 'turn ended at trailhead');
      t.equal(s.trail.players[0].node, s0.board.trailhead, 'arrived at Grand Promenade trailhead');
      t.equal(s.question, null, 'no landmark question opened at trailhead');
    },
  },

  {
    name: 'W1-S5-07 solo Final Lap announces open ascent without rival rides; multiplayer grants 3 free Express credits once per trailing rival',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- Solo game ---
      await soloGame(t, { seed: 11, target: 4, players: [H1], settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      let s0 = await t.state();
      const cats = Object.keys(s0.board.landmarks);
      const fourthLand = s0.board.landmarks[cats[3]];
      await t.game('setState', { trail: { players: [{ stamps: cats.slice(0, 3), tickets: 3 }] } });
      await moveTo(t, (await t.game('act', 'adj', fourthLand))[0], 1, fourthLand);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      let s = await phase(t, 'feedback');

      const soloFeedback = (await t.page.locator('#modal .fb').innerText()).replace(/\s+/g, ' ');
      t.equal(s.trail.lapBell, true, 'solo Final Lap bell rang');
      t.equal(s.trail.players[0].lap, 0, 'solo player gets no rival Express credits');
      t.expect(/Final Lap/i.test(soloFeedback) && /Mountain Trail|Grand Promenade|Tower/i.test(soloFeedback),
        'solo feedback announces open ascent: ' + soloFeedback);
      t.expect(!/everyone else|free Express/i.test(soloFeedback),
        'solo feedback does not offer rival free Express rides: ' + soloFeedback);
      t.expect(!s.trail.log.some((l) => /everyone else|free Express/i.test(l)),
        'solo log does not promise rival free Express rides: ' + s.trail.log[0]);
      await t.shot('w2b06-solo-final-lap');
      await t.game('act', 'continue');
      s = await phase(t, 'roll');
      t.equal(s.trail.players[0].stamps.length, 4, 'solo player qualified for climb');

      // --- Multiplayer game (3 humans: Ada qualifies first, Bo and Cy trail) ---
      await soloGame(t, { seed: 12, target: 4, players: [H1, H2, H3], settings: { timer: 0, motion: 'reduced', seenCoach: true, passScreen: false } });
      s0 = await t.state();
      const fourthLandMp = s0.board.landmarks[cats[3]];
      await t.game('setState', { trail: { players: [
        { stamps: cats.slice(0, 3), tickets: 3 },
        { stamps: cats.slice(0, 1), tickets: 0 },
        { stamps: cats.slice(0, 3), tickets: 1 },
      ] } });
      await moveTo(t, (await t.game('act', 'adj', fourthLandMp))[0], 1, fourthLandMp);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      s = await phase(t, 'feedback');
      const mpFeedback = (await t.page.locator('#modal .fb').innerText()).replace(/\s+/g, ' ');
      t.equal(s.trail.lapBell, true, 'multiplayer Final Lap bell rang');
      t.equal(s.trail.players[0].lap, 0, 'qualifier gets 0 credits');
      t.equal(s.trail.players[1].lap, 3, 'trailing rival Bo gets 3 free Express credits');
      t.equal(s.trail.players[2].lap, 3, 'trailing rival Cy gets 3 free Express credits');
      t.expect(/Final Lap bell rings: everyone else may ride 3 free Expresses/i.test(mpFeedback),
        'multiplayer feedback promises 3 free Expresses: ' + mpFeedback);

      // Advance to Bo, spend 1 free ride, then let Cy qualify: bell must NOT ring twice or refill Bo's credits
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.turn === 1 && x.trail.phase === 'roll', 4000, 'Bo turn');
      await t.game('act', 'express');
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.turn === 2 && x.trail.phase === 'roll', 4000, 'Cy turn');
      const beforeCy = await t.state();
      t.equal(beforeCy.trail.players[1].lap, 2, 'Bo has 2 free rides left');
      await t.game('act', 'express');
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      const afterCy = await phase(t, 'feedback');
      t.equal(afterCy.trail.players[2].stamps.length, 4, 'Cy reached 4 stamps');
      t.equal(afterCy.trail.players[1].lap, 2, 'Bo credits were not re-granted when Cy qualified');
    },
  },

  {
    name: 'W5-S1-08 eligible climb from Grand Promenade aligns Short Cut cost, 8 movement points to Tower, and Tower overshoot',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 19, target: 8, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      const allCats = Object.keys(s0.board.landmarks);
      await t.game('setState', { trail: { players: [{ node: s0.board.trailhead, stamps: allCats, tickets: 4 }] } });
      const goalText = (await t.page.locator('#panel .objective').innerText()).replace(/\s+/g, ' ');
      t.expect(/8 movement points/i.test(goalText), 'trailhead shows 8 movement points to Tower: ' + goalText);

      // Climb to fork 62 (6 -> 60 -> 61 -> 62 = 3 steps) and inspect roll 2 (Short Cut 63 vs Peak Trail 66)
      await t.game('act', 'roll', 3);
      await phase(t, 'choose');
      t.expect((await t.state()).trail.dests.includes(62), 'roll 3 reaches fork 62');
      await t.game('act', 'choose', 62);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      await t.game('act', 'roll', 2);
      const forkState = await phase(t, 'choose');
      t.expect(forkState.trail.dests.includes(63) && forkState.trail.dests.includes(66),
        'roll 2 from fork offers Short Cut 63 (2 pts) and Peak Trail 66 (1+1 pts): ' + forkState.trail.dests.join(','));
      const scText = (await t.page.locator('#panel .dest[data-arg="63"]').innerText()).replace(/\s+/g, ' ');
      t.expect(/2 pts\/space/i.test(scText) && /3 movement points left/i.test(scText), 'Short Cut 63 states 2 pts/space & 3 left: ' + scText);

      // Tower arrival with excess roll from 68 (1 movement point away, roll 5)
      await t.game('setState', { trail: { phase: 'roll', dests: [], roll: null, players: [{ node: 68, stamps: allCats, tickets: 4 }] } });
      await t.game('act', 'roll', 5);
      const towerOffer = await phase(t, 'choose');
      t.expect(towerOffer.trail.dests.includes(s0.board.tower), 'excess roll 5 from 68 reaches Tower 69');
      const towerText = (await t.page.locator(`#panel .dest[data-arg="${s0.board.tower}"]`).innerText()).replace(/\s+/g, ' ');
      t.expect(/extra movement stops here/i.test(towerText), 'Tower option documents excess absorption: ' + towerText);
      await t.game('act', 'choose', s0.board.tower);
      await t.game('act', 'finishAnim');
      const arrived = await phase(t, 'summit');
      t.equal(arrived.trail.players[0].node, s0.board.tower, 'arrived at Tower');
      t.equal(arrived.trail.winner, null, 'arrival alone does not win');

      // Help page documents Time Warp full-passport trailhead and Short Cut / Tower rules
      await t.page.click('#btn-help');
      const helpText = (await t.page.locator('#scene-help').innerText()).replace(/\s+/g, ' ');
      t.expect(/trailhead/i.test(helpText) && /Short Cut costs 2/i.test(helpText) && /extra movement stops at the Mountain Tower/i.test(helpText),
        'Help documents trailhead warp, Short Cut 2-pt cost, and Tower overshoot');
    },
  },
];
