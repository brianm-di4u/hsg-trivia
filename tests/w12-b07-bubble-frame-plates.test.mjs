// WF-7 Wave 12 Batch W12-B07 regression tests for W6-S4-03 (speech_bubble_stays_inside_board_frame_and_prefers_plate_clearance):
// On 1280x800 (and wide-margin landscape) desktop Night and mobile Fit boards, paintCall() clamps
// AI speech bubbles strictly inside the visible painted board frame (zero overhang onto tabletop
// margins), avoids district scroll plates (including Park Avenue) via soft non-suppressing weights
// whenever an unobstructed slot exists, and keeps 0 px overlap with #btn-zoom, hover tooltip, and
// active destination tickets without suppressing voiced AI quips (CD-WF6-41).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W12_B07_PROOF_DIR || '';

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
  const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  return +(ox * oy).toFixed(1);
}

async function triggerAiQuip(t, aiStartNode, humanNode) {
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
        { node: aiStartNode, stamps: [], tickets: 3 },
      ],
    },
  });
  await t.game('act', 'stopAI');
  await t.game('act', 'roll', 1);
  const ch = await phase(t, 'choose');
  const dest = ch.trail.dests.find((id) => ch.board.types[id] === 'landmark')
    ?? ch.trail.dests.find((id) => ['cat', 'district'].includes(ch.board.types[id]))
    ?? ch.trail.dests[0];
  await t.game('act', 'choose', dest);
  await phase(t, 'question');
  await t.game('act', 'answer', ch.board.types[dest] === 'landmark' ? 'right' : 'wrong');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await t.game('act', 'stopAI');
  await waitFor(t, (s) => s.trail?.turn === 0 && s.trail?.phase === 'roll' && !!s.ui.bubble, 4000, 'AI quip active');
}

async function hoverNode(t, nodeId) {
  const [x, y] = await t.game('act', 'screenOf', nodeId);
  await t.page.mouse.move(Math.max(4, x - 36), Math.max(4, y - 36));
  await t.page.mouse.move(x, y);
  await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === nodeId, 4000, `hover tip N${nodeId}`);
}

async function measureCallouts(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const zr = document.querySelector('#btn-zoom').getBoundingClientRect();
    const g = window.__game.act('geo');
    const p0 = window.__game.act('screenOf', 0);
    const p1 = window.__game.act('screenOf', 1);
    const scale = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) / Math.hypot(g.nodes[0].x - g.nodes[1].x, g.nodes[0].y - g.nodes[1].y);
    const n0 = g.nodes[0];
    const bx0 = (p0[0] - br.left) - n0.x * scale;
    const by0 = (p0[1] - br.top) - n0.y * scale;
    const bx1 = bx0 + g.w * scale;
    const by1 = by0 + g.h * scale;
    return {
      stage: { w: +br.width.toFixed(1), h: +br.height.toFixed(1) },
      boardFrame: { l: +bx0.toFixed(2), t: +by0.toFixed(2), r: +bx1.toFixed(2), b: +by1.toFixed(2) },
      zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
      bubble: g.bubble,
      tip: g.tip,
      plates: g.plateRects || [],
      tickets: g.travelMarks?.tickets || [],
    };
  });
}

