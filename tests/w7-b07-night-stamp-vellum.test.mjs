// WF-7 Wave 7 Batch W7-B07 regression tests for W6-S4-02 (night-stamps-no-white-square-glare):
// Raw assets/stamp-*.webp pixels stay untouched (transPct <= 2%, p90Lum >= 240 per CD-WF6-21 / w5-b10),
// while Night theme applies a warm-vellum CSS filter (brightness(0.84) sepia(0.14) contrast(1.02))
// to earned stamp img surfaces (Passport .stamp.have, feedback .slam, Win .win-stamps) so rendered
// Night backing dims cleanly out of harsh #FFFFFF glare while preserving >= 4.5:1 ink legibility.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, landOn, waitFor, phase } from './helpers.mjs';

const ALL_CATS = [
  'Places & Landmarks', 'Food & Culture', 'History', 'Entertainment',
  'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People',
];
const NIGHT_STAMP_FILTER = 'brightness(0.84) sepia(0.14) contrast(1.02)';

async function measureRenderedStamp(page, locator) {
  const buf = await locator.screenshot();
  return page.evaluate((b64) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const cx = c.width / 2, cy = c.height / 2, rLim = 0.36 * Math.min(c.width, c.height);
      const lin = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      const samples = [];
      let pureWhite = 0;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (Math.hypot(x - cx, y - cy) <= rLim) {
            const off = (y * c.width + x) * 4;
            const r = d[off], gr = d[off + 1], b = d[off + 2];
            const lum = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
            const rel = 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
            if (r >= 250 && gr >= 250 && b >= 250) pureWhite++;
            samples.push({ lum, rel, r, g: gr, b });
          }
        }
      }
      samples.sort((a, b) => a.lum - b.lum);
      const p03 = samples[Math.floor(samples.length * 0.03)];
      const p90 = samples[Math.floor(samples.length * 0.90)];
      const contrast = (p90.rel + 0.05) / (p03.rel + 0.05);
      resolve({
        p90Lum: +p90.lum.toFixed(1),
        p90Rgb: [p90.r, p90.g, p90.b],
        p03Lum: +p03.lum.toFixed(1),
        contrast: +contrast.toFixed(2),
        pureWhitePct: +((pureWhite / samples.length) * 100).toFixed(2),
      });
    };
    img.onerror = reject;
    img.src = 'data:image/png;base64,' + b64;
  }), buf.toString('base64'));
}

