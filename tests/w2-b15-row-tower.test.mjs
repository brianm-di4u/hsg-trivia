// WF-7 Wave 2 Batch W2-B15 — W2-S3-03 (merged W2-S1-16, W2-S2-06, W2-S5-06, W6-S4-05):
// Bathhouse Row measured clear-rectangle plate & Hospital/gate-clear leader, route & badge clearance,
// climb fork/branch/recovery cues (62, 63, 66, 6), distinct non-reward vector Tower endpoint (?art=0),
// credits vs compass & zoom clearance, and Mountain Tower deck/railing/lattice banner anchoring.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const BASE_SHA = 'f5a5d2773dad5059d9a1585136c5cfa302daf803';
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
const segPtDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

export const tests = [
  node('W2-S3-03 measured rowPlate clears all 70 nodes/edges, board geography matches baseline, and climb branch math holds', () => {
    // Verify all 70 node centers and legal edge polylines match baseline commit f5a5d2773dad5059d9a1585136c5cfa302daf803.
    const curGeo = JSON.parse(fs.readFileSync(REPO + '/data/board-geo.json', 'utf8'));
    const baseRaw = execFileSync('git', ['show', `${BASE_SHA}:data/board-geo.json`], { cwd: REPO, encoding: 'utf8' });
    const baseGeo = JSON.parse(baseRaw);
    assert.equal(curGeo.nodes.length, 70, '70 board nodes present');
    assert.deepEqual(curGeo.nodes, baseGeo.nodes, 'all 70 node centers match baseline byte-for-byte');
    assert.deepEqual(curGeo.edges, baseGeo.edges, 'all board edge polylines match baseline byte-for-byte');

    const r = inNode(`
      const R = await imp('render.js');
      const B = await imp('board.js');
      const fakeCtx = { save(){}, restore(){}, measureText(s){ return { width: s.length * 9.5 }; } };
      const rpDefault = R.rowPlate();
      const rpMeasured = R.rowPlate(fakeCtx, 14, 'Bathhouse Row', true);
      // Climb graph checks (w2s5-clear-prom)
      const costShort = B.NODES[63].cost + B.NODES[64].cost + B.NODES[69].cost;
      const costPeak = B.NODES[65].cost + B.NODES[66].cost + B.NODES[67].cost + B.NODES[68].cost + B.NODES[69].cost;
      const hops62 = B.hops(62, B.TOWER, true);
      const hops6 = B.hops(6, B.TOWER, true);
      const from63r1 = B.reachable(63, 1, true).map(x => x.node);
      const from66r1 = B.reachable(66, 1, true).map(x => ({ node: x.node, info: B.climbInfo(66, x.node) }));
      const from62r2 = B.reachable(62, 2, true).map(x => ({ node: x.node, info: B.climbInfo(62, x.node) }));
      console.log(JSON.stringify({ rpDefault, rpMeasured, costShort, costPeak, hops62, hops6, from63r1, from66r1, from62r2 }));
    `);

    assert.deepEqual(r.rpDefault, [625, 365], 'rowPlate default picks clear open hillside (625,365)');
    assert.deepEqual(r.rpMeasured, [625, 365], 'rowPlate measured picks clear open hillside (625,365)');
    assert.equal(r.costShort, 5, 'Short Cut from 62 costs 5 movement points');
    assert.equal(r.costPeak, 5, 'Peak Trail from 62 costs 5 movement points');
    assert.equal(r.hops62, 5, 'hops(62, TOWER) === 5');
    assert.equal(r.hops6, 8, 'Recovery trailhead hops(6, TOWER) === 8');
    assert.deepEqual(r.from63r1, [62], 'Rolling 1 at 63 returns only to 62');
    const c67 = r.from66r1.find(x => x.node === 67);
    const c65 = r.from66r1.find(x => x.node === 65);
    assert.ok(c67 && c65, 'Rolling 1 at 66 offers both 67 and 65');
    assert.equal(c67.info.dir, 'up'); assert.equal(c67.info.rem, 2);
    assert.equal(c65.info.dir, 'down'); assert.equal(c65.info.rem, 4);
    const c63 = r.from62r2.find(x => x.node === 63);
    const c66 = r.from62r2.find(x => x.node === 66);
    assert.equal(c63.info.rem, 3); assert.equal(c66.info.rem, 3);
  }),

  {
    name: 'W2-S3-03 Row plate, leader, climb cues, fallback non-reward Tower endpoint, credits, and Tower deck framing',
    reducedMotion: true,
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const all4 = ['Places & Landmarks', 'History', 'Sports', 'People'];
      const curGeo = JSON.parse(fs.readFileSync(REPO + '/data/board-geo.json', 'utf8'));

      const sampleBoardPx = (wx, wy, rHalf = 2) => page.evaluate(([x, y, rh]) => {
        const c = document.querySelector('#stage canvas');
        const r = c.getBoundingClientRect();
        const s = Math.min(r.width / 1000, r.height / 850.94) * 0.985;
        const sx = Math.round((x - 500) * s + r.width / 2) * (c.width / r.width);
        const sy = Math.round((y - 425.47) * s + r.height / 2) * (c.height / r.height);
        const sz = rh * 2 + 1;
        const k = document.createElement('canvas'); k.width = sz; k.height = sz;
        const g = k.getContext('2d'); g.drawImage(c, sx - rh, sy - rh, sz, sz, 0, 0, sz, sz);
        const d = g.getImageData(0, 0, sz, sz).data;
        let rr = 0, gg = 0, bb = 0, n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
        return [Math.round(rr / n), Math.round(gg / n), Math.round(bb / n)];
      }, [wx, wy, rHalf]);

      const colorDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');

        // 1. Approach 6 -> 60 -> 61 -> 62: check Row plate & leader clearance against all nodes, edges, Hospital & trailGate.
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 6, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 1); // highlights 60 (and 5, 7)
        await t.waitIdle(12000); await t.waitFrames(3);

        const geo = await t.game('act', 'geo');
        const plates = geo.plates || [];
        const rowP = plates.find(p => p.key === 'row');
        const credP = plates.find(p => p.key === 'credits');
        t.expect(!!rowP && !!rowP.leader, `art=${art}: Bathhouse Row plate & leader recorded`);
        t.expect(!!credP, `art=${art}: credits plate recorded`);

        const rowRect = { left: rowP.x - rowP.w / 2 - 5, right: rowP.x + rowP.w / 2 + 5, top: rowP.y - rowP.h / 2 - 3, bottom: rowP.y + rowP.h / 2 + 3 };
        for (const n of geo.nodes) {
          const nr = { left: n.x - n.r, right: n.x + n.r, top: n.y - n.r * geo.squash, bottom: n.y + n.r * geo.squash };
          t.expect(!hitRect(rowRect, nr), `art=${art}: Row scroll clears node ${n.id}`);
        }
        const [[lx1, ly1], [lx2, ly2]] = rowP.leader;
        // Leader must stay strictly west of Army & Navy Hospital left wall (x <= 570) and clear Node 60, Node 61, edge (6,60), and 6->60 trail gate.
        t.expect(lx1 <= 570 && lx2 <= 570, `art=${art}: Row leader clears Army & Navy Hospital west wall (${lx1},${ly1})->(${lx2},${ly2})`);
        const n60 = geo.nodes[60], n61 = geo.nodes[61];
        t.expect(segPtDist(n60.x, n60.y, lx1, ly1, lx2, ly2) > n60.r + 10, `art=${art}: Row leader clears Node 60`);
        t.expect(segPtDist(n61.x, n61.y, lx1, ly1, lx2, ly2) > n61.r + 10, `art=${art}: Row leader clears Node 61`);
        const gatePt = curGeo.edges.find(e => (e.a === 6 && e.b === 60) || (e.a === 60 && e.b === 6)).pts[4];
        t.expect(segPtDist(gatePt[0], gatePt[1], lx1, ly1, lx2, ly2) > 8.2 + 6, `art=${art}: Row leader clears 6->60 trail gate`);

        // Credits vs #btn-zoom and compass clearance in Fit mode
        const credCheck = await page.evaluate(({ cp, comp }) => {
          const z = document.querySelector('#btn-zoom').getBoundingClientRect();
          const st = document.querySelector('#stage').getBoundingClientRect();
          const s = Math.min(st.width / 1000, st.height / 850.94) * 0.985;
          const cl = st.left + st.width / 2 + (cp.x - cp.w / 2 - 500) * s;
          const cr = st.left + st.width / 2 + (cp.x + cp.w / 2 - 500) * s;
          const ct = st.top + st.height / 2 + (cp.y - cp.h / 2 - 425.47) * s;
          const cb = st.top + st.height / 2 + (cp.y + cp.h / 2 - 425.47) * s;
          const hitZoom = z.left < cr - 0.5 && z.right > cl + 0.5 && z.top < cb - 0.5 && z.bottom > ct + 0.5;
          const hitCompass = (comp[0] + 28) > (cp.x - cp.w / 2) && (comp[0] - 28) < (cp.x + cp.w / 2) && (comp[1] + 28) > (cp.y - cp.h / 2) && (comp[1] - 28) < (cp.y + cp.h / 2);
          return { hitZoom, hitCompass };
        }, { cp: credP, comp: curGeo.slots.compass });
        t.equal(credCheck.hitZoom, false, `art=${art}: credits strip clears #btn-zoom`);
        t.equal(credCheck.hitCompass, false, `art=${art}: credits strip clears compass`);

        // 2. Fallback (?art=0) distinct non-reward Mountain Tower silhouette & plinth verification
        if (!art) {
          // Sample tower lattice shaft (318, 198) and observation deck (318, 173) against nearby open sky (270, 198)
          const sky = await sampleBoardPx(270, 198, 2);
          const deck = await sampleBoardPx(318, 173, 2);
          const shaft = await sampleBoardPx(318, 198, 3);
          t.expect(colorDist(deck, sky) > 18, `fallback vector Tower deck renders visibly against sky (sky=${sky} deck=${deck})`);
          t.expect(colorDist(shaft, sky) > 10, `fallback vector Tower lattice shaft renders visibly against sky (sky=${sky} shaft=${shaft})`);

          // Verify dark fallback also shows vector Tower clearly
          await t.game('setState', { settings: { theme: 'dark' } });
          await waitFor(t, s => s.ui.theme === 'dark', 4000, 'dark theme');
          await t.waitIdle(12000); await t.waitFrames(3);
          const skyN = await sampleBoardPx(270, 198, 2);
          const deckN = await sampleBoardPx(318, 173, 2);
          t.expect(colorDist(deckN, skyN) > 35, `fallback Night Tower deck glows warmly against dark sky (sky=${skyN} deck=${deckN})`);
          await t.game('setState', { settings: { theme: 'light' } });
          await waitFor(t, s => s.ui.theme === 'light', 4000, 'light theme');
        }

        // 3. Climb route choices at 62, 63, 66 and Summit recovery at 6 (w2s5-clear-prom)
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 62, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 2);
        await t.waitIdle(12000); await t.waitFrames(2);
        const rows62 = await page.locator('#panel .dest').allInnerTexts();
        t.expect(rows62.some(x => /Short Cut/i.test(x) && /3 movement points left/i.test(x)), `art=${art}: fork roll 2 Short Cut shows 3 pts left`);
        t.expect(rows62.some(x => /Peak Trail/i.test(x) && /3 movement points left/i.test(x)), `art=${art}: fork roll 2 Peak Trail shows 3 pts left`);

        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 63, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 1);
        await t.waitIdle(12000); await t.waitFrames(2);
        const rows63 = await page.locator('#panel .dest').allInnerTexts();
        t.equal(rows63.length, 1, `art=${art}: roll 1 at 63 has sole destination 62`);
        t.expect(/Trail fork/i.test(rows63[0]) && /Return/i.test(rows63[0]) && /5 movement points left/i.test(rows63[0]), `art=${art}: roll 1 at 63 returns to 62 with 5 pts left`);

        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 66, stamps: all4, tickets: 6 }] } });
        await t.game('act', 'roll', 1);
        await t.waitIdle(12000); await t.waitFrames(2);
        const rows66 = await page.locator('#panel .dest').allInnerTexts();
        t.expect(rows66.some(x => /Uphill/i.test(x) && /2 movement points left/i.test(x)), `art=${art}: roll 1 at 66 uphill to 67 distinct`);
        t.expect(rows66.some(x => /Return/i.test(x) && /4 movement points left/i.test(x)), `art=${art}: roll 1 at 66 return to 65 distinct`);

        // 4. Painted mode: verify Tower deck framing (object-position: 50% 6%) on .here (desktop), Summit .mbanner, and Win .win-art (w6s4-print-and-deck)
        if (art) {
          if (!phone) {
            const herePos = await page.evaluate(() => {
              const im = document.querySelector('.here img[data-art="land-tower"]');
              return im ? getComputedStyle(im).objectPosition : null;
            });
            t.equal(herePos, '50% 6%', 'desktop mountain .here Tower strip anchored on observation deck (50% 6%)');
          }

          // Arrive at Tower via real 68 -> 69 move (Summit vane)
          await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: all4, tickets: 6 }] } });
          await t.game('act', 'roll', 1);
          await waitFor(t, s => s.trail.phase === 'choose', 4000, 'choose 69');
          await t.game('act', 'choose', 69);
          await t.game('act', 'finishAnim');
          await waitFor(t, s => s.trail.phase === 'summit', 4000, 'summit vane');
          await page.waitForSelector('.mbanner img[data-art="land-tower"]');
          const vanePos = await page.evaluate(() => getComputedStyle(document.querySelector('.mbanner img[data-art="land-tower"]')).objectPosition);
          t.equal(vanePos, '50% 6%', 'Summit .mbanner Tower strip anchored on observation deck (50% 6%)');

          // Answer Summit wrongly -> verify recovery at Node 6 indicates 8 movement points left
          await t.game('act', 'continue');
          await waitFor(t, s => s.trail.phase === 'question', 4000, 'summit question');
          await t.game('act', 'answer', 'wrong');
          await waitFor(t, s => s.trail.phase === 'feedback', 4000, 'summit feedback');
          await t.game('act', 'continue');
          await t.game('act', 'finishAnim');
          await waitFor(t, s => s.trail.players[0].node === 6 && s.trail.phase === 'roll', 6000, 'return to node 6');
          const objText = await page.locator('#panel .objective').innerText();
          t.expect(/8 movement points/i.test(objText), `Summit miss recovery at 6 shows 8 movement points left: ${objText}`);

          // Win screen -> verify .win-art Tower strip anchored on observation deck
          await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: all4, tickets: 6 }] } });
          await t.game('act', 'roll', 1);
          await waitFor(t, s => s.trail.phase === 'choose', 4000, 'choose 69 win');
          await t.game('act', 'choose', 69);
          await t.game('act', 'finishAnim');
          await waitFor(t, s => s.trail.phase === 'summit', 4000, 'summit vane win');
          await t.game('act', 'continue');
          await waitFor(t, s => s.trail.phase === 'question', 4000, 'summit question win');
          await t.game('act', 'answer', 'correct');
          await waitFor(t, s => s.trail.phase === 'feedback', 4000, 'summit win feedback');
          await t.game('act', 'continue');
          await waitFor(t, s => s.scene === 'win', 6000, 'win scene');
          await page.waitForSelector('.win-art img[data-art="land-tower"]');
          const winPos = await page.evaluate(() => getComputedStyle(document.querySelector('.win-art img[data-art="land-tower"]')).objectPosition);
          t.equal(winPos, '50% 6%', 'Win .win-art Tower strip anchored on observation deck (50% 6%)');
        }
      }
    },
  },
];