export const tests = [
  {
    name: 'W6-S4-03 speech_bubble_stays_inside_board_frame_and_prefers_plate_clearance: desktop Night AI speech bubbles near Arlington Lawn & Park Avenue stay inside painted board frame and clear scroll plates, tip, zoom, and tickets',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      for (const [vw, vh, aiStart, humanRoll, shotTag] of [
        // 1. Classic 1280x800 Night fit: AI lands on Arlington Hotel (N21) beside Arlington Lawn/Park Ave, human chooses (roll 2), hovers Quapaw Baths (N5).
        [1280, 800, 0, 2, '1280x800-arlington'],
        // 2. Wide-margin 1280x640 Night fit: AI lands on Park Avenue landmark (N53, far left edge!), human chooses (roll 2), hovers Quapaw Baths (N5).
        //    Without board-frame clamping & plate avoidance, the bubble protrudes onto the left tabletop wood margin and covers the Park Avenue scroll plate.
        [1280, 640, 52, 2, '1280x640-parkave'],
      ]) {
        await page.setViewportSize({ width: vw, height: vh });
        await soloGame(t, {
          seed: 403,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme: 'dark', passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${shotTag} ready`);
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'fit');
        await t.waitFrames(3);

        await triggerAiQuip(t, aiStart, 0);
        await t.game('act', 'roll', humanRoll);
        await phase(t, 'choose');
        await waitFor(t, (s) => s.ui.rings === 1, 4000, `${shotTag} rings`);
        await hoverNode(t, 5);
        await t.waitFrames(3);

        const m = await measureCallouts(page);
        t.log(`${shotTag}: frame=${JSON.stringify(m.boardFrame)} bubble=${JSON.stringify(m.bubble ? [m.bubble.x, m.bubble.y, m.bubble.w, m.bubble.h] : null)} tip=${JSON.stringify(m.tip ? [m.tip.x, m.tip.y, m.tip.w, m.tip.h] : null)}`);

        t.expect(!!m.bubble, `${shotTag}: voiced AI bubble renders without suppression (CD-WF6-41)`);
        t.expect(!!m.tip, `${shotTag}: Quapaw Baths hover tip renders`);

        const bRect = { l: m.bubble.x, r: m.bubble.x + m.bubble.w, t: m.bubble.y, b: m.bubble.y + m.bubble.h };
        const tRect = { l: m.tip.x, r: m.tip.x + m.tip.w, t: m.tip.y, b: m.tip.y + m.tip.h };
        const bf = m.boardFrame;

        // 1. Bubble stays strictly inside the visible painted board frame (zero overhang onto dark tabletop margins)
        t.expect(
          bRect.l >= bf.l - 0.5 && bRect.r <= bf.r + 0.5 && bRect.t >= bf.t - 0.5 && bRect.b <= bf.b + 0.5,
          `${shotTag}: geo.bubble [${bRect.l}..${bRect.r}]x[${bRect.t}..${bRect.b}] stays strictly inside painted board frame [${bf.l}..${bf.r}]x[${bf.t}..${bf.b}]`,
        );

        // 2. Zero overlap with #btn-zoom, geo.tip, and every active destination ticket
        t.equal(overlapArea(bRect, m.zoom), 0, `${shotTag}: bubble clears #btn-zoom`);
        t.equal(overlapArea(bRect, tRect), 0, `${shotTag}: bubble clears hover tip`);
        for (const tk of m.tickets) {
          const r = tk.r || 10;
          const tkRect = { l: tk.x - r, r: tk.x + r, t: tk.y - r, b: tk.y + r };
          t.equal(overlapArea(bRect, tkRect), 0, `${shotTag}: bubble clears ticket #${tk.num} (N${tk.id})`);
        }

        // 3. Clears Park Avenue scroll plate (and all district scroll plates on these open Night boards)
        const parkPlate = m.plates.find((p) => p.key === 'park');
        t.expect(!!parkPlate, `${shotTag}: Park Avenue scroll plate present`);
        if (parkPlate) {
          t.equal(overlapArea(bRect, parkPlate), 0, `${shotTag}: bubble clears Park Avenue scroll plate (bubble=${JSON.stringify(bRect)} plate=${JSON.stringify(parkPlate)})`);
        }
        for (const pl of m.plates) {
          if (pl.key === 'credits' || pl.key === 'title') continue;
          t.equal(overlapArea(bRect, pl), 0, `${shotTag}: bubble clears scroll plate '${pl.key}'`);
        }

        await maybeShot(page, `w12b07-s403-night-bubble-${shotTag}`);
      }
    },
  },
];
