// WF-7 Wave 8 Batch W8-B06 regression tests for W6-S4-01 (vector_fallback_lakes_and_title_parity):
// When bitmap art is off (?art=0), all three GEO.ambient.lakes polygons render blue-teal (Day) /
// deep-teal (Night) water fills and shorelines inside the single board cache beneath animated glints,
// the HOT SPRINGS cartouche renders inside AMB.title clear of district plates and #btn-zoom,
// and cacheBuilds stays at 1 per theme without spurious rebuilds.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B06_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B06_SHOT_PREFIX || 'after';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S4-01 vector_fallback_lakes_and_title_parity: ?art=0 renders lake water fills and HOT SPRINGS cartouche in Day and Night on desktop 1280x800 and mobile 390x844 with 1 cache build per theme',
    url: 'index.html?art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await t.game('resizeSettle', 0);

      await soloGame(t, {
        seed: 861,
        target: 4,
        players: [H1],
        settings: { timer: 0, motion: 'full', theme: 'light', sound: false, seenCoach: true },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 8000, 'noart game ready');
      if ((await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 3000, 'fit camera');
      }
      // Wait for Full-motion zoom transition to settle completely onto Fit (z=1) before sampling pixels.
      await waitFor(t, (s) => Math.abs((s.ui.motion?.cam?.z ?? 1) - 1) < 0.005, 4000, 'fit zoom settled');
      await t.waitFrames(6);

      let prevBuilds = 0;
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          await t.game('setState', { settings: { theme: 'dark', motion: 'full' } });
          await waitFor(t, (s) => s.ui.theme === 'dark', 4000, 'dark theme');
          await t.waitFrames(6);
        }

        const buildsBeforeAnim = (await t.state()).ui.cacheBuilds;
        if (theme === 'dark') {
          t.equal(buildsBeforeAnim, prevBuilds + 1, `${t.viewport} ${theme}: switching theme rebuilds cache exactly once (${prevBuilds} -> ${buildsBeforeAnim})`);
        }
        prevBuilds = buildsBeforeAnim;

        // Advance Full-motion frames so water glints animate while cacheBuilds remains fixed.
        await t.waitFrames(12);
        const buildsAfterAnim = (await t.state()).ui.cacheBuilds;
        t.equal(buildsAfterAnim, buildsBeforeAnim, `${t.viewport} ${theme}: Full-motion ambient glints cause 0 extra cache rebuilds`);

        const probe = await page.evaluate((th) => {
          const g = window.__game;
          const geo = g.act('geo');
          const amb = g.act('ambient');
          const c = document.querySelector('#board');
          const br = c.getBoundingClientRect();
          const zr = document.querySelector('#btn-zoom').getBoundingClientRect();
          const dpr = c.width / br.width;
          const BW = geo.w, BH = geo.h;
          const s = Math.min(br.width / BW, br.height / BH) * 0.985;
          const w2p = (wx, wy) => [
            Math.round(((wx - BW / 2) * s + br.width / 2) * dpr),
            Math.round(((wy - BH / 2) * s + br.height / 2) * dpr),
          ];
          const snap = document.createElement('canvas');
          snap.width = c.width; snap.height = c.height;
          const sctx = snap.getContext('2d', { willReadFrequently: true });
          sctx.drawImage(c, 0, 0);
          const data = sctx.getImageData(0, 0, c.width, c.height).data;
          const pxAt = (x, y) => {
            const idx = (Math.max(0, Math.min(c.height - 1, y)) * c.width + Math.max(0, Math.min(c.width - 1, x))) * 4;
            return [data[idx], data[idx + 1], data[idx + 2]];
          };
          const insidePoly = (pts, x, y) => {
            let inside = false;
            for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
              const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
              if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
            }
            return inside;
          };

          // 1. Sample open-water interior pixels in every lake polygon (excluding nodes, plates, and roads crossing Lake Hamilton).
          const plates = geo.plates || [];
          const inAnyPlate = (wx, wy) => plates.some((p) => Math.abs(wx - p.x) <= p.w / 2 + 8 && Math.abs(wy - p.y) <= p.h / 2 + 6);
          const inAnyNode = (wx, wy) => geo.nodes.some((n) => Math.hypot(wx - n.x, (wy - n.y) / geo.squash) <= n.r + 8);
          const segDist = (px, py, ax, ay, bx, by) => {
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
            return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
          };
          const inAnyRoad = (wx, wy) => (geo.edges || []).some((e) => {
            const pts = e.pts || [];
            for (let i = 0; i < pts.length - 1; i++) {
              if (segDist(wx, wy, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= 9) return true;
            }
            return false;
          });
          const lakes = [];
          for (let li = 0; li < amb.lakes.length; li++) {
            const L = amb.lakes[li];
            const [x0, y0, x1, y1] = L.box;
            let total = 0, waterPx = 0, sumR = 0, sumG = 0, sumB = 0;
            for (let gy = 1; gy <= 20; gy++) {
              for (let gx = 1; gx <= 20; gx++) {
                const wx = x0 + ((x1 - x0) * gx) / 21;
                const wy = y0 + ((y1 - y0) * gy) / 21;
                const strictIn = insidePoly(L.pts, wx, wy)
                  && insidePoly(L.pts, wx - 1.5, wy) && insidePoly(L.pts, wx + 1.5, wy)
                  && insidePoly(L.pts, wx, wy - 1.5) && insidePoly(L.pts, wx, wy + 1.5);
                if (!strictIn || inAnyPlate(wx, wy) || inAnyNode(wx, wy) || inAnyRoad(wx, wy)) continue;
                const [px, py] = w2p(wx, wy);
                const [R, G, B] = pxAt(px, py);
                total++;
                sumR += R; sumG += G; sumB += B;
                const isWater = th === 'light'
                  ? (B >= R + 24 && G >= R + 20 && B >= 90)
                  : (B >= R + 18 && G >= R + 12 && B >= 42 && B <= 145);
                if (isWater) waterPx++;
              }
            }
            lakes.push({
              li,
              total,
              waterPx,
              ratio: total ? +(waterPx / total).toFixed(2) : 0,
              mean: total ? [Math.round(sumR / total), Math.round(sumG / total), Math.round(sumB / total)] : null,
            });
          }

          // 2. Check HOT SPRINGS cartouche plate & canvas pixels inside AMB.title [440, 14, 796, 122].
          const titlePlate = plates.find((p) => p.key === 'title') || null;
          const titleRect = (geo.plateRects || []).find((p) => p.key === 'title') || null;
          const [tx0, ty0] = w2p(465, 32);
          const [tx1, ty1] = w2p(732, 102);
          let parchPx = 0, inkPx = 0, titleTotal = 0;
          for (let y = Math.min(ty0, ty1); y <= Math.max(ty0, ty1); y += 2) {
            for (let x = Math.min(tx0, tx1); x <= Math.max(tx0, tx1); x += 2) {
              const [R, G, B] = pxAt(x, y);
              const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
              titleTotal++;
              if (th === 'light' ? (R >= 210 && G >= 185 && B >= 130 && R >= B + 30) : (lum >= 145 && lum <= 220 && Math.abs(R - B) <= 30)) parchPx++;
              if (lum <= 72) inkPx++;
            }
          }
          // Check title clearance against all other plates
          const titlePlateHits = [];
          if (titlePlate) {
            for (const p of plates) {
              if (p.key === 'title') continue;
              const ox = Math.min(titlePlate.x + titlePlate.w / 2, p.x + p.w / 2) - Math.max(titlePlate.x - titlePlate.w / 2, p.x - p.w / 2);
              const oy = Math.min(titlePlate.y + titlePlate.h / 2, p.y + p.h / 2) - Math.max(titlePlate.y - titlePlate.h / 2, p.y - p.h / 2);
              if (ox > 0.5 && oy > 0.5) titlePlateHits.push({ key: p.key, ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
            }
          }
          const zoomLocal = { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top };
          const titleHitsZoom = titleRect
            ? (zoomLocal.l < titleRect.r - 0.5 && zoomLocal.r > titleRect.l + 0.5 && zoomLocal.t < titleRect.b - 0.5 && zoomLocal.b > titleRect.t + 0.5)
            : null;
          const insideAmbTitle = titlePlate
            ? (titlePlate.x - titlePlate.w / 2 >= 439 && titlePlate.x + titlePlate.w / 2 <= 797
              && titlePlate.y - titlePlate.h / 2 >= 13 && titlePlate.y + titlePlate.h / 2 <= 123)
            : false;
          return {
            lakes,
            glints: amb.glints.length,
            titlePlate,
            titleRect,
            insideAmbTitle,
            zoomLocal,
            titleHitsZoom,
            titlePlateHits,
            parchRatio: titleTotal ? +(parchPx / titleTotal).toFixed(2) : 0,
            inkPx,
            titleTotal,
          };
        }, theme);

        t.log(`${t.viewport} ${theme} probe: ${JSON.stringify(probe)}`);
        await saveShot(page, `s401-noart-${theme}-${t.viewport}`);

        t.equal(probe.lakes.length, 3, `${t.viewport} ${theme}: all 3 GEO.ambient.lakes present`);
        for (const lk of probe.lakes) {
          t.expect(lk.total >= 6 && lk.ratio >= 0.8,
            `${t.viewport} ${theme} lake ${lk.li}: >= 80% open-water pixels render ${theme === 'light' ? 'blue-teal' : 'deep-teal'} water (${lk.waterPx}/${lk.total}, mean=${JSON.stringify(lk.mean)})`);
        }
        t.expect(!!probe.titlePlate && probe.titlePlate.text === 'HOT SPRINGS' && probe.insideAmbTitle,
          `${t.viewport} ${theme}: HOT SPRINGS cartouche recorded strictly inside AMB.title [440,14,796,122]`);
        t.expect(probe.parchRatio >= 0.4 && probe.inkPx >= 20,
          `${t.viewport} ${theme}: HOT SPRINGS parchment scroll and dark ink text visibly painted inside AMB.title (parchRatio=${probe.parchRatio}, inkPx=${probe.inkPx})`);
        t.equal(probe.titlePlateHits.length, 0,
          `${t.viewport} ${theme}: HOT SPRINGS cartouche clears all district/tower/vignette plates (${JSON.stringify(probe.titlePlateHits)})`);
        t.equal(probe.titleHitsZoom, false,
          `${t.viewport} ${theme}: HOT SPRINGS cartouche clears #btn-zoom (title=${JSON.stringify(probe.titleRect)}, zoom=${JSON.stringify(probe.zoomLocal)})`);
      }
    },
  },
];
