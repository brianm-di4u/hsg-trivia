// WF-7 Wave 5 Batch W5-B11 regression tests for W6-S2-09 (uncollected_landmarks_clear_whole_map):
// All 8 uncollected landmark medallions show a static high-contrast outer collar and non-pulsing
// gold-star pip readable at whole-map fit scale in Day and Night themes, clearing zero scroll plates
// and replacing cleanly with the green earned checkmark once a stamp is won.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor } from './helpers.mjs';

const ALL_LANDMARKS = [5, 11, 21, 25, 32, 39, 46, 53];

async function sampleMarkPixels(page, x, y, half = 6) {
  return page.evaluate(({ x, y, half }) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / r.width;
    const cx = Math.round(x * dpr);
    const cy = Math.round(y * dpr);
    const rad = Math.max(2, Math.round(half * dpr));
    const x0 = Math.max(0, cx - rad), y0 = Math.max(0, cy - rad);
    const w = Math.min(cv.width - x0, rad * 2 + 1);
    const h = Math.min(cv.height - y0, rad * 2 + 1);
    const d = cv.getContext('2d').getImageData(x0, y0, w, h).data;
    let gold = 0, navy = 0, green = 0, total = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      total++;
      if (R >= 200 && G >= 165 && B <= 125 && R - B >= 90) gold++;
      if (R <= 45 && G <= 55 && B <= 85 && (R + G + B) <= 155) navy++;
      if (G >= 65 && G - R >= 20 && G - B >= 8) green++;
    }
    return { gold, navy, green, total, raw: Array.from(d) };
  }, { x, y, half });
}

function plateCollisions(geo, marks) {
  const hits = [];
  for (const m of marks || []) {
    const ml = m.x - m.r, mr = m.x + m.r, mt = m.y - m.r, mb = m.y + m.r;
    for (const p of geo.plateRects || []) {
      const ox = Math.min(mr, p.r) - Math.max(ml, p.l);
      const oy = Math.min(mb, p.b) - Math.max(mt, p.t);
      if (ox > 0.5 && oy > 0.5) hits.push({ id: m.id, plate: p.key, ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
    }
  }
  return hits;
}

export const tests = [
  {
    name: 'W6-S2-09 uncollected_landmarks_clear_whole_map: static non-pulsing landmark collar & star pip read clearly at Day/Night whole-map fit and swap to earned checkmark',
    viewports: ['desktop'],
    async run(t) {
      const shotDir = process.env.W5_B11_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          target: 8,
          seed: 71,
          players: [H1],
          settings: { motion: 'full', theme, seenCoach: true, timer: 0, sound: false },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${theme} trail ready`);
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'fit');
        await t.waitFrames(4);

        const geo0 = await t.game('act', 'geo');
        const unc0 = geo0.travelMarks?.uncollected || [];
        const chk0 = geo0.travelMarks?.checks || [];
        t.equal(unc0.length, 8, `${theme} Turn 1: all 8 uncollected landmarks have static pips`);
        t.equal(chk0.length, 0, `${theme} Turn 1: 0 earned checks before earning stamps`);
        const uncIds = unc0.map((m) => m.id).sort((a, b) => a - b);
        t.equal(uncIds, ALL_LANDMARKS, `${theme} Turn 1: uncollected pips match all 8 landmarks`);
        t.equal(plateCollisions(geo0, unc0).length, 0, `${theme}: uncollected pips clear all scroll plates`);

        // Verify every uncollected pip draws visible gold star + dark navy badge pixels
        const quapawPip = unc0.find((m) => m.id === 5);
        const arlPip = unc0.find((m) => m.id === 21);
        for (const m of unc0) {
          const px = await sampleMarkPixels(t.page, m.x, m.y, 6);
          t.expect(px.gold >= 6 && px.navy >= 12, `${theme} landmark N${m.id} uncollected pip shows gold star + dark navy collar (gold=${px.gold}, navy=${px.navy})`);
        }

        // Verify non-pulsing static invariant (LEGACY-CD-WF2-03): advancing Full-motion time leaves uncollected landmark pips identical
        await t.game('act', 'ambientTime', 1.25);
        const pxA = await sampleMarkPixels(t.page, quapawPip.x, quapawPip.y, 6);
        await t.game('act', 'ambientTime', 1.62);
        const pxB = await sampleMarkPixels(t.page, quapawPip.x, quapawPip.y, 6);
        let maxDelta = 0;
        for (let i = 0; i < pxA.raw.length; i++) {
          const d = Math.abs(pxA.raw[i] - pxB.raw[i]);
          if (d > maxDelta) maxDelta = d;
        }
        t.equal(maxDelta, 0, `${theme} Full motion: uncollected landmark pip is strictly static across time (maxDelta=${maxDelta})`);

        if (shotDir) {
          await t.page.screenshot({ path: path.join(shotDir, `s209-${theme}-before.png`) });
        }

        // Earn 1 stamp (Places & Landmarks -> Quapaw Baths N5): uncollected pip clears and green checkmark replaces it
        await t.game('setState', {
          trail: { players: [{ stamps: ['Places & Landmarks'] }] },
        });
        await t.waitFrames(4);

        const geo1 = await t.game('act', 'geo');
        const unc1 = geo1.travelMarks?.uncollected || [];
        const chk1 = geo1.travelMarks?.checks || [];
        t.equal(unc1.length, 7, `${theme} after 1 stamp: 7 uncollected landmark pips remain`);
        t.equal(unc1.some((m) => m.id === 5), false, `${theme} after 1 stamp: Quapaw Baths N5 removed from uncollected`);
        t.equal(chk1.length, 1, `${theme} after 1 stamp: 1 earned checkmark present`);
        t.equal(chk1[0].id, 5, `${theme} after 1 stamp: earned checkmark sits on Quapaw Baths N5`);

        const earnedPx = await sampleMarkPixels(t.page, chk1[0].x, chk1[0].y, 6);
        t.expect(earnedPx.green >= 20 && earnedPx.gold === 0, `${theme} earned N5 shows green checkmark with 0 gold-star pixels (green=${earnedPx.green}, gold=${earnedPx.gold})`);
        const stillUncPx = await sampleMarkPixels(t.page, arlPip.x, arlPip.y, 6);
        t.expect(stillUncPx.gold >= 6 && stillUncPx.navy >= 12, `${theme} unearned N21 retains uncollected star pip`);

        if (shotDir) {
          await t.page.screenshot({ path: path.join(shotDir, `s209-${theme}-after.png`) });
        }
      }
    },
  },
];
