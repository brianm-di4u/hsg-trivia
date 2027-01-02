// WF-7 Wave 8 Batch W8-B06 regression tests for W6-S4-03 (active_landmark_target_single_badge):
// At rest (roll / AI roll), all uncollected landmarks retain their static standalone star pips;
// during active Time Warp and Choose phases, targeted uncollected landmarks carry one integrated
// numbered choice ticket (with a gold corner star accent on its rim) and ZERO duplicate floating
// star pips (tickets ∩ uncollected === ∅), while non-targeted uncollected landmarks keep their
// standalone star pips and earned checkmarks & post-target Summit beacons stay intact.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

const ALL_LANDMARKS = [5, 11, 21, 25, 32, 39, 46, 53];
const SHOT_DIR = process.env.W8_B06_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B06_SHOT_PREFIX || 'after';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

function intersectIds(a, b) {
  const bs = new Set((b || []).map((m) => m.id));
  return (a || []).filter((m) => bs.has(m.id)).map((m) => m.id);
}

function plateHits(geo, marks) {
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

async function sampleTicketCornerGold(page, tk) {
  return page.evaluate(({ x, y, sx, sy }) => {
    const c = document.querySelector('#board');
    const r = c.getBoundingClientRect();
    const dpr = c.width / r.width;
    const cx = Math.round((sx ?? x + 7.2) * dpr);
    const cy = Math.round((sy ?? y - 7.2) * dpr);
    const rad = Math.max(3, Math.round(4.5 * dpr));
    const x0 = Math.max(0, cx - rad), y0 = Math.max(0, cy - rad);
    const w = Math.min(c.width - x0, rad * 2 + 1), h = Math.min(c.height - y0, rad * 2 + 1);
    const d = c.getContext('2d').getImageData(x0, y0, w, h).data;
    let gold = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] >= 200 && d[i + 1] >= 165 && d[i + 2] <= 130 && d[i] - d[i + 2] >= 80) gold++;
    }
    return gold;
  }, tk);
}

