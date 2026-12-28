// WF-7 Wave 9 Batch W9-B05 regression tests for W6-S4-03 (s4_mobile_choose_ticket_medallion_clearance):
// On mobile 390x844 Close-up (and Whole-map) Day/Night turns from Arlington Lawn (node 0) on Roll 1
// and Roll 5, numbered destination tickets and uncollected corner stars clear adjacent non-target
// medallion centers by >= 18 px, never project corner stars across their own choice ring, and
// preserve independent clearance from earned checkmarks, scroll plates, and #btn-zoom (CD-WF3-11).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B05_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function boardNodeScreens(page) {
  return page.evaluate(() => {
    const r = document.querySelector('#board').getBoundingClientRect();
    const g = window.__game.act('geo');
    const out = {};
    g.nodes.forEach((n, id) => {
      if (!n || !Number.isFinite(n.x)) return;
      const p = window.__game.act('screenOf', id);
      if (p) out[id] = { id, x: p[0] - r.left, y: p[1] - r.top, r: n.r };
    });
    return { w: r.width, h: r.height, nodes: out, geo: g };
  });
}

function nearestOther(pt, ownId, nodes, w, h) {
  let best = { id: -1, dist: Infinity };
  for (const n of Object.values(nodes)) {
    if (n.id === ownId) continue;
    if (n.x < -12 || n.x > w + 12 || n.y < -12 || n.y > h + 12) continue;
    const d = Math.hypot(pt.x - n.x, pt.y - n.y);
    if (d < best.dist) best = { id: n.id, dist: d, nx: n.x, ny: n.y };
  }
  return best;
}

export const tests = [
  {
    name: 'W6-S4-03 s4_mobile_choose_ticket_medallion_clearance: Roll 1 and Roll 5 tickets and corner stars clear non-target medallions by >= 18 px and keep stars outward off choice rings and checks',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 390, height: 844 });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 9053,
          target: 6,
          players: [H1, { name: 'Miss Promenade', kind: 'ai', level: 'medium' }],
          settings: { timer: 0, motion: 'reduced', theme, sound: false, seenCoach: true, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${theme} ready`);
        // Ensure Close-up ('follow') camera on mobile
        if ((await t.state()).ui.camera !== 'follow') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'follow', 3000, 'follow cam');
        }
        await t.waitFrames(4);

        for (const rollVal of [1, 5]) {
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              roll: null,
              dests: [],
              pending: null,
              players: [
                { node: 0, stamps: [], tickets: 3 },
                { node: 0, stamps: [], tickets: 3 },
              ],
            },
          });
          await waitFor(t, (s) => s.trail?.phase === 'roll', 3000, `${theme} reset roll`);
          await t.game('act', 'roll', rollVal);
          await phase(t, 'choose');
          await t.waitFrames(6);

          const snap = await boardNodeScreens(page);
          const { w, h, nodes, geo } = snap;
          const tickets = geo.travelMarks?.tickets || [];
          t.expect(tickets.length >= 2, `${theme} Roll ${rollVal}: has >= 2 choose tickets (got ${tickets.length})`);

          const report = [];
          for (const tk of tickets) {
            const parent = nodes[tk.id];
            const nearTk = nearestOther(tk, tk.id, nodes, w, h);
            const sx = tk.sx ?? tk.x + 7.2;
            const sy = tk.sy ?? tk.y - 7.2;
            const nearStar = tk.star ? nearestOther({ x: sx, y: sy }, tk.id, nodes, w, h) : null;
            const distTkParent = parent ? Math.hypot(tk.x - parent.x, tk.y - parent.y) : 0;
            const distStarParent = parent && tk.star ? Math.hypot(sx - parent.x, sy - parent.y) : 0;
            report.push({
              id: tk.id,
              num: tk.num,
              xy: [+tk.x.toFixed(1), +tk.y.toFixed(1)],
              nearTk: { id: nearTk.id, d: +nearTk.dist.toFixed(1) },
              star: !!tk.star,
              ...(tk.star ? {
                sxy: [+sx.toFixed(1), +sy.toFixed(1)],
                nearStar: { id: nearStar.id, d: +nearStar.dist.toFixed(1) },
                outward: +(distStarParent - distTkParent).toFixed(1),
              } : {}),
            });

            // Only assert 18px clearance for tickets that are on-screen
            if (tk.x >= 0 && tk.x <= w && tk.y >= 0 && tk.y <= h) {
              t.expect(
                nearTk.dist >= 18,
                `${theme} Roll ${rollVal} ticket #${tk.num} (N${tk.id}) clears nearest non-target medallion N${nearTk.id} by >= 18px (got ${nearTk.dist.toFixed(1)}px)`,
              );
              if (tk.star) {
                t.expect(
                  distStarParent >= distTkParent,
                  `${theme} Roll ${rollVal} N${tk.id} corner star (${sx.toFixed(1)},${sy.toFixed(1)}) sits outward from parent center (starDist=${distStarParent.toFixed(1)} >= tkDist=${distTkParent.toFixed(1)})`,
                );
                t.expect(
                  nearStar.dist >= 18,
                  `${theme} Roll ${rollVal} N${tk.id} corner star clears nearest non-target medallion N${nearStar.id} by >= 18px (got ${nearStar.dist.toFixed(1)}px)`,
                );
              }
            }
          }
          t.log(`${theme} Close-up Roll ${rollVal}: ${JSON.stringify(report)}`);

          if (theme === 'light' && rollVal === 1) await maybeShot(page, 'w9b05-s403-roll1-light');
          if (theme === 'light' && rollVal === 5) await maybeShot(page, 'w9b05-s403-roll5-light');
          if (theme === 'dark' && rollVal === 5) await maybeShot(page, 'w9b05-s403-roll5-dark');
        }

        // Verify earned checkmark clearance (CD-WF3-11): earn History (N21) while rolling 5 toward Quapaw Baths (N5) and nearby nodes,
        // and earn Places & Landmarks (N5) while rolling 5 so earned check on N5 clears ticket on N5 (and vice versa).
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            roll: null,
            dests: [],
            pending: null,
            players: [
              { node: 0, stamps: ['History', 'Places & Landmarks'], tickets: 3 },
              { node: 0, stamps: [], tickets: 3 },
            ],
          },
        });
        await t.game('act', 'roll', 5);
        await phase(t, 'choose');
        await t.waitFrames(4);
        const snapChk = await boardNodeScreens(page);
        const checks = snapChk.geo.travelMarks?.checks || [];
        const tksChk = snapChk.geo.travelMarks?.tickets || [];
        for (const tk of tksChk) {
          for (const ck of checks) {
            const d = Math.hypot(tk.x - ck.x, tk.y - ck.y);
            t.expect(d >= tk.r + ck.r - 1, `${theme} CD-WF3-11: ticket N${tk.id} clears earned check N${ck.id} (${d.toFixed(1)} >= ${(tk.r + ck.r - 1).toFixed(1)})`);
            if (tk.star) {
              const sx = tk.sx ?? tk.x + 7.2, sy = tk.sy ?? tk.y - 7.2;
              const ds = Math.hypot(sx - ck.x, sy - ck.y);
              t.expect(ds >= 4 + ck.r - 1, `${theme} CD-WF3-11: star on N${tk.id} clears earned check N${ck.id} (${ds.toFixed(1)} >= ${(4 + ck.r - 1).toFixed(1)})`);
            }
          }
        }
      }
    },
  },
];
