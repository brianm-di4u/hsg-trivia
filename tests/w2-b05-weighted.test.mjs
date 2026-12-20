// WF-7 Wave 2 Batch W2-B05 regression tests for W1-S2-11 (merged W1-S4-08, W6-S3-08):
// Weighted Dijkstra shortest-cost relaxation in board.js hops(), respecting spur eligibility,
// keeping exact-roll reachable() intact, and preventing qualified AI from retreating at 61/62.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { phase, soloGame } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];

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
  node('W1-S2-11 weighted-peak-trail & s4-weighted-fork: all 70x70 hops() match independent Bellman-Ford oracle at both eligibilities', () => {
    const r = inNode(`
      const B = await imp('board.js');
      const G = await imp('game.js');
      const N = B.NODES.length;
      // Independent Bellman-Ford weighted shortest-path reference over entering-node costs.
      function oracle(from, eligible) {
        const d = Array(N).fill(99);
        d[from] = 0;
        for (let iter = 0; iter < N - 1; iter++) {
          let changed = false;
          for (let u = 0; u < N; u++) {
            if (d[u] >= 99) continue;
            for (const v of B.ADJ[u]) {
              if (v === B.SPUR_ENTRY && u === B.TRAILHEAD && !eligible) continue;
              const cand = d[u] + B.NODES[v].cost;
              if (cand < d[v]) { d[v] = cand; changed = true; }
            }
          }
          if (!changed) break;
        }
        return d;
      }
      let mismatches = [];
      for (const el of [true, false]) {
        for (let u = 0; u < N; u++) {
          const ref = oracle(u, el);
          for (let v = 0; v < N; v++) {
            const got = B.hops(u, v, el);
            if (got !== ref[v]) mismatches.push({ el, u, v, got, want: ref[v] });
          }
        }
      }
      // Key spur distances to Tower (69)
      const spurToTower = Object.fromEntries([6, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69].map((id) => [id, B.hops(id, B.TOWER, true)]));
      const lockedTower = B.hops(6, B.TOWER, false);
      const lockedReach = B.reachable(6, 1, false).map((x) => x.node);
      const from65Roll4 = B.reachable(65, 4, true);
      const path65To69 = from65Roll4.find((x) => x.node === B.TOWER)?.path || null;
      const from62Roll1 = B.reachable(62, 1, true).map((x) => x.node).sort((a, b) => a - b);
      const from62Roll2 = B.reachable(62, 2, true).map((x) => x.node).sort((a, b) => a - b);
      const from63Roll1 = B.reachable(63, 1, true).map((x) => x.node).sort((a, b) => a - b);
      const from66Roll1 = B.reachable(66, 1, true).map((x) => x.node).sort((a, b) => a - b);
      const shortCutCosts = [B.NODES[63].cost, B.NODES[64].cost];

      // Seeded AI choice checks via scoreDest and rollOptions
      G.G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
      G.newTrail({ players: [{ kind: 'ai', level: 'medium' }], target: 4 });
      const p = G.G.state.trail.players[0];
      p.stamps = ['Places & Landmarks', 'History', 'Sports', 'People'];
      p.node = 61;
      const opt61r2 = G.rollOptions(p, 2).map((x) => ({ node: x.node, score: G.scoreDest(p, x.node) }));
      p.node = 62;
      const opt62r1 = G.rollOptions(p, 1).map((x) => ({ node: x.node, score: G.scoreDest(p, x.node) }));
      console.log(JSON.stringify({
        nodeCount: N, mismatches, spurToTower, lockedTower, lockedReach,
        path65To69, from62Roll1, from62Roll2, from63Roll1, from66Roll1, shortCutCosts,
        opt61r2, opt62r1,
      }));
    `);
    assert.equal(r.nodeCount, 70, 'all 70 nodes preserved');
    assert.deepEqual(r.mismatches, [], 'zero mismatches vs independent Bellman-Ford oracle across 9,800 pairs');
    assert.deepEqual(r.spurToTower, { 6: 8, 60: 7, 61: 6, 62: 5, 63: 3, 64: 1, 65: 4, 66: 3, 67: 2, 68: 1, 69: 0 });
    assert.equal(r.lockedTower, 99, 'Tower inaccessible when ineligible');
    assert.ok(!r.lockedReach.includes(60), 'unqualified traveler cannot enter spur node 60');
    assert.deepEqual(r.path65To69, [65, 66, 67, 68, 69], 'four from 65 reaches Tower via 66, 67, 68, 69');
    assert.deepEqual(r.from62Roll1, [61, 65], 'roll 1 from 62 reaches 61 and 65 (not steep 63)');
    assert.deepEqual(r.from62Roll2, [60, 63, 66], 'roll 2 from 62 reaches 60, 63, 66');
    assert.deepEqual(r.from63Roll1, [62], 'roll 1 from 63 forces retreat to 62');
    assert.deepEqual(r.from66Roll1, [65, 67], 'roll 1 from 66 permits 65 or 67');
    assert.deepEqual(r.shortCutCosts, [2, 2], 'Short Cut spaces still cost 2 each');
    assert.equal(r.opt61r2[0].node, 65, 'at 61 rolling 2, eligible Medium AI prefers 65 over 6: ' + JSON.stringify(r.opt61r2));
    assert.equal(r.opt62r1[0].node, 65, 'at 62 rolling 1, eligible Medium AI prefers 65 over 61: ' + JSON.stringify(r.opt62r1));
  }),

  {
    name: 'W1-S2-11 browser trace: eligible Medium AI at 61 on 2 and 62 on 1 prefers Peak Trail 65 over retreating',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, {
        seed: 7,
        target: 4,
        players: [{ kind: 'ai', level: 'medium' }, { kind: 'human' }],
        settings: { motion: 'reduced', seenCoach: true, aiSpeed: 'fast', timer: 0 },
      });
      await t.game('act', 'stopAI');

      // Case 1: qualified Medium AI at 61 rolls 2 -> dests ordered best-first must put 65 ahead of 6.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 61, stamps: ALL.slice(0, 4) }] },
      });
      await t.game('act', 'stopAI');
      await t.game('act', 'roll', 2);
      const s61 = await phase(t, 'choose');
      await t.game('act', 'stopAI');
      t.expect(s61.trail.dests.includes(65) && s61.trail.dests.includes(6), 'both 65 and 6 offered at 61 on roll 2: ' + JSON.stringify(s61.trail.dests));
      t.equal(s61.trail.dests[0], 65, 'Medium AI ranks 65 ahead of 6 at 61 on roll 2: ' + JSON.stringify(s61.trail.dests));

      // Case 2: qualified Medium AI at 62 rolls 1 -> dests ordered best-first must put 65 ahead of 61.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4) }] },
      });
      await t.game('act', 'stopAI');
      await t.game('act', 'roll', 1);
      const s62 = await phase(t, 'choose');
      await t.game('act', 'stopAI');
      t.expect(s62.trail.dests.includes(65) && s62.trail.dests.includes(61), 'both 65 and 61 offered at 62 on roll 1: ' + JSON.stringify(s62.trail.dests));
      t.equal(s62.trail.dests[0], 65, 'Medium AI ranks 65 ahead of 61 at 62 on roll 1: ' + JSON.stringify(s62.trail.dests));

      // Case 3: qualified Medium AI at 65 rolls 4 -> Tower 69 is reached via 65->66->67->68->69 and ranked first.
      await t.game('setState', {
        trail: { turn: 0, phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 65, stamps: ALL.slice(0, 4) }] },
      });
      await t.game('act', 'stopAI');
      await t.game('act', 'roll', 4);
      const s65 = await phase(t, 'choose');
      await t.game('act', 'stopAI');
      t.equal(s65.trail.dests[0], 69, 'Medium AI ranks Tower 69 first from 65 on roll 4');
      t.equal(s65.trail.destPaths[0], [65, 66, 67, 68, 69], 'path from 65 on roll 4 traverses 66, 67, 68, 69');

      // Case 4: unqualified traveler at 6 rolling 1 cannot enter spur 60.
      await t.game('setState', {
        trail: { turn: 1, phase: 'roll', roll: null, dests: [], rerolled: false, players: [{}, { node: 6, stamps: ALL.slice(0, 3) }] },
      });
      await t.game('act', 'roll', 1);
      const s6 = await phase(t, 'choose');
      t.expect(!s6.trail.dests.includes(60), 'unqualified human at 6 cannot enter 60: ' + JSON.stringify(s6.trail.dests));
    },
  },
];
