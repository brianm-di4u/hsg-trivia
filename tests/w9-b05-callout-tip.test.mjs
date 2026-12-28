// WF-7 Wave 9 Batch W9-B05 regression tests for W6-S2-01 (mobile_tooltip_no_squash_or_btn_zoom_overlap, CD-WF6-15):
// Mobile 320x568 and 390x844 board space-inspection tooltips wrap long Mountain Spur labels at 1.0x horizontal
// scale (no maxWidth squashing), keep exact NPS trail grade strings, stay strictly inside #board bounds with
// 0 px overlap against #btn-zoom, and refresh immediately when setTip() text changes on the same node ID.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B05_SHOT_DIR || '';
const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];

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

async function tapNode(page, id) {
  const [x, y] = await page.evaluate((nid) => window.__game.act('screenOf', nid), id);
  await page.evaluate(({ x, y }) => {
    const c = document.getElementById('board');
    c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true }));
  }, { x, y });
}

export const tests = [
  {
    name: 'W6-S2-01 mobile_tooltip_no_squash_or_btn_zoom_overlap: 320x568 and 390x844 drawTip() wraps at 1.0x scale, stays inside #board, clears #btn-zoom, preserves NPS grades, and updates setTip() on same node',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const viewports = [
        [320, 568, 'light', '320x568'],
        [390, 844, 'light', '390x844'],
        [320, 568, 'dark', '320x568-dark'],
      ];

      for (const [vw, vh, theme, tag] of viewports) {
        await page.setViewportSize({ width: vw, height: vh });
        await soloGame(t, {
          seed: 951,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme, passScreen: false },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${tag} ready`);
        // Switch to Whole map so Mountain Spur nodes (61, 63, 66) and Arlington Hotel (21) are all visible on #stage.
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(3);

        // Eligible traveler on node 6 (trailhead) produces full multi-clause Mountain Spur climb strings.
        await t.game('setState', {
          trail: { phase: 'roll', players: [{ node: 6, stamps: STAMPS_4, tickets: 4, ascentSteep: false }] },
        });
        await t.waitFrames(3);

        const nodes = [
          { id: 61, mustContain: 'Grand Promenade' },
          { id: 63, mustContain: 'Short Cut (21.1% grade)' },
          { id: 66, mustContain: 'Peak Trail (12.6% grade)' },
          { id: 21, mustContain: 'Arlington Hotel' },
        ];

        for (const nd of nodes) {
          await tapNode(page, nd.id);
          await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === nd.id, 3000, `${tag} tip for N${nd.id}`);
          await t.waitFrames(2);

          const m = await page.evaluate(() => {
            const g = window.__game.act('geo');
            const cv = document.getElementById('board');
            const br = cv.getBoundingClientRect();
            const zr = document.getElementById('btn-zoom').getBoundingClientRect();
            const zoom = { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top };
            const tip = g.tip;
            let measured = null;
            if (tip && Array.isArray(tip.lines)) {
              const oc = document.createElement('canvas').getContext('2d');
              oc.font = `600 ${tip.fontSize || 13}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
              measured = tip.lines.map((l) => +oc.measureText(l).width.toFixed(1));
            }
            return {
              boardW: +br.width.toFixed(1),
              boardH: +br.height.toFixed(1),
              zoom,
              tip,
              measured,
              uiTip: window.__game.getState().ui.tip,
            };
          });
          t.log(`${tag} N${nd.id}: ` + JSON.stringify({ text: m.uiTip?.text, tip: m.tip, measured: m.measured, zoom: m.zoom, board: [m.boardW, m.boardH] }));
          t.expect(m.uiTip && m.uiTip.text.includes(nd.mustContain), `${tag} N${nd.id}: preserves exact label "${nd.mustContain}"`);
          t.expect(!!m.tip && Array.isArray(m.tip.lines) && m.tip.lines.length >= 1, `${tag} N${nd.id}: drawTip exports wrapped tipBox geometry`);
          const joined = m.tip.lines.join(' ');
          t.expect(joined.includes(nd.mustContain), `${tag} N${nd.id}: rendered lines preserve "${nd.mustContain}"`);
          if (nd.id === 63 || nd.id === 66) {
            t.expect(m.tip.lines.length >= 2 && m.tip.lines.length <= 4, `${tag} N${nd.id}: wraps long Mountain Spur label onto 2-4 lines (got ${m.tip.lines.length})`);
          }
          for (let i = 0; i < m.measured.length; i++) {
            t.expect(m.measured[i] <= m.tip.innerW + 0.5,
              `${tag} N${nd.id}: line ${i} width ${m.measured[i]} <= innerW ${m.tip.innerW} (1.0x scale, zero squashing)`);
          }
          t.expect(m.tip.x >= 0 && m.tip.x + m.tip.w <= m.boardW + 0.5,
            `${tag} N${nd.id}: tooltip stays within horizontal #board bounds (${m.tip.x}..${m.tip.x + m.tip.w} of ${m.boardW})`);
          t.expect(m.tip.y >= 0 && m.tip.y + m.tip.h <= m.boardH + 0.5,
            `${tag} N${nd.id}: tooltip stays within vertical #board bounds (${m.tip.y}..${m.tip.y + m.tip.h} of ${m.boardH})`);
          const tipRect = { l: m.tip.x, r: m.tip.x + m.tip.w, t: m.tip.y, b: m.tip.y + m.tip.h };
          t.equal(overlapArea(tipRect, m.zoom), 0, `${tag} N${nd.id}: 0 px overlap with #btn-zoom`);

          if (nd.id === 66) await saveShot(page, `w9b05-s201-tip-${tag}`);
        }

        // State-changed setTip() on the SAME node ID (node 61: locked -> eligible) refreshes immediately without leaving the node.
        await t.game('setState', {
          trail: { phase: 'roll', players: [{ node: 0, stamps: [], tickets: 3 }] },
        });
        await t.waitFrames(2);
        const [x61, y61] = await t.game('act', 'screenOf', 61);
        await page.mouse.move(x61, y61);
        await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === 61 && /trail locked/i.test(s.ui.tip.text), 3000, `${tag} N61 locked hover tip`);
        const beforeText = (await t.state()).ui.tip.text;

        await t.game('setState', {
          trail: { phase: 'roll', players: [{ node: 6, stamps: STAMPS_4, tickets: 4 }] },
        });
        await page.mouse.move(x61 + 1, y61);
        await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === 61 && s.ui.tip.text !== beforeText, 3000, `${tag} N61 refreshed tip on same node`);
        const afterTip = await page.evaluate(() => ({ uiTip: window.__game.getState().ui.tip, tip: window.__game.act('geo').tip }));
        t.expect(!/trail locked/i.test(afterTip.uiTip.text), `${tag} N61: same-node setTip refreshed from locked to eligible ("${afterTip.uiTip.text}")`);
        t.equal(afterTip.tip?.text, afterTip.uiTip.text, `${tag} N61: rendered tipBox updated immediately on same-node refresh`);
      }
    },
  },
];
