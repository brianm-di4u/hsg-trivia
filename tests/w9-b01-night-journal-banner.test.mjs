// WF-7 Wave 9 Batch W9-B01 regression tests for W6-S4-04 (s4_night_journal_banner_toning):
// Night theme applies the uniform painted-banner tonal filter (brightness(0.84) contrast(1.04) saturate(0.92))
// to Passport Journal illustrations (.jpage img) matching dark-mode .qbanner .qart, while Day stays unfiltered.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const NIGHT_FILTER = 'brightness(0.84) contrast(1.04) saturate(0.92)';

async function meanElLuma(page, locator) {
  const buf = await locator.screenshot();
  return page.evaluate((b64) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      resolve(+(sum / n).toFixed(1));
    };
    img.onerror = reject;
    img.src = 'data:image/png;base64,' + b64;
  }), buf.toString('base64'));
}

export const tests = [
  {
    name: 'W6-S4-04 s4_night_journal_banner_toning: Night .jpage img matches .qbanner .qart twilight filter and dims measurably vs Day on Desktop 1280x800 and Mobile 390x844',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const shotDir = process.env.W9_B01_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // 1. Measure live dark-mode .qbanner .qart filter as the reference standard.
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 71,
        settings: { theme: 'dark', motion: 'reduced', sound: false, seenCoach: true, timer: 0 },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'dark trail ready');
      await landOn(t, 5);
      await phase(t, 'question');
      await page.waitForSelector('#modal .qbanner .qart', { state: 'attached' });
      await t.waitFrames(2);
      const refFilter = await page.evaluate(() => getComputedStyle(document.querySelector('#modal .qbanner .qart')).filter);
      t.equal(refFilter, NIGHT_FILTER, `${t.viewport}: reference dark .qbanner .qart filter is ${NIGHT_FILTER}`);

      // 2. Seed unlocked Passport Journal entries in localStorage and open Trail Record.
      await page.evaluate(() => {
        const cur = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{"v":1}');
        cur.v = 1;
        cur.settings = { ...(cur.settings || {}), theme: 'light', motion: 'reduced', sound: false, seenCoach: true, timer: 0 };
        cur.journal = { row: '2026-12-12', oaklawn: '2026-12-12', lakes: '2026-12-12', bridge: '2026-12-12' };
        localStorage.setItem('hs-trivia-v1', JSON.stringify(cur));
      });
      await t.reload();
      await waitFor(t, (s) => s.art.pending === 0, 8000, 'reloaded');

      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene open');
      await page.waitForFunction(
        () => [...document.querySelectorAll('#scene-record .jpage.got img')].length === 4
          && [...document.querySelectorAll('#scene-record .jpage.got img')].every((i) => i.complete && i.naturalWidth > 0),
        null,
        { timeout: 8000 },
      );
      await page.locator('#rec-journal').scrollIntoViewIfNeeded();
      await t.waitFrames(3);

      // Day: .jpage img stays unfiltered (filter: none).
      const dayFilters = await page.evaluate(() => [...document.querySelectorAll('#scene-record .jpage.got img')].map((i) => ({ art: i.dataset.art, filter: getComputedStyle(i).filter })));
      t.equal(dayFilters.length, 4, `${t.viewport} Day: 4 unlocked .jpage img elements rendered`);
      for (const f of dayFilters) {
        t.equal(f.filter, 'none', `${t.viewport} Day: .jpage img [${f.art}] stays unfiltered (filter: none)`);
      }
      const dayLum = await meanElLuma(page, page.locator('#scene-record .jpage.got img').first());

      // Night: .jpage img receives the exact dark .qbanner .qart filter and dims measurably.
      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.theme === 'dark', 4000, 'dark theme active');
      await page.locator('#rec-journal').scrollIntoViewIfNeeded();
      await t.waitFrames(3);

      const nightFilters = await page.evaluate(() => [...document.querySelectorAll('#scene-record .jpage.got img')].map((i) => ({ art: i.dataset.art, filter: getComputedStyle(i).filter })));
      for (const f of nightFilters) {
        t.equal(f.filter, refFilter, `${t.viewport} Night: .jpage img [${f.art}] matches dark .qbanner .qart filter (${refFilter})`);
      }
      const nightLum = await meanElLuma(page, page.locator('#scene-record .jpage.got img').first());
      t.expect(nightLum < dayLum - 10, `${t.viewport} Night: .jpage img dims measurably vs Day (${dayLum} -> ${nightLum})`);

      if (shotDir) {
        await page.screenshot({ path: path.join(shotDir, `w9b01-s404-night-journal-${t.viewport}.png`) });
      }
      t.log(`${t.viewport}: ${JSON.stringify({ refFilter, dayLum, nightLum, nightFilters })}`);
    },
  },
];
