// WF-7 Wave 5 Batch W5-B10 regression tests for W6-S4-02 (night_passport_stamps_uniform_backing):
// All 8 earned district stamps (including Park Avenue) share uniform opaque bright interiors and
// transparent exteriors against Night-theme Passport (#2a2433) and Park Avenue stamp-slam feedback,
// with zero dark-on-dark dropout.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, landOn, waitFor, phase } from './helpers.mjs';

const ALL_CATS = [
  'Places & Landmarks', 'Food & Culture', 'History', 'Entertainment',
  'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People',
];

async function auditStampImages(page, selector) {
  return page.evaluate((sel) => {
    const imgs = [...document.querySelectorAll(sel)];
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true });
    return imgs.map((im) => {
      const w = im.naturalWidth, h = im.naturalHeight;
      if (!im.complete || !w || !h) return { d: im.dataset.d, ok: false };
      c.width = w; c.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(im, 0, 0);
      const d = ctx.getImageData(0, 0, w, h).data;
      const cx = w / 2, cy = h / 2, rLim = 0.34 * Math.min(w, h);
      let inTot = 0, inTrans = 0, inBright = 0;
      const lums = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const off = (y * w + x) * 4;
          const a = d[off + 3];
          if (Math.hypot(x - cx, y - cy) <= rLim) {
            inTot++;
            if (a < 128) inTrans++;
            else {
              const lum = 0.2126 * d[off] + 0.7152 * d[off + 1] + 0.0722 * d[off + 2];
              lums.push(lum);
              if (lum > 220) inBright++;
            }
          }
        }
      }
      lums.sort((a, b) => a - b);
      const p90 = lums.length ? lums[Math.floor(lums.length * 0.9)] : 0;
      return {
        d: im.dataset.d,
        ok: true,
        w,
        h,
        cornerA: d[3],
        transPct: +(inTrans / inTot * 100).toFixed(2),
        brightPct: +(inBright / inTot * 100).toFixed(1),
        p90Lum: +p90.toFixed(1),
      };
    });
  }, selector);
}

export const tests = [
  {
    name: 'W6-S4-02 night_passport_stamps_uniform_backing: all 8 Night Passport stamps and Park Avenue stamp-slam share uniform opaque bright backing with zero dark-on-dark dropout',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, {
        target: 8,
        seed: 72,
        players: [H1],
        settings: { motion: 'reduced', theme: 'dark', seenCoach: true, timer: 0, sound: false },
      });
      await t.game('setState', {
        trail: {
          phase: 'roll',
          players: [{ node: 0, stamps: ALL_CATS.slice(), tickets: 4 }],
        },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'Night trail art ready');

      // 1. Open Night-theme Passport with all 8 stamps earned
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 4000, 'passport open');
      await t.page.waitForFunction(
        () => [...document.querySelectorAll('#modal .stamps img.stampimg')].length === 8
          && [...document.querySelectorAll('#modal .stamps img.stampimg')].every((i) => i.complete && i.naturalWidth > 0),
        null,
        { timeout: 6000 },
      );
      await t.waitFrames(2);

      const passportStats = await auditStampImages(t.page, '#modal .stamps img.stampimg');
      t.equal(passportStats.length, 8, 'all 8 district stamps rendered in Night Passport');
      const p90s = [];
      for (const st of passportStats) {
        t.equal(st.ok, true, `stamp-${st.d} decoded cleanly`);
        t.equal(st.cornerA, 0, `stamp-${st.d} preserves transparent outer corners`);
        t.expect(st.transPct <= 2, `stamp-${st.d} interior transparency ${st.transPct}% <= 2%`);
        t.expect(st.brightPct >= 25, `stamp-${st.d} opaque bright paper share ${st.brightPct}% >= 25%`);
        t.expect(st.p90Lum >= 240, `stamp-${st.d} interior p90 luminance ${st.p90Lum} >= 240`);
        p90s.push(st.p90Lum);
      }
      const spread = Math.max(...p90s) - Math.min(...p90s);
      t.expect(spread <= 15, `uniform backing luminance across all 8 stamps (p90 spread=${spread.toFixed(1)} <= 15)`);

      const shotDir = process.env.W5_B10_SHOT_DIR;
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, 's402-night-passport-desktop.png') });
      }

      // Close Passport
      await t.page.click('#modal [data-act="close-modal"], #modal .mfoot .btn');
      await waitFor(t, (s) => s.ui.modal === null, 4000, 'passport closed');

      // 2. Trigger Park Avenue (node 53, People) stamp-slam feedback in Night theme
      await t.game('setState', {
        trail: {
          phase: 'roll',
          players: [{ node: 0, stamps: ALL_CATS.filter((c) => c !== 'People'), tickets: 4 }],
        },
      });
      await landOn(t, 53);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.page.waitForFunction(
        () => {
          const im = document.querySelector('#modal .slam img.stampimg[data-d="park"]');
          return !!im && im.complete && im.naturalWidth > 0;
        },
        null,
        { timeout: 6000 },
      );
      await t.waitFrames(2);

      const slamStats = await auditStampImages(t.page, '#modal .slam img.stampimg[data-d="park"]');
      t.equal(slamStats.length, 1, 'Park Avenue stamp-slam image present in Night feedback');
      t.equal(slamStats[0].cornerA, 0, 'Park Avenue slam stamp preserves transparent corners');
      t.expect(slamStats[0].transPct <= 2, `Park Avenue slam interior transparency ${slamStats[0].transPct}% <= 2%`);
      t.expect(slamStats[0].p90Lum >= 240, `Park Avenue slam interior p90 luminance ${slamStats[0].p90Lum} >= 240`);

      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, 's402-night-park-slam-desktop.png') });
      }
    },
  },
];
