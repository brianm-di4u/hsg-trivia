// WF-7 Wave 8 Batch W8-B06 regression tests for W6-S4-02 (steep_spur_cost_two_readable_fit):
// Mountain Spur steep Short Cut nodes 63 & 64 keep radius <= 9.5 u (< 10.5 u, LEGACY-CD-WF2-06)
// with zero overlap against neighboring spur stops, display a distinct high-contrast cream/ink '2'
// badge legible at desktop 1280x800 Fit scale across Day, Night, ?art=0, and grayscale, and preserve
// exact 2-point movement rules.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOT_DIR = process.env.W8_B06_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B06_SHOT_PREFIX || 'after';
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

async function saveSpurCrop(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const clip = await page.evaluate(() => {
    const g = window.__game;
    const pts = [62, 63, 64, 65, 66, 67, 68, 69].map((id) => g.act('screenOf', id));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x = Math.max(0, Math.floor(Math.min(...xs) - 42));
    const y = Math.max(0, Math.floor(Math.min(...ys) - 42));
    const w = Math.min(window.innerWidth - x, Math.ceil(Math.max(...xs) - Math.min(...xs) + 84));
    const h = Math.min(window.innerHeight - y, Math.ceil(Math.max(...ys) - Math.min(...ys) + 84));
    return { x, y, width: w, height: h };
  });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`), clip });
}

export const tests = [
  node('W6-S4-02 LEGACY-CD-WF2-06 geometry & movement guard: steep nodes 63/64 stay <= 9.5u (< 10.5u), clear neighbors, and keep exact 2-point climb rules', () => {
    const r = inNode(`
      const R = await imp('render.js');
      const B = await imp('board.js');
      if (typeof R.drawSpaceR !== 'function') throw new Error('render.js must export drawSpaceR(n)');
      const r63 = R.drawSpaceR(B.NODES[63]);
      const r64 = R.drawSpaceR(B.NODES[64]);
      const r65 = R.drawSpaceR(B.NODES[65]);
      const base63 = R.spaceR(B.NODES[63]);
      let minGap = Infinity;
      for (const sid of [63, 64]) {
        const a = B.NODES[sid];
        const ra = R.drawSpaceR(a);
        for (const b of B.NODES) {
          if (b.id === sid) continue;
          const d = Math.hypot(a.x - b.x, (a.y - b.y) / B.BOARD_SQUASH) - ra - R.drawSpaceR(b);
          if (d < minGap) minGap = d;
        }
      }
      const from62r2 = B.reachable(62, 2, true).map((x) => x.node).sort((a, b) => a - b);
      const from63r1 = B.reachable(63, 1, true).map((x) => x.node);
      const from63r2 = B.reachable(63, 2, true).map((x) => x.node).sort((a, b) => a - b);
      console.log(JSON.stringify({
        r63, r64, r65, base63, minGap: +minGap.toFixed(2),
        cost63: B.NODES[63].cost, cost64: B.NODES[64].cost,
        hops62: B.hops(62, B.TOWER, true), from62r2, from63r1, from63r2,
      }));
    `);
    assert.equal(r.base63, 7, 'RADIUS.trail remains 7');
    assert.equal(r.r65, 7, 'Peak Trail 1-pt node draw radius remains 7');
    assert.ok(r.r63 > 8.5 && r.r63 <= 9.5 && r.r63 < 10.5, `node 63 steep draw radius in (8.5, 9.5] (< 10.5u LEGACY-CD-WF2-06): got ${r.r63}`);
    assert.ok(r.r64 > 8.5 && r.r64 <= 9.5 && r.r64 < 10.5, `node 64 steep draw radius in (8.5, 9.5] (< 10.5u LEGACY-CD-WF2-06): got ${r.r64}`);
    assert.ok(r.minGap >= 40, `steep nodes clear every neighboring stop by >= 40u (got ${r.minGap}u)`);
    assert.equal(r.cost63, 2, 'node 63 keeps cost 2');
    assert.equal(r.cost64, 2, 'node 64 keeps cost 2');
    assert.equal(r.hops62, 5, 'hops(62, TOWER) remains 5');
    assert.deepEqual(r.from62r2, [60, 63, 66], 'fork 62 roll 2 reaches 60, 63, 66');
    assert.deepEqual(r.from63r1, [62], 'steep 63 roll 1 returns to 62 only');
    assert.deepEqual(r.from63r2, [61, 64, 65], 'steep 63 roll 2 reaches 61, 64, and 65');
  }),

  {
    name: 'W6-S4-02 steep_spur_cost_two_readable_fit: steep nodes 63 & 64 show high-contrast cream/ink 2 badge distinct from Peak Trail 65-68 at desktop 1280x800 Fit across Day, Night, ?art=0, and grayscale',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];
      const configs = [
        { tag: 'art-day', art: true, theme: 'light' },
        { tag: 'art-night', art: true, theme: 'dark' },
        { tag: 'noart-day', art: false, theme: 'light' },
        { tag: 'noart-night', art: false, theme: 'dark' },
      ];

      for (const cfg of configs) {
        await page.goto(baseUrl + (cfg.art ? '' : '?art=0'));
        await page.waitForFunction(() => !!window.__game);
        await page.setViewportSize({ width: 1280, height: 800 });
        await soloGame(t, {
          seed: 862,
          target: 4,
          players: [H1],
          settings: { timer: 0, motion: 'reduced', theme: cfg.theme, sound: false, seenCoach: true },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${cfg.tag} ready`);
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(4);

        const stats = await page.evaluate(() => {
          const g = window.__game;
          const geo = g.act('geo');
          const c = document.querySelector('#board');
          const br = c.getBoundingClientRect();
          const dpr = c.width / br.width;
          const snap = document.createElement('canvas');
          snap.width = c.width; snap.height = c.height;
          const sctx = snap.getContext('2d', { willReadFrequently: true });
          sctx.drawImage(c, 0, 0);
          const data = sctx.getImageData(0, 0, c.width, c.height).data;
          const s = Math.min(br.width / geo.w, br.height / geo.h) * 0.985;

          const sampleNode = (id, innerFrac) => {
            const [sx, sy] = g.act('screenOf', id);
            const cx = Math.round((sx - br.left) * dpr);
            const cy = Math.round((sy - br.top) * dpr);
            const drawR = geo.nodes[id].drawR ?? geo.nodes[id].r;
            const rx = Math.max(2, Math.round(drawR * s * dpr * innerFrac));
            const ry = Math.max(2, Math.round(drawR * geo.squash * s * dpr * innerFrac));
            const lums = [];
            let darkInk = 0, brightCream = 0;
            for (let dy = -ry; dy <= ry; dy++) {
              for (let dx = -rx; dx <= rx; dx++) {
                if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;
                const px = Math.max(0, Math.min(c.width - 1, cx + dx));
                const py = Math.max(0, Math.min(c.height - 1, cy + dy));
                const idx = (py * c.width + px) * 4;
                const R = data[idx], G = data[idx + 1], B = data[idx + 2];
                const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
                lums.push(lum);
                if (lum <= 85) darkInk++;
                if (lum >= 195) brightCream++;
              }
            }
            lums.sort((a, b) => a - b);
            const p10 = lums[Math.floor(lums.length * 0.1)] || 0;
            const p85 = lums[Math.floor(lums.length * 0.85)] || 0;
            const mean = lums.reduce((a, b) => a + b, 0) / Math.max(1, lums.length);
            return {
              id, drawR, count: lums.length, darkInk, brightCream,
              min: +(lums[0] || 0).toFixed(1), p10: +p10.toFixed(1),
              p85: +p85.toFixed(1), mean: +mean.toFixed(1),
              spread: +(p85 - (lums[0] || 0)).toFixed(1),
            };
          };

          const steep = [63, 64].map((id) => sampleNode(id, 0.72));
          const peak = [65, 66, 67, 68].map((id) => sampleNode(id, 0.65));
          return { steep, peak };
        });

        t.log(`${cfg.tag}: ${JSON.stringify(stats)}`);
        await saveSpurCrop(page, `s402-spur-${cfg.tag}`);

        if (cfg.tag === 'art-day' && SHOT_DIR) {
          // Also capture a grayscale proof of the Mountain Spur at Fit scale.
          await page.addStyleTag({ content: '#board { filter: grayscale(1); }' });
          await t.waitFrames(2);
          await saveSpurCrop(page, 's402-spur-art-day-grayscale');
        }

        const peakMaxP85 = Math.max(...stats.peak.map((p) => p.p85));
        for (const st of stats.steep) {
          t.expect(st.drawR > 8.5 && st.drawR <= 9.5 && st.drawR < 10.5,
            `${cfg.tag} N${st.id}: steep radius <= 9.5u (< 10.5u): got ${st.drawR}`);
          t.expect(st.brightCream >= 12 && st.darkInk >= 4 && st.spread >= 125,
            `${cfg.tag} N${st.id}: high-contrast cream face + crisp dark ink '2' numeral at Fit scale (${JSON.stringify(st)})`);
          t.expect(st.p85 >= peakMaxP85 + 50,
            `${cfg.tag} N${st.id}: grayscale luminance stands clearly apart from brown Peak Trail dots (steep p85=${st.p85} vs peak max p85=${peakMaxP85})`);
        }
      }
    },
  },
];