export const tests = [
  {
    name: 'W6-S4-03 active_landmark_target_single_badge: rest-state keeps all uncollected star pips while active Warp & Choose deduplicate targeted landmarks into single gold-starred choice tickets',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 863,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Bot', level: 'easy' }],
          settings: { timer: 0, motion: 'reduced', theme, sound: false, seenCoach: true, passScreen: false },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${theme} ready`);
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(4);

        // 1. At rest (human roll phase): all 8 uncollected landmarks keep standalone star pips.
        const geoRest = await t.game('act', 'geo');
        t.equal(geoRest.travelMarks.tickets.length, 0, `${t.viewport} ${theme} roll: 0 active tickets`);
        t.equal(geoRest.travelMarks.uncollected.length, 8, `${t.viewport} ${theme} roll: all 8 uncollected star pips present`);

        // AI roll rest-state also preserves all 8 uncollected star pips.
        await t.game('act', 'stopAI');
        await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], pending: null } });
        await t.waitFrames(3);
        const geoAiRest = await t.game('act', 'geo');
        t.equal(geoAiRest.travelMarks.uncollected.length, 8, `${t.viewport} ${theme} AI roll: all 8 uncollected star pips preserved`);

        // 2. Active Time Warp (7 uncollected landmarks offered, 1 earned stamp = Food & Culture / N11):
        //    ZERO intersection between travelMarks.tickets and travelMarks.uncollected; earned checkmark stays intact.
        const warpOpts = ALL_LANDMARKS.filter((id) => id !== 11);
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'warp',
            roll: null,
            dests: [],
            players: [{ node: 16, stamps: ['Food & Culture'], tickets: 4 }, { node: 0, stamps: [], tickets: 3 }],
            pending: { kind: 'warp', options: warpOpts },
          },
        });
        await phase(t, 'warp');
        await t.waitFrames(4);
        const geoWarp = await t.game('act', 'geo');
        const warpOverlap = intersectIds(geoWarp.travelMarks.tickets, geoWarp.travelMarks.uncollected);
        t.equal(geoWarp.travelMarks.tickets.length, 7, `${t.viewport} ${theme} warp: 7 numbered landmark tickets`);
        t.equal(warpOverlap, [], `${t.viewport} ${theme} warp: zero duplicate floating star pips beside numbered tickets`);
        t.equal(geoWarp.travelMarks.uncollected.length, 0, `${t.viewport} ${theme} warp: all 7 uncollected landmarks deduplicated into tickets`);
        t.equal(geoWarp.travelMarks.checks.map((m) => m.id), [11], `${t.viewport} ${theme} warp: earned checkmark on N11 preserved`);
        t.expect(geoWarp.travelMarks.tickets.every((tk) => tk.star === true), `${t.viewport} ${theme} warp: every targeted uncollected ticket carries star:true`);
        t.equal(plateHits(geoWarp, geoWarp.travelMarks.tickets).length, 0, `${t.viewport} ${theme} warp: tickets clear all scroll plates`);

        const sampleWarpTk = geoWarp.travelMarks.tickets.find((tk) => tk.id === 5);
        const warpGold = await sampleTicketCornerGold(page, sampleWarpTk);
        t.expect(warpGold >= 3, `${t.viewport} ${theme} warp: Quapaw Baths N5 ticket rim displays gold corner star accent (goldPx=${warpGold})`);
        if (!mobile) await saveShot(page, `s403-warp-${theme}-desktop`);

        // 3. Active Choose turn reaching uncollected Quapaw Baths (N5) from node 4 (roll 1 -> N3, N5):
        //    N5 gets integrated starred ticket (NOT in uncollected), while the 7 OTHER uncollected landmarks keep standalone star pips!
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            roll: null,
            dests: [],
            pending: null,
            players: [{ node: 4, stamps: [], tickets: 4 }, { node: 0, stamps: [], tickets: 3 }],
          },
        });
        await phase(t, 'roll');
        await t.game('act', 'roll', 1);
        const stChoose = await phase(t, 'choose');
        t.expect(stChoose.trail.dests.includes(5), `${t.viewport} ${theme} choose: Quapaw Baths N5 reachable from node 4 on roll 1`);
        if (mobile && (await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(4);

        const geoChoose = await t.game('act', 'geo');
        const chooseOverlap = intersectIds(geoChoose.travelMarks.tickets, geoChoose.travelMarks.uncollected);
        const tk5 = geoChoose.travelMarks.tickets.find((tk) => tk.id === 5);
        const tkOther = geoChoose.travelMarks.tickets.find((tk) => tk.id !== 5);
        t.equal(chooseOverlap, [], `${t.viewport} ${theme} choose: zero intersection between tickets and floating uncollected pips`);
        t.expect(!!tk5 && tk5.star === true, `${t.viewport} ${theme} choose: targeted uncollected Quapaw Baths N5 ticket carries integrated star accent`);
        t.expect(!tkOther?.star, `${t.viewport} ${theme} choose: non-landmark target ticket does not carry landmark star accent`);
        t.equal(geoChoose.travelMarks.uncollected.length, 7, `${t.viewport} ${theme} choose: other 7 non-targeted uncollected landmarks keep standalone star pips`);
        t.equal(geoChoose.travelMarks.uncollected.some((m) => m.id === 5), false, `${t.viewport} ${theme} choose: N5 has no duplicate floating star pip`);

        const chooseGold = await sampleTicketCornerGold(page, tk5);
        t.expect(chooseGold >= 3, `${t.viewport} ${theme} choose: Quapaw Baths N5 ticket rim displays gold corner star pixels (goldPx=${chooseGold})`);
        if (mobile && theme === 'light') await saveShot(page, 's403-choose-quapaw-mobile');

        // 4. Returning to roll rest-state restores all 8 standalone uncollected star pips cleanly.
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null } });
        await phase(t, 'roll');
        await t.waitFrames(3);
        const geoRestAfter = await t.game('act', 'geo');
        t.equal(geoRestAfter.travelMarks.uncollected.length, 8, `${t.viewport} ${theme} post-choose roll: all 8 standalone uncollected star pips restored`);
      }
    },
  },
];
