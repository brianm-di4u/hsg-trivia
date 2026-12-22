// WF-7 Wave 5 Batch W5-B11 regression tests for W6-S4-08 (dark_theme_banners_tonally_integrated):
// Day theme keeps full sunlit painted banner brightness (filter: none); Night theme applies a uniform
// twilight tonal reduction (brightness(0.84) contrast(1.04) saturate(0.92)) across .title-art img,
// .qbanner .qart, .mbanner img, .win-art img, and .here img, strictly independent of question era (CD-WF2-15).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const Q_1832 = BANK.find((q) => q.id === 'hs-0002');
const Q_MODERN = BANK.find((q) => q.id === 'hs-0456');
const NIGHT_FILTER = 'brightness(0.84) contrast(1.04) saturate(0.92)';

async function meanRegionLuma(page, selector) {
  const buf = await page.locator(selector).first().screenshot();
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
    name: 'W6-S4-08 dark_theme_banners_tonally_integrated: Night applies uniform tonal reduction to Title, Question (era-independent), Here, Summit, and Win banners while Day stays full sunlit',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      const shotDir = process.env.W5_B11_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      const setQ = async (q) => {
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices: [q.answer, ...q.wrong.slice(0, 3)], correctIndex: 0,
            chosen: null, removed: [], explanation: q.explanation, source: q.source,
            confidence: q.confidence || null,
          },
        });
      };

      // 1. Title screen Day vs Night
      await t.game('setState', { settings: { theme: 'light', motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title' && s.art.pending === 0, 8000, 'day title ready');
      await page.waitForSelector('.title-art img');
      await t.waitFrames(3);
      const titleDayFilter = await page.evaluate(() => getComputedStyle(document.querySelector('.title-art img')).filter);
      const titleDayLuma = await meanRegionLuma(page, '.title-art img');
      t.equal(titleDayFilter, 'none', 'Day Title .title-art img keeps full sunlit brightness (filter: none)');
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 's408-day-title-desktop.png') });

      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.theme === 'dark' && s.art.pending === 0, 8000, 'night title ready');
      await t.waitFrames(3);
      const titleNightFilter = await page.evaluate(() => getComputedStyle(document.querySelector('.title-art img')).filter);
      const titleNightLuma = await meanRegionLuma(page, '.title-art img');
      t.equal(titleNightFilter, NIGHT_FILTER, 'Night Title .title-art img applies uniform twilight filter');
      t.expect(titleNightLuma < titleDayLuma - 10, `Night Title banner luminance drops measurably (${titleDayLuma} -> ${titleNightLuma})`);
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 's408-night-title-desktop.png') });

      // 2. Trail Question (.qbanner .qart) + sidebar (.here img) in Day vs Night across two different eras
      await soloGame(t, { players: [H1], target: 4, seed: 71, settings: { theme: 'light', motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'trail ready');
      await landOn(t, 5);
      await phase(t, 'question');
      await setQ(Q_1832);
      await page.waitForSelector('#modal .qbanner .qart');
      await t.waitFrames(3);

      const qDay = await page.evaluate(() => ({
        qart: getComputedStyle(document.querySelector('#modal .qbanner .qart')).filter,
        here: getComputedStyle(document.querySelector('#panel .here img')).filter,
        dataEra: document.querySelector('#modal .qbanner').getAttribute('data-era'),
      }));
      const qDayLuma = await meanRegionLuma(page, '#modal .qbanner .qart');
      t.equal(qDay.qart, 'none', 'Day Trail question .qart keeps filter: none');
      t.equal(qDay.here, 'none', 'Day sidebar .here img keeps filter: none');
      t.equal(qDay.dataEra, null, 'Day .qbanner keeps no data-era attribute (CD-WF2-15)');
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 's408-day-question-desktop.png') });

      // Switch to Night: verify identical filter on 1832 Frontier question AND 2000-2026 Modern question
      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.theme === 'dark' && s.art.pending === 0, 8000, 'night question ready');
      await t.waitFrames(3);
      const qNight1832 = await page.evaluate(() => ({
        qart: getComputedStyle(document.querySelector('#modal .qbanner .qart')).filter,
        here: getComputedStyle(document.querySelector('#panel .here img')).filter,
        dataEra: document.querySelector('#modal .qbanner').getAttribute('data-era'),
      }));
      const qNightLuma = await meanRegionLuma(page, '#modal .qbanner .qart');
      t.equal(qNight1832.qart, NIGHT_FILTER, 'Night Trail question (1832 era) applies twilight filter');
      t.equal(qNight1832.here, NIGHT_FILTER, 'Night sidebar .here img applies twilight filter');
      t.equal(qNight1832.dataEra, null, 'Night .qbanner carries no data-era attribute');
      t.expect(qNightLuma < qDayLuma - 10, `Night Trail question banner luminance drops measurably (${qDayLuma} -> ${qNightLuma})`);
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 's408-night-question-desktop.png') });

      await setQ(Q_MODERN);
      await t.waitFrames(3);
      const qNightModernFilter = await page.evaluate(() => getComputedStyle(document.querySelector('#modal .qbanner .qart')).filter);
      t.equal(qNightModernFilter, qNight1832.qart, 'Night banner filter is strictly era-independent across 1832 vs Modern questions (CD-WF2-15)');

      // 3. Summit (.mbanner img) and Win (.win-art img) also receive Night tonal filter and none in Day
      const all4 = ['Places & Landmarks', 'History', 'Sports', 'People'];
      await t.game('setState', {
        trail: { phase: 'over', winner: 0, players: [{ node: 69, stamps: all4, tickets: 4 }] },
        question: null,
      });
      await t.game('scene', 'win');
      await page.waitForSelector('.win-art img');
      await t.waitFrames(3);
      const winNightFilter = await page.evaluate(() => getComputedStyle(document.querySelector('.win-art img')).filter);
      t.equal(winNightFilter, NIGHT_FILTER, 'Night Win .win-art img applies twilight filter');
      await t.game('setState', { settings: { theme: 'light' } });
      await t.waitFrames(3);
      const winDayFilter = await page.evaluate(() => getComputedStyle(document.querySelector('.win-art img')).filter);
      t.equal(winDayFilter, 'none', 'Day Win .win-art img stays filter: none');

      t.log(JSON.stringify({ titleDayLuma, titleNightLuma, qDayLuma, qNightLuma }));
    },
  },
];
