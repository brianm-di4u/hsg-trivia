// WF-7 Wave 12 Batch W12-B07 regression tests for W6-S4-02 (merged W6-S2-05, W6-S6-02):
// On compact mobile landscape viewports (915x412 and 863x256, Android edge guard active, fit camera,
// both rest and active Trail question dock), all 8 uncollected landmark star pips (including Park
// Avenue N53) stay strictly inside the projected painted board frame worldToScreen(0,0)..(BW,BH),
// scale smoothly below desktop radius when s < 0.65, clear every scroll plate, and stay strictly
// static under Full motion (LEGACY-CD-WF2-03), while desktop 1280x800 fit keeps full 7.5 px radius.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const PROOF_DIR = process.env.W12_B07_PROOF_DIR || '';
const ALL_LANDMARKS = [5, 11, 21, 25, 32, 39, 46, 53];

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function measureLandscapePips(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const g = window.__game.act('geo');
    const p0 = window.__game.act('screenOf', 0);
    const p1 = window.__game.act('screenOf', 1);
    const scale = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) / Math.hypot(g.nodes[0].x - g.nodes[1].x, g.nodes[0].y - g.nodes[1].y);
    // Compute projected painted board frame worldToScreen(0, 0) .. worldToScreen(BW, BH) in canvas-local CSS px
    const n0 = g.nodes[0];
    const bx0 = (p0[0] - br.left) - n0.x * scale;
    const by0 = (p0[1] - br.top) - n0.y * scale;
    const bx1 = bx0 + g.w * scale;
    const by1 = by0 + g.h * scale;
    return {
      stage: { w: +br.width.toFixed(1), h: +br.height.toFixed(1) },
      scale: +scale.toFixed(4),
      boardFrame: { l: +bx0.toFixed(2), t: +by0.toFixed(2), r: +bx1.toFixed(2), b: +by1.toFixed(2) },
      plates: g.plateRects || [],
      uncollected: g.travelMarks?.uncollected || [],
      checks: g.travelMarks?.checks || [],
    };
  });
}

async function samplePipPatch(page, x, y, half = 5) {
  return page.evaluate(({ x, y, half }) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / r.width;
    const cx = Math.round(x * dpr), cy = Math.round(y * dpr), rad = Math.max(2, Math.round(half * dpr));
    const x0 = Math.max(0, cx - rad), y0 = Math.max(0, cy - rad);
    const w = Math.min(cv.width - x0, rad * 2 + 1), h = Math.min(cv.height - y0, rad * 2 + 1);
    return Array.from(cv.getContext('2d').getImageData(x0, y0, w, h).data);
  }, { x, y, half });
}

