// WF-7 Wave 7 Batch W7-B05 regression tests for W6-S2-08 (choose_plan_no_duplicate_reachable_landmark):
// When the nearest missing stamp is already directly reachable on the current roll (opp.nearestReachable &&
// opp.available.includes(opp.nearest.id)), chooseStampPlanHTML() omits the redundant .future-plan sub-block
// so the landmark is named once under 'On this roll (N)'. When the nearest missing stamp is not reachable
// on this roll (even if a farther landmark is), .future-plan still displays the nearest missing stamp and distance.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B05_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W7_B05_SHOT_PREFIX || 'w7b05-s208';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}-${t.viewport}.png`) });
}

async function inspectPlan(t) {
  return t.page.evaluate(() => {
    const plan = document.querySelector('#panel .stamp-plan');
    const rollEl = document.querySelector('#panel .roll-stamps');
    const futureEl = document.querySelector('#panel .future-plan');
    const kickerEl = document.querySelector('#panel .plan-kicker');
    const nearEl = document.querySelector('#panel .nearest');
    const panel = document.querySelector('#panel');
    const norm = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '');
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
      hasPlan: !!plan,
      planText: norm(plan),
      rollText: norm(rollEl),
      futureCount: document.querySelectorAll('#panel .future-plan').length,
      kickerText: norm(kickerEl),
      nearestCount: document.querySelectorAll('#panel .nearest').length,
      nearestText: norm(nearEl),
      futureRect: futureEl ? futureEl.getBoundingClientRect().toJSON() : null,
      planRect: plan ? plan.getBoundingClientRect().toJSON() : null,
    };
  });
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

