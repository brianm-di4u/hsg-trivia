// WF-7 Wave 5 Batch W5-B12 regression test for W6-S6-05:
// requestArt() avoids redundant lo+hi board WebP fetches on hi-DPI (DPR 2, wantRes > 1700)
// Trail entry and Dusk mode while preserving <= 1.75 MB cold Title budget (2 images) and
// clean Day/Night/Dusk canvas rendering with 0 missing/failed images.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const INDEX_BYTES = fs.statSync(path.join(REPO, 'index.html')).size;
const assetBytes = (rel) => {
  const clean = rel.replace(/^\//, '').split('?')[0];
  const full = path.join(REPO, clean);
  return fs.existsSync(full) ? fs.statSync(full).size : 0;
};

async function canvasNonBlank(page) {
  return page.evaluate(() => {
    const c = document.querySelector('#board');
    if (!c || !c.width || !c.height) return false;
    const ctx = c.getContext('2d');
    const data = ctx.getImageData(Math.floor(c.width / 2) - 4, Math.floor(c.height / 2) - 4, 8, 8).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
    return sum > 0;
  });
}

export const tests = [
  {
    name: 'W6-S6-05 no_redundant_lo_hi_board_fetch_hidpi_dusk: DPR 2 Day-to-dusk Trail entry skips board-night-lo, keeps Title <= 1.75 MB, and renders Day/Night cleanly',
    viewports: ['desktop'],
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      const browser = t.page.context().browser();
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      try {
        // 1. Cold Title at DPR 2 with Theme = Day-to-dusk + a saved Trail trip
        await page.addInitScript(() => {
          try {
            if (!localStorage.getItem('hs-trivia-v1')) {
              localStorage.setItem('hs-trivia-v1', JSON.stringify({
                v: 1,
                settings: { theme: 'dusk', motion: 'reduced', sound: false, seenCoach: true, timer: 0 },
              }));
            }
          } catch {}
        });
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0, null, { timeout: 8000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const titleTiming = await page.evaluate(() => performance.getEntriesByType('resource')
          .filter((r) => /\/assets\/[^/?]+\.webp/.test(r.name))
          .map((r) => r.name.match(/assets\/[^/?]+\.webp/)[0]));
        const titleUniq = [...new Set(titleTiming)].sort();
        const titleBytes = INDEX_BYTES + titleUniq.reduce((s, r) => s + assetBytes(r), 0);
        t.equal(titleUniq, ['assets/board-day-lo.webp', 'assets/land-row.webp'],
          `DPR 2 cold Title fetches only 2 low/hero images (${JSON.stringify(titleUniq)})`);
        t.expect(titleBytes <= 1750000, `DPR 2 cold Title weight ${titleBytes} B <= 1,750,000 B`);

        // 2. Enter Trail Game in Day-to-dusk at DPR 2 (wantRes > 1700)
        await page.evaluate(() => window.__game.newGame({
          mode: 'trail',
          seed: 42,
          target: 4,
          players: [{ kind: 'human', name: 'Ada' }, { kind: 'ai', level: 'medium' }],
        }));
        await page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().art.pending === 0, null, { timeout: 10000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const duskTiming = await page.evaluate(() => performance.getEntriesByType('resource')
          .filter((r) => /\/assets\/board-[^/?]+\.webp/.test(r.name))
          .map((r) => r.name.match(/board-[^/?]+\.webp/)[0]));
        const duskState = await page.evaluate(() => window.__game.getState());
        t.log('DPR 2 dusk Trail board requests: ' + JSON.stringify(duskTiming));
        t.expect(duskTiming.includes('board-day.webp'), 'DPR 2 Trail fetches hi-res board-day.webp');
        t.expect(duskTiming.includes('board-night.webp'), 'DPR 2 Dusk Trail fetches hi-res board-night.webp');
        t.equal(duskTiming.includes('board-night-lo.webp'), false,
          `DPR 2 Dusk Trail must NOT fetch redundant board-night-lo.webp (${JSON.stringify(duskTiming)})`);
        t.equal(duskState.art.states['board-night-lo'], undefined, 'board-night-lo was never requested in ART.imgs');
        t.equal(duskState.art.loaded.includes('board-night-lo'), false, 'board-night-lo absent from art.loaded');
        t.equal(duskState.art.failed, [], '0 missing/failed images in Dusk Trail');
        t.expect(await canvasNonBlank(page), 'Dusk Trail board renders non-blank canvas');

        // 2b. Reload to cold Title with saved Dusk Trail -> Continue directly into Trail at DPR 2: still never fetches board-night-lo.webp
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0, null, { timeout: 8000 });
        await page.locator('[data-act="continue-trail"]').click();
        await page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().art.pending === 0, null, { timeout: 10000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const resumeTiming = await page.evaluate(() => performance.getEntriesByType('resource')
          .filter((r) => /\/assets\/board-[^/?]+\.webp/.test(r.name))
          .map((r) => r.name.match(/board-[^/?]+\.webp/)[0]));
        const resumeState = await page.evaluate(() => window.__game.getState());
        t.log('DPR 2 saved Dusk resume board requests: ' + JSON.stringify(resumeTiming));
        t.expect(resumeTiming.includes('board-day.webp') && resumeTiming.includes('board-night.webp'),
          `saved Dusk resume loads hi-res day+night boards (${JSON.stringify(resumeTiming)})`);
        t.equal(resumeTiming.includes('board-night-lo.webp'), false,
          `saved Dusk resume at DPR 2 skips board-night-lo.webp (${JSON.stringify(resumeTiming)})`);
        t.equal(resumeState.art.failed, [], '0 failed images after saved Dusk resume');
        t.expect(await canvasNonBlank(page), 'saved Dusk resume renders cleanly');

        // 3. Switch to Night (dark) and back to Day (light) at DPR 2 -> still never fetches board-night-lo.webp
        await page.evaluate(() => window.__game.setState({ settings: { theme: 'dark' } }));
        await page.waitForFunction(() => window.__game.getState().art.pending === 0, null, { timeout: 6000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        t.expect(await canvasNonBlank(page), 'Night Trail board renders cleanly with board-night.webp');

        await page.evaluate(() => window.__game.setState({ settings: { theme: 'light' } }));
        await page.waitForFunction(() => window.__game.getState().art.pending === 0, null, { timeout: 6000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        t.expect(await canvasNonBlank(page), 'Day Trail board renders cleanly with board-day.webp');

        const afterSwitchBoards = await page.evaluate(() => performance.getEntriesByType('resource')
          .filter((r) => /\/assets\/board-[^/?]+\.webp/.test(r.name))
          .map((r) => r.name.match(/board-[^/?]+\.webp/)[0]));
        t.equal(afterSwitchBoards.includes('board-night-lo.webp'), false,
          `Night/Day theme toggle at DPR 2 never fetches board-night-lo.webp (${JSON.stringify(afterSwitchBoards)})`);

        // 4. Fresh DPR 2 context starting on Dark Title -> Trail -> switch to Light: must fetch board-day.webp ONLY (never board-day-lo.webp)
        const page2 = await ctx.newPage();
        page2.on('pageerror', (e) => pageErrors.push(e.message));
        try {
          await page2.addInitScript(() => {
            try {
              localStorage.setItem('hs-trivia-v1', JSON.stringify({
                v: 1,
                settings: { theme: 'dark', motion: 'reduced', sound: false, seenCoach: true, timer: 0 },
              }));
            } catch {}
          });
          await page2.goto(baseUrl, { waitUntil: 'networkidle' });
          await page2.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0, null, { timeout: 8000 });
          await page2.evaluate(() => window.__game.newGame({
            mode: 'trail',
            seed: 42,
            target: 4,
            players: [{ kind: 'human', name: 'Ada' }],
          }));
          await page2.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().art.pending === 0, null, { timeout: 8000 });
          await page2.evaluate(() => window.__game.setState({ settings: { theme: 'light' } }));
          await page2.waitForFunction(() => window.__game.getState().art.pending === 0, null, { timeout: 8000 });
          await page2.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

          const darkToDayBoards = await page2.evaluate(() => performance.getEntriesByType('resource')
            .filter((r) => /\/assets\/board-[^/?]+\.webp/.test(r.name))
            .map((r) => r.name.match(/board-[^/?]+\.webp/)[0]));
          const st2 = await page2.evaluate(() => window.__game.getState());
          t.log('DPR 2 Dark->Day Trail board requests: ' + JSON.stringify(darkToDayBoards));
          t.expect(darkToDayBoards.includes('board-day.webp'), 'Dark->Day Trail at DPR 2 loads hi-res board-day.webp');
          t.equal(darkToDayBoards.includes('board-day-lo.webp'), false,
            `Dark->Day Trail at DPR 2 skips redundant board-day-lo.webp (${JSON.stringify(darkToDayBoards)})`);
          t.equal(st2.art.failed, [], '0 failed images after Dark->Day Trail transition');
          t.expect(await canvasNonBlank(page2), 'Dark->Day Trail board renders cleanly');
        } finally {
          await page2.close();
        }

        t.equal(pageErrors, [], 'zero uncaught page errors');
      } finally {
        await page.close();
        await ctx.close();
      }
    },
  },
];
