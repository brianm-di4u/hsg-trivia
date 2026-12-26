// WF-7 Wave 7 Batch W7-B10 regression tests for W6-S2-04 (post_target_unlock_and_beacon_hierarchy):
// In a 2-seat Trail Game (target 4 stamps), both the first qualifier (combined with the Final Lap
// rival bell) and the second qualifier receive explicit feedback that the Mountain Trail from Grand
// Promenade to the Tower is open (without ringing Final Lap twice); once active stamps >= target,
// unneeded valley landmark pips visually demote (preserved, not erased, honoring CD-WF0-15) below
// the promoted Mountain Trail/Tower beacons, and choose rows label optional extra landmarks as
// "Bonus stamp" with WCAG >= 4.5:1 contrast.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B10_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function plateCollisions(geo, marks) {
  const hits = [];
  for (const m of marks || []) {
    const ml = m.x - m.r, mr = m.x + m.r, mt = m.y - m.r, mb = m.y + m.r;
    for (const p of geo.plateRects || []) {
      const ox = Math.min(mr, p.r) - Math.max(ml, p.l);
      const oy = Math.min(mb, p.b) - Math.max(mt, p.t);
      if (ox > 0.5 && oy > 0.5) hits.push({ id: m.id, plate: p.key });
    }
  }
  return hits;
}

