// WF-7 Wave 9 Batch W9-B05 regression tests for W6-S4-01 (s4_offscreen_bubble_attribution_and_zoom_clearance):
// 1. In mobile 390x844 Close-up mode, an off-screen AI speaker (west in Happy Hollow while human is on Quapaw Baths N5)
//    never draws an unattributed downward tail into empty terrain: renders a speaker-attributed directional edge pill
//    ("← Miss Promenade: ...") with tail === 'none', inside #board bounds, and 0 px overlap with #btn-zoom.
// 2. An on-screen speaker positioned beneath the top-right #btn-zoom control renders with 0 px overlap against both
//    #btn-zoom and the speaker pawn, flipping below with an upward tail (or shifting cleanly clear) inside #board.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B05_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
  const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  return +(ox * oy).toFixed(1);
}

async function dragPan(page, dx, dy) {
  const box = await page.locator('#board').boundingBox();
  const sx = box.x + box.width * 0.5, sy = box.y + box.height * 0.65;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + dx, sy + dy, { steps: 6 });
  await page.mouse.up();
}

async function triggerAiQuip(t, aiNode, humanNode) {
  await t.game('act', 'stopAI');
  await t.game('setState', {
    trail: {
      turn: 1,
      phase: 'roll',
      roll: null,
      dests: [],
      pending: null,
      round: 1,
      players: [
        { node: humanNode, stamps: [], tickets: 3 },
        { node: aiNode, stamps: [], tickets: 3 },
      ],
    },
  });
  await t.game('act', 'stopAI');
  await t.game('act', 'roll', 1);
  const ch = await phase(t, 'choose');
  const dest = ch.trail.dests.find((id) => ['cat', 'landmark', 'district'].includes(ch.board.types[id])) ?? ch.trail.dests[0];
  await t.game('act', 'choose', dest);
  await phase(t, 'question');
  await t.game('act', 'answer', 'wrong');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await t.game('act', 'stopAI');
  await waitFor(t, (s) => s.trail?.turn === 0 && !!s.ui.bubble, 4000, 'AI quip active on human turn');
}

