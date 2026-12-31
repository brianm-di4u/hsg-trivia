// WF-7 Wave 12 Batch W12-B07 regression tests for W6-S4-01 (merged W6-S2-02):
// markSlot() reserves each parent node's inner medallion icon face so destination tickets,
// beacons, earned checks, and uncollected star pips never land on their own medallion face
// (e.g. node 16 Grand Jury gavel on 320x568 / 390x844 mobile Close-up Roll 6 from node 0),
// while keeping zero overlap with scroll plates, #btn-zoom, and sibling marks.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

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

// Compute radial clearance from a badge center (mx, my) to its parent inner medallion face ellipse (rxFace, ryFace).
// Returns { dNorm, radialClearance, overlapsFace } where dNorm <= 1 means center is inside the face ellipse,
// and radialClearance < badgeR means the badge disc overlaps the inner icon face.
function faceClearance(mark, parent, scale, squash) {
  const rxFace = Math.max(4, parent.r * scale * 0.85);
  const ryFace = rxFace * squash;
  const ux = mark.x - parent.x;
  const uy = mark.y - parent.y;
  const dist = Math.hypot(ux, uy);
  const dNorm = Math.hypot(ux / rxFace, uy / ryFace);
  const radialClearance = dNorm > 1e-4 ? dist * (1 - 1 / dNorm) : -rxFace;
  const badgeR = (mark.r || 8) - 1;
  return {
    rxFace: +rxFace.toFixed(2),
    ryFace: +ryFace.toFixed(2),
    dist: +dist.toFixed(2),
    dNorm: +dNorm.toFixed(3),
    radialClearance: +radialClearance.toFixed(2),
    overlapsFace: dNorm <= 1 || radialClearance < badgeR - 0.5,
  };
}

async function measureMarks(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const zr = document.querySelector('#btn-zoom').getBoundingClientRect();
    const g = window.__game.act('geo');
    const p0 = window.__game.act('screenOf', 0);
    const p1 = window.__game.act('screenOf', 1);
    const scale = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) / Math.hypot(g.nodes[0].x - g.nodes[1].x, g.nodes[0].y - g.nodes[1].y);
    const nodes = {};
    g.nodes.forEach((n, id) => {
      if (!n || !Number.isFinite(n.x)) return;
      const sc = window.__game.act('screenOf', id);
      if (sc) nodes[id] = { id, x: sc[0] - br.left, y: sc[1] - br.top, r: n.r };
    });
    return {
      w: br.width,
      h: br.height,
      scale,
      squash: g.squash,
      zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
      plates: g.plateRects || [],
      marks: g.travelMarks || { tickets: [], checks: [], uncollected: [], beacons: [] },
      nodes,
    };
  });
}

function assertAllMarksClear(t, m, tag) {
  const { w, h, scale, squash, zoom, plates, marks, nodes } = m;
  for (const kind of ['tickets', 'beacons', 'checks', 'uncollected']) {
    for (const mk of marks[kind] || []) {
      const parent = nodes[mk.id];
      if (!parent) continue;
      // Only check on-screen marks
      if (mk.x < -mk.r || mk.x > w + mk.r || mk.y < -mk.r || mk.y > h + mk.r) continue;
      const fc = faceClearance(mk, parent, scale, squash);
      t.expect(
        fc.dNorm > 1 && !fc.overlapsFace,
        `${tag} ${kind} N${mk.id} (#${mk.num ?? '-'}) clears parent inner medallion face (dNorm=${fc.dNorm}, clr=${fc.radialClearance}px, badgeR=${(mk.r || 8) - 1}px, rxFace=${fc.rxFace}px)`,
      );
      const rect = { l: mk.x - mk.r, r: mk.x + mk.r, t: mk.y - mk.r, b: mk.y + mk.r };
      t.equal(overlapArea(rect, zoom), 0, `${tag} ${kind} N${mk.id} clears #btn-zoom`);
      for (const pl of plates) {
        t.equal(overlapArea(rect, pl), 0, `${tag} ${kind} N${mk.id} clears plate ${pl.key}`);
      }
    }
  }
  const tks = marks.tickets || [];
  for (let i = 0; i < tks.length; i++) {
    for (let j = i + 1; j < tks.length; j++) {
      const a = tks[i], b = tks[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      t.expect(d >= a.r + b.r - 1, `${tag} ticket #${a.num} (N${a.id}) clears sibling ticket #${b.num} (N${b.id}) (${d.toFixed(1)}px)`);
    }
  }
}

export const tests = [
  {
    name: 'W6-S4-01 mobile_closeup_badge_clears_own_medallion_face: Roll 6 from node 0 keeps node 16 Grand Jury gavel and all downtown medallions unobstructed on 320x568 and 390x844 Close-up',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      for (const [vw, vh, theme] of [[320, 568, 'light'], [320, 568, 'dark'], [390, 844, 'light']]) {
        const tag = `${vw}x${vh}-${theme}`;
        await page.setViewportSize({ width: vw, height: vh });
        await soloGame(t, {
          seed: 401,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Bot', level: 'medium' }],
          settings: { timer: 0, motion: 'reduced', theme, sound: false, seenCoach: true, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${tag} ready`);
        if ((await t.state()).ui.camera !== 'follow') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'follow', 3000, `${tag} follow cam`);
        }
        await t.waitFrames(4);

        // Roll 6 from node 0 (Arlington Lawn) -> reaches node 16 (Grand Jury) above Central Avenue scroll plate.
        await t.game('act', 'roll', 6);
        const st6 = await phase(t, 'choose');
        t.expect(st6.trail.dests.includes(16), `${tag} Roll 6 from N0 reaches Grand Jury N16 (${JSON.stringify(st6.trail.dests)})`);
        await waitFor(t, (s) => s.ui.rings === 1, 4000, `${tag} rings`);
        await t.waitFrames(4);

        const m = await measureMarks(page);
        const tk16 = m.marks.tickets.find((tk) => tk.id === 16);
        t.expect(!!tk16, `${tag}: Grand Jury N16 has a rendered destination ticket`);
        if (tk16) {
          const fc16 = faceClearance(tk16, m.nodes[16], m.scale, m.squash);
          t.log(`${tag} N16 ticket=#${tk16.num} at (${tk16.x},${tk16.y}) parent=(${m.nodes[16].x.toFixed(1)},${m.nodes[16].y.toFixed(1)}) face=${JSON.stringify(fc16)}`);
        }
        assertAllMarksClear(t, m, `${tag} roll6`);

        if (theme === 'light') await maybeShot(page, `w12b07-s401-closeup-${vw}x${vh}-roll6`);
        if (vw === 320 && theme === 'dark') await maybeShot(page, 'w12b07-s401-closeup-320x568-dark-roll6');

        // Also verify earned checkmarks + beacons on 320x568 Close-up when eligible (6/6 stamps)
        if (vw === 320 && theme === 'light') {
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              roll: null,
              dests: [],
              pending: null,
              players: [
                { node: 0, stamps: ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports'], tickets: 4 },
                { node: 21, stamps: [], tickets: 3 },
              ],
            },
          });
          await t.game('act', 'roll', 6);
          await phase(t, 'choose');
          await t.waitFrames(4);
          assertAllMarksClear(t, await measureMarks(page), `${tag} eligible-roll6`);
        }
      }
    },
  },
];
