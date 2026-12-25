// WF-7 Wave 6 Batch W6-B02 regression tests for W6-S4-01 (district-plates-clear-all-spaces):
// All eight district scroll plates resolve via measured plateRectClearance() (including rolled ends,
// cast shadow, and active choose-ring padding) so every district plate maintains >= 4 board units of
// clearance from all 70 static space medallions and road strokes, with zero inter-plate overlap,
// across Day, Night, and ?art=0 vector modes in idle, choose, and Trolley states, without modifying
// data/board-geo.json or Bathhouse Row's locked hillside placement.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const BASE_SHA = 'f5a5d2773dad5059d9a1585136c5cfa302daf803';
const DISTRICTS = ['row', 'bridge', 'central', 'oaklawn', 'lakes', 'ballfields', 'hollow', 'park'];
const GEO_JSON = JSON.parse(fs.readFileSync(path.join(REPO, 'data/board-geo.json'), 'utf8'));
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

function ptRectDist(px, py, cx, cy, hw, hh) {
  return Math.hypot(Math.max(0, Math.abs(px - cx) - hw), Math.max(0, Math.abs(py - cy) - hh));
}
function segRectDist(ax, ay, bx, by, cx, cy, hw, hh) {
  let minD = Math.min(ptRectDist(ax, ay, cx, cy, hw, hh), ptRectDist(bx, by, cx, cy, hw, hh));
  for (let i = 1; i < 16; i++) {
    const u = i / 16;
    minD = Math.min(minD, ptRectDist(ax + (bx - ax) * u, ay + (by - ay) * u, cx, cy, hw, hh));
  }
  return minD;
}
function plateGap(a, b) {
  const ahw = a.w / 2 + (a.key === 'credits' ? 2 : 5), ahh = a.h / 2 + (a.key === 'credits' ? 2 : 3);
  const bhw = b.w / 2 + (b.key === 'credits' ? 2 : 5), bhh = b.h / 2 + (b.key === 'credits' ? 2 : 3);
  const dx = Math.abs(a.x - b.x) - ahw - bhw;
  const dy = Math.abs(a.y - b.y) - ahh - bhh;
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
}

function auditDistrictPlates(geo) {
  const plates = geo.plates || [];
  const bw = geo.w, bh = geo.h;
  const issues = [];
  const summary = {};
  for (const key of DISTRICTS) {
    const p = plates.find((x) => x.key === key);
    if (!p) { issues.push(`missing district plate ${key}`); continue; }
    // Rolled scroll ends (+/-4.2 u + stroke) match render.js/main.js plateRects margins (mx=5, my=3).
    const hw = p.w / 2 + 5, hh = p.h / 2 + 3;
    const edgeClear = Math.min(p.x - hw - 12, bw - 12 - (p.x + hw), p.y - hh - 12, bh - 12 - (p.y + hh));
    let minNode = Infinity, minNodeId = -1;
    for (let i = 0; i < geo.nodes.length; i++) {
      const n = geo.nodes[i];
      const d = ptRectDist(n.x, n.y, p.x, p.y, hw, hh) - n.r;
      if (d < minNode) { minNode = d; minNodeId = n.id ?? i; }
    }
    let minRoad = Infinity, minRoadEdge = '';
    for (const e of GEO_JSON.edges || []) {
      const pts = e.pts || [];
      for (let i = 0; i < pts.length - 1; i++) {
        const d = segRectDist(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], p.x, p.y, hw, hh) - 5.5;
        if (d < minRoad) { minRoad = d; minRoadEdge = `${e.a}-${e.b}`; }
      }
    }
    let minPlate = Infinity, minPlateKey = '';
    for (const o of plates) {
      if (o === p) continue;
      const d = plateGap(p, o);
      if (d < minPlate) { minPlate = d; minPlateKey = o.key; }
    }
    summary[key] = {
      x: +p.x.toFixed(1), y: +p.y.toFixed(1), w: +p.w.toFixed(1), h: +p.h.toFixed(1),
      edge: +edgeClear.toFixed(2), node: +minNode.toFixed(2), nid: minNodeId,
      road: +minRoad.toFixed(2), re: minRoadEdge, plate: +minPlate.toFixed(2), pk: minPlateKey,
      hasLeader: Array.isArray(p.leader) && p.leader.length === 2,
    };
    if (edgeClear < 0) issues.push(`${key} outside print inset (${edgeClear.toFixed(2)}u)`);
    if (minNode < 4) issues.push(`${key} clears N${minNodeId} by ${minNode.toFixed(2)}u (< 4u)`);
    if (minRoad < 4) issues.push(`${key} clears road ${minRoadEdge} by ${minRoad.toFixed(2)}u (< 4u)`);
    if (minPlate < 0) issues.push(`${key} overlaps plate ${minPlateKey} by ${(-minPlate).toFixed(2)}u`);
  }
  return { issues, summary };
}