export const tests = [
  {
    name: 'W6-S4-01 s4_offscreen_bubble_attribution_and_zoom_clearance: off-screen west AI quip renders named directional edge pill without downward tail, and top-right on-screen speaker clears #btn-zoom and pawn',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 390, height: 844 });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 941,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme, passScreen: false },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${theme} ready`);
        // Ensure Close-up ('follow') camera mode on mobile.
        if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(3);

        // --- Case 1: Human on Quapaw Baths (N5), AI Miss Promenade off-screen west in Happy Hollow (N45 -> N46) ---
        await triggerAiQuip(t, 45, 5);
        await t.waitFrames(3);

        const offM = await page.evaluate(() => {
          const st = window.__game.getState();
          const g = window.__game.act('geo');
          const cv = document.getElementById('board');
          const br = cv.getBoundingClientRect();
          const zr = document.getElementById('btn-zoom').getBoundingClientRect();
          const aiNode = st.trail.players[1].node;
          const sp = window.__game.act('screenOf', aiNode);
          return {
            boardW: +br.width.toFixed(1),
            boardH: +br.height.toFixed(1),
            zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
            aiNode,
            aiScreen: [+(sp[0] - br.left).toFixed(1), +(sp[1] - br.top).toFixed(1)],
            bubbleText: st.ui.bubble,
            bubble: g.bubble,
          };
        });
        t.log(`${theme} offscreen: ` + JSON.stringify(offM));
        t.expect(offM.aiScreen[0] < 0, `${theme} offscreen: AI speaker is off-screen west (sx=${offM.aiScreen[0]})`);
        t.expect(!!offM.bubble, `${theme} offscreen: geo.bubble exported`);
        t.equal(offM.bubble.off, true, `${theme} offscreen: bubble marked off-screen`);
        t.equal(offM.bubble.tail, 'none', `${theme} offscreen: zero downward tail pointing into empty terrain`);
        t.equal(offM.bubble.dir, '←', `${theme} offscreen: directional arrow points west`);
        const offJoined = offM.bubble.lines.join(' ');
        t.expect(offJoined.includes('←') && offJoined.includes('Miss Promenade'),
          `${theme} offscreen: pill attributes speaker and direction ("${offJoined}")`);
        t.expect(offM.bubble.x >= 0 && offM.bubble.x + offM.bubble.w <= offM.boardW + 0.5
          && offM.bubble.y >= 0 && offM.bubble.y + offM.bubble.h <= offM.boardH + 0.5,
          `${theme} offscreen: edge pill stays within #board bounds`);
        const offRect = { l: offM.bubble.x, r: offM.bubble.x + offM.bubble.w, t: offM.bubble.y, b: offM.bubble.y + offM.bubble.h };
        t.equal(overlapArea(offRect, offM.zoom), 0, `${theme} offscreen: 0 px overlap with #btn-zoom`);
        if (theme === 'light') await saveShot(page, 'w9b05-s401-offscreen-light');
        else await saveShot(page, 'w9b05-s401-offscreen-dark');

        // --- Case 2: On-screen speaker positioned right beneath the top-right #btn-zoom control ---
        await triggerAiQuip(t, 4, 1);
        await t.waitFrames(2);
        // Drag-pan the Close-up camera so Miss Promenade sits directly underneath #btn-zoom (near x=340, y=56).
        const curPos = await page.evaluate(() => {
          const st = window.__game.getState();
          const br = document.getElementById('board').getBoundingClientRect();
          const zr = document.getElementById('btn-zoom').getBoundingClientRect();
          const sp = window.__game.act('screenOf', st.trail.players[1].node);
          const tx = (zr.left + zr.right) / 2, ty = zr.bottom + 14;
          return { dx: tx - sp[0], dy: ty - sp[1], br: { w: br.width, h: br.height } };
        });
        await dragPan(page, curPos.dx, curPos.dy);
        await t.waitFrames(3);

        const topM = await page.evaluate(() => {
          const st = window.__game.getState();
          const g = window.__game.act('geo');
          const lay = window.__game.act('tokenLayout');
          const cv = document.getElementById('board');
          const br = cv.getBoundingClientRect();
          const zr = document.getElementById('btn-zoom').getBoundingClientRect();
          const aiNode = st.trail.players[1].node;
          const aiIt = lay.find((it) => it.seat === 1);
          const nAi = g.nodes[aiNode];
          const sp = window.__game.act('screenOf', aiNode);
          const s0 = window.__game.act('screenOf', 0), s1 = window.__game.act('screenOf', 1);
          const n0 = g.nodes[0], n1 = g.nodes[1];
          const sc = Math.hypot(s0[0] - s1[0], s0[1] - s1[1]) / Math.hypot(n0.x - n1.x, n0.y - n1.y);
          const k = sc * 20 * (aiIt ? aiIt.scale : 1) / 66.67;
          const sx = (sp[0] - br.left) + (aiIt ? (aiIt.x - nAi.x) * sc : 0);
          const sy = (sp[1] - br.top) + (aiIt ? (aiIt.y - nAi.y) * sc : 0);
          const pawn = { l: sx - 104 * k, r: sx + 104 * k, t: sy - 169.5 * k, b: sy + 70.5 * k };
          return {
            boardW: +br.width.toFixed(1),
            boardH: +br.height.toFixed(1),
            zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
            aiScreen: [+sx.toFixed(1), +sy.toFixed(1)],
            pawn,
            bubble: g.bubble,
          };
        });
        t.log(`${theme} top-right onscreen: ` + JSON.stringify(topM));
        t.expect(topM.aiScreen[0] >= topM.zoom.l - 30 && topM.aiScreen[1] <= topM.zoom.b + 40,
          `${theme} top-right: speaker positioned near #btn-zoom (${topM.aiScreen.join(',')})`);
        t.expect(!!topM.bubble, `${theme} top-right: geo.bubble exported`);
        t.equal(topM.bubble.off, false, `${theme} top-right: speaker is on-screen`);
        const topRect = { l: topM.bubble.x, r: topM.bubble.x + topM.bubble.w, t: topM.bubble.y, b: topM.bubble.y + topM.bubble.h };
        t.equal(overlapArea(topRect, topM.zoom), 0, `${theme} top-right: 0 px overlap with #btn-zoom`);
        t.equal(overlapArea(topRect, topM.pawn), 0, `${theme} top-right: 0 px overlap with speaker pawn`);
        t.expect(topM.bubble.x >= 0 && topM.bubble.x + topM.bubble.w <= topM.boardW + 0.5
          && topM.bubble.y >= 0 && topM.bubble.y + topM.bubble.h <= topM.boardH + 0.5,
          `${theme} top-right: on-screen bubble stays within #board bounds`);
        if (theme === 'light') await saveShot(page, 'w9b05-s401-topright-light');
      }
    },
  },
];
