// WF-7 Wave 7 Batch W7-B07 regression tests for W6-S4-06 (soft-clouds-and-authentic-lakes-stamp):
// Track-A: cloudSprite() uses layered radial-gradient translucent puffs with zero-alpha outer feathering
// instead of a hard-edged compound ellipse/arc cutout, preserving all W2-P-N03 sky bounds & clipping.
// Track-B (assets/stamp-lakes.webp Ouachita-hills repaint): explicitly deferred to the dedicated
// post-Track-A art workstation batch (CD-WF1-17, CD-WF3-13, CD-WF6-21); verifies existing WebP intact.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S4-06 (Node) cloudSprite builds layered radial-gradient feathered puffs inside 200x80 bounds and leaves Track-B stamp-lakes.webp untouched', () => {
    const src = fs.readFileSync(path.join(REPO, 'src/js/render.js'), 'utf8');
    assert.ok(!src.includes('destination-out'), 'cloudSprite must not use destination-out cuts');
    assert.ok(!/cloudSprite[\s\S]{0,600}lineWidth\s*=\s*4/.test(src), 'cloudSprite must not stroke 4-unit gray outlines');

    const r = inNode(`
      const R = await imp('render.js');
      const reports = [];
      globalThis.document = {
        createElement() {
          const ops = [], radials = [];
          return {
            width: 0, height: 0, ops, radials,
            getContext() {
              return {
                createLinearGradient() { return { addColorStop() {} }; },
                createRadialGradient(x0, y0, r0, x1, y1, r1) {
                  const stops = [];
                  const g = { addColorStop(t, col) { stops.push([t, col]); } };
                  radials.push({ x0, y0, r0, x1, y1, r1, stops });
                  return g;
                },
                beginPath() {}, moveTo() {}, fill() {}, stroke() {},
                arc(x, y, rad) { ops.push({ kind: 'arc', minX: x - rad, maxX: x + rad, minY: y - rad, maxY: y + rad }); },
                ellipse(x, y, rx, ry) { ops.push({ kind: 'ellipse', minX: x - rx, maxX: x + rx, minY: y - ry, maxY: y + ry }); },
              };
            },
          };
        },
      };
      for (let i = 0; i < 5; i++) {
        const seed = 11 + i * 7;
        const c = R.cloudSprite(seed);
        const minX = Math.min(...c.ops.map(o => o.minX));
        const maxX = Math.max(...c.ops.map(o => o.maxX));
        const minY = Math.min(...c.ops.map(o => o.minY));
        const maxY = Math.max(...c.ops.map(o => o.maxY));
        const hasBase = c.ops.some(o => o.kind === 'ellipse');
        const featheredRadials = c.radials.filter(g => g.stops.some(([t, col]) => t >= 0.99 && col.startsWith('rgba(') && parseFloat(col.split(',').pop()) === 0));
        reports.push({ seed, minX: +minX.toFixed(1), maxX: +maxX.toFixed(1), minY: +minY.toFixed(1), maxY: +maxY.toFixed(1), hasBase, radials: c.radials.length, feathered: featheredRadials.length });
      }
      console.log(JSON.stringify(reports));
    `);

    assert.equal(r.length, 5, 'all 5 cloud seeds audited');
    for (const s of r) {
      assert.ok(s.minX >= 4 && s.maxX <= 196 && s.minY >= 4 && s.maxY <= 76, `seed ${s.seed} stays strictly inside 200x80 bounds (${JSON.stringify(s)})`);
      assert.equal(s.hasBase, true, `seed ${s.seed} keeps continuous rounded base contour`);
      assert.ok(s.radials >= 10, `seed ${s.seed} draws layered radial-gradient puffs (got ${s.radials} >= 10)`);
      assert.equal(s.feathered, s.radials, `seed ${s.seed} feathers every radial puff to alpha 0 at outer edge (${s.feathered}/${s.radials})`);
    }
    const lakesStamp = path.join(REPO, 'assets/stamp-lakes.webp');
    assert.ok(fs.existsSync(lakesStamp) && fs.statSync(lakesStamp).size > 20000, 'Track-B assets/stamp-lakes.webp remains present and intact');
  }),
  {
    name: 'W6-S4-06 soft-clouds-and-authentic-lakes-stamp: rendered Day sky clouds near Mountain Tower feather softly over painted ridges without hard oval cutout cliffs',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      const shotDir = process.env.W7_B07_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'full', theme: 'light', sound: false, seenCoach: true },
      });
      // Place active traveler on Mountain Tower (node 69) and switch to Close-up so sky ridge around Tower is magnified
      await t.game('setState', {
        trail: { phase: 'roll', players: [{ node: 69, stamps: ['Places & Landmarks', 'History', 'Sports', 'People'], tickets: 4 }] },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'Day board art ready');
      if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
      await t.waitIdle(8000);
      await t.waitFrames(4);

      const metrics = await page.evaluate(() => {
        const g = window.__game;
        const c = document.querySelector('#board');
        const rect = c.getBoundingClientRect();
        const dpr = c.width / rect.width;
        const grab = () => {
          const k = document.createElement('canvas'); k.width = c.width; k.height = c.height;
          const x = k.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0);
          return x.getImageData(0, 0, c.width, c.height).data;
        };

        // 1. Reduced-motion reference (sky ridge without clouds)
        g.setState({ settings: { motion: 'reduced' } });
        g.act('ambientTime', 10);
        const ref = grab();

        // 2. Full-motion at t=10 where Cloud 3 (x=335, y=101) and Cloud 4 (x=243, y=79) cross the ridge above Mountain Tower
        g.setState({ settings: { motion: 'full' } });
        g.act('ambientTime', 10);
        const cur = grab();

        // Map world box [185..385, 65..138] via screenOf(69) & screenOf(68)
        const geo = g.act('geo');
        const n69 = geo.nodes[69], n68 = geo.nodes[68];
        const s69 = g.act('screenOf', 69), s68 = g.act('screenOf', 68);
        const scale = Math.hypot(s69[0] - s68[0], s69[1] - s68[1]) / Math.hypot(n69.x - n68.x, n69.y - n68.y);
        const toPx = (wx, wy) => [
          Math.round(((s69[0] - rect.left) + (wx - n69.x) * scale) * dpr),
          Math.round(((s69[1] - rect.top) + (wy - n69.y) * scale) * dpr),
        ];
        const [x0r, y0r] = toPx(185, 65);
        const [x1r, y1r] = toPx(385, 138);
        const x0 = Math.max(1, Math.min(x0r, x1r));
        const x1 = Math.min(c.width - 2, Math.max(x0r, x1r));
        const y0 = Math.max(1, Math.min(y0r, y1r));
        const y1 = Math.min(c.height - 2, Math.max(y0r, y1r));
        const rw = x1 - x0 + 1, rh = y1 - y0 + 1;

        const diffGrid = new Float32Array(rw * rh);
        let peakDiff = 0;
        for (let y = 0; y < rh; y++) {
          for (let x = 0; x < rw; x++) {
            const idx = ((y0 + y) * c.width + (x0 + x)) * 4;
            const d = Math.max(Math.abs(cur[idx] - ref[idx]), Math.abs(cur[idx + 1] - ref[idx + 1]), Math.abs(cur[idx + 2] - ref[idx + 2]));
            diffGrid[y * rw + x] = d;
            if (d > peakDiff) peakDiff = d;
          }
        }

        let litPx = 0, softPx = 0, maxStep = 0;
        for (let y = 0; y < rh; y++) {
          for (let x = 0; x < rw; x++) {
            const d = diffGrid[y * rw + x];
            if (d >= 4) {
              litPx++;
              if (d <= peakDiff * 0.65) softPx++;
            }
            if (x + 1 < rw) maxStep = Math.max(maxStep, Math.abs(diffGrid[y * rw + x + 1] - d));
            if (y + 1 < rh) maxStep = Math.max(maxStep, Math.abs(diffGrid[(y + 1) * rw + x] - d));
          }
        }
        return {
          rw, rh, scale: +scale.toFixed(3), peakDiff: +peakDiff.toFixed(1),
          litPx, softPx, softShare: litPx ? +(softPx / litPx).toFixed(3) : 0,
          maxStep: +maxStep.toFixed(1), maxStepRatio: peakDiff ? +(maxStep / peakDiff).toFixed(3) : 1,
        };
      });

      t.expect(metrics.peakDiff >= 16, `clouds remain clearly visible in Day sky (peakDiff=${metrics.peakDiff} >= 16)`);
      t.expect(metrics.litPx >= 250, `cloud area present over Mountain Tower ridge (litPx=${metrics.litPx} >= 250)`);
      t.expect(metrics.softShare >= 0.55, `feathered translucent band covers >= 55% of cloud pixels (softShare=${metrics.softShare})`);
      t.expect(metrics.maxStepRatio <= 0.35, `no hard oval border cliff at cloud edge (maxStepRatio=${metrics.maxStepRatio} <= 0.35)`);

      if (shotDir) {
        await page.screenshot({ path: path.join(shotDir, 's406-closeup-tower-clouds-desktop.png') });
        // Also capture Whole map Day sky view at t=10
        await t.game('act', 'ui', 'zoom');
        await t.waitIdle(6000);
        await t.game('act', 'ambientTime', 10);
        await t.waitFrames(2);
        await page.screenshot({ path: path.join(shotDir, 's406-fit-sky-clouds-desktop.png') });
      }
      t.log(JSON.stringify(metrics));
    },
  },
];
