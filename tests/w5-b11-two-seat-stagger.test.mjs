// WF-7 Wave 5 Batch W5-B11 regression tests for W6-S4-09 (two_seat_shared_space_finial_visible):
// At Turn 1 with two travelers sharing Arlington Lawn (node 0), the active traveler stays 100%
// unobstructed in front, the waiting companion's upper finial and color read clearly behind it
// without overlapping Arlington Hotel (N21), and rx stays <= 9.5 board units (LEGACY-CD-WF2-08).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor } from './helpers.mjs';

export const tests = [
  {
    name: 'W6-S4-09 two_seat_shared_space_finial_visible: Turn 1 two-seat stagger exposes waiting companion finial clearly within rx <= 9.5 and clear of Arlington Hotel N21',
    async run(t) {
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
      const shotDir = process.env.W5_B11_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      await soloGame(t, {
        target: 4,
        seed: 71,
        players: [H1, { name: 'Miss Promenade', kind: 'ai', level: 'medium' }],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, '2-seat Turn 1 ready');
      await t.waitFrames(4);

      const geo = await t.game('act', 'geo');
      const lay = await t.game('act', 'tokenLayout');
      const n0 = geo.nodes[0];
      const n21 = geo.nodes[21];
      const sq = geo.squash;

      t.equal(lay.length, 2, `${t.viewport}: 2 tokens in tokenLayout`);
      const comp = lay[0];
      const act = lay[1];
      t.equal(comp.act, false, `${t.viewport}: waiting companion drawn first (behind)`);
      t.equal(act.act, true, `${t.viewport}: active traveler drawn last (100% unobstructed in front)`);
      t.equal(act.scale, 1, `${t.viewport}: active traveler keeps full 1.0 scale`);
      t.expect(comp.scale >= 0.84 && comp.scale <= 0.88, `${t.viewport}: waiting companion compact scale (${comp.scale})`);

      // Strict LEGACY-CD-WF2-08 rx <= 9.5 bound
      const compDx = Math.abs(comp.x - n0.x);
      const actDx = Math.abs(act.x - n0.x);
      t.expect(compDx <= 9.5, `${t.viewport}: companion |dx| ${compDx.toFixed(2)} <= 9.5`);
      t.expect(actDx <= 9.5, `${t.viewport}: active |dx| ${actDx.toFixed(2)} <= 9.5`);

      // Increased vertical stagger (8.98 u vs old 5.44 u) and horizontal separation (11.5 u)
      const sepY = act.y - comp.y;
      const sepX = act.x - comp.x;
      t.expect(sepY >= 8.5, `${t.viewport}: vertical stagger ${sepY.toFixed(2)} u >= 8.5 u`);
      t.expect(sepX >= 11.4, `${t.viewport}: horizontal separation ${sepX.toFixed(2)} u >= 11.4 u`);

      // Clearance from neighboring Arlington Hotel (node 21)
      const distToN21 = Math.hypot(comp.x - n21.x, (comp.y - n21.y) / sq);
      t.expect(distToN21 >= 34.0, `${t.viewport}: companion foot stays clear of Arlington Hotel N21 (dist=${distToN21.toFixed(2)} u >= 34.0 u)`);
      const compSpriteLeft = comp.x - (104 * 20 * comp.scale) / 66.67;
      t.expect(compSpriteLeft > n21.x, `${t.viewport}: companion sprite left edge (${compSpriteLeft.toFixed(1)}) stays east of N21 center (${n21.x.toFixed(1)})`);

      // Pixel verification: sample the waiting blue parasol's upper-left finial region above/left of active red dome
      const finialPx = await t.page.evaluate(({ comp, n0 }) => {
        const cv = document.querySelector('#board');
        const r = cv.getBoundingClientRect();
        const dpr = cv.width / r.width;
        // Project companion upper finial (~30u above companion foot) via __game.act('screenOf', 0) + scale
        const s0 = window.__game.act('screenOf', 0);
        const s21 = window.__game.act('screenOf', 21);
        const scale = Math.hypot(s0[0] - s21[0], s0[1] - s21[1]) / Math.hypot(n0.x - window.__game.act('geo').nodes[21].x, n0.y - window.__game.act('geo').nodes[21].y);
        const cx = (s0[0] - r.left) + (comp.x - n0.x) * scale;
        const cy = (s0[1] - r.top) + (comp.y - n0.y - 26) * scale;
        const halfX = Math.max(8, Math.round(14 * scale));
        const halfY = Math.max(8, Math.round(14 * scale));
        const x0 = Math.max(0, Math.round((cx - halfX) * dpr));
        const y0 = Math.max(0, Math.round((cy - halfY) * dpr));
        const w = Math.min(cv.width - x0, Math.round(halfX * 2 * dpr));
        const h = Math.min(cv.height - y0, Math.round(halfY * 2 * dpr));
        const d = cv.getContext('2d').getImageData(x0, y0, w, h).data;
        let blue = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 2] >= 120 && d[i + 2] - d[i] >= 35) blue++;
        }
        return { blue, w, h, scale: +scale.toFixed(3) };
      }, { comp, n0 });
      t.expect(finialPx.blue >= 20, `${t.viewport}: waiting companion blue parasol finial clearly visible on board canvas (bluePx=${finialPx.blue})`);

      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, `s409-two-seat-${t.viewport}.png`) });
      }
      t.log(JSON.stringify({ viewport: t.viewport, compDx: +compDx.toFixed(2), actDx: +actDx.toFixed(2), sepX: +sepX.toFixed(2), sepY: +sepY.toFixed(2), distToN21: +distToN21.toFixed(2), finialPx }));
    },
  },
];