function plateCollisions(plates, marks) {
  const hits = [];
  for (const m of marks || []) {
    const ml = m.x - m.r, mr = m.x + m.r, mt = m.y - m.r, mb = m.y + m.r;
    for (const p of plates || []) {
      const ox = Math.min(mr, p.r) - Math.max(ml, p.l);
      const oy = Math.min(mb, p.b) - Math.max(mt, p.t);
      if (ox > 0.5 && oy > 0.5) hits.push({ id: m.id, plate: p.key, ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
    }
  }
  return hits;
}

export const tests = [
  {
    name: 'W6-S4-02 compact_landscape_star_pips_scale_and_stay_inside_board: 915x412 and 863x256 fit boards scale star pips proportionally and keep all 8 pips strictly inside the painted board frame',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await soloGame(t, {
        seed: 402,
        target: 6,
        players: [H1, { kind: 'ai', name: 'Bot', level: 'easy' }],
        settings: { timer: 30, motion: 'full', theme: 'light', sound: false, seenCoach: true, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await t.game('backGuard', { android: true });

      try {
        for (const [vw, vh] of [[915, 412], [863, 256]]) {
          const tag = `${vw}x${vh}`;
          await page.setViewportSize({ width: vw, height: vh });
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              roll: null,
              dests: [],
              pending: null,
              players: [{ node: 0, stamps: [], tickets: 3 }, { node: 0, stamps: [], tickets: 3 }],
            },
          });
          await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${tag} roll ready`);
          if ((await t.state()).ui.camera !== 'fit') {
            await t.game('act', 'ui', 'zoom');
            await waitFor(t, (s) => s.ui.camera === 'fit', 3000, `${tag} fit cam`);
          }
          await t.waitFrames(2);
          await t.game('act', 'finishAnim');
          await waitFor(t, (s) => Math.abs((s.ui.motion?.cam?.z ?? 1) - 1) < 0.0005, 4000, `${tag} fit settled`);
          await t.game('act', 'finishAnim');
          await t.waitFrames(4);

          // 1. Check rest-state fit board (all 8 uncollected landmarks)
          const rest = await measureLandscapePips(page);
          t.equal(rest.uncollected.length, 8, `${tag} rest: all 8 uncollected landmarks have pips`);
          t.equal(rest.uncollected.map((m) => m.id).sort((a, b) => a - b), ALL_LANDMARKS, `${tag} rest: exact 8 landmark IDs`);
          t.expect(rest.scale < 0.65, `${tag} rest: compact landscape board scale < 0.65 (got ${rest.scale})`);

          const bf = rest.boardFrame;
          const p53 = rest.uncollected.find((m) => m.id === 53);
          t.log(`${tag} rest scale=${rest.scale} frame=${JSON.stringify(bf)} N53=${JSON.stringify(p53)}`);
          for (const m of rest.uncollected) {
            t.expect(
              m.x - m.r >= bf.l - 0.5 && m.x + m.r <= bf.r + 0.5 && m.y - m.r >= bf.t - 0.5 && m.y + m.r <= bf.b + 0.5,
              `${tag} rest N${m.id} pip (${m.x},${m.y}, r=${m.r}) stays strictly inside painted board frame [${bf.l}..${bf.r}]x[${bf.t}..${bf.b}]`,
            );
            t.expect(m.r < 7.0 && m.r >= 3.8, `${tag} rest N${m.id} pip radius scales smoothly below desktop 7.5px (r=${m.r})`);
          }
          t.equal(plateCollisions(rest.plates, rest.uncollected).length, 0, `${tag} rest: 0 scroll-plate collisions`);

          // Verify strict static invariant under Full motion (LEGACY-CD-WF2-03)
          await t.game('act', 'ambientTime', 1.15);
          const rawA = await samplePipPatch(page, p53.x, p53.y, 4);
          await t.game('act', 'ambientTime', 1.63);
          const rawB = await samplePipPatch(page, p53.x, p53.y, 4);
          let maxDelta = 0;
          for (let i = 0; i < rawA.length; i++) {
            const d = Math.abs(rawA[i] - rawB[i]);
            if (d > maxDelta) maxDelta = d;
          }
          t.equal(maxDelta, 0, `${tag} Full motion: N53 star pip stays strictly static (maxDelta=${maxDelta})`);

          // 2. Open active Trail question dock (matching android-edge.test.mjs screenshots) and re-check all 8 pips
          const catNode = (await t.state()).board.types.indexOf('cat');
          await landOn(t, catNode);
          await phase(t, 'question');
          await t.waitFrames(4);

          const qm = await measureLandscapePips(page);
          const qbf = qm.boardFrame;
          const qp53 = qm.uncollected.find((m) => m.id === 53);
          t.log(`${tag} question scale=${qm.scale} frame=${JSON.stringify(qbf)} N53=${JSON.stringify(qp53)}`);
          t.equal(qm.uncollected.length, 8, `${tag} question: all 8 uncollected landmarks rendered`);
          for (const m of qm.uncollected) {
            t.expect(
              m.x - m.r >= qbf.l - 0.5 && m.x + m.r <= qbf.r + 0.5 && m.y - m.r >= qbf.t - 0.5 && m.y + m.r <= qbf.b + 0.5,
              `${tag} question N${m.id} pip (${m.x},${m.y}, r=${m.r}) stays strictly inside painted board frame [${qbf.l}..${qbf.r}]x[${qbf.t}..${qbf.b}]`,
            );
            t.expect(m.r < 7.0 && m.r >= 3.8, `${tag} question N${m.id} pip radius scales proportionally (r=${m.r})`);
          }
          t.equal(plateCollisions(qm.plates, qm.uncollected).length, 0, `${tag} question: 0 scroll-plate collisions`);
          await maybeShot(page, `w12b07-s402-android-${tag}-question`);
        }
      } finally {
        await t.game('backGuard', { android: false });
      }
    },
  },
  {
    name: 'W6-S4-02 desktop_fit_preserves_full_pip_scale: 1280x800 desktop fit keeps full 7.5 px uncollected star pips inside the painted board frame',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, {
        seed: 402,
        target: 6,
        players: [H1],
        settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'desktop ready');
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'fit');
      await t.waitFrames(4);

      const m = await measureLandscapePips(page);
      t.expect(m.scale >= 0.65, `desktop fit scale >= 0.65 (got ${m.scale})`);
      t.equal(m.uncollected.length, 8, 'desktop fit: 8 uncollected pips');
      for (const p of m.uncollected) {
        t.equal(p.r, 7.5, `desktop fit N${p.id} preserves full 7.5px radius`);
        t.expect(
          p.x - p.r >= m.boardFrame.l - 0.5 && p.x + p.r <= m.boardFrame.r + 0.5 && p.y - p.r >= m.boardFrame.t - 0.5 && p.y + p.r <= m.boardFrame.b + 0.5,
          `desktop fit N${p.id} stays inside painted board frame`,
        );
      }
      t.equal(plateCollisions(m.plates, m.uncollected).length, 0, 'desktop fit: 0 scroll-plate collisions');
    },
  },
];
