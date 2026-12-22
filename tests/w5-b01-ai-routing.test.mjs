// WF-7 Wave 5 Batch W5-B01 regression tests for W6-S3-01:
// AI goalHops() routing: 0% inverted vent decisions across all 4 directed vent edges (pre-eligible and eligible),
// eligible AI avoids unneeded landmark detours, picks shortest-goalHops Trolley/Warp destinations (with personaShift tie-breaker when !el),
// and preserves AI_ACC tiers unchanged.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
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
  node('W6-S3-01 ai_vent_ride_matches_goal_distance: 0% inverted AI vent decisions across all 4 directed vent edges (pre-eligible & eligible)', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const Board = await imp('board.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const ALL = Board.DISTRICTS.map((d) => d.cat);
      const EDGES = [[3, 30], [30, 3], [13, 47], [47, 13]];
      const SCENARIOS = [
        // Pre-eligible missing outer Lake Ouachita & Whittington Park (far from 3, close to 30)
        { name: 'pre-outer', target: 6, stamps: ALL.filter((c) => !['Nature & Lakes', 'Sports'].includes(c)).slice(0, 5) },
        // Pre-eligible missing downtown Quapaw Baths (close to 3, far from 30)
        { name: 'pre-inner', target: 6, stamps: ALL.filter((c) => c !== 'Places & Landmarks').slice(0, 5) },
        // Pre-eligible missing Happy Hollow (close to 47, far from 13)
        { name: 'pre-hollow', target: 6, stamps: ALL.filter((c) => c !== 'Legends & Oddities').slice(0, 5) },
        // Eligible on Day Trip (4/4)
        { name: 'eligible-4', target: 4, stamps: ALL.slice(0, 4) },
        // Eligible on Weekend (6/6)
        { name: 'eligible-6', target: 6, stamps: ALL.slice(0, 6) },
      ];

      const failures = [];
      let checked = 0;
      for (const level of ['medium', 'hard']) {
        for (const sc of SCENARIOS) {
          for (const [from, to] of EDGES) {
            q = []; now = 0;
            G.rng = makeRng(42);
            G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
            G.hooks.moveToken = (p, pth, cb) => { cb(); };
            G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
            Game.newTrail({ players: [{ kind: 'ai', level }], target: sc.target });
            Game.stopAI();
            const t = G.state.trail;
            const p = t.players[0];
            p.node = from;
            p.stamps = sc.stamps.slice();
            t.phase = 'vent';
            t.pending = { kind: 'vent', to, cold: Board.isColdSpring(from) };
            const dFrom = Game.goalHops(p, from);
            const dTo = Game.goalHops(p, to);
            const wantRide = dTo < dFrom;
            Game.aiMaybe();
            const plan = Game.pendingPlan();
            const next = q.shift();
            if (next) next.fn();
            const didRide = p.node === to;
            checked++;
            if (didRide !== wantRide) {
              failures.push({ level, sc: sc.name, from, to, dFrom, dTo, wantRide, didRide, plan });
            }
          }
        }
      }
      console.log(JSON.stringify({ checked, failures, acc: Game.AI_ACC }));
    `);
    assert.equal(r.checked, 40, 'checked all 40 level x scenario x directed vent edge combinations');
    assert.deepEqual(r.failures, [], '0% inverted vent decisions across all directed edges');
    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC remains untouched (LEGACY-CD-WF6-03)');
  }),

  node('W6-S3-01 eligible_ai_heads_to_tower_without_unneeded_detours: destination ranking, Trolley/Warp targeting, and 150-game simulation per target', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const Board = await imp('board.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      // 1. Eligible Day Trip (4/4) & Weekend (6/6) destination ranking: prefers step closer to Trailhead over unneeded landmark detour
      const ALL = Board.DISTRICTS.map((d) => d.cat);
      const rankChecks = [];
      for (const target of [4, 6]) {
        for (const level of ['medium', 'hard']) {
          q = []; now = 0; G.rng = makeRng(7);
          G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
          G.hooks.moveToken = (p, pth, cb) => { cb(); };
          G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
          Game.newTrail({ players: [{ kind: 'ai', level }], target });
          Game.stopAI();
          const p = G.state.trail.players[0];
          // Give stamps NOT including Bridge Street (node 11) or Whittington Park (node 39)
          p.stamps = ALL.filter((c) => !['Food & Culture', 'Sports'].includes(c)).slice(0, target);
          // Standing at node 10 (Malvern Ave, hops to Tower = 12): roll 1 reaches node 9 (hops=11, closer) and node 11 (uncollected Bridge Street landmark, hops=13, farther)
          p.node = 10;
          const opts10 = Game.rollOptions(p, 1).map((d) => d.node);
          // Standing at Oaklawn trolley (node 28, hops to Tower = 20): eligible AI takes Trolley to Start (node 0, hops = 14)
          p.node = 28; p.tickets = 5;
          G.state.trail.phase = 'roll';
          Game.aiMaybe();
          const trolleyPlan = Game.pendingPlan();
          // Eligible AI on Warp picks TRAILHEAD (node 6) over remaining uncollected landmarks
          Game.stopAI();
          p.node = 37;
          G.state.trail.phase = 'warp';
          G.state.trail.pending = { kind: 'warp', options: Game.warpOptions(p) };
          Game.aiMaybe();
          const warpPlan = Game.pendingPlan();
          rankChecks.push({ target, level, opts10First: opts10[0], trolleyPlan, warpTarget: warpPlan?.target });
        }
      }

      // 2. Pre-eligible Time Warp personaShift tie-breaker: Miss Promenade (strong: History, Places & Landmarks) picks a strong landmark over neutral/weak
      q = []; now = 0; G.rng = makeRng(9);
      G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
      G.hooks.moveToken = (p, pth, cb) => { cb(); };
      G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
      Game.newTrail({ players: [{ kind: 'ai', level: 'medium', persona: 'Miss Promenade' }], target: 6 });
      Game.stopAI();
      const pm = G.state.trail.players[0];
      pm.node = 37;
      pm.stamps = ['Places & Landmarks']; // History (Arlington node 21) is still missing and strong (+0.10)
      G.state.trail.phase = 'warp';
      G.state.trail.pending = { kind: 'warp', options: Game.warpOptions(pm) };
      Game.aiMaybe();
      const personaWarpNode = Game.pendingPlan()?.target;
      const personaWarpCat = Board.NODES[personaWarpNode]?.cat;

      // 3. 150 simulated games per target (4, 6, 8) verifying 0% inverted vents, near-zero unneeded landmark detours, and 100% eligible warps to Trailhead
      const sim = [];
      for (const target of [4, 6, 8]) {
        let ventN = 0, ventInv = 0, lmDetours = 0, elWarps = 0, elWarpsToTh = 0, done = 0;
        for (let i = 0; i < 150; i++) {
          q = []; now = 0; G.rng = makeRng(3000 + target * 500 + i);
          G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
          G.hooks.moveToken = (p, pth, cb) => { cb(); };
          G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
          Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }, { kind: 'ai', level: 'hard' }], target });
          let guard = 0;
          while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
            q.sort((a, b) => a.t - b.t || a.id - b.id);
            const n = q.shift(); if (!n) break; now = n.t;
            const tr = G.state.trail, p = tr.players[tr.turn], el = Board.stampCount(p) >= target;
            if (tr.phase === 'vent' && tr.pending) {
              const from = p.node, to = tr.pending.to;
              const dFrom = Game.goalHops(p, from), dTo = Game.goalHops(p, to);
              if (dTo !== dFrom) {
                ventN++;
                n.fn();
                if ((p.node === to) !== (dTo < dFrom)) ventInv++;
                if (tr.round > 400) break;
                continue;
              }
            }
            if (tr.phase === 'choose' && el) {
              const plan = Game.pendingPlan();
              if (plan?.stage === 'commit' && plan.target != null && Board.NODES[plan.target].type === 'landmark') {
                const others = tr.dests.map((d) => d.node).filter((id) => id !== plan.target);
                const minOther = others.length ? Math.min(...others.map((id) => Board.hops(id, Board.TOWER, true))) : 99;
                if (Board.hops(plan.target, Board.TOWER, true) > minOther) lmDetours++;
              }
            }
            if (tr.phase === 'warp' && el) {
              const plan = Game.pendingPlan();
              if (plan?.target != null) { elWarps++; if (plan.target === Board.TRAILHEAD) elWarpsToTh++; }
            }
            n.fn();
            if (tr.round > 400) break;
          }
          if (G.state.trail.phase === 'over') done++;
        }
        sim.push({ target, done, ventN, ventInv, lmDetoursPerGame: +(lmDetours / done).toFixed(3), elWarps, elWarpsToTh });
      }
      console.log(JSON.stringify({ rankChecks, personaWarpCat, sim }));
    `);
    for (const c of r.rankChecks) {
      assert.equal(c.opts10First, 9, `target ${c.target} ${c.level}: steps closer to Trailhead (9) over unneeded landmark (11)`);
      assert.equal(c.trolleyPlan?.kind, 'trolley', `target ${c.target} ${c.level}: eligible AI at Oaklawn trolley rides trolley`);
      assert.equal(c.trolleyPlan?.target, 0, `target ${c.target} ${c.level}: eligible AI rides trolley to Start (0)`);
      assert.equal(c.warpTarget, 6, `target ${c.target} ${c.level}: eligible AI warps to Grand Promenade trailhead (6)`);
    }
    assert.equal(r.personaWarpCat, 'History', 'Miss Promenade pre-eligible Time Warp prefers her strong category (History)');
    for (const s of r.sim) {
      assert.equal(s.done, 150, `target ${s.target}: all 150 simulated games completed`);
      assert.ok(s.ventN > 50, `target ${s.target}: exercised vent decisions (${s.ventN})`);
      assert.equal(s.ventInv, 0, `target ${s.target}: 0% inverted vent decisions`);
      assert.ok(s.lmDetoursPerGame <= 0.02, `target ${s.target}: unneeded post-target landmark detours near zero (${s.lmDetoursPerGame}/game)`);
      assert.equal(s.elWarpsToTh, s.elWarps, `target ${s.target}: 100% of eligible Medium/Hard warps choose Trailhead (${s.elWarpsToTh}/${s.elWarps})`);
    }
  }),
];
