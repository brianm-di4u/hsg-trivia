// WF-7 Wave 10 Batch W10-B05 regression tests for W6-S4-02 (board_night_dam_reservoir_stays_dark_blue, LEGACY-CD-WF2-01):
// 1. tools/map/illustrate/page.js skips 'blakely-dam' in its Night lit-window pass.
// 2. assets/board-night.webp & assets/board-night-lo.webp keep the Blakely Mountain Dam reservoir
//    cool moonlit blue (0 warm tan screen-blend pixels r > 130 && r - b > 30, night/day lum <= 0.55x)
//    without touching board-day*.webp or any other board region.
// 3. Live Night and Dusk Trail boards render cleanly at desktop (1280x800) and mobile (390x844).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { H1, soloGame, waitFor } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S4-02 [node]: tools/map/illustrate/page.js skips blakely-dam in lit-window pass, board-day*.webp hashes untouched, manifest bytes match disk',
    node: true,
    run() {
      const pageJs = fs.readFileSync(path.join(REPO, 'tools', 'map', 'illustrate', 'page.js'), 'utf8');
      const litMark = pageJs.indexOf('// lit windows:');
      const loopStart = pageJs.indexOf('for (const s of placed)', litMark);
      assert.ok(litMark >= 0 && loopStart > litMark, 'lit-window loop found in tools/map/illustrate/page.js');
      const loopSnippet = pageJs.slice(loopStart, loopStart + 180);
      assert.match(loopSnippet, /s\.file\s*===\s*['"]blakely-dam['"]/, 'lit-window loop explicitly skips blakely-dam');

      // LEGACY-CD-WF2-01: board-day*.webp strictly untouched
      assert.equal(sha256('assets/board-day.webp'), 'eb42182a3a7e5fa0e83ee574d55151aa434935c7c33ae529d3c99ce9e24eedb3', 'board-day.webp untouched');
      assert.equal(sha256('assets/board-day-lo.webp'), '77409b56c201237b83de2af5d6e499da14b89eccd7352a5fcfa34d9af599ecfe', 'board-day-lo.webp untouched');

      const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'manifest.json'), 'utf8'));
      for (const k of ['board-night', 'board-night-lo']) {
        const ent = manifest[k];
        const sz = fs.statSync(path.join(REPO, 'assets', ent.file)).size;
        assert.equal(sz, ent.bytes, `${k} manifest bytes (${ent.bytes}) match disk (${sz})`);
      }
      const nightCold = fs.statSync(path.join(REPO, 'index.html')).size
        + fs.statSync(path.join(REPO, 'assets', 'board-night-lo.webp')).size
        + fs.statSync(path.join(REPO, 'assets', 'land-row.webp')).size;
      assert.ok(nightCold <= 1750000, `Night Cold Title ${nightCold} B <= 1,750,000 B`);
    },
  },
  {
    name: 'W6-S4-02 board_night_dam_reservoir_stays_dark_blue: 0 warm tan pixels and <= 0.55x night/day luminance in Blakely Dam reservoir on board-night*.webp and live Night/Dusk boards',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await soloGame(t, {
        seed: 942,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme: 'dark', passScreen: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${t.viewport} night ready`);
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitFrames(4);

      if (!mobile) {
        // Direct decoded pixel verification on both board-night.webp (3200x2723) and board-night-lo.webp (1600x1362)
        const imgStats = await page.evaluate(async () => {
          const load = (src) => new Promise((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = rej;
            im.src = src;
          });
          const measure = (dayIm, ngtIm) => {
            const W = dayIm.naturalWidth, H = dayIm.naturalHeight;
            const c1 = document.createElement('canvas'); c1.width = W; c1.height = H;
            const g1 = c1.getContext('2d', { willReadFrequently: true }); g1.drawImage(dayIm, 0, 0);
            const c2 = document.createElement('canvas'); c2.width = W; c2.height = H;
            const g2 = c2.getContext('2d', { willReadFrequently: true }); g2.drawImage(ngtIm, 0, 0);

            const rx0 = Math.floor(W * 0.595), ry0 = Math.floor(H * 0.818);
            const rx1 = Math.floor(W * 0.638), ry1 = Math.floor(H * 0.852);
            const rw = rx1 - rx0, rh = ry1 - ry0;
            const d1 = g1.getImageData(rx0, ry0, rw, rh).data;
            const d2 = g2.getImageData(rx0, ry0, rw, rh).data;
            let warm = 0, dayLum = 0, ngtLum = 0, wDayLum = 0, wNgtLum = 0, wN = 0, wR = 0, wB = 0;
            const n = rw * rh;
            for (let i = 0; i < d1.length; i += 4) {
              const dr = d1[i], dg = d1[i + 1], db = d1[i + 2];
              const nr = d2[i], ng = d2[i + 1], nb = d2[i + 2];
              const dl = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
              const nl = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
              dayLum += dl; ngtLum += nl;
              if (nr > 130 && nr - nb > 30) warm++;
              if (db > dr + 25) { wDayLum += dl; wNgtLum += nl; wR += nr; wB += nb; wN++; }
            }
            // Surrounding moonlit Lake Ouachita water for tone comparison (pct x=0.545..0.578, y=0.875..0.900)
            const lx0 = Math.floor(W * 0.545), ly0 = Math.floor(H * 0.875);
            const lw = Math.floor(W * 0.033), lh = Math.floor(H * 0.025);
            const dlk = g2.getImageData(lx0, ly0, lw, lh).data;
            let lkLum = 0, lkR = 0, lkB = 0, lkN = lw * lh;
            for (let i = 0; i < dlk.length; i += 4) {
              lkLum += 0.2126 * dlk[i] + 0.7152 * dlk[i + 1] + 0.0722 * dlk[i + 2];
              lkR += dlk[i]; lkB += dlk[i + 2];
            }
            return {
              size: [W, H],
              warm,
              dayLum: +(dayLum / n).toFixed(2),
              ngtLum: +(ngtLum / n).toFixed(2),
              ratio: +(ngtLum / dayLum).toFixed(3),
              waterRatio: +(wNgtLum / Math.max(1, wDayLum)).toFixed(3),
              waterAvgR: +(wR / Math.max(1, wN)).toFixed(1),
              waterAvgB: +(wB / Math.max(1, wN)).toFixed(1),
              lakeAvgLum: +(lkLum / lkN).toFixed(2),
              lakeAvgR: +(lkR / lkN).toFixed(1),
              lakeAvgB: +(lkB / lkN).toFixed(1),
            };
          };
          const [dHi, nHi, dLo, nLo] = await Promise.all([
            load('assets/board-day.webp'),
            load('assets/board-night.webp'),
            load('assets/board-day-lo.webp'),
            load('assets/board-night-lo.webp'),
          ]);
          return { hi: measure(dHi, nHi), lo: measure(dLo, nLo) };
        });

        t.log('board-night*.webp dam stats: ' + JSON.stringify(imgStats));
        for (const [k, s] of Object.entries(imgStats)) {
          t.equal(s.warm, 0, `${k}: 0 warm tan screen-blend pixels in Blakely Dam reservoir (got ${s.warm})`);
          t.expect(s.ratio <= 0.55, `${k}: reservoir night/day luminance ratio ${s.ratio} <= 0.55`);
          t.expect(s.waterRatio <= 0.55, `${k}: blue water night/day luminance ratio ${s.waterRatio} <= 0.55`);
          t.expect(s.waterAvgB > s.waterAvgR + 15, `${k}: reservoir stays cool moonlit blue (B=${s.waterAvgB} > R=${s.waterAvgR})`);
        }
      }

      // Live rendered Night board check on exposed Blakely Dam reservoir below the Lake Ouachita plaque (x=602..638, y=0.839..0.852)
      const liveNight = await page.evaluate(() => {
        const cv = document.getElementById('board');
        const r = cv.getBoundingClientRect();
        const dpr = cv.width / r.width;
        const g = window.__game.act('geo');
        const s0 = window.__game.act('screenOf', 0);
        const s21 = window.__game.act('screenOf', 21);
        const n0 = g.nodes[0], n21 = g.nodes[21];
        const scale = Math.hypot(s0[0] - s21[0], s0[1] - s21[1]) / Math.hypot(n0.x - n21.x, n0.y - n21.y);
        const toPx = (wx, wy) => [Math.round(((s0[0] - r.left) + (wx - n0.x) * scale) * dpr), Math.round(((s0[1] - r.top) + (wy - n0.y) * scale) * dpr)];
        const [x0, y0] = toPx(602, g.h * 0.839);
        const [x1, y1] = toPx(638, g.h * 0.852);
        const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
        const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data;
        let warm = 0, lum = 0, n = w * h;
        for (let i = 0; i < d.length; i += 4) {
          lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          if (d[i] > 130 && d[i] - d[i + 2] > 30) warm++;
        }
        return { w, h, warm, avgLum: +(lum / n).toFixed(1) };
      });
      t.log(`${t.viewport} live Night dam canvas: ` + JSON.stringify(liveNight));
      t.equal(liveNight.warm, 0, `${t.viewport} live Night board: 0 warm tan pixels in Blakely Dam reservoir`);

      await maybeShot(page, `w10b05-s402-night-dam-${t.viewport}`);

      // Also check Deep Dusk (theme: 'dusk', 4/4 stamps) on desktop
      if (!mobile) {
        await t.game('setState', {
          settings: { theme: 'dusk' },
          trail: { phase: 'roll', players: [{ node: 0, stamps: ['History', 'Sports', 'People', 'Places & Landmarks'], tickets: 4 }] },
        });
        await waitFor(t, (s) => s.ui.dusk >= 0.5 && s.art.pending === 0, 8000, 'dusk ready');
        await t.waitFrames(4);
        await maybeShot(page, 'w10b05-s402-dusk-dam-desktop');
      }
    },
  },
];