function findMarkPlateHits(geo) {
  const plates = geo.plateRects || [];
  const marks = geo.travelMarks || { tickets: [], checks: [] };
  const hits = [];
  for (const kind of ['tickets', 'checks']) {
    for (const m of marks[kind] || []) {
      const ml = m.x - m.r, mr = m.x + m.r, mt = m.y - m.r, mb = m.y + m.r;
      for (const p of plates) {
        const ox = Math.min(mr, p.r) - Math.max(ml, p.l);
        const oy = Math.min(mb, p.b) - Math.max(mt, p.t);
        if (ox > 0.5 && oy > 0.5) hits.push({ kind, id: m.id, plate: p.key, ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
      }
    }
  }
  return hits;
}

export const tests = [
  node('W6-S4-01 districtPlate & plateRectClearance resolve all 8 districts >= 4u clear of nodes, roads, and plates without moving board-geo nodes', () => {
    const baseGeo = JSON.parse(execFileSync('git', ['show', `${BASE_SHA}:data/board-geo.json`], { cwd: REPO, encoding: 'utf8' }));
    assert.deepEqual(GEO_JSON.nodes, baseGeo.nodes, 'all 70 board-geo.json nodes untouched vs baseline');
    assert.deepEqual(GEO_JSON.edges, baseGeo.edges, 'all board-geo.json edges untouched vs baseline');

    const res = inNode(`
      const R = await imp('render.js');
      const B = await imp('board.js');
      if (typeof R.districtPlate !== 'function' || typeof R.plateRectClearance !== 'function') {
        throw new Error('render.js must export districtPlate and plateRectClearance');
      }
      const realW = {
        'Bathhouse Row': 115, 'Bridge Street': 96, 'Central Avenue': 110, 'Oaklawn': 60,
        '2.0 mi south · moved closer': 104, 'The Lakes': 73, 'The Ballfields': 100,
        'Happy Hollow': 103, 'Park Avenue': 92,
      };
      const fakeCtx = { save(){}, restore(){}, measureText(s){ return { width: realW[s] ?? s.length * 8.2 }; } };
      const placed = [
        { x: 914.35, y: 651.69, hw: 68, hh: 19.7 },
        { x: 614, y: 696.08, hw: 85, hh: 19.7 },
        { x: 898.15, y: 231.01, hw: 76.5, hh: 19.7 },
        { x: 410.25, y: 187.76, hw: 87, hh: 19.7 },
        { x: 500, y: 829.9, hw: 488, hh: 13 },
        { x: 618, y: 68, hw: 178, hh: 54 },
        { x: 50, y: 800.9, hw: 30, hh: 30 },
      ];
      const out = {};
      for (const L of globalThis.BOARD_GEO.labels.filter((l) => l.kind === 'district')) {
        const solved = R.districtPlate(L.key, fakeCtx, L, true, placed);
        const cRoll = R.plateRectClearance(solved.x, solved.y, solved.w / 2 + 5, solved.h / 2 + 3, placed, 0);
        const cShadow = R.plateRectClearance(solved.x, solved.y, solved.w / 2 + 6, solved.h / 2 + 4, placed, 0);
        placed.push({ x: solved.x, y: solved.y, hw: solved.w / 2 + 6, hh: solved.h / 2 + 4 });
        out[L.key] = { x: solved.x, y: solved.y, w: solved.w, h: solved.h, cRoll: +cRoll.toFixed(2), cShadow: +cShadow.toFixed(2), anchor: solved.anchor };
      }
      console.log(JSON.stringify(out));
    `);
    assert.deepEqual([res.row.x, res.row.y], [625, 365], 'Bathhouse Row preserves locked [625, 365] anchor');
    for (const key of DISTRICTS) {
      assert.ok(res[key], `resolved ${key}`);
      assert.ok(res[key].cRoll >= 4, `${key} rolled-end clearance >= 4u (got ${res[key].cRoll})`);
      assert.ok(res[key].cShadow >= 4, `${key} cast-shadow clearance >= 4u (got ${res[key].cShadow})`);
    }
    for (const key of ['lakes', 'central', 'oaklawn']) {
      assert.ok(Array.isArray(res[key].anchor) && res[key].anchor.length === 2, `${key} retains hairline leader target`);
    }
  }),

  {
    name: 'W6-S4-01 district-plates-clear-all-spaces: all 8 district scroll plates keep >= 4u clearance across Day, Night, and ?art=0 in idle, choose, and Trolley states',
    viewports: ['desktop'],
    reducedMotion: true,
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];
      const shotDir = process.env.W6_B02_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      const modes = [
        { tag: 'day', art: true, theme: 'light' },
        { tag: 'night', art: true, theme: 'dark' },
        { tag: 'noart', art: false, theme: 'light' },
      ];

      for (const m of modes) {
        await page.goto(baseUrl + (m.art ? '' : '?art=0'));
        await page.waitForFunction(() => !!window.__game);
        await page.setViewportSize({ width: 1280, height: 800 });
        await soloGame(t, {
          players: [H1],
          target: 4,
          seed: 297,
          settings: { timer: 0, motion: 'reduced', theme: m.theme, sound: false, seenCoach: true },
        });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 10000, `${m.tag} ready`);
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        // Clear opening Departure toast so board sits at full idle height
        await t.game('act', 'roll', 1);
        await waitFor(t, (s) => s.trail?.phase === 'choose', 4000, `${m.tag} clear toast`);
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 0, stamps: [], tickets: 6 }] } });
        await waitFor(t, (s) => s.trail?.phase === 'roll', 4000, `${m.tag} idle roll`);
        await t.waitFrames(4);

        // 1. Idle board check
        const idleGeo = await t.game('act', 'geo');
        const idleAudit = auditDistrictPlates(idleGeo);
        t.equal(idleAudit.issues.length, 0, `${m.tag} idle: zero district plate clearance issues (${idleAudit.issues.join('; ')})`);
        for (const k of ['lakes', 'central', 'oaklawn']) {
          t.expect(idleAudit.summary[k]?.node >= 4 && idleAudit.summary[k]?.road >= 4, `${m.tag} idle ${k}: ${JSON.stringify(idleAudit.summary[k])}`);
          t.equal(idleAudit.summary[k]?.hasLeader, true, `${m.tag} idle ${k}: hairline leader recorded`);
        }
        if (shotDir) await page.screenshot({ path: path.join(shotDir, `w6b02-${m.tag}-idle-desktop.png`) });

        // 2. Choose state near The Lakes (from N31, roll 1 -> N32 Lake Ouachita) + Trolley (shows N28 Oaklawn choose ring)
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 31, stamps: [], tickets: 6 }] } });
        await t.game('act', 'roll', 1);
        await waitFor(t, (s) => s.trail?.phase === 'choose', 4000, `${m.tag} lakes choose`);
        await t.waitFrames(4);
        const lakesChooseGeo = await t.game('act', 'geo');
        const lakesAudit = auditDistrictPlates(lakesChooseGeo);
        t.equal(lakesAudit.issues.length, 0, `${m.tag} lakes-choose: zero plate issues (${lakesAudit.issues.join('; ')})`);
        t.equal(findMarkPlateHits(lakesChooseGeo).length, 0, `${m.tag} lakes-choose: zero mark-plate collisions`);
        if (shotDir && m.tag === 'day') await page.screenshot({ path: path.join(shotDir, `w6b02-${m.tag}-choose-lakes-desktop.png`) });

        // 3. Trolley state at Arlington Lawn (highlights N28 Oaklawn trolley stop, N41, N51)
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 0, stamps: [], tickets: 6 }] } });
        await waitFor(t, (s) => s.trail?.phase === 'roll', 4000, `${m.tag} roll at start`);
        await t.game('act', 'ui', 'trolley-open');
        await waitFor(t, (s) => s.ui.modal === 'trolley' && !!s.ui.travelPreview, 4000, `${m.tag} trolley open`);
        await t.waitFrames(4);
        const trolleyGeo = await t.game('act', 'geo');
        const trolleyAudit = auditDistrictPlates(trolleyGeo);
        t.equal(trolleyAudit.issues.length, 0, `${m.tag} trolley: zero plate issues (${trolleyAudit.issues.join('; ')})`);
        t.equal(findMarkPlateHits(trolleyGeo).length, 0, `${m.tag} trolley: zero mark-plate collisions`);
        if (shotDir) await page.screenshot({ path: path.join(shotDir, `w6b02-${m.tag}-trolley-desktop.png`) });
      }
    },
  },
];
