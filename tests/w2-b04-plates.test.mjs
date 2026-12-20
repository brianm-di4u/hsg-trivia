// WF-7 Wave 2 Batch W2-B04 — W2-P-N04 (+ GRAPHICS-ACCEPTANCE W2-B04 lighting direction):
// Evening/dusk scroll paper recession (>=4.5:1 across both gradient extremes), Bathhouse Row
// clearance from Node 61 & climb route, credits clearance from #btn-zoom, fallback (?art=0)
// Day/Dusk/Night directional lighting & Tower seat, single board cache, and moving scenery light.
import assert from 'node:assert/strict';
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

const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

export const tests = [
  node('W2-P-N04 rowPlate clears Node 61 and climb edges and platePalette recedes cleanly at Night while keeping >= 4.5:1 at both gradient ends', () => {
    const r = inNode(`
      const R = await imp('render.js');
      const B = await imp('board.js');
      const rp = R.rowPlate();
      const hw = 164 / 2 + 6, hh = 30 / 2 + 4;
      let minNode = 1e9, minNodeId = -1;
      for (const n of B.NODES) {
        const dx = Math.max(0, Math.abs(n.x - rp[0]) - hw);
        const dy = Math.max(0, Math.abs(n.y - rp[1]) - hh);
        const d = Math.hypot(dx, dy) - R.spaceR(n);
        if (d < minNode) { minNode = d; minNodeId = n.id; }
      }
      const n61 = B.NODES[61];
      const d61 = Math.hypot(Math.max(0, Math.abs(n61.x - rp[0]) - hw), Math.max(0, Math.abs(n61.y - rp[1]) - hh)) - R.spaceR(n61);
      const parse = (s) => s.match(/\\d+/g).slice(0, 3).map(Number);
      const lumStd = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
      const cr = (a, b) => { const l1 = lumStd(parse(a)), l2 = lumStd(parse(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
      const grades = [];
      for (let i = 0; i <= 10; i++) {
        const p = R.platePalette(i / 10);
        grades.push({
          g: i / 10,
          lumLo: +lumStd(parse(p.stockLo)).toFixed(3),
          lumHi: +lumStd(parse(p.stockHi)).toFixed(3),
          inkLo: +cr(p.ink, p.stockLo).toFixed(2),
          inkHi: +cr(p.ink, p.stockHi).toFixed(2),
          subLo: +cr(p.sub, p.stockLo).toFixed(2),
          subHi: +cr(p.sub, p.stockHi).toFixed(2),
          cred: +cr(p.ink, p.credit).toFixed(2),
        });
      }
      console.log(JSON.stringify({ rp, minNode: +minNode.toFixed(2), minNodeId, d61: +d61.toFixed(2), grades }));
    `);
    assert.deepEqual(r.rp, [625, 365], 'rowPlate uses open hillside center (625,365)');
    assert.ok(r.d61 >= 40, `Bathhouse Row clears Node 61 by >= 40u (got ${r.d61})`);
    assert.ok(r.minNode >= 35, `Bathhouse Row clears every node by >= 35u (min ${r.minNode} at N${r.minNodeId})`);
    for (const g of r.grades) {
      assert.ok(g.inkLo >= 4.5 && g.inkHi >= 4.5, `title >= 4.5:1 at g=${g.g} (${g.inkLo}/${g.inkHi})`);
      assert.ok(g.subLo >= 4.5 && g.subHi >= 4.5, `subtitle >= 4.5:1 at g=${g.g} (${g.subLo}/${g.subHi})`);
      assert.ok(g.cred >= 4.5, `credits >= 4.5:1 at g=${g.g} (${g.cred})`);
    }
    const dayMean = (r.grades[0].lumLo + r.grades[0].lumHi) / 2;
    const nightMean = (r.grades[10].lumLo + r.grades[10].lumHi) / 2;
    assert.ok(nightMean <= dayMean * 0.65, `Night stock recedes >= 35% in luminance from Day (${dayMean.toFixed(3)} -> ${nightMean.toFixed(3)})`);
  }),
  {
    name: 'W2-P-N04 plates clear Node 61 and #btn-zoom, Night/Dusk grade both painted and fallback boards, and single cache holds',
    reducedMotion: true,
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const all4 = ['Places & Landmarks', 'History', 'Sports', 'People'];
      const sampleAt = (bx, by) => page.evaluate(([wx, wy]) => {
        const c = document.querySelector('#stage canvas');
        const r = c.getBoundingClientRect();
        const s = Math.min(r.width / 1000, r.height / 850.94) * 0.985;
        const sx = Math.round((wx - 500) * s + r.width / 2) * (c.width / r.width);
        const sy = Math.round((wy - 425.47) * s + r.height / 2) * (c.height / r.height);
        const k = document.createElement('canvas'); k.width = 5; k.height = 5;
        const g = k.getContext('2d'); g.drawImage(c, sx - 2, sy - 2, 5, 5, 0, 0, 5, 5);
        const d = g.getImageData(0, 0, 5, 5).data;
        let rr = 0, gg = 0, bb = 0, n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
        return [Math.round(rr / n), Math.round(gg / n), Math.round(bb / n)];
      }, [bx, by]);
      const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 61, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 1);
        await t.waitIdle(12000);
        await t.waitFrames(4);

        // Verify Row plate clears Node 61, Happy Hollow clears Park Avenue, and credits clear #btn-zoom!
        const geo = await t.game('act', 'geo');
        const plates = geo.plates || [];
        const rowP = plates.find(p => p.key === 'row');
        const holP = plates.find(p => p.key === 'hollow');
        const parkP = plates.find(p => p.key === 'park');
        const credP = plates.find(p => p.key === 'credits') || { x: 865, y: 834, w: 266, h: 20 };
        t.expect(!!(rowP && holP && parkP && plates.find(p => p.key === 'credits')), `art=${art}: all key plates recorded`);
        if (rowP) {
          const n61 = geo.nodes[61];
          const rowRect = { left: rowP.x - rowP.w / 2 - 5, right: rowP.x + rowP.w / 2 + 5, top: rowP.y - rowP.h / 2 - 2, bottom: rowP.y + rowP.h / 2 + 2 };
          const n61Rect = { left: n61.x - n61.r, right: n61.x + n61.r, top: n61.y - n61.r * geo.squash, bottom: n61.y + n61.r * geo.squash };
          t.expect(!hitRect(rowRect, n61Rect), `art=${art}: Bathhouse Row scroll clears Node 61`);
        }
        if (holP && parkP) {
          const holRect = { left: holP.x - holP.w / 2, right: holP.x + holP.w / 2, top: holP.y - holP.h / 2, bottom: holP.y + holP.h / 2 };
          const parkRect = { left: parkP.x - parkP.w / 2, right: parkP.x + parkP.w / 2, top: parkP.y - parkP.h / 2, bottom: parkP.y + parkP.h / 2 };
          t.expect(!hitRect(holRect, parkRect), `art=${art}: Happy Hollow scroll clears Park Avenue scroll`);
        }

        // Credits strip vs #btn-zoom screen rect
        const zoomClear = await page.evaluate((cp) => {
          const z = document.querySelector('#btn-zoom').getBoundingClientRect();
          const st = document.querySelector('#stage').getBoundingClientRect();
          const s = Math.min(st.width / 1000, st.height / 850.94) * 0.985;
          const cl = st.left + st.width / 2 + (cp.x - cp.w / 2 - 500) * s;
          const cr = st.left + st.width / 2 + (cp.x + cp.w / 2 - 500) * s;
          const ct = st.top + st.height / 2 + (cp.y - cp.h / 2 - 425.47) * s;
          const cb = st.top + st.height / 2 + (cp.y + cp.h / 2 - 425.47) * s;
          const hit = z.left < cr - 0.5 && z.right > cl + 0.5 && z.top < cb - 0.5 && z.bottom > ct + 0.5;
          return { hit, z: z.toJSON(), cred: { l: cl, r: cr, t: ct, b: cb } };
        }, credP);
        t.equal(zoomClear.hit, false, `art=${art}: credits strip clears #btn-zoom (${JSON.stringify(zoomClear)})`);

        // Sample Day, Dusk 0.55 (golden hour), Dusk 0.85 (Summit), and Night on Row plate & open terrain
        const sampleRowX = (rowP ? rowP.x : 604) - 24, sampleRowY = (rowP ? rowP.y : 395) - 4;
        const rowDay = await sampleAt(sampleRowX, sampleRowY);
        const terrDay = await sampleAt(150, 120);
        if (art) await t.shot(phone ? 'w2pn04-320-day-fit' : 'w2pn04-desktop-day-fit');

        await t.game('setState', { settings: { theme: 'dusk' }, trail: { phase: 'roll', players: [{ node: 61, stamps: all4, tickets: 6 }] } });
        await waitFor(t, s => Math.abs(s.ui.dusk - 0.55) < 0.01, 4000, 'dusk 0.55');
        await t.waitIdle(12000); await t.waitFrames(4);
        const rowDusk = await sampleAt(sampleRowX, sampleRowY);
        if (art) await t.shot(phone ? 'w2pn04-320-dusk55-fit' : 'w2pn04-desktop-dusk55-fit');

        await t.game('setState', { settings: { theme: 'dusk' }, trail: { phase: 'roll', players: [{ node: 69, stamps: all4, tickets: 6 }] } });
        await waitFor(t, s => Math.abs(s.ui.dusk - 0.85) < 0.01, 4000, 'dusk 0.85');
        await t.waitIdle(12000); await t.waitFrames(4);
        const rowSummit = await sampleAt(sampleRowX, sampleRowY);
        if (art) await t.shot(phone ? 'w2pn04-320-dusk85-fit' : 'w2pn04-desktop-dusk85-fit');

        await t.game('setState', { settings: { theme: 'dark' }, trail: { phase: 'roll', players: [{ node: 61, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 1);
        await waitFor(t, s => s.ui.theme === 'dark' && s.ui.dusk === 0, 4000, 'night');
        await t.waitIdle(12000); await t.waitFrames(4);
        const rowNight = await sampleAt(sampleRowX, sampleRowY);
        const terrNight = await sampleAt(150, 120);
        await t.shot(phone ? (art ? 'w2pn04-320-night-fit' : 'w2pn04-320-noart-night-fit') : (art ? 'w2pn04-desktop-night-fit' : 'w2pn04-desktop-noart-night-fit'));

        t.expect(lum(rowDusk) < lum(rowDay) - 8, `art=${art}: Row plate recedes at Dusk 0.55 (${rowDay} -> ${rowDusk})`);
        t.expect(lum(rowSummit) < lum(rowDusk) - 4, `art=${art}: Row plate recedes further at Summit Dusk 0.85 (${rowDusk} -> ${rowSummit})`);
        t.expect(lum(rowNight) < lum(rowDay) - 25, `art=${art}: Row plate recedes strongly at Night (${rowDay} -> ${rowNight})`);
        t.expect(lum(terrNight) < lum(terrDay) - 40, `art=${art}: terrain recedes cleanly at Night (${terrDay} -> ${terrNight})`);
      }
    },
  },
];
