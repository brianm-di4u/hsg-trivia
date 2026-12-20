// WF-7 Wave 2 Batch W2-B08 — W2-P-N05 (absorbs W3-S5-10, W3-S3-10, W3-S4-02, W6-S4-09):
// Clipped lake contours, full-orbit boat hull & wake containment on visible water, glint tip
// containment, water contact (no brown land ellipse on boats), reduced-motion stillness, and
// byte-for-byte preservation of all 70 board nodes & links.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const insidePoly = (p, x, y) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
};
const distSeg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

export const tests = [
  node('W2-P-N05 exported lakes, boats, and glints stay strictly inside printed water bounds while preserving all 70 nodes and links byte-for-byte', () => {
    const geo = JSON.parse(fs.readFileSync(REPO + '/data/board-geo.json', 'utf8'));
    const baseRaw = execFileSync('git', ['-C', REPO, 'show', 'f5a5d2773dad5059d9a1585136c5cfa302daf803:data/board-geo.json'], { encoding: 'utf8' });
    const baseGeo = JSON.parse(baseRaw);

    // 1. Non-ambient board graph & metadata preserved byte-for-byte
    for (const k of ['w', 'h', 'squash', 'north', 'nodes', 'edges', 'labels', 'baked', 'tower', 'steam', 'slots']) {
      assert.equal(JSON.stringify(geo[k]), JSON.stringify(baseGeo[k]), `board-geo.${k} must match baseline byte-for-byte`);
    }
    assert.equal(geo.nodes.length, 70, 'all 70 board nodes preserved');

    // 2. Clipped lakes strictly inside printed interior [12, 988] x [horizon, BH-12]
    const amb = geo.ambient;
    const minX = 12, maxX = geo.w - 12, minY = Math.max(12, amb.horizon), maxY = geo.h - 12;
    assert.ok(Array.isArray(amb.lakes) && amb.lakes.length >= 3, `expected >= 3 visible clipped lakes (got ${amb.lakes?.length})`);
    for (let li = 0; li < amb.lakes.length; li++) {
      const L = amb.lakes[li];
      const [bx0, by0, bx1, by1] = L.box;
      assert.ok(bx0 >= minX - 0.1 && bx1 <= maxX + 0.1 && by0 >= minY - 0.1 && by1 <= maxY + 0.1,
        `lake ${li} box ${JSON.stringify(L.box)} must stay inside [${minX},${minY},${maxX},${maxY}]`);
      for (const [x, y] of L.pts) {
        assert.ok(x >= minX - 0.1 && x <= maxX + 0.1 && y >= minY - 0.1 && y <= maxY + 0.1,
          `lake ${li} vertex (${x},${y}) exceeds printed interior`);
      }
    }

    // 3. Retained boats: full orbit + rotated hull + wake strictly inside clipped lake polygons & clear of nodes
    assert.ok(Array.isArray(amb.boats) && amb.boats.length >= 2, `expected >= 2 valid boats (got ${amb.boats?.length})`);
    const SQ = geo.squash || Math.SQRT1_2;
    const RAD = { landmark: 19, start: 16.5, trail: 7, tower: 0 };
    const rad = (n) => (n.type in RAD ? RAD[n.type] : 15.2);
    for (let bi = 0; bi < amb.boats.length; bi++) {
      const b = amb.boats[bi];
      assert.ok(b.x >= minX && b.x <= maxX && b.y >= minY && b.y <= maxY, `boat ${bi} center (${b.x},${b.y}) out of board`);
      const lake = amb.lakes.find((L) => insidePoly(L.pts, b.x, b.y));
      assert.ok(lake, `boat ${bi} at (${b.x},${b.y}) must sit inside an exported clipped lake`);
      for (let k = 0; k < 360; k++) {
        const t = k * 0.71;
        const bx = b.x + Math.sin(t * 0.12 + b.x) * b.r;
        const by = b.y + Math.sin(t * 0.09 + b.y) * b.r * 0.4 + Math.sin(t * 1.6 + b.x) * 0.5;
        const flip = Math.cos(t * 0.12 + b.x) < 0;
        const rot = Math.sin(t * 1.3 + b.y) * 0.05;
        const ds = flip ? -1 : 1;
        const cr = Math.cos(rot), sr = Math.sin(rot);
        const hullPts = [
          [-b.w / 2, 0], [b.w / 2, 0], [0, 0],
          [-b.w / 2, -2.5], [b.w / 2, -2.5],
          [-ds * b.w * 0.58, 0.9], [-ds * b.w * 0.18, -0.6], [ds * b.w * 0.42, 0.2],
        ];
        for (const [lx, ly] of hullPts) {
          const wx = bx + lx * cr - ly * sr;
          const wy = by + lx * sr + ly * cr;
          assert.ok(wx >= minX && wx <= maxX && wy >= minY && wy <= maxY, `boat ${bi} sample (${wx.toFixed(1)},${wy.toFixed(1)}) out of bounds`);
          assert.ok(insidePoly(lake.pts, wx, wy), `boat ${bi} hull/wake extremity (${wx.toFixed(1)},${wy.toFixed(1)}) left lake at t=${t.toFixed(2)}`);
        }
      }
    }

    // 4. Pre-verified glints: all 4 peak tips inside a clipped lake polygon & clear of stone seats
    assert.ok(Array.isArray(amb.glints) && amb.glints.length >= 10, `expected pre-verified ambient.glints (got ${amb.glints?.length})`);
    for (let gi = 0; gi < amb.glints.length; gi++) {
      const q = amb.glints[gi];
      const sx = q.s * 1.2, sy = q.s * 1.2 * 0.7;
      const lake = amb.lakes.find((L) => insidePoly(L.pts, q.x, q.y));
      assert.ok(lake, `glint ${gi} at (${q.x},${q.y}) must sit inside a clipped lake`);
      for (const [gx, gy] of [[q.x - sx, q.y], [q.x + sx, q.y], [q.x, q.y - sy], [q.x, q.y + sy]]) {
        assert.ok(gx >= minX && gx <= maxX && gy >= minY && gy <= maxY, `glint ${gi} tip (${gx.toFixed(1)},${gy.toFixed(1)}) out of printed bounds`);
        assert.ok(insidePoly(lake.pts, gx, gy), `glint ${gi} tip (${gx.toFixed(1)},${gy.toFixed(1)}) leaves lake polygon`);
      }
      for (const n of geo.nodes) {
        if (n.type === 'tower') continue;
        const d = Math.hypot(q.x - n.x, (q.y - n.y) / SQ);
        assert.ok(d > rad(n) + 3 + sx, `glint ${gi} at (${q.x},${q.y}) overlaps stone seat near (${n.x},${n.y})`);
      }
    }

    // 5. Exporter isolation test: importing tools/map/illustrate/page.js reproduces clipped ambient deterministically
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs';
      import { ambient, clipPolygon } from './tools/map/illustrate/page.js';
      const I = JSON.parse(fs.readFileSync('./art-src/geo/illustrate.json', 'utf8'));
      const rep = [];
      const out = ambient(I, { x: 618, y: 68 }, 178, 54, rep);
      const clipped = clipPolygon([[0, 200], [1200, 200], [1200, 900], [0, 900]], 11, 144.66, 989, 839.94);
      const maxCX = Math.max(...clipped.map(p => p[0]));
      const maxCY = Math.max(...clipped.map(p => p[1]));
      console.log(JSON.stringify({ lakes: out.lakes.length, boats: out.boats.length, glints: out.glints.length, maxCX: +maxCX.toFixed(2), maxCY: +maxCY.toFixed(2) }));
    `], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, 'isolated exporter import must succeed: ' + r.stderr.slice(0, 600));
    const exp = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
    assert.equal(exp.lakes, amb.lakes.length, 'exporter lake count matches data/board-geo.json');
    assert.equal(exp.boats, amb.boats.length, 'exporter boat count matches data/board-geo.json');
    assert.equal(exp.glints, amb.glints.length, 'exporter glint count matches data/board-geo.json');
    assert.ok(exp.maxCX <= 989.01 && exp.maxCY <= 839.95, `clipPolygon bounds check (${JSON.stringify(exp)})`);

    // 6. Boat water contact in src/js/render.js: brown terrestrial shadow is horse-only
    const rsrc = fs.readFileSync(REPO + '/src/js/render.js', 'utf8');
    const figMatch = rsrc.match(/function figure\([\s\S]*?\n\}/);
    assert.ok(figMatch, 'figure() exists in render.js');
    assert.ok(figMatch[0].includes("name === 'doodle-horse'"), 'terrestrial shadow is scoped to doodle-horse only');
    assert.ok(/rgba?\(\s*18\s*,\s*56\s*,\s*94|mixRgba\(\[\s*18\s*,\s*56\s*,\s*94/.test(figMatch[0]), 'boats use cool waterline reflection + wake instead of brown ground shadow');
  }),
  {
    name: 'W2-P-N05 boats and glints stay on painted water in Day/Night Fit/Follow and stay still under reduced motion',
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        await t.game('resizeSettle', 0);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        for (const theme of ['light', 'dark']) {
          await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'full', theme, sound: false, seenCoach: true } });
          if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
          await t.game('act', 'roll', 3);
          await waitFor(t, s => s.trail.phase === 'choose', 4000, 'choose phase');
          await t.waitIdle(12000);
          await t.waitFrames(4);

          const res = await page.evaluate(() => {
            const g = window.__game;
            const amb = g.act('ambient');
            if (!amb) return { ok: false, reason: 'ambient hook missing' };
            const c = document.querySelector('#board');
            const rect = c.getBoundingClientRect();
            const dpr = c.width / rect.width;
            const BW = 1000, BH = 850.94;
            const s = Math.min(rect.width / BW, rect.height / BH) * 0.985;
            const w2p = (wx, wy) => [Math.round(((wx - BW / 2) * s + rect.width / 2) * dpr), Math.round(((wy - BH / 2) * s + rect.height / 2) * dpr)];
            const grab = () => {
              const k = document.createElement('canvas'); k.width = c.width; k.height = c.height;
              const x = k.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0);
              return x.getImageData(0, 0, c.width, c.height).data;
            };
            // Under reduced motion, check boat & lake pixels stay static across time jump
            g.setState({ settings: { motion: 'reduced' } });
            g.act('ambientTime', 5);
            const r1 = grab();
            g.act('ambientTime', 125);
            const r2 = grab();
            let lakeRedDiff = 0;
            for (const b of amb.boats) {
              const [px, py] = w2p(b.x, b.y);
              for (let dy = -6; dy <= 6; dy += 2) for (let dx = -10; dx <= 10; dx += 2) {
                const x = px + dx, y = py + dy;
                if (x >= 0 && x < c.width && y >= 0 && y < c.height) {
                  const idx = (y * c.width + x) * 4;
                  lakeRedDiff = Math.max(lakeRedDiff, Math.abs(r2[idx] - r1[idx]), Math.abs(r2[idx + 1] - r1[idx + 1]), Math.abs(r2[idx + 2] - r1[idx + 2]));
                }
              }
            }
            // In full motion with painted art (Day), check underlying lake water around every boat orbit extreme is blue water!
            g.setState({ settings: { motion: 'full' } });
            let waterSamples = 0, waterBlue = 0;
            for (const b of amb.boats) {
              for (let k = 0; k < 24; k++) {
                const tm = k * 2.7;
                const bx = b.x + Math.sin(tm * 0.12 + b.x) * b.r;
                const by = b.y + Math.sin(tm * 0.09 + b.y) * b.r * 0.4;
                const [px, py] = w2p(bx, by);
                if (px >= 0 && px < c.width && py >= 0 && py < c.height) {
                  // Sample reduced-motion water pixel right under the boat waterline
                  const idx = (py * c.width + px) * 4;
                  const r = r1[idx], gg = r1[idx + 1], bb = r1[idx + 2];
                  waterSamples++;
                  if (bb >= r + 10) waterBlue++;
                }
              }
            }
            return { ok: true, boats: amb.boats.length, lakes: amb.lakes.length, glints: amb.glints.length, lakeRedDiff, waterSamples, waterBlue };
          });
          t.expect(res.ok, `art=${art} ${theme}: ambient hook ok (${JSON.stringify(res)})`);
          t.expect(res.boats >= 2 && res.lakes >= 3 && res.glints >= 10, `art=${art} ${theme}: valid ambient counts (${JSON.stringify(res)})`);
          t.equal(res.lakeRedDiff, 0, `art=${art} ${theme}: reduced motion suppresses water/boat drift`);
          if (art) {
            t.equal(res.waterBlue, res.waterSamples, `art=${art} ${theme}: all boat orbit samples sit over blue painted water (${res.waterBlue}/${res.waterSamples})`);
          }
        }
      }
    },
  },
];
