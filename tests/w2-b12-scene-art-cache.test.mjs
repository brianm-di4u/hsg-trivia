// WF-7 Wave 2 Batch W2-B12 — W3-S4-01 (absorbs W3-S2-10, W3-S3-12, W3-S5-02, W6-S6-19, W6-S4-18, W6-S5-10):
// Scene-scoped artwork loading (<= 1,750,000 B cold Title across Day/Night/saved Dusk, ?art=0, denied storage),
// immediate Trail art requests on start/resume without requestIdleCallback, hi-res board upgrade on
// stage resize/rotation past 1700 px, single-cache width caps (1600 backdrop / 2400 phone / 3200 desktop),
// zero terrain cache rebuilds on late non-terrain arrivals, and canvas context-loss recovery.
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

export const tests = [
  {
    name: 'W3-S4-01 w3s4-title-weight, w3s5-cold-title & w6s5-opening-bytes: cold Title stays <= 1,750,000 B with only low map + Row hero across Day, Night, saved Dusk, ?art=0, and denied storage',
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];
      const baseOrigin = new URL(baseUrl).origin;

      for (const theme of ['light', 'dark', 'dusk']) {
        const sub = await page.context().newPage();
        const reqs = [];
        const external = [];
        sub.on('request', (req) => {
          const u = req.url();
          if (/^https?:/.test(u) && !u.startsWith(baseOrigin)) external.push(u);
          if (/\/assets\/[^/?]+\.webp/.test(u)) reqs.push(u.match(/assets\/[^/?]+\.webp/)[0]);
        });
        try {
          await sub.addInitScript((th) => {
            try {
              const d = { v: 1, settings: { theme: th, motion: 'reduced', sound: false, seenCoach: true } };
              localStorage.setItem('hs-trivia-v1', JSON.stringify(d));
            } catch {}
          }, theme);
          await sub.goto(baseUrl, { waitUntil: 'networkidle' });
          await sub.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0);
          await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const st = await sub.evaluate(() => window.__game.getState());
          const uniq = [...new Set(reqs)];
          const totalBytes = INDEX_BYTES + uniq.reduce((s, r) => s + assetBytes(r), 0);
          const wantBoard = theme === 'dark' ? 'assets/board-night-lo.webp' : 'assets/board-day-lo.webp';
          t.equal(external.length, 0, `theme=${theme} zero external network requests`);
          t.expect(uniq.includes(wantBoard) && uniq.includes('assets/land-row.webp'),
            `theme=${theme} loads resolved low board + Row hero (${JSON.stringify(uniq)})`);
          t.equal(uniq.length, 2, `theme=${theme} loads only 2 Title assets, no Trail-only art or second dusk map (${JSON.stringify(uniq)})`);
          t.expect(totalBytes <= 1750000, `theme=${theme} Title weight ${totalBytes} B <= 1,750,000 B`);
          t.expect(st.ui.cacheWidth > 0 && st.ui.cacheWidth <= 1600, `theme=${theme} backdrop cache capped <= 1600 (${st.ui.cacheWidth})`);
        } finally {
          await sub.close();
        }
      }

      // ?art=0 vector fallback and denied storage survive cleanly with zero bitmap requests.
      const fallbackPage = await page.context().newPage();
      const noArtReqs = [];
      fallbackPage.on('request', (req) => { if (/\/assets\/[^/?]+\.webp/.test(req.url())) noArtReqs.push(req.url()); });
      try {
        await fallbackPage.addInitScript(() => {
          Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('blocked', 'SecurityError'); },
          });
        });
        await fallbackPage.goto(baseUrl + '?art=0', { waitUntil: 'networkidle' });
        await fallbackPage.waitForFunction(() => !!window.__game);
        const noArt = await fallbackPage.evaluate(() => window.__game.getState());
        t.equal(noArt.art.enabled, false, '?art=0 disables bitmap art');
        t.equal(noArtReqs.length, 0, '?art=0 requests 0 bitmap assets');
        t.equal(noArt.storage, false, 'denied storage detected cleanly without crash');
        await fallbackPage.evaluate(() => window.__game.newGame({ mode: 'trail', players: [{ name: 'Ada', kind: 'human' }], target: 4, seed: 11 }));
        await fallbackPage.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.isIdle());
        t.equal(noArtReqs.length, 0, '?art=0 Trail still requests 0 bitmap assets');
      } finally {
        await fallbackPage.close();
      }
    },
  },

  {
    name: 'W3-S4-01 w3s4-trail-decode, w3s5-late-paint & w6s6-cold-art: compact-to-wide resize fetches hi-res map, late token redraws with 0 terrain rebuilds, resume loads immediately, and context recovers',
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];

      const sub = await page.context().newPage();
      let releaseToken = null;
      const tokenGate = new Promise((res) => { releaseToken = res; });
      const requested = new Map();
      await sub.route('**/assets/*.webp', async (route) => {
        const name = route.request().url().match(/assets\/([^/?]+)\.webp/)?.[1] || '';
        requested.set(name, (requested.get(name) || 0) + 1);
        if (name === 'token-circle') await tokenGate;
        await route.continue();
      });

      try {
        await sub.setViewportSize({ width: 320, height: 568 });
        await sub.goto(baseUrl, { waitUntil: 'networkidle' });
        await sub.waitForFunction(() => !!window.__game);
        await sub.evaluate(() => window.__game.setState({ settings: { theme: 'dusk', motion: 'reduced', sound: false, seenCoach: true, timer: 0 } }));
        await sub.waitForFunction(() => window.__game.getState().art.pending === 0);

        // Quick 10 requests only its visible banner, never Trail tokens or doodles.
        await sub.evaluate(() => window.__game.newGame({ mode: 'quick', seed: 297 }));
        await sub.waitForFunction(() => window.__game.getState().scene === 'quiz');
        t.equal(requested.has('token-circle'), false, 'Quick quiz never eagerly requests Trail tokens');
        t.equal(requested.has('doodle-streetcar'), false, 'Quick quiz never eagerly requests Trail doodles');

        // Enter Trail at compact 320x568: Trail loads start immediately (no idle wait), low dusk map loads, hi-res deferred while wantRes <= 1700.
        await sub.evaluate(() => window.__game.newGame({ mode: 'trail', players: [{ name: 'Ada', kind: 'human' }], target: 4, seed: 297 }));
        // Wait until EVERY other Trail asset (including doodle-streetcar & board-night-lo) has settled, leaving ONLY token-circle pending.
        await sub.waitForFunction(() => {
          const s = window.__game.getState();
          return s.scene === 'game' && s.art.pending === 1 && s.art.states['token-circle'] === 'pending'
            && s.art.states['board-day-lo'] === 'ready' && s.art.states['board-night-lo'] === 'ready'
            && s.art.states['doodle-streetcar'] === 'ready';
        }, null, { timeout: 10000 });
        await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));

        t.equal(requested.has('token-circle'), true, 'Trail entry requests token-circle immediately without idle callback');
        t.equal(requested.has('doodle-streetcar'), true, 'Trail entry requests doodle-streetcar immediately');

        const compactSt = await sub.evaluate(() => window.__game.getState());
        t.expect(compactSt.ui.cacheWidth > 0 && compactSt.ui.cacheWidth <= 2400, `phone stage (<700) cache capped <= 2400 (${compactSt.ui.cacheWidth})`);
        // At 320x568, wantRes() <= 1200 even at DPR 2, so hi-res 3200px board-day/board-night are NOT requested yet!
        t.equal(requested.has('board-day'), false, 'compact 320x568 stage defers 3200px board-day while wantRes <= 1700');
        t.equal(requested.has('board-night'), false, 'compact 320x568 stage defers 3200px board-night while wantRes <= 1700');

        // Release delayed token-circle with ZERO user input: must draw on next available frame with 0 terrain cache rebuilds!
        const beforeTok = await sub.evaluate(() => window.__game.getState());
        t.equal(beforeTok.art.states['token-circle'], 'pending', 'token-circle is still pending before release');
        releaseToken();
        await sub.waitForFunction((prevDraws) => {
          const s = window.__game.getState();
          return s.art.states['token-circle'] === 'ready' && s.art.pending === 0 && s.ui.draws > prevDraws && s.ui.motion.paintedRev >= s.ui.motion.rev;
        }, beforeTok.ui.draws, { timeout: 6000 });
        const afterTok = await sub.evaluate(() => window.__game.getState());
        t.equal(afterTok.ui.cacheBuilds, beforeTok.ui.cacheBuilds, 'late token-circle arrival causes 0 terrain cache rebuilds');
        t.expect(afterTok.ui.draws > beforeTok.ui.draws, 'late token-circle triggers immediate reduced-motion redraw without input');

        // Widen stage to 1600x1100 (wantRes > 1700 on BOTH DPR 1 desktop and DPR 2 mobile): resize() must fetch hi-res board-day & board-night!
        await sub.setViewportSize({ width: 1600, height: 1100 });
        await sub.waitForFunction(() => {
          const s = window.__game.getState();
          return s.art.states['board-day'] === 'ready' && s.art.states['board-night'] === 'ready' && s.art.pending === 0;
        }, null, { timeout: 8000 });
        await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const wideSt = await sub.evaluate(() => window.__game.getState());
        t.equal(requested.get('board-day'), 1, 'widening past 1700px requests hi-res board-day exactly once');
        t.equal(requested.get('board-night'), 1, 'widening past 1700px in dusk requests hi-res board-night exactly once');
        t.expect(wideSt.ui.cacheWidth <= 3200 && wideSt.ui.cacheWidth >= 1800, `wide desktop cache upgrades within <= 3200 cap (${wideSt.ui.cacheWidth})`);
        t.expect(wideSt.ui.cacheBuilds > afterTok.ui.cacheBuilds, 'hi-res map + viewport upgrade rebuilds static terrain cache');

        // Canvas context loss & restoration rebuilds static terrain cleanly.
        const beforeLoss = await sub.evaluate(() => ({ builds: window.__game.getState().ui.cacheBuilds, rec: window.__game.canvasLoss().recoveries }));
        await sub.evaluate(() => {
          const c = document.querySelector('#board');
          c.dispatchEvent(new Event('contextlost'));
          c.dispatchEvent(new Event('contextrestored'));
        });
        await sub.waitForFunction((prev) => {
          const cl = window.__game.canvasLoss();
          return !cl.lost && cl.recoveries > prev.rec && cl.cache && window.__game.getState().ui.cacheBuilds > prev.builds;
        }, beforeLoss, { timeout: 5000 });

        // Every initialized key was requested at most once (no duplicate requests).
        const dupes = [...requested.entries()].filter(([, n]) => n > 1);
        t.equal(dupes.length, 0, `every art key requested once (${JSON.stringify(dupes)})`);

        // Reload to cold Title with saved Trail -> resume via Continue immediately starts Trail art requests.
        requested.clear();
        await sub.goto(baseUrl, { waitUntil: 'networkidle' });
        await sub.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0);
        t.equal(requested.has('token-circle'), false, 'cold Title with saved Trail still defers Trail tokens');
        await sub.locator('[data-act="continue-trail"]').click();
        await sub.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().art.pending === 0, null, { timeout: 8000 });
        t.equal(requested.has('token-circle'), true, 'resuming saved Trail starts Trail art loads immediately');
        t.equal(requested.has('doodle-streetcar'), true, 'resuming saved Trail loads doodles immediately');
      } finally {
        releaseToken?.();
        await sub.close();
      }
    },
  },
];
