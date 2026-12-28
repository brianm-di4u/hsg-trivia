// WF-7 Wave 9 Batch W9-B07 regression test for W6-S3-01 (LEGACY-CD-WF1-02):
// reachable() minimizes consumed movement cost (tie-breaking on fewer hops) so roll-6 Mountain Tower
// arrivals from Short Cut (63) and Peak Trail (65) take strictly uphill paths [63,64,69] and
// [65,66,67,68,69] without detouring downhill through Trail fork (62), while keeping all 70 node
// indices and reachable destination sets identical across nodes 0-69 x rolls 1-6.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { H1, phase, soloGame, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W9_B07_PROOF_DIR || '';
const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-01 tower_roll6_direct_uphill_path (node): reachable() minimizes usedCost across all 70 nodes x rolls 1-6 with identical destination sets and 0 downhill Tower arrivals in 400 games', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const B = await imp('board.js');
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      // Independent oracle computing all legal simple paths and checking exact destination sets & optimal cost/hops.
      function oracle(from, steps, eligible) {
        const best = new Map();
        const path = [from], seen = new Set([from]);
        (function dfs(n, left) {
          for (const nb of B.ADJ[n]) {
            if (seen.has(nb) || (nb === B.SPUR_ENTRY && n === B.TRAILHEAD && !eligible)) continue;
            const c = B.NODES[nb].cost;
            if (c > left) continue;
            path.push(nb); seen.add(nb);
            if (nb === B.TOWER || left - c === 0) {
              const u = steps - (left - c);
              const cur = best.get(nb);
              if (!cur || u < cur.u || (u === cur.u && path.length < cur.len)) best.set(nb, { u, len: path.length });
            } else dfs(nb, left - c);
            path.pop(); seen.delete(nb);
          }
        })(from, steps);
        return best;
      }

      let setMismatches = 0, costMismatches = [], hopMismatches = [];
      for (const el of [false, true]) {
        for (let from = 0; from < B.NODES.length; from++) {
          for (let steps = 1; steps <= 6; steps++) {
            const got = B.reachable(from, steps, el);
            const ref = oracle(from, steps, el);
            const gotSet = got.map((x) => x.node).sort((a, b) => a - b).join(',');
            const refSet = [...ref.keys()].sort((a, b) => a - b).join(',');
            if (gotSet !== refSet) setMismatches++;
            for (const item of got) {
              const u = item.path.slice(1).reduce((s, id) => s + B.NODES[id].cost, 0);
              const want = ref.get(item.node);
              if (u !== want.u) costMismatches.push({ from, steps, el, dest: item.node, gotCost: u, wantCost: want.u, path: item.path });
              else if (item.path.length !== want.len) hopMismatches.push({ from, steps, el, dest: item.node, gotLen: item.path.length, wantLen: want.len, path: item.path });
            }
          }
        }
      }

      const p63r6 = B.reachable(63, 6, true).find((x) => x.node === B.TOWER)?.path || null;
      const p65r6 = B.reachable(65, 6, true).find((x) => x.node === B.TOWER)?.path || null;
      const p62r5 = B.reachable(62, 5, true).find((x) => x.node === B.TOWER)?.path || null;

      // 400 simulated 2p Medium games checking 0 downhill Tower arrivals through Trail fork (62).
      let arrivals = 0, downhillDetours = 0;
      for (let i = 0; i < 400; i++) {
        q = []; now = 0; G.rng = makeRng(4000 + i);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        G.hooks.moveToken = (p, pth, cb) => {
          if (pth[pth.length - 1] === B.TOWER && pth.length > 1) {
            arrivals++;
            if ((pth[0] === 63 || pth[0] === 65) && pth.includes(62)) downhillDetours++;
          }
          cb();
        };
        Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }, { kind: 'ai', level: 'medium' }], target: 6 });
        let guard = 0;
        while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
          q.sort((a, b) => a.t - b.t || a.id - b.id);
          const next = q.shift(); if (!next) break; now = next.t;
          next.fn();
          if (G.state.trail.round > 400) break;
        }
      }

      console.log(JSON.stringify({
        nodeCount: B.NODES.length,
        setMismatches,
        costMismatches,
        hopMismatches,
        p63r6,
        p65r6,
        p62r5,
        arrivals,
        downhillDetours,
      }));
    `);

    assert.equal(r.nodeCount, 70, 'all 70 board nodes preserved (LEGACY-CD-WF1-02)');
    assert.equal(r.setMismatches, 0, 'identical reachable destination sets across all 70 nodes x rolls 1-6 x eligibilities');
    assert.deepEqual(r.costMismatches, [], 'all reachable paths achieve minimum consumed movement cost');
    assert.deepEqual(r.hopMismatches, [], 'all reachable paths achieve minimum hop count at equal cost');
    assert.deepEqual(r.p63r6, [63, 64, 69], 'Short Cut (63) roll 6 takes strictly uphill [63, 64, 69]');
    assert.deepEqual(r.p65r6, [65, 66, 67, 68, 69], 'Peak Trail (65) roll 6 takes strictly uphill [65, 66, 67, 68, 69]');
    assert.deepEqual(r.p62r5, [62, 63, 64, 69], 'Trail fork (62) roll 5 tie-breaks to fewer-hop Short Cut [62, 63, 64, 69]');
    assert.ok(r.arrivals > 400, `observed ${r.arrivals} Tower arrivals across 400 2p Medium games`);
    assert.equal(r.downhillDetours, 0, `0 downhill Tower detours through Trail fork (got ${r.downhillDetours}/${r.arrivals})`);
  }),

  {
    name: 'W6-S3-01 tower_roll6_direct_uphill_path (browser): roll 6 from Short Cut (63) and Peak Trail (65) previews and walks strictly uphill to Tower',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 91, target: 4, players: [H1], settings: { motion: 'full', seenCoach: true, sound: true, timer: 0 } });

      async function verifyClimb(fromNode, wantPath, forbiddenNodes, shotTag) {
        await t.game('setState', {
          trail: {
            phase: 'roll', roll: null, dests: [], rerolled: false,
            players: [{ node: fromNode, stamps: ALL.slice(0, 4), tickets: 5, ascentSteep: true, ascentPrep: true }],
          },
        });
        await t.game('act', 'roll', 6);
        const sChoose = await phase(t, 'choose');
        const towerIdx = sChoose.trail.dests.indexOf(69);
        t.expect(towerIdx >= 0, `node ${fromNode} roll 6 reaches Tower 69`);
        const towerPath = sChoose.trail.destPaths[towerIdx];
        t.equal(towerPath, wantPath, `node ${fromNode} roll 6 Tower path is strictly uphill ${JSON.stringify(wantPath)}`);

        // Focus/select Tower destination so canvas preview strokes the Tower path
        const delta = towerIdx - sChoose.trail.sel;
        if (delta !== 0) await t.game('act', 'selectDest', delta);
        await t.waitForStable(4000);
        if (PROOF_DIR) {
          fs.mkdirSync(PROOF_DIR, { recursive: true });
          await t.page.screenshot({ path: path.join(PROOF_DIR, `${shotTag}-${t.viewport}.png`) });
        }

        // Measure audio hop count and sample live tokenLayout() trajectory during full-motion walk to Tower 69.
        const geo0 = await t.game('act', 'geo');
        const hopsBefore = (await t.state()).audio.log.filter((c) => c.name === 'hop').length;
        await t.game('act', 'choose', 69);

        const samples = [];
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
          const st = await t.state();
          const toks = await t.game('act', 'tokenLayout');
          if (toks?.[0]) samples.push({ x: toks[0].x, y: toks[0].y });
          if (st.trail.phase === 'summit') break;
          await t.page.waitForTimeout(25);
        }
        const after = await phase(t, 'summit');
        const hopsAfter = after.audio.log.filter((c) => c.name === 'hop').length;
        const hopCount = hopsAfter - hopsBefore;
        t.equal(after.trail.players[0].node, 69, `arrived at Tower 69 from node ${fromNode}`);
        t.equal(hopCount, wantPath.length - 1, `node ${fromNode} roll 6 emitted exact ${wantPath.length - 1} uphill hops (got ${hopCount})`);
        t.expect(samples.length >= 2, `sampled ${samples.length} live pawn positions during walk`);
        for (const badId of forbiddenNodes) {
          const bn = geo0.nodes[badId];
          const minDist = samples.reduce((m, pt) => Math.min(m, Math.hypot(pt.x - bn.x, pt.y - bn.y)), Infinity);
          t.expect(minDist > 12, `pawn walking from ${fromNode} to 69 never backtracked through node ${badId} (minDist=${minDist.toFixed(1)} u)`);
        }
      }

      await verifyClimb(63, [63, 64, 69], [62, 65], 'w9b07-s301-node63-r6');
      await verifyClimb(65, [65, 66, 67, 68, 69], [62, 63], 'w9b07-s301-node65-r6');
    },
  },
];
