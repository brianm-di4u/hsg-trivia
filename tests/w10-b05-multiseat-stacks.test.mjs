// WF-7 Wave 10 Batch W10-B05 regression tests for W6-S4-04 (six_seat_shared_space_finials_readable):
// 1. Leaves 2-seat tokenLayout() offsets byte-identical (w5-b11-two-seat-stagger).
// 2. Keeps every 3..6-seat horizontal offset strictly |dx| <= 9.5 u (CD-WF6-24 / LEGACY-CD-WF2-08),
//    active token 100% unobstructed at scale 1.0 drawn last, and all feet clear of N21 & N49.
// 3. Verifies via real token-*.webp alpha-mask compositing that EVERY companion seat retains
//    >= 22% unobstructed upper-finial visibility across 3-, 4-, 5-, and 6-seat stacks (all active turns).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const SIX_SEATS = [
  H1,
  { name: 'Miss Promenade', kind: 'ai', level: 'easy' },
  { name: 'Clara', kind: 'human' },
  { name: 'Zed', kind: 'ai', level: 'medium' },
  { name: 'Eli', kind: 'human' },
  { name: 'Prof X', kind: 'ai', level: 'hard' },
];
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon'];

async function maybeShot(page, name, opts = {}) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`), ...opts });
}

// Measure exact unobstructed upper-finial visibility (top 45% of each token's alpha silhouette)
// by rasterizing the real assets/token-*.webp sprites in painter order at exact tokenLayout() coords.
async function measureFinialVisibility(page, lay) {
  return page.evaluate(async ({ lay, shapes }) => {
    const TOK = { w: 208, h: 240, fx: 104, fy: 194, unit: 66.67, r: 20 };
    const load = (sh) => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = `assets/token-${sh}.webp`;
    });
    const imgs = {};
    for (const sh of shapes) imgs[sh] = await load(sh);

    const S = 4; // 4 px per board unit
    const cx = lay.reduce((s, it) => s + it.x, 0) / lay.length;
    const cy = lay.reduce((s, it) => s + it.y, 0) / lay.length;
    const W = 520, H = 520, ox = W / 2, oy = H / 2 + 80;

    // Draw each piece individually into a scratch canvas to capture its alpha mask & top-45% finial bounds,
    // and paint piece IDs in exact back-to-front painter order into an owner buffer.
    const owner = new Int16Array(W * H).fill(-1);
    const masks = [];
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });

    for (let idx = 0; idx < lay.length; idx++) {
      const it = lay[idx];
      const sh = shapes.includes(it.p?.shape) ? it.p.shape : shapes[it.seat % shapes.length];
      const im = imgs[sh];
      const k = (TOK.r * it.scale / TOK.unit) * S;
      const dx = ox + (it.x - cx) * S - TOK.fx * k;
      const dy = oy + (it.y - cy) * S - TOK.fy * k;
      const dw = TOK.w * k, dh = TOK.h * k;

      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(im, dx, dy, dw, dh);
      const data = ctx.getImageData(0, 0, W, H).data;
      const pts = [];
      let minY = H, maxY = -1;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          if (data[(row + x) * 4 + 3] >= 128) {
            const p = row + x;
            owner[p] = idx;
            pts.push(p);
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      const finCut = minY + (maxY - minY) * 0.45;
      masks.push({ idx, seat: it.seat, shape: sh, act: it.act, scale: it.scale, pts, finCut });
    }

    return masks.map((m) => {
      let tot = 0, totVis = 0, fin = 0, finVis = 0;
      for (const p of m.pts) {
        const y = (p / W) | 0;
        const vis = owner[p] === m.idx;
        tot++; if (vis) totVis++;
        if (y <= m.finCut) { fin++; if (vis) finVis++; }
      }
      return {
        seat: m.seat,
        shape: m.shape,
        act: m.act,
        scale: m.scale,
        totalPct: +(totVis * 100 / Math.max(1, tot)).toFixed(1),
        finialPct: +(finVis * 100 / Math.max(1, fin)).toFixed(1),
      };
    });
  }, { lay, shapes: SHAPES });
}

export const tests = [
  {
    name: 'W6-S4-04 six_seat_shared_space_finials_readable: 2-seat byte-identical, 3-6-seat |dx| <= 9.5 u, N21/N49 clear, and >= 22% upper-finial visibility for every companion',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // 1. 2-seat byte-identical check (LEGACY-CD-WF2-08 / w5-b11-two-seat-stagger)
      await soloGame(t, {
        seed: 1054,
        target: 4,
        players: SIX_SEATS.slice(0, 2),
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, '2-seat ready');
      await t.waitFrames(2);
      const geo2 = await t.game('act', 'geo');
      const lay2 = await t.game('act', 'tokenLayout');
      const n0 = geo2.nodes[0], n21 = geo2.nodes[21], n49 = geo2.nodes[49], sq = geo2.squash;
      t.equal(lay2.length, 2, `${t.viewport} 2-seat: 2 tokens`);
      t.expect(Math.abs((lay2[0].x - n0.x) - (-7.5)) < 1e-6, `${t.viewport} 2-seat comp dx === -7.5`);
      t.expect(Math.abs((lay2[0].y - n0.y) - (-8.5 * sq)) < 1e-6, `${t.viewport} 2-seat comp dy === -8.5*SQ`);
      t.equal(lay2[0].scale, 0.86, `${t.viewport} 2-seat comp scale === 0.86`);
      t.expect(Math.abs((lay2[1].x - n0.x) - 4) < 1e-6, `${t.viewport} 2-seat act dx === +4`);
      t.expect(Math.abs((lay2[1].y - n0.y) - (4.2 * sq)) < 1e-6, `${t.viewport} 2-seat act dy === +4.2*SQ`);
      t.equal(lay2[1].scale, 1, `${t.viewport} 2-seat act scale === 1`);

      // 2. 3-, 4-, 5-, and 6-seat stacks at N0
      for (const nSeats of [3, 4, 5, 6]) {
        await soloGame(t, {
          seed: 1054 + nSeats,
          target: 4,
          players: SIX_SEATS.slice(0, nSeats),
          settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${nSeats}-seat ready`);

        const turnsToCheck = mobile ? [0] : Array.from({ length: nSeats }, (_, i) => i);
        let worstFinial = 100;
        let worstInfo = null;

        for (const turn of turnsToCheck) {
          await t.game('setState', {
            trail: {
              turn,
              phase: 'roll',
              roll: null,
              dests: [],
              pending: null,
              players: SIX_SEATS.slice(0, nSeats).map(() => ({ node: 0, stamps: [], tickets: 3 })),
            },
          });
          await t.waitFrames(2);
          const lay = await t.game('act', 'tokenLayout');
          t.equal(lay.length, nSeats, `${t.viewport} ${nSeats}-seat t=${turn}: ${nSeats} tokens`);
          t.equal(lay[lay.length - 1].act, true, `${t.viewport} ${nSeats}-seat t=${turn}: active token drawn last`);
          t.equal(lay[lay.length - 1].scale, 1, `${t.viewport} ${nSeats}-seat t=${turn}: active token scale 1.0`);

          const minDist = nSeats === 3 ? 33.5 : 30.0;
          for (const it of lay) {
            const dx = Math.abs(it.x - n0.x);
            t.expect(dx <= 9.5 + 1e-6, `${t.viewport} ${nSeats}-seat t=${turn} seat ${it.seat}: |dx|=${dx.toFixed(2)} <= 9.5 (CD-WF6-24)`);
            const d21 = Math.hypot(it.x - n21.x, (it.y - n21.y) / sq);
            const d49 = Math.hypot(it.x - n49.x, (it.y - n49.y) / sq);
            t.expect(d21 >= minDist, `${t.viewport} ${nSeats}-seat t=${turn} seat ${it.seat}: d21=${d21.toFixed(2)} >= ${minDist}`);
            t.expect(d49 >= minDist, `${t.viewport} ${nSeats}-seat t=${turn} seat ${it.seat}: d49=${d49.toFixed(2)} >= ${minDist}`);
          }

          const vis = await measureFinialVisibility(page, lay);
          for (const v of vis) {
            if (v.act) {
              t.expect(v.totalPct >= 99.9, `${t.viewport} ${nSeats}-seat t=${turn} active seat ${v.seat} (${v.shape}) 100% unobstructed (got ${v.totalPct}%)`);
            } else {
              if (v.finialPct < worstFinial) { worstFinial = v.finialPct; worstInfo = { turn, ...v }; }
              t.expect(v.finialPct >= 22.0,
                `${t.viewport} ${nSeats}-seat t=${turn} companion seat ${v.seat} (${v.shape}) finial ${v.finialPct}% >= 22.0% (total=${v.totalPct}%)`);
            }
          }

          // Capture 6-seat Start Turn-1 proof screenshots (follow zoom + tight crop on desktop)
          if (nSeats === 6 && turn === 0) {
            if ((await t.state()).ui.camera !== 'follow') {
              await t.game('act', 'ui', 'zoom');
              await waitFor(t, (s) => s.ui.camera === 'follow', 3000, 'follow cam');
            }
            await t.waitFrames(3);
            await maybeShot(page, `w10b05-s404-6seat-${t.viewport}`);
            if (!mobile) {
              const clip = await page.evaluate(() => {
                const s0 = window.__game.act('screenOf', 0);
                return { x: Math.max(0, Math.round(s0[0] - 110)), y: Math.max(0, Math.round(s0[1] - 130)), width: 220, height: 220 };
              });
              await maybeShot(page, 'w10b05-s404-6seat-crop-desktop', { clip });
            }
          }
        }
        t.log(`${t.viewport} ${nSeats}-seat worst companion finial: ${JSON.stringify(worstInfo)}`);
      }
    },
  },
];
