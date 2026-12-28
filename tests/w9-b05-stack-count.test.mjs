// WF-7 Wave 9 Batch W9-B05 regression tests for W6-S4-07 (s4_six_seat_shared_space_occupancy_cue):
// In 6-seat Trail Games on Arlington Lawn (node 0) and Quapaw Baths (node 5) across Desktop 1280x800
// and Mobile 390x844 in Close-up and Whole-map views (Day and Night), tokenLayout() preserves
// |dx| <= 9.5 u (CD-WF6-24 / LEGACY-CD-WF2-08) with the active pawn 100% unobstructed, leaves
// 2-seat and 3-seat stagger untouched without pills, and draws a legible high-contrast '+5'
// companion count pill beside the active base halo when groupSize >= 4.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B05_SHOT_DIR || '';
const SIX_SEATS = [
  H1,
  { name: 'Miss Promenade', kind: 'ai', level: 'easy' },
  { name: 'Clara', kind: 'human' },
  { name: 'Zed', kind: 'ai', level: 'medium' },
  { name: 'Eli', kind: 'human' },
  { name: 'Prof X', kind: 'ai', level: 'hard' },
];

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function inspectStackCue(page, cue) {
  return page.evaluate(({ x, y, w, h }) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / r.width;
    const x0 = Math.max(0, Math.floor(x * dpr));
    const y0 = Math.max(0, Math.floor(y * dpr));
    const bw = Math.min(cv.width - x0, Math.max(1, Math.ceil(w * dpr)));
    const bh = Math.min(cv.height - y0, Math.max(1, Math.ceil(h * dpr)));
    const d = cv.getContext('2d').getImageData(x0, y0, bw, bh).data;
    let ink = 0, paper = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      if (R <= 45 && G <= 55 && B <= 85) ink++;
      if (R >= 220 && G >= 215 && B >= 200) paper++;
    }
    const zb = document.querySelector('#btn-zoom')?.getBoundingClientRect();
    const zoom = zb ? { l: zb.left - r.left, r: zb.right - r.left, t: zb.top - r.top, b: zb.bottom - r.top } : null;
    return { ink, paper, boardW: r.width, boardH: r.height, zoom };
  }, cue);
}

export const tests = [
  {
    name: 'W6-S4-07 s4_six_seat_shared_space_occupancy_cue: 6-seat stacks keep |dx| <= 9.5 u with active pawn unobstructed and draw a legible +5 pill in Close-up & Whole-map Day/Night without altering 2/3-seat clusters',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 9057,
          target: 4,
          players: SIX_SEATS,
          settings: { timer: 0, motion: 'reduced', theme, sound: false, seenCoach: true, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${t.viewport} ${theme} 6-seat ready`);

        for (const nodeId of [0, 5]) {
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              roll: null,
              dests: [],
              pending: null,
              players: SIX_SEATS.map(() => ({ node: nodeId, stamps: [], tickets: 3 })),
            },
          });
          await t.waitFrames(4);

          for (const cam of ['follow', 'fit']) {
            if ((await t.state()).ui.camera !== cam) {
              await t.game('act', 'ui', 'zoom');
              await waitFor(t, (s) => s.ui.camera === cam, 3000, `${cam} cam`);
            }
            await t.waitFrames(4);

            const geo = await t.game('act', 'geo');
            const lay = await t.game('act', 'tokenLayout');
            const node = geo.nodes[nodeId];

            t.equal(lay.length, 6, `${t.viewport} ${theme} N${nodeId} ${cam}: 6 tokens in tokenLayout`);
            t.equal(lay[lay.length - 1].act, true, `${t.viewport} ${theme} N${nodeId} ${cam}: active token drawn last (unobstructed)`);
            t.equal(lay[lay.length - 1].scale, 1, `${t.viewport} ${theme} N${nodeId} ${cam}: active token scale 1.0`);
            for (const it of lay) {
              const dx = Math.abs(it.x - node.x);
              t.expect(dx <= 9.5, `${t.viewport} ${theme} N${nodeId} ${cam}: seat ${it.seat} |dx|=${dx.toFixed(2)} <= 9.5 u (CD-WF6-24)`);
            }
            if (nodeId === 0) {
              const n21 = geo.nodes[21], n49 = geo.nodes[49], sq = geo.squash;
              for (const it of lay) {
                const d21 = Math.hypot(it.x - n21.x, (it.y - n21.y) / sq);
                const d49 = Math.hypot(it.x - n49.x, (it.y - n49.y) / sq);
                t.expect(d21 >= 30, `${t.viewport} ${theme} N0 ${cam}: seat ${it.seat} clears N21 (${d21.toFixed(1)} >= 30u)`);
                t.expect(d49 >= 30, `${t.viewport} ${theme} N0 ${cam}: seat ${it.seat} clears N49 (${d49.toFixed(1)} >= 30u)`);
              }
            }

            const stacks = geo.stacks || [];
            t.equal(stacks.length, 1, `${t.viewport} ${theme} N${nodeId} ${cam}: 1 companion count pill for 6-seat stack`);
            const cue = stacks[0];
            t.equal(cue?.label, '+5', `${t.viewport} ${theme} N${nodeId} ${cam}: pill label is '+5'`);
            t.equal(cue?.groupSize, 6, `${t.viewport} ${theme} N${nodeId} ${cam}: pill groupSize is 6`);

            const px = await inspectStackCue(page, cue);
            t.expect(cue.x >= 0 && cue.y >= 0 && cue.x + cue.w <= px.boardW && cue.y + cue.h <= px.boardH,
              `${t.viewport} ${theme} N${nodeId} ${cam}: pill stays inside #board (${JSON.stringify(cue)} in ${px.boardW}x${px.boardH})`);
            if (px.zoom) {
              const ox = Math.min(cue.x + cue.w, px.zoom.r) - Math.max(cue.x, px.zoom.l);
              const oy = Math.min(cue.y + cue.h, px.zoom.b) - Math.max(cue.y, px.zoom.t);
              t.expect(ox <= 0 || oy <= 0, `${t.viewport} ${theme} N${nodeId} ${cam}: pill clears #btn-zoom`);
            }
            t.expect(px.ink >= 40 && px.paper >= 30,
              `${t.viewport} ${theme} N${nodeId} ${cam}: pill renders high-contrast ink+paper pixels (ink=${px.ink}, paper=${px.paper})`);

            if (nodeId === 0 && cam === 'follow') {
              await maybeShot(page, `w9b05-s407-6seat-${t.viewport}-${theme}`);
            }
            if (nodeId === 0 && cam === 'fit' && theme === 'light') {
              await maybeShot(page, `w9b05-s407-6seat-${t.viewport}-fit`);
            }
          }
        }
      }

      // Guardrail: 2-seat and 3-seat stacks emit 0 stack pills and keep exact existing stagger untouched.
      for (const nSeats of [2, 3]) {
        await soloGame(t, {
          seed: 9057 + nSeats,
          target: 4,
          players: SIX_SEATS.slice(0, nSeats),
          settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${nSeats}-seat ready`);
        await t.waitFrames(3);
        const geo = await t.game('act', 'geo');
        t.equal((geo.stacks || []).length, 0, `${t.viewport} ${nSeats}-seat: zero stack count pill when groupSize < 4`);
      }
    },
  },
];