export const tests = [
  {
    name: 'W6-S2-08 choose_plan_no_duplicate_reachable_landmark: roll 1 suppresses duplicate .future-plan for Arlington Hotel while rolls 3 and 5 retain .future-plan',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 728, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' } });
      const s0 = await t.state();
      const arlington = s0.board.landmarks['History'];
      const quapaw = s0.board.landmarks['Places & Landmarks'];
      t.equal(arlington, 21, 'Arlington Hotel is node 21');
      t.equal(quapaw, 5, 'Quapaw Baths is node 5');

      const resetAt = async (node, stamps = [], theme = 'light') => {
        await t.game('setState', {
          settings: { theme },
          trail: { phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0, players: [{ node, stamps, tickets: 3 }] },
        });
        await waitFor(t, (s) => s.trail?.phase === 'roll' && s.trail.players[0].node === node, 3000, `roll at node ${node}`);
      };

      // Pre-roll at node 0 still displays nearest missing stamp line.
      await resetAt(0, [], 'light');
      const pre = await inspectPlan(t);
      t.equal(pre.hasPlan, false, 'pre-roll has no .stamp-plan');
      t.equal(pre.nearestCount, 1, 'pre-roll keeps nearest missing stamp hint');
      t.equal(pre.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'pre-roll nearest is Arlington Hotel');

      // 1) Roll 1 at Arlington Lawn (node 0, 0 stamps): Arlington Hotel (nearest missing) is directly reachable.
      await t.game('act', 'roll', 1);
      const s1 = await phase(t, 'choose');
      t.expect(s1.trail.dests.includes(arlington), 'roll 1 reaches Arlington Hotel');
      const p1 = await inspectPlan(t);
      t.log('roll 1 plan: ' + JSON.stringify({ planText: p1.planText, futureCount: p1.futureCount, nearestCount: p1.nearestCount }));
      t.equal(p1.overflowX, false, 'roll 1: zero horizontal overflow');
      t.equal(p1.hasPlan, true, 'roll 1: .stamp-plan renders');
      t.equal(p1.rollText, 'On this roll (1): new stamp available at Arlington Hotel.', 'roll 1: names Arlington Hotel under On this roll (1)');
      t.equal(p1.futureCount, 0, 'roll 1: suppresses duplicate .future-plan block when nearest missing stamp is directly reachable');
      t.equal(p1.nearestCount, 0, 'roll 1: omits redundant .nearest line inside .stamp-plan');
      t.equal(countOccurrences(p1.planText, 'Arlington Hotel'), 1, 'roll 1: Arlington Hotel appears exactly once in .stamp-plan');
      await maybeShot(t, 'roll1-deduped');

      // 2) Roll 3 at Arlington Lawn (node 0, 0 stamps): no direct stamp reachable -> .future-plan renders.
      await resetAt(0, [], 'light');
      await t.game('act', 'roll', 3);
      const s3 = await phase(t, 'choose');
      t.expect(!s3.trail.dests.includes(arlington), 'roll 3 does not reach Arlington Hotel');
      const p3 = await inspectPlan(t);
      t.log('roll 3 plan: ' + JSON.stringify({ planText: p3.planText, futureCount: p3.futureCount, kickerText: p3.kickerText, nearestText: p3.nearestText }));
      t.equal(p3.hasPlan, true, 'roll 3: .stamp-plan renders');
      t.expect(/On this roll \(3\): no stamp landmark reachable/i.test(p3.rollText), 'roll 3: states no stamp landmark reachable');
      t.equal(p3.futureCount, 1, 'roll 3: keeps .future-plan when nearest missing stamp is unreachable');
      t.equal(p3.kickerText, 'Future planning (not reachable on a 3):', 'roll 3: .plan-kicker distinguishes unreachable nearest stamp');
      t.equal(p3.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'roll 3: .nearest shows Arlington Hotel and space distance');
      await maybeShot(t, 'roll3-future');

      // 3) Roll 5 at Arlington Lawn (node 0, 0 stamps, Night): Quapaw Baths is reachable on roll 5,
      //    while Arlington Hotel (nearest, 1 away) is NOT reachable on roll 5 -> .future-plan still shows Arlington Hotel.
      await resetAt(0, [], 'dark');
      await t.game('act', 'roll', 5);
      const s5 = await phase(t, 'choose');
      t.expect(s5.trail.dests.includes(quapaw) && !s5.trail.dests.includes(arlington), 'roll 5 reaches Quapaw Baths but not Arlington Hotel');
      const p5 = await inspectPlan(t);
      t.equal(p5.rollText, 'On this roll (5): new stamp available at Quapaw Baths.', 'roll 5: names Quapaw Baths under On this roll (5)');
      t.equal(p5.futureCount, 1, 'roll 5: keeps .future-plan because nearest missing stamp (Arlington Hotel) is not reachable on a 5');
      t.equal(p5.kickerText, 'Future planning (not reachable on a 5):', 'roll 5: kicker states not reachable on a 5');
      t.equal(p5.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'roll 5: future planning names Arlington Hotel without duplicating Quapaw Baths');

      // 4) Another valley node (node 4, 0 stamps, roll 1): Quapaw Baths (node 5) is nearest missing stamp and reachable -> deduped.
      await resetAt(4, [], 'light');
      await t.game('act', 'roll', 1);
      const s4 = await phase(t, 'choose');
      t.expect(s4.trail.dests.includes(quapaw), 'node 4 roll 1 reaches Quapaw Baths');
      const p4 = await inspectPlan(t);
      t.equal(p4.futureCount, 0, 'node 4 roll 1: suppresses duplicate .future-plan for Quapaw Baths');
      t.equal(countOccurrences(p4.planText, 'Quapaw Baths'), 1, 'node 4 roll 1: Quapaw Baths appears exactly once in .stamp-plan');

      // 5) Node 4 holding Places & Landmarks (Quapaw Baths held), roll 1: Quapaw is held (not in opp.available),
      //    nearest missing is another landmark (unreachable on roll 1) -> .future-plan still renders.
      await resetAt(4, ['Places & Landmarks'], 'light');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const p4Held = await inspectPlan(t);
      t.expect(/no new stamp — Quapaw Baths stamp already held/i.test(p4Held.rollText), 'node 4 roll 1 held: reports Quapaw Baths already held');
      t.equal(p4Held.futureCount, 1, 'node 4 roll 1 held: retains .future-plan for next unreachable missing landmark');
      t.expect(/Nearest missing stamp:/.test(p4Held.nearestText) && !/Quapaw Baths/.test(p4Held.nearestText),
        'node 4 roll 1 held: nearest missing stamp is not the held Quapaw Baths: ' + p4Held.nearestText);
    },
  },
];