export const tests = [
  {
    name: 'W6-S4-02 night-stamps-no-white-square-glare: Night earned stamps dim to warm aged vellum via CSS filter with >= 4.5:1 ink contrast while Day stays unfiltered and unearned stamps stay faint',
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const shotDir = process.env.W7_B07_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      // 1. Passport modal in Night vs Day (7 earned + 1 unearned to verify unearned rule stays intact)
      const earned7 = ALL_CATS.filter((c) => c !== 'People');
      await soloGame(t, {
        target: 8,
        seed: 72,
        players: [H1],
        settings: { motion: 'reduced', theme: 'dark', seenCoach: true, timer: 0, sound: false },
      });
      await t.game('setState', {
        trail: { phase: 'roll', players: [{ node: 0, stamps: earned7, tickets: 4 }] },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'Night trail ready');

      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 4000, 'passport open');
      await page.waitForFunction(
        () => [...document.querySelectorAll('#modal .stamps img.stampimg')].length === 8
          && [...document.querySelectorAll('#modal .stamps img.stampimg')].every((i) => i.complete && i.naturalWidth > 0),
        null,
        { timeout: 6000 },
      );
      await t.waitFrames(2);

      const nightPassportFilters = await page.evaluate(() => ({
        earned: [...document.querySelectorAll('#modal .stamp.have img.stampimg')].map((i) => ({ d: i.dataset.d, filter: getComputedStyle(i).filter })),
        unearned: [...document.querySelectorAll('#modal .stamp:not(.have) img.stampimg')].map((i) => ({ d: i.dataset.d, filter: getComputedStyle(i).filter, opacity: getComputedStyle(i).opacity })),
      }));
      t.equal(nightPassportFilters.earned.length, 7, `${t.viewport}: 7 earned stamps in Night Passport`);
      for (const st of nightPassportFilters.earned) {
        t.equal(st.filter, NIGHT_STAMP_FILTER, `${t.viewport}: Night Passport earned stamp-${st.d} uses warm-vellum filter`);
      }
      t.equal(nightPassportFilters.unearned.length, 1, `${t.viewport}: 1 unearned stamp in Night Passport`);
      t.equal(nightPassportFilters.unearned[0].filter, 'grayscale(1) contrast(0.6)', `${t.viewport}: unearned stamp preserves faint grayscale filter`);

      // Measure rendered luminance, warmth (R > B), zero pure-white glare, and >= 4.5:1 ink legibility on desktop
      if (t.viewport === 'desktop') {
        const rendered = [];
        for (const key of ['row', 'bridge', 'central', 'oaklawn', 'lakes', 'ballfields', 'hollow']) {
          const m = await measureRenderedStamp(page, page.locator(`#modal .stamp.have img.stampimg[data-d="${key}"]`));
          rendered.push({ key, ...m });
          t.expect(m.p90Lum <= 232 && m.p90Lum >= 190, `Night Passport stamp-${key} warm-vellum backing p90Lum=${m.p90Lum} in [190, 232]`);
          t.expect(m.p90Rgb[0] > m.p90Rgb[2] + 5, `Night Passport stamp-${key} backing is warm vellum (RGB=${m.p90Rgb.join(',')})`);
          t.equal(m.pureWhitePct, 0, `Night Passport stamp-${key} has 0% harsh #FFFFFF glare pixels (got ${m.pureWhitePct}%)`);
          t.expect(m.contrast >= 4.5, `Night Passport stamp-${key} preserves >= 4.5:1 ink contrast (${m.contrast}:1)`);
        }
        if (shotDir) await page.screenshot({ path: path.join(shotDir, 's402-night-passport-desktop.png') });

        // Verify Day Passport keeps filter: none on earned stamps
        await t.game('setState', { settings: { theme: 'light' } });
        await t.waitFrames(2);
        const dayEarnedFilters = await page.evaluate(() => [...document.querySelectorAll('#modal .stamp.have img.stampimg')].map((i) => getComputedStyle(i).filter));
        t.expect(dayEarnedFilters.every((f) => f === 'none'), `Day Passport earned stamps stay filter: none (${dayEarnedFilters[0]})`);
        await t.game('setState', { settings: { theme: 'dark' } });
        await t.waitFrames(2);
        t.log(JSON.stringify({ viewport: t.viewport, passportRendered: rendered }));
      } else if (shotDir) {
        await page.screenshot({ path: path.join(shotDir, 's402-night-passport-mobile.png') });
      }

      // Close Passport
      await page.click('#modal [data-act="close-modal"], #modal .mfoot .btn');
      await waitFor(t, (s) => s.ui.modal === null, 4000, 'passport closed');

      // 2. Night Park Avenue (node 53) stamp-slam feedback card (#1F1C2E)
      await landOn(t, 53);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForFunction(
        () => {
          const im = document.querySelector('#modal .slam img.stampimg[data-d="park"]');
          return !!im && im.complete && im.naturalWidth > 0;
        },
        null,
        { timeout: 6000 },
      );
      await t.waitFrames(2);

      const slamFilter = await page.evaluate(() => getComputedStyle(document.querySelector('#modal .slam img.stampimg[data-d="park"]')).filter);
      t.equal(slamFilter, NIGHT_STAMP_FILTER, `${t.viewport}: Night stamp-slam feedback uses warm-vellum filter`);

      const slamRendered = await measureRenderedStamp(page, page.locator('#modal .slam img.stampimg[data-d="park"]'));
      t.expect(slamRendered.p90Lum <= 232 && slamRendered.p90Lum >= 190, `${t.viewport}: Night Park slam warm-vellum p90Lum=${slamRendered.p90Lum} in [190, 232]`);
      t.expect(slamRendered.p90Rgb[0] > slamRendered.p90Rgb[2] + 5, `${t.viewport}: Night Park slam backing is warm vellum (RGB=${slamRendered.p90Rgb.join(',')})`);
      t.equal(slamRendered.pureWhitePct, 0, `${t.viewport}: Night Park slam has 0% harsh #FFFFFF glare pixels (${slamRendered.pureWhitePct}%)`);
      t.expect(slamRendered.contrast >= 4.5, `${t.viewport}: Night Park slam preserves >= 4.5:1 ink contrast (${slamRendered.contrast}:1)`);

      if (shotDir) {
        await page.screenshot({ path: path.join(shotDir, `s402-night-feedback-slam-${t.viewport}.png`) });
      }

      // 3. Night Win screen .win-stamps also uses warm-vellum filter
      await t.game('setState', {
        trail: { phase: 'over', winner: 0, players: [{ node: 69, stamps: ALL_CATS.slice(0, 4), tickets: 4 }] },
        question: null,
      });
      await t.game('scene', 'win');
      await page.waitForSelector('#scene-win .win-stamps img.stampimg');
      await t.waitFrames(2);
      const winFilters = await page.evaluate(() => [...document.querySelectorAll('#scene-win .win-stamps img.stampimg')].map((i) => getComputedStyle(i).filter));
      t.expect(winFilters.length === 4 && winFilters.every((f) => f === NIGHT_STAMP_FILTER), `${t.viewport}: Night Win .win-stamps earned stamps use warm-vellum filter`);

      // Switch to Day Win screen -> filter: none
      await t.game('setState', { settings: { theme: 'light' } });
      await t.waitFrames(2);
      const winDayFilters = await page.evaluate(() => [...document.querySelectorAll('#scene-win .win-stamps img.stampimg')].map((i) => getComputedStyle(i).filter));
      t.expect(winDayFilters.every((f) => f === 'none'), `${t.viewport}: Day Win .win-stamps stay filter: none`);

      t.log(JSON.stringify({ viewport: t.viewport, slamRendered }));
    },
  },
];
