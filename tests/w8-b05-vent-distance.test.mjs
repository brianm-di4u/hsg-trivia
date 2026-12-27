// WF-7 Wave 8 Batch W8-B05 regression tests for W6-S2-01 (vent_goal_distance_comparison):
// Landed Steam Vent (nodes 3/30) and Cold Spring (nodes 13/47) prompts display neutral, factual
// Stay-vs-Ride distances to the active objective matching nearestStampFrom() pre-target and
// hops(..., TOWER, true) post-target on desktop & mobile, keeping approved spring prose,
// Y/N shortcuts, Cold Spring zero-steam naming, and centered modal isolation intact.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';
import { NODES, TOWER, LANDMARK, DISTRICTS, hops, ventPartner, isColdSpring } from '../src/js/board.js';

const SHOT_DIR = process.env.W8_B05_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B05_SHOT_PREFIX || 'after';
const ALL_6 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports'];

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

function expectedNearest(node, stamps) {
  const left = DISTRICTS.filter((d) => !stamps.includes(d.cat)).map((d) => LANDMARK[d.cat]).filter((id) => id !== node);
  const id = left.reduce((best, x) => (hops(node, x, false) < hops(node, best, false) ? x : best), left[0]);
  return { id, name: NODES[id].name, spaces: hops(node, id, false) };
}

function plural(n, w) {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}

export const tests = [
  {
    name: 'W6-S2-01 vent_goal_distance_comparison: Steam Vent and Cold Spring prompts show neutral Stay-vs-Ride distances pre-target (nearestStampFrom) and post-target (Tower hops) and resolve cleanly via Y/N',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const scenarios = [
        { tag: 'vent-pre', node: 3, stamps: [], key: 'n', expectNode: 3 },
        { tag: 'cold-pre', node: 13, stamps: [], key: 'y', expectNode: 47 },
        { tag: 'vent-post', node: 3, stamps: ALL_6, key: 'y', expectNode: 30 },
        { tag: 'cold-post', node: 13, stamps: ALL_6, key: 'n', expectNode: 13 },
      ];

      for (const sc of scenarios) {
        const partner = ventPartner(sc.node);
        const cold = isColdSpring(sc.node);
        const eligible = sc.stamps.length >= 6;

        await soloGame(t, {
          seed: 821,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true, theme: sc.tag.endsWith('post') ? 'dark' : 'light' },
        });
        await t.game('setState', {
          trail: {
            phase: 'roll',
            players: [{ node: 0, stamps: sc.stamps.slice(), tickets: 5 }],
          },
        });
        await landOn(t, sc.node);
        await phase(t, 'vent');

        const info = await page.evaluate(() => {
          const modal = document.querySelector('#modal');
          const card = modal?.querySelector('.mcard');
          const ride = card?.querySelector('.vent-compare [data-side="ride"]')?.textContent?.replace(/\s+/g, ' ').trim() || '';
          const stay = card?.querySelector('.vent-compare [data-side="stay"]')?.textContent?.replace(/\s+/g, ' ').trim() || '';
          const fact = card?.querySelector('.fact')?.textContent?.replace(/\s+/g, ' ').trim() || '';
          const text = card?.textContent?.replace(/\s+/g, ' ').trim() || '';
          const sheet = modal?.querySelector('.sheet');
          return {
            dock: !!modal?.classList.contains('dock'),
            title: card?.querySelector('#mtitle')?.textContent?.trim() || '',
            ride,
            stay,
            fact,
            text,
            overflowX: sheet ? sheet.scrollWidth - sheet.clientWidth : -1,
          };
        });
        t.log(`${t.viewport} ${sc.tag}: ` + JSON.stringify({ title: info.title, ride: info.ride, stay: info.stay, dock: info.dock, overflowX: info.overflowX }));

        t.equal(info.dock, false, `${sc.tag}: stays a centered blocking turn modal (w7-b03-modal-isolation)`);
        t.expect(info.overflowX <= 1, `${sc.tag}: zero horizontal overflow (${info.overflowX}px)`);
        t.expect(info.ride.length > 0 && info.stay.length > 0, `${sc.tag}: renders both Ride and Stay comparison lines`);

        if (!eligible) {
          const wantRide = expectedNearest(partner, sc.stamps);
          const wantStay = expectedNearest(sc.node, sc.stamps);
          const rideNeedle = `${plural(wantRide.spaces, 'space')} to ${wantRide.name}`;
          const stayNeedle = `${plural(wantStay.spaces, 'space')} to ${wantStay.name}`;
          t.expect(info.ride.includes(NODES[partner].name) && info.ride.includes(rideNeedle),
            `${sc.tag}: Ride line shows "${rideNeedle}" (got "${info.ride}")`);
          t.expect(info.stay.includes(NODES[sc.node].name) && info.stay.includes(stayNeedle),
            `${sc.tag}: Stay line shows "${stayNeedle}" (got "${info.stay}")`);
        } else {
          const rideNeedle = `${plural(hops(partner, TOWER, true), 'movement point')} to Mountain Tower`;
          const stayNeedle = `${plural(hops(sc.node, TOWER, true), 'movement point')} to Mountain Tower`;
          t.expect(info.ride.includes(NODES[partner].name) && info.ride.includes(rideNeedle),
            `${sc.tag}: Ride line shows "${rideNeedle}" (got "${info.ride}")`);
          t.expect(info.stay.includes(NODES[sc.node].name) && info.stay.includes(stayNeedle),
            `${sc.tag}: Stay line shows "${stayNeedle}" (got "${info.stay}")`);
        }

        // Neutral framing (never prescribes a choice) + approved spring prose preserved.
        t.expect(!/\b(recommend|better|best|closer|farther|should)\b/i.test(`${info.ride} ${info.stay}`),
          `${sc.tag}: neutral comparison without prescriptive wording`);
        if (cold) {
          t.expect(info.fact.includes('Happy Hollow:'), `${sc.tag}: preserves approved Happy Hollow prose`);
          t.expect(!/\bsteam\b|\bvent\b/i.test(info.text), `${sc.tag}: Cold spring prompt keeps zero Steam/vent wording`);
        } else {
          t.expect(info.fact.includes('143 °F') && info.fact.includes('Bathhouse Row'),
            `${sc.tag}: preserves approved thermal spring prose`);
        }

        if (sc.tag === 'vent-pre' || sc.tag === 'cold-post') {
          await saveShot(page, `s201-${sc.tag}-${t.viewport}`);
        }

        // Resolve via Y/N keyboard shortcut (waiting for keyGuard to clear first).
        await waitFor(t, (s) => s.ui.keyGuard === 0, 2000, `${sc.tag} keyGuard clear`);
        await page.keyboard.press(sc.key);
        await t.game('act', 'finishAnim');
        await phase(t, 'roll');
        const after = await t.state();
        t.equal(after.trail.players[0].node, sc.expectNode, `${sc.tag}: key "${sc.key}" resolves to node ${sc.expectNode}`);
      }
    },
  },
];
