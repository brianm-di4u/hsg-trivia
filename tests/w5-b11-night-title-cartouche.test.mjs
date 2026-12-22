// WF-7 Wave 5 Batch W5-B11 regression tests for W6-S1-07 (night_board_title_cartouche_matches_plate_hierarchy):
// Night theme draws a crisp parchment title cartouche over AMB.title inside drawPlates() matching
// platePalette(grade) with >= 6.5:1 ink-to-stock contrast and equal-or-higher visual prominence relative
// to Bathhouse Row and Mountain Tower plates without altering board-night.webp.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor } from './helpers.mjs';

function relLum([r, g, b]) {
  const lin = [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(rgbA, rgbB) {
  const l1 = relLum(rgbA), l2 = relLum(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function sampleBoxStats(page, bx, by, bw, bh) {
  return page.evaluate(({ bx, by, bw, bh }) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const s = Math.min(r.width / 1000, r.height / 850.94) * 0.985;
    const dpr = cv.width / r.width;
    const toPx = (wx, wy) => [
      Math.round(((wx - 500) * s + r.width / 2) * dpr),
      Math.round(((wy - 425.47) * s + r.height / 2) * dpr),
    ];
    const [x0, y0] = toPx(bx - bw / 2, by - bh / 2);
    const [x1, y1] = toPx(bx + bw / 2, by + bh / 2);
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const d = cv.getContext('2d').getImageData(x0, y0, w, h).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) {
      const luma = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      px.push({ luma, rgb: [d[i], d[i + 1], d[i + 2]] });
    }
    px.sort((a, b) => a.luma - b.luma);
    const at = (q) => px[Math.min(px.length - 1, Math.max(0, Math.floor(px.length * q)))];
    const topSlice = px.slice(Math.floor(px.length * 0.75));
    const stockMeanLuma = topSlice.reduce((s2, p) => s2 + p.luma, 0) / topSlice.length;
    return {
      n: px.length,
      inkRgb: at(0.02).rgb,
      stockRgb: at(0.90).rgb,
      stockMeanLuma: +stockMeanLuma.toFixed(1),
      meanLuma: +(px.reduce((s2, p) => s2 + p.luma, 0) / px.length).toFixed(1),
    };
  }, { bx, by, bw, bh });
}

export const tests = [
  {
    name: 'W6-S1-07 night_board_title_cartouche_matches_plate_hierarchy: Night title cartouche achieves >= 6.5:1 ink-to-stock contrast and >= district plate prominence',
    viewports: ['desktop'],
    async run(t) {
      const shotDir = process.env.W5_B11_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      // 1. Day theme keeps baked title untouched (no Night overlay plate)
      await soloGame(t, {
        target: 4,
        seed: 71,
        players: [H1],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'day trail ready');
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'fit');
      await t.waitFrames(4);
      const dayGeo = await t.game('act', 'geo');
      t.equal(dayGeo.plates.some((p) => p.key === 'title'), false, 'Day theme keeps baked title without Night canvas overlay');

      // 2. Night theme draws high-contrast title cartouche leading plate hierarchy
      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.theme === 'dark' && s.art.pending === 0, 8000, 'night trail ready');
      await t.waitFrames(4);

      const geo = await t.game('act', 'geo');
      const titleP = geo.plates.find((p) => p.key === 'title');
      const rowP = geo.plates.find((p) => p.key === 'row');
      const towerP = geo.plates.find((p) => p.key === 'tower');
      t.expect(!!(titleP && rowP && towerP), 'Night geo.plates includes title, Bathhouse Row, and Mountain Tower plates');

      const titleStats = await sampleBoxStats(t.page, titleP.x, titleP.y, 310, 74);
      const rowStats = await sampleBoxStats(t.page, rowP.x, rowP.y, rowP.w - 16, rowP.h - 6);
      const towerStats = await sampleBoxStats(t.page, towerP.x, towerP.y, towerP.w - 16, towerP.h - 6);
      const crTitle = +contrast(titleStats.inkRgb, titleStats.stockRgb).toFixed(2);

      t.expect(crTitle >= 6.5, `Night title cartouche ink-to-stock contrast ${crTitle}:1 >= 6.5:1 (ink=${titleStats.inkRgb}, stock=${titleStats.stockRgb})`);
      t.expect(titleStats.stockMeanLuma >= rowStats.stockMeanLuma - 2,
        `Night title stock luminance (${titleStats.stockMeanLuma}) >= Bathhouse Row plate (${rowStats.stockMeanLuma})`);
      t.expect(titleStats.stockMeanLuma >= towerStats.stockMeanLuma - 2,
        `Night title stock luminance (${titleStats.stockMeanLuma}) >= Mountain Tower plate (${towerStats.stockMeanLuma})`);
      t.expect(titleStats.stockMeanLuma >= 170, `Night title stock luminance (${titleStats.stockMeanLuma}) is lifted far above dim baked scroll`);

      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, 's107-night-board-desktop.png') });
      }
      t.log(JSON.stringify({ crTitle, titleStats, rowStats, towerStats }));
    },
  },
];
