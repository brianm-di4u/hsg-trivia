// WF-7 Wave 7 Batch W7-B07 regression tests for W6-S4-03 (turn1-companions-and-inactive-rim-visible):
// 1. Leaves 2-seat tokenLayout() spacing untouched (|dx| <= 9.5 u, LEGACY-CD-WF2-08 / CD-WF6-24).
// 2. Raises 3-seat back-arc vertical separation (dy) strictly inside |dx| <= 9.5 u so both Bo's blue
//    Parasol and Cy's green Pine Trailpost clear the active red Bathhouse Dome without touching N21 or N49.
// 3. Adds a subtle ink/parchment base rim collar to inactive tokens so the green Pine Trailpost separates
//    cleanly from dark Day foliage without competing with the active halo + chevron.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor } from './helpers.mjs';

export const tests = [
  {
    name: 'W6-S4-03 turn1-companions-and-inactive-rim-visible: 3-seat Turn-1 companions clear active dome inside |dx| <= 9.5 u and inactive tokens show a subtle base contrast collar',
    async run(t) {
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 390, height: 844 });
      } else {
        await t.page.setViewportSize({ width: 1280, height: 800 });
      }
      const shotDir = process.env.W7_B07_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      // 1. Start 3-seat Day Trail Game at Arlington Lawn (N0): Ada (red circle), Bo (blue square), Cy (green triangle)
      await soloGame(t, {
        target: 4,
        seed: 71,
        players: [
          H1,
          { name: 'Bo', kind: 'ai', level: 'easy' },
          { name: 'Cy', kind: 'ai', level: 'medium' },
        ],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, '3-seat Turn 1 ready');
      await t.waitFrames(4);

      const geo = await t.game('act', 'geo');
      const lay = await t.game('act', 'tokenLayout');
      const n0 = geo.nodes[0];
      const n21 = geo.nodes[21];
      const n49 = geo.nodes[49];
      const sq = geo.squash;

      t.equal(lay.length, 3, `${t.viewport}: 3 tokens in tokenLayout`);
      const act = lay.find((it) => it.act);
      const comps = lay.filter((it) => !it.act).sort((a, b) => a.x - b.x);
      t.equal(lay[lay.length - 1].act, true, `${t.viewport}: active traveler drawn last (on top)`);
      t.equal(act.scale, 1, `${t.viewport}: active traveler keeps full 1.0 scale`);
      t.equal(comps.length, 2, `${t.viewport}: 2 waiting companions`);

      // Strict CD-WF6-24 / LEGACY-CD-WF2-08 horizontal bound |dx| <= 9.5 u for all 3 seats
      for (const it of lay) {
        const dx = Math.abs(it.x - n0.x);
        t.expect(dx <= 9.5, `${t.viewport}: seat ${it.seat} |dx| ${dx.toFixed(2)} <= 9.5 u`);
      }

      // Raised 3-seat vertical separation so both companion finials stand cleanly above the active dome
      const [leftComp, rightComp] = comps;
      const sepYLeft = act.y - leftComp.y;
      const sepYRight = act.y - rightComp.y;
      t.expect(sepYLeft >= 9.0, `${t.viewport}: left companion vertical stagger ${sepYLeft.toFixed(2)} u >= 9.0 u`);
      t.expect(sepYRight >= 9.0, `${t.viewport}: right companion vertical stagger ${sepYRight.toFixed(2)} u >= 9.0 u`);
      t.expect(Math.abs(leftComp.y - rightComp.y) < 0.01, `${t.viewport}: symmetric 3-seat back arc`);

      // Clearance from neighboring Arlington Hotel (N21) and Fountain Street (N49)
      const distToN21 = Math.hypot(leftComp.x - n21.x, (leftComp.y - n21.y) / sq);
      const distToN49 = Math.hypot(leftComp.x - n49.x, (leftComp.y - n49.y) / sq);
      t.expect(distToN21 >= 33.5, `${t.viewport}: left companion foot clears N21 (${distToN21.toFixed(2)} u >= 33.5 u)`);
      t.expect(distToN49 >= 33.5, `${t.viewport}: left companion foot clears N49 (${distToN49.toFixed(2)} u >= 33.5 u)`);
      const leftSpriteEdge = leftComp.x - (104 * 20 * leftComp.scale) / 66.67;
      t.expect(leftSpriteEdge > n21.x, `${t.viewport}: left companion sprite edge (${leftSpriteEdge.toFixed(1)}) stays east of N21 center (${n21.x.toFixed(1)})`);

      // Rendered pixel verification: BOTH blue Parasol (left) and green Pine Trailpost (right) finials
      // expose clearly visible colored pixels ABOVE the top of the active red Bathhouse Dome.
      const finials = await t.page.evaluate(({ act, leftComp, rightComp, n0 }) => {
        const cv = document.querySelector('#board');
        const r = cv.getBoundingClientRect();
        const dpr = cv.width / r.width;
        const s0 = window.__game.act('screenOf', 0);
        const s21 = window.__game.act('screenOf', 21);
        const gNodes = window.__game.act('geo').nodes;
        const scale = Math.hypot(s0[0] - s21[0], s0[1] - s21[1]) / Math.hypot(n0.x - gNodes[21].x, n0.y - gNodes[21].y);
        const domeTopY = act.y - 26.5; // just below crown of active red dome at scale=1
        const sampleBox = (wx0, wy0, wx1, wy1, pred) => {
          const sx0 = (s0[0] - r.left) + (wx0 - n0.x) * scale;
          const sy0 = (s0[1] - r.top) + (wy0 - n0.y) * scale;
          const sx1 = (s0[0] - r.left) + (wx1 - n0.x) * scale;
          const sy1 = (s0[1] - r.top) + (wy1 - n0.y) * scale;
          const x0 = Math.max(0, Math.floor(Math.min(sx0, sx1) * dpr));
          const y0 = Math.max(0, Math.floor(Math.min(sy0, sy1) * dpr));
          const x1 = Math.min(cv.width, Math.ceil(Math.max(sx0, sx1) * dpr));
          const y1 = Math.min(cv.height, Math.ceil(Math.max(sy0, sy1) * dpr));
          const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
          const d = cv.getContext('2d').getImageData(x0, y0, w, h).data;
          let count = 0;
          for (let i = 0; i < d.length; i += 4) if (pred(d[i], d[i + 1], d[i + 2])) count++;
          return { count, w, h };
        };
        const blueAbove = sampleBox(
          leftComp.x - 16, leftComp.y - 31, leftComp.x + 8, domeTopY,
          (R, G, B) => B >= 120 && B - R >= 35,
        );
        const greenAbove = sampleBox(
          rightComp.x - 10, rightComp.y - 33, rightComp.x + 16, domeTopY,
          (R, G, B) => G >= 95 && G - R >= 22 && G - B >= 14,
        );
        return { blueAbove, greenAbove, scale: +scale.toFixed(3), dpr };
      }, { act, leftComp, rightComp, n0 });

      const minAbovePx = t.viewport === 'mobile' ? 14 : 25;
      t.expect(finials.blueAbove.count >= minAbovePx, `${t.viewport}: blue Parasol finial clearly visible above active dome (${finials.blueAbove.count} >= ${minAbovePx})`);
      t.expect(finials.greenAbove.count >= minAbovePx, `${t.viewport}: green Pine Trailpost finial clearly visible above active dome (${finials.greenAbove.count} >= ${minAbovePx})`);

      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, `s403-three-seat-${t.viewport}.png`) });
        // Also capture a tight board-canvas crop around N0/N21/N49 on desktop for visual inspection
        if (t.viewport === 'desktop') {
          const clip = await t.page.evaluate(() => {
            const s0 = window.__game.act('screenOf', 0);
            return { x: Math.max(0, Math.round(s0[0] - 110)), y: Math.max(0, Math.round(s0[1] - 110)), width: 220, height: 220 };
          });
          await t.page.screenshot({ path: path.join(shotDir, 's403-three-seat-crop-desktop.png'), clip });
        }
      }

      // 2. Inactive base contrast rim collar check: compare bare dark-foliage node N45 (North Mountain)
      //    vs inactive green Pine Trailpost standing on N45 (active seat stays at N0).
      if (t.viewport === 'desktop') {
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            players: [
              { node: 0, stamps: [], tickets: 3 },
              { node: 21, stamps: [], tickets: 3 },
              { node: 5, stamps: [], tickets: 3 },
            ],
          },
        });
        await t.waitFrames(3);

        // Capture bare-board pixels on the lower-right perimeter arc around N45 (outside sprite bottom & cast shadow)
        const sampleLowerArc = () => t.page.evaluate(() => {
          const cv = document.querySelector('#board');
          const r = cv.getBoundingClientRect();
          const dpr = cv.width / r.width;
          const g = window.__game.act('geo');
          const n45 = g.nodes[45];
          const s45 = window.__game.act('screenOf', 45);
          const s46 = window.__game.act('screenOf', 46);
          const n46 = g.nodes[46];
          const scale = Math.hypot(s45[0] - s46[0], s45[1] - s46[1]) / Math.hypot(n45.x - n46.x, n45.y - n46.y);
          const ctx = cv.getContext('2d', { willReadFrequently: true });
          const rimR = 20 * 0.86 + 1.2; // expected inactive triangle plinth collar radius (18.4 u)
          const pts = [];
          for (let deg = 25; deg <= 145; deg += 5) {
            const a = (deg * Math.PI) / 180;
            // Sample a narrow radial band [rimR - 1.4, rimR + 1.4] along the lower base arc
            let maxLum = 0;
            let bestRgb = [0, 0, 0];
            for (const dr of [-1.2, -0.6, 0, 0.6, 1.2]) {
              const rr = rimR + dr;
              const sx = (s45[0] - r.left) + Math.cos(a) * rr * scale;
              const sy = (s45[1] - r.top) + Math.sin(a) * rr * g.squash * scale;
              const px = Math.round(sx * dpr), py = Math.round(sy * dpr);
              const d = ctx.getImageData(px, py, 1, 1).data;
              const lum = 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
              if (lum > maxLum) { maxLum = lum; bestRgb = [d[0], d[1], d[2]]; }
            }
            pts.push({ deg, maxLum: +maxLum.toFixed(1), rgb: bestRgb });
          }
          return { pts, s45 };
        });

        const bare = await sampleLowerArc();
        // Now place inactive green Pine Trailpost (seat 2) on N45 and seat 1 on N42 (Ballfields)
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            players: [
              { node: 0, stamps: [], tickets: 3 },
              { node: 42, stamps: [], tickets: 3 },
              { node: 45, stamps: [], tickets: 3 },
            ],
          },
        });
        await t.waitFrames(3);
        const withTok = await sampleLowerArc();

        let collarHits = 0;
        let maxDelta = 0;
        for (let i = 0; i < bare.pts.length; i++) {
          const b = bare.pts[i], w = withTok.pts[i];
          const dr = Math.abs(w.rgb[0] - b.rgb[0]) + Math.abs(w.rgb[1] - b.rgb[1]) + Math.abs(w.rgb[2] - b.rgb[2]);
          if (dr > maxDelta) maxDelta = dr;
          // Bright warm parchment/brass collar stroke along the lower plinth perimeter (outside sprite bottom)
          if (dr >= 18 && w.maxLum >= 175 && w.rgb[0] >= w.rgb[2] + 8) collarHits++;
        }
        t.expect(collarHits >= 8, `desktop: inactive green token displays visible parchment/brass base rim collar along lower perimeter (collarHits=${collarHits}/${bare.pts.length}, maxDelta=${maxDelta})`);

        if (shotDir) {
          // Capture close-up around N45 (inactive green token in dark forest) and N42 (Ballfields)
          const clip45 = { x: Math.max(0, Math.round(withTok.s45[0] - 90)), y: Math.max(0, Math.round(withTok.s45[1] - 90)), width: 180, height: 180 };
          await t.page.screenshot({ path: path.join(shotDir, 's403-inactive-green-forest-crop-desktop.png'), clip: clip45 });
        }
        t.log(JSON.stringify({ viewport: t.viewport, sepYLeft: +sepYLeft.toFixed(2), distToN21: +distToN21.toFixed(2), distToN49: +distToN49.toFixed(2), finials, collarHits, maxDelta }));
      } else {
        t.log(JSON.stringify({ viewport: t.viewport, sepYLeft: +sepYLeft.toFixed(2), distToN21: +distToN21.toFixed(2), distToN49: +distToN49.toFixed(2), finials }));
      }
    },
  },
];
