// WF-7 Wave 2 Batch W2-B08 — W2-P-N03 (absorbs W3-S2-08):
// Moving sky stays clipped inside the printed board interior (x/y in [11, BW-11/BH-11]),
// cloud sprites keep soft continuous lower contours with zero edge clipping or heavy outline,
// reduced motion suppresses ambient drift, and interactive choice marks remain clear.
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  node('W2-P-N03 PRINT_INSET clears the printed inner frame and cloudSprite keeps all 5 clouds free of canvas-edge cuts and outlines', () => {
    const src = fs.readFileSync(REPO + '/src/js/render.js', 'utf8');
    assert.ok(!src.includes('destination-out'), 'cloudSprite must not use destination-out rectangular cuts');
    assert.ok(!/cloudSprite[\s\S]{0,600}lineWidth\s*=\s*4/.test(src), 'cloudSprite must not use a 4-unit gray outline');
    const r = inNode(`
      const R = await imp('render.js');
      // Capture every puff drawn by cloudSprite across all 5 seeds using a lightweight 2D mock
      const sprites = [];
      if (typeof R.cloudSprite === 'function') {
        globalThis.document = {
          createElement() {
            const ops = [];
            return {
              width: 0, height: 0, ops,
              getContext() {
                return {
                  createLinearGradient() { return { addColorStop() {} }; },
                  beginPath() {}, moveTo() {}, fill() {}, stroke() {},
                  arc(x, y, rad) { ops.push({ kind: 'arc', minX: x - rad, maxX: x + rad, minY: y - rad, maxY: y + rad }); },
                  ellipse(x, y, rx, ry) { ops.push({ kind: 'ellipse', minX: x - rx, maxX: x + rx, minY: y - ry, maxY: y + ry }); },
                };
              },
            };
          },
        };
        for (let i = 0; i < 5; i++) {
          const c = R.cloudSprite(11 + i * 7);
          const minX = Math.min(...c.ops.map(o => o.minX));
          const maxX = Math.max(...c.ops.map(o => o.maxX));
          const minY = Math.min(...c.ops.map(o => o.minY));
          const maxY = Math.max(...c.ops.map(o => o.maxY));
          const hasBase = c.ops.some(o => o.kind === 'ellipse');
          sprites.push({ seed: 11 + i * 7, minX: +minX.toFixed(1), maxX: +maxX.toFixed(1), minY: +minY.toFixed(1), maxY: +maxY.toFixed(1), hasBase });
        }
      }
      console.log(JSON.stringify({ inset: R.PRINT_INSET ?? null, sprites }));
    `);
    assert.ok(typeof r.inset === 'number' && r.inset >= 10.5, `PRINT_INSET must clear the x=10 inner printed frame (got ${r.inset})`);
    assert.equal(r.sprites.length, 5, 'all 5 cloud sprites exported and audited');
    for (const s of r.sprites) {
      assert.ok(s.minX >= 4 && s.maxX <= 196 && s.minY >= 4 && s.maxY <= 76, `cloud seed ${s.seed} stays strictly inside 200x80 sprite bounds (got ${JSON.stringify(s)})`);
      assert.equal(s.hasBase, true, `cloud seed ${s.seed} has a soft continuous rounded base contour`);
    }
  }),
  {
    name: 'W2-P-N03 sky clouds and birds clip strictly inside the printed interior across Day/Dusk/Night, Fit/Follow, painted/fallback, and reduced motion',
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        await t.game('resizeSettle', 0);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        for (const theme of ['light', 'dusk', 'dark']) {
          await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'full', theme, sound: false, seenCoach: true } });
          if (theme === 'dusk') {
            await t.game('setState', { settings: { motion: 'reduced' }, trail: { phase: 'roll', players: [{ node: 5, stamps: ['Places & Landmarks', 'History', 'Sports', 'People'], tickets: 6 }] } });
            await waitFor(t, s => Math.abs(s.ui.dusk - 0.55) < 0.002, 5000, 'dusk 0.55');
            await t.game('setState', { settings: { motion: 'full' } });
          }
          if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
          // Roll once so departure toast retires and #stage height stays constant during pixel comparison
          await t.game('act', 'roll', 3);
          await waitFor(t, s => s.trail.phase === 'choose', 4000, 'choose phase settled');
          await t.waitIdle(12000);
          await t.waitFrames(4);

          const check = await page.evaluate(async () => {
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
            // Reference with reduced motion (no clouds/birds)
            g.setState({ settings: { motion: 'reduced' } });
            g.act('ambientTime', 10);
            const ref = grab();

            // Verify reduced motion stays completely still across time jump
            g.act('ambientTime', 110);
            const ref2 = grab();
            let redDiff = 0;
            for (let wy = 16; wy <= 130; wy += 8) {
              for (let wx = 20; wx <= 980; wx += 24) {
                const [px, py] = w2p(wx, wy);
                if (px >= 0 && px < c.width && py >= 0 && py < c.height) {
                  const idx = (py * c.width + px) * 4;
                  redDiff = Math.max(redDiff, Math.abs(ref2[idx] - ref[idx]), Math.abs(ref2[idx + 1] - ref[idx + 1]), Math.abs(ref2[idx + 2] - ref[idx + 2]));
                }
              }
            }

            // Full motion: sweep timestamps where clouds & birds cross BOTH left & right frame borders
            g.setState({ settings: { motion: 'full' } });
            const times = [0.4, 2.0, 4.0, 12.6, 24.4, 36.6, 55, 85, 115, 160, 210, 270];
            // Pick outer printed border coords at least 2 full physical pixels outside PRINT_INSET (even at 320px Fit)
            const rimXs = rect.width >= 600 ? [3, 8.5, 991.5, 997] : [2, 4, 996, 998];
            let maxWoodDiff = 0, maxRimDiff = 0, interiorSkyChange = 0, firstRim = null;
            for (const tm of times) {
              g.act('ambientTime', tm);
              const cur = grab();
              for (let wy = 14; wy <= 132; wy += 4) {
                for (const wx of [-3, 1003]) {
                  const [px, py] = w2p(wx, wy);
                  if (px >= 0 && px < c.width && py >= 0 && py < c.height) {
                    const idx = (py * c.width + px) * 4;
                    maxWoodDiff = Math.max(maxWoodDiff, Math.abs(cur[idx] - ref[idx]), Math.abs(cur[idx + 1] - ref[idx + 1]), Math.abs(cur[idx + 2] - ref[idx + 2]));
                  }
                }
                for (const wx of rimXs) {
                  const [px, py] = w2p(wx, wy);
                  if (px >= 0 && px < c.width && py >= 0 && py < c.height) {
                    const idx = (py * c.width + px) * 4;
                    const dd = Math.max(Math.abs(cur[idx] - ref[idx]), Math.abs(cur[idx + 1] - ref[idx + 1]), Math.abs(cur[idx + 2] - ref[idx + 2]));
                    if (dd > maxRimDiff) {
                      maxRimDiff = dd;
                      firstRim = { tm, wx, wy, px, py, ref: [ref[idx], ref[idx + 1], ref[idx + 2]], cur: [cur[idx], cur[idx + 1], cur[idx + 2]], dusk: g.getState().ui.dusk };
                    }
                  }
                }
                for (const wx of [40, 200, 360, 860, 960]) {
                  const [px, py] = w2p(wx, wy);
                  if (px >= 0 && px < c.width && py >= 0 && py < c.height) {
                    const idx = (py * c.width + px) * 4;
                    interiorSkyChange = Math.max(interiorSkyChange, Math.abs(cur[idx] - ref[idx]), Math.abs(cur[idx + 1] - ref[idx + 1]), Math.abs(cur[idx + 2] - ref[idx + 2]));
                  }
                }
              }
            }
            return { ok: true, printInset: amb.printInset, maxWoodDiff, maxRimDiff, firstRim, interiorSkyChange, redDiff };
          });
          t.expect(check.ok, `art=${art} ${theme}: ambient hook available (${JSON.stringify(check)})`);
          t.expect(check.printInset >= 10.5, `art=${art} ${theme}: printInset >= 10.5 (${check.printInset})`);
          t.equal(check.maxWoodDiff, 0, `art=${art} ${theme}: zero sky paint on wood/table (${check.maxWoodDiff})`);
          t.equal(check.maxRimDiff, 0, `art=${art} ${theme}: zero sky paint on printed rim (${JSON.stringify(check.firstRim)})`);
          t.expect(check.interiorSkyChange > 8, `art=${art} ${theme}: sky animates inside printed interior (${check.interiorSkyChange})`);
          t.equal(check.redDiff, 0, `art=${art} ${theme}: reduced motion suppresses ambient travel (${check.redDiff})`);
        }

        // Follow mode: verify destination selection marks stay visible after ambient clip restore
        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'full', theme: 'light', sound: false, seenCoach: true } });
        if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
        await t.game('act', 'roll', 3);
        await waitFor(t, s => s.trail.phase === 'choose' && s.trail.dests.length > 0, 5000, 'choose phase');
        await t.waitFrames(6);
        const destCount = (await t.state()).trail.dests.length;
        t.expect(destCount > 0, `art=${art}: Follow choose destinations remain active after ambient clip restore (${destCount})`);
      }
    },
  },
];
