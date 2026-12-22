// WF-7 Wave 5 Batch W5-B10 regression tests for W6-S4-01 (travel_marks_clear_all_scroll_plates):
// Numbered destination tickets and earned checkmarks in drawTravelMarks() avoid every entry in
// view.plateBoxes (all district, vignette, tower, and credit scroll plates), including The Lakes
// in Time Warp and Oaklawn in Trolley, across desktop 1280x800 and mobile 390x844.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor } from './helpers.mjs';

const ALL_LANDMARKS = [5, 11, 21, 25, 32, 39, 46, 53];

function findPlateCollisions(geo) {
  const plates = geo.plateRects || [];
  const marks = geo.travelMarks || { tickets: [], checks: [] };
  const hits = [];
  for (const kind of ['tickets', 'checks']) {
    for (const m of marks[kind] || []) {
      const ml = m.x - m.r, mr = m.x + m.r, mt = m.y - m.r, mb = m.y + m.r;
      for (const p of plates) {
        const ox = Math.min(mr, p.r) - Math.max(ml, p.l);
        const oy = Math.min(mb, p.b) - Math.max(mt, p.t);
        if (ox > 0.5 && oy > 0.5) {
          hits.push({ kind, id: m.id, num: m.num ?? null, plate: p.key, text: p.text, ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
        }
      }
    }
  }
  return hits;
}

export const tests = [
  {
    name: 'W6-S4-01 travel_marks_clear_all_scroll_plates: Time Warp (all 8 landmarks + earned checks) and Trolley clear every scroll plate on desktop 1280x800 and mobile 390x844',
    async run(t) {
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
      await soloGame(t, {
        target: 8,
        seed: 71,
        players: [H1],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'trail ready');
      await t.game('act', 'ui', 'fit');
      await t.waitFrames(3);

      // 1. Time Warp with all 8 actual landmarks offered + 4 earned stamps (Bathhouse Row, Oaklawn, The Lakes, Park Avenue)
      await t.game('setState', {
        trail: {
          phase: 'warp',
          players: [{ node: 16, stamps: ['Places & Landmarks', 'Entertainment', 'Nature & Lakes', 'People'], tickets: 4 }],
          pending: { kind: 'warp', options: ALL_LANDMARKS.slice() },
        },
      });
      await waitFor(t, (s) => s.trail?.phase === 'warp', 4000, 'warp phase');
      if (t.viewport === 'mobile') {
        // Check default mobile camera first, then Whole-map Fit view
        await t.waitFrames(4);
        const warpFollowGeo = await t.game('act', 'geo');
        const warpFollowHits = findPlateCollisions(warpFollowGeo);
        t.equal(warpFollowHits.length, 0, `mobile warp (default cam): zero collisions (${JSON.stringify(warpFollowHits)})`);
        await t.game('act', 'ui', 'zoom');
      }
      await t.waitFrames(4);

      const warpGeo = await t.game('act', 'geo');
      t.expect((warpGeo.plateRects || []).length >= 10, `${t.viewport} warp: plateRects populated (${(warpGeo.plateRects || []).length})`);
      t.equal(warpGeo.travelMarks?.tickets?.length, 8, `${t.viewport} warp: all 8 destination tickets recorded`);
      t.equal(warpGeo.travelMarks?.checks?.length, 4, `${t.viewport} warp: all 4 earned checkmarks recorded`);
      const warpHits = findPlateCollisions(warpGeo);
      t.equal(warpHits.length, 0, `${t.viewport} warp: zero ticket/check collisions with scroll plates (${JSON.stringify(warpHits)})`);

      const shotDir = process.env.W5_B10_SHOT_DIR;
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `s401-warp-${t.viewport}.png`) });
      }

      // 2. Trolley picker at Arlington Lawn (node 0) with earned Row + Oaklawn + Lakes stamps
      await t.game('setState', {
        trail: {
          phase: 'roll',
          pending: null,
          players: [{ node: 0, stamps: ['Places & Landmarks', 'Entertainment', 'Nature & Lakes'], tickets: 4 }],
        },
      });
      await waitFor(t, (s) => s.trail?.phase === 'roll', 4000, 'roll phase at Arlington Lawn');
      await t.game('act', 'ui', 'trolley-open');
      await waitFor(t, (s) => s.ui.modal === 'trolley' && !!s.ui.travelPreview, 4000, 'trolley picker open');
      await t.waitFrames(4);

      if (t.viewport === 'mobile') {
        const trolleyFollowHits = findPlateCollisions(await t.game('act', 'geo'));
        t.equal(trolleyFollowHits.length, 0, `mobile trolley (follow cam): zero collisions (${JSON.stringify(trolleyFollowHits)})`);
        const curCam = (await t.state()).ui.camera;
        if (curCam !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(4);
      }

      const trolleyGeo = await t.game('act', 'geo');
      t.equal(trolleyGeo.travelMarks?.tickets?.length, 3, `${t.viewport} trolley: 3 destination trolley tickets recorded`);
      t.equal(trolleyGeo.travelMarks?.checks?.length, 3, `${t.viewport} trolley: 3 earned checkmarks recorded`);
      const trolleyHits = findPlateCollisions(trolleyGeo);
      t.equal(trolleyHits.length, 0, `${t.viewport} trolley: zero ticket/check collisions with scroll plates (${JSON.stringify(trolleyHits)})`);

      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, `s401-trolley-${t.viewport}.png`) });
      }

      // Verify every Trolley ticket center still resolves back to its node via hitDest (mapHit)
      const boardRect = await t.page.locator('#board').boundingBox();
      for (const tk of trolleyGeo.travelMarks.tickets) {
        const hit = await t.game('act', 'mapHit', boardRect.x + tk.x, boardRect.y + tk.y);
        t.expect(Array.isArray(hit?.ids) && hit.ids.includes(tk.id), `${t.viewport} trolley: ticket ${tk.num} at (${tk.x},${tk.y}) hits node ${tk.id} (got ${JSON.stringify(hit)})`);
      }
    },
  },
];
