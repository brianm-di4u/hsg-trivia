// WF-7 Wave 9 Batch W9-B01 regression tests for W6-S4-02 (s4_dusk_title_contrast_all_grades):
// Eliminates the 33%-alpha drawNightTitle() double-ghosted washout at settled Dusk (grade 0.55)
// so 'HOT SPRINGS / ARKANSAS' keeps >= 6.0:1 single-outline contrast across all settled Dusk
// milestones (0/4, 1/4, 2/4, 3/4, 4/4 at 0.55, Mountain Tower at 0.85, and Night) on Desktop 1280x800
// and Mobile 320x568 while keeping Day baked title untouched (LEGACY-CD-WF2-01) and smooth ui.dusk easing (CD-WF6-30).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const ALL4 = ['Places & Landmarks', 'History', 'Sports', 'People'];

function relLum([r, g, b]) {
  return [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(rgbA, rgbB) {
  const l1 = relLum(rgbA), l2 = relLum(rgbB);
  return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
}

async function sampleTitleRegion(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const s = Math.min(r.width / 1000, r.height / 850.94) * 0.985;
    const dpr = cv.width / r.width;
    const toPx = (wx, wy) => [
      Math.round(((wx - 500) * s + r.width / 2) * dpr),
      Math.round(((wy - 425.47) * s + r.height / 2) * dpr),
    ];
    // 'HOT SPRINGS' display text band inside AMB.title [440, 14, 796, 122]
    const [x0, y0] = toPx(465, 34);
    const [x1, y1] = toPx(770, 86);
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
    const stockMeanLuma = +(topSlice.reduce((acc, p) => acc + p.luma, 0) / topSlice.length).toFixed(1);
    const st = window.__game.getState();
    const hasTitlePlate = window.__game.act('geo').plates.some((p) => p.key === 'title');
    return {
      dusk: +st.ui.dusk.toFixed(4),
      theme: st.ui.theme,
      hasTitlePlate,
      p02: at(0.02).rgb,
      p05: at(0.05).rgb,
      p85: at(0.85).rgb,
      p90: at(0.90).rgb,
      stockMeanLuma,
    };
  });
}

export const tests = [
  {
    name: 'W6-S4-02 s4_dusk_title_contrast_all_grades: HOT SPRINGS title scroll keeps >= 6.0:1 contrast across all Dusk milestones (0/4..4/4..Tower..Night) on Desktop 1280x800 and Mobile 320x568 with smooth ui.dusk easing',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const shotDir = process.env.W9_B01_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      await page.setViewportSize(phone ? { width: 320, height: 568 } : { width: 1280, height: 800 });
      await t.game('resizeSettle', 0);

      await soloGame(t, {
        target: 4,
        seed: 71,
        players: [H1],
        settings: { theme: 'dusk', motion: 'reduced', seenCoach: true, timer: 0, sound: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'dusk trail ready');
      if ((await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 4000, 'fit camera');
      }
      await t.waitFrames(4);

      const milestones = [
        { key: 'dusk0', label: '0/4 (grade 0.00)', wantDusk: 0, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 0, stamps: [] }] } }, shot: false },
        { key: 'dusk1', label: '1/4 (grade 0.14)', wantDusk: 0.1375, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 0, stamps: ALL4.slice(0, 1) }] } }, shot: false },
        { key: 'dusk2', label: '2/4 (grade 0.28)', wantDusk: 0.275, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 0, stamps: ALL4.slice(0, 2) }] } }, shot: false },
        { key: 'dusk3', label: '3/4 (grade 0.41)', wantDusk: 0.4125, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 0, stamps: ALL4.slice(0, 3) }] } }, shot: true },
        { key: 'dusk4', label: '4/4 (grade 0.55)', wantDusk: 0.55, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 0, stamps: ALL4 }] } }, shot: true },
        { key: 'tower', label: 'Tower (grade 0.85)', wantDusk: 0.85, state: { settings: { theme: 'dusk' }, trail: { players: [{ node: 69, stamps: ALL4 }] } }, shot: true },
        { key: 'night', label: 'Night (grade 1.00)', wantDusk: 0, state: { settings: { theme: 'dark' }, trail: { players: [{ node: 0, stamps: ALL4 }] } }, shot: false },
      ];

      const report = [];
      for (const m of milestones) {
        await t.game('setState', m.state);
        await waitFor(
          t,
          (s) => s.art.pending === 0
            && (m.key === 'night' ? s.ui.theme === 'dark' : Math.abs(s.ui.dusk - m.wantDusk) < 0.002),
          6000,
          m.label,
        );
        await t.waitFrames(4);
        const s = await sampleTitleRegion(page);
        const cr02 = contrast(s.p02, s.p90);
        const cr05 = contrast(s.p05, s.p85);
        report.push({ key: m.key, dusk: s.dusk, plate: s.hasTitlePlate, cr02, cr05, stockLum: s.stockMeanLuma, p02: s.p02, p90: s.p90 });

        if (m.key === 'dusk0') {
          t.equal(s.hasTitlePlate, false, `${t.viewport} ${m.label}: grade 0 keeps baked Day title untouched`);
        }
        t.expect(cr02 >= 6.0, `${t.viewport} ${m.label}: p02/p90 contrast ${cr02}:1 >= 6.0:1 (ink=${s.p02}, stock=${s.p90})`);
        t.expect(cr05 >= 6.0, `${t.viewport} ${m.label}: p05/p85 contrast ${cr05}:1 >= 6.0:1 (ink=${s.p05}, stock=${s.p85})`);

        if (shotDir && m.shot) {
          await page.screenshot({ path: path.join(shotDir, `w9b01-s402-${m.key}-${t.viewport}.png`) });
        }
      }

      // Verify monotonic parchment recession across Dusk -> Night (no dip-and-jump washout).
      const byKey = Object.fromEntries(report.map((r) => [r.key, r]));
      t.expect(byKey.dusk4.stockLum <= byKey.dusk0.stockLum - 6 && byKey.dusk4.stockLum >= byKey.night.stockLum - 2,
        `${t.viewport}: settled Dusk 0.55 scroll lum (${byKey.dusk4.stockLum}) sits cleanly between Day (${byKey.dusk0.stockLum}) and Night (${byKey.night.stockLum})`);

      // Verify Full-motion smooth ui.dusk easing (CD-WF6-30) on Desktop: 0 -> 0.55 eases smoothly without snapping.
      if (!phone) {
        await t.game('setState', { settings: { theme: 'dusk', motion: 'full' }, trail: { players: [{ node: 0, stamps: [] }] } });
        await waitFor(t, (s) => s.ui.dusk <= 0.002, 5000, 'dusk reset to 0');
        await t.game('setState', { trail: { players: [{ node: 0, stamps: ALL4 }] } });
        const mid = await waitFor(t, (s) => s.ui.dusk > 0.02, 3000, 'dusk easing starts');
        t.expect(mid.ui.dusk < 0.50, `desktop Full-motion: ui.dusk eases smoothly instead of snapping (saw ${mid.ui.dusk.toFixed(3)})`);
        await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.55) < 0.002, 6000, 'dusk settles at 0.55');
        await t.waitFrames(4);
        const settled = await sampleTitleRegion(page);
        const crSettled = contrast(settled.p02, settled.p90);
        t.expect(crSettled >= 6.0, `desktop Full-motion settled 0.55 contrast ${crSettled}:1 >= 6.0:1`);
      }

      t.log(`${t.viewport}: ${JSON.stringify(report)}`);
    },
  },
];