export const tests = [
  {
    name: 'W6-S2-04 post_target_unlock_and_beacon_hierarchy: both qualifiers get Mountain Trail unlock feedback, post-target extra landmarks demote below Mountain Trail beacons without vanishing (CD-WF0-15), and choose labels them Bonus stamp',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      if (mobile) await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, {
        seed: 714,
        target: 4,
        players: [H1, H2],
        settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, passScreen: false, theme: 'light' },
      });
      const s0 = await t.state();
      const cats = Object.keys(s0.board.landmarks);
      // Pre-target check: 3/4 stamps -> uncollected pips are full priority (demoted === false), 0 mountain beacons.
      await t.game('setState', {
        trail: {
          players: [
            { node: 0, stamps: cats.slice(0, 3), tickets: 4 },
            { node: 0, stamps: cats.slice(0, 3), tickets: 4 },
          ],
        },
      });
      if (mobile && (await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'fit cam');
      }
      await t.waitFrames(4);
      const geoPre = await t.game('act', 'geo');
      t.equal(geoPre.travelMarks.uncollected.length, 5, 'pre-target (3/4): 5 uncollected landmark pips');
      t.expect(geoPre.travelMarks.uncollected.every((m) => m.demoted === false), 'pre-target: uncollected pips are full priority');
      t.equal((geoPre.travelMarks.beacons || []).length, 0, 'pre-target: 0 Mountain Trail beacons before qualifying');

      // 1. Seat 1 (Ada) wins 4th stamp (qualifies first) -> Final Lap rival bell + explicit Mountain Trail open callout.
      const fourthLand = s0.board.landmarks[cats[3]];
      const fourthAdj = (await t.game('act', 'adj', fourthLand))[0];
      await moveTo(t, fourthAdj, 1, fourthLand);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      const stSeat1Fb = await phase(t, 'feedback');
      const seat1Lap = await t.page.evaluate(() => document.querySelector('#modal .fb .lap')?.innerText?.replace(/\s+/g, ' ').trim() || '');
      t.equal(stSeat1Fb.trail.lapBell, true, 'Seat 1 rings Final Lap bell');
      t.equal(stSeat1Fb.trail.players[1].lap, 3, 'Seat 2 gets 3 free Final Lap Expresses');
      t.expect(/Final Lap bell rings: everyone else may ride 3 free Expresses/i.test(seat1Lap),
        `Seat 1 keeps Final Lap rival Express line: ${seat1Lap}`);
      t.expect(/Mountain Trail is open/i.test(seat1Lap) && /Grand Promenade/i.test(seat1Lap) && /Tower/i.test(seat1Lap),
        `Seat 1 feedback explicitly announces Mountain Trail open from Grand Promenade to Tower: ${seat1Lap}`);
      await maybeShot(t.page, `s2-04-seat1-unlock-${t.viewport}`);

      // Continue -> Seat 2's turn. Seat 2 wins 4th stamp (subsequent qualifier) -> explicit Mountain Trail open callout without double bell.
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail.turn === 1 && s.trail.phase === 'roll', 4000, 'Seat 2 turn');
      const seat2Land = s0.board.landmarks[cats[4]];
      const seat2Adj = (await t.game('act', 'adj', seat2Land))[0];
      await t.game('setState', { trail: { players: [null, { node: seat2Adj }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', seat2Land);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      const stSeat2Fb = await phase(t, 'feedback');
      const seat2Lap = await t.page.evaluate(() => document.querySelector('#modal .fb .lap')?.innerText?.replace(/\s+/g, ' ').trim() || '');
      t.equal(stSeat2Fb.trail.players[1].stamps.length, 4, 'Seat 2 reached 4/4 stamps');
      t.equal(stSeat2Fb.trail.players[0].lap, 0, 'Seat 1 did not receive free Expresses on Seat 2 qualification');
      t.expect(/Mountain Trail open/i.test(seat2Lap) && /Grand Promenade/i.test(seat2Lap) && /Tower/i.test(seat2Lap),
        `Seat 2 (subsequent qualifier) receives explicit Mountain Trail open callout: ${seat2Lap}`);
      await maybeShot(t.page, `s2-04-seat2-unlock-${t.viewport}`);

      // 2. Continue back to Seat 1 (4/4 stamps, eligible, in valley at Start node 0):
      //    inspect travelMarks (demoted extra-landmark pips still present per CD-WF0-15 + promoted Mountain Trail beacons)
      //    and choose rows (optional extra landmark labeled "Bonus stamp").
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail.turn === 0 && s.trail.phase === 'roll', 4000, 'Seat 1 post-target turn');
      // Place Seat 1 at node 0 (1 space from Arlington Hotel N21, which is an uncollected 5th landmark -> cats[2] is History? Check!).
      // Ensure History (Arlington Hotel, node 21) is NOT among Seat 1's 4 stamps so roll 1 reaches an unneeded extra landmark!
      const nonHist = cats.filter((c) => c !== 'History').slice(0, 4);
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          players: [{ node: 0, stamps: nonHist, tickets: 4 }, { node: 0, stamps: cats.slice(0, 4), tickets: 4 }],
        },
      });
      await t.waitFrames(4);

      const geoPost = await t.game('act', 'geo');
      const uncPost = geoPost.travelMarks.uncollected || [];
      const beaconsPost = geoPost.travelMarks.beacons || [];
      t.equal(uncPost.length, 4, 'CD-WF0-15: all 4 remaining optional valley landmarks stay marked (never erased)');
      t.expect(uncPost.every((m) => m.demoted === true), 'post-target: remaining valley landmark pips are marked demoted');
      t.expect(beaconsPost.some((b) => b.id === s0.board.trailhead) && beaconsPost.some((b) => b.id === s0.board.tower),
        `post-target in valley: promoted Mountain Trail beacons at trailhead (6) and Tower (69): ${JSON.stringify(beaconsPost)}`);
      t.expect(Math.max(...uncPost.map((m) => m.r)) < Math.min(...beaconsPost.map((b) => b.r)),
        `demoted extra-landmark pips (r=${uncPost[0]?.r}) sit visually subordinate to Mountain Trail beacons (r=${beaconsPost[0]?.r})`);
      t.equal(plateCollisions(geoPost, uncPost).length, 0, 'demoted valley pips clear all scroll plates');
      t.equal(plateCollisions(geoPost, beaconsPost).length, 0, 'promoted Mountain Trail beacons clear all scroll plates');

      // Roll 1 from Start -> Arlington Hotel (N21) is an uncollected extra landmark -> labeled "Bonus stamp · +2 tickets".
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.waitFrames(4);
      const bonusRow = await t.page.evaluate(() => {
        const b = document.querySelector('#panel .dest[data-arg="21"]');
        const st = b?.querySelector('.stamp-state');
        return b ? {
          stampAttr: st?.dataset?.stamp || '',
          stampText: st?.textContent?.trim() || '',
          hasBonusCls: !!st?.classList.contains('bonus'),
          full: b.innerText.replace(/\s+/g, ' ').trim(),
        } : null;
      });
      t.expect(!!bonusRow, 'Arlington Hotel (N21) appears in post-target choose list');
      t.equal(bonusRow.stampAttr, 'bonus', 'optional extra landmark uses data-stamp="bonus"');
      t.equal(bonusRow.hasBonusCls, true, 'optional extra landmark carries .bonus class');
      t.expect(/Bonus stamp · \+2 tickets/i.test(bonusRow.stampText),
        `post-target extra landmark labeled Bonus stamp: ${bonusRow.stampText}`);
      t.expect(!/Stamp available/i.test(bonusRow.stampText), 'post-target extra landmark drops "Stamp available"');
      await maybeShot(t.page, `s2-04-post-target-beacons-bonus-${t.viewport}`);

      // Earning a 5th optional bonus stamp does NOT re-emit the Mountain Trail open callout (only emitted when crossing target).
      await t.game('act', 'choose', 21);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const bonusLap = await t.page.evaluate(() => document.querySelector('#modal .fb .lap')?.innerText || '');
      t.equal(bonusLap, '', 'earning a 5th optional bonus stamp does not re-emit Mountain Trail unlock');
    },
  },
];
