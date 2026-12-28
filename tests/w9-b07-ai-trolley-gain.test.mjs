// WF-7 Wave 9 Batch W9-B07 regression test for W6-S3-03 (CD-WF6-25):
// AI Trolley fallback preserves p.tickets >= 5 && G.rng.next() < 0.3 evaluation order so Start
// seed-1 Medium AI (5 tickets, 0 stamps) still consumes its exact single RNG draw (1831565814)
// and rolls 1, while requiring && gain > 0 so AI executes 0 negative-gain trolley rides across
// Start-node probes and 200-game Medium mirror & Easy-vs-Medium batches with trolley >= 0.5/game.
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
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 180000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

const runSim = (script, args) => {
  const r = spawnSync(process.execPath, ['tools/' + script, ...args], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
  if (r.status !== 0) throw new Error(`${script} failed (exit ${r.status}): ${r.stderr.slice(0, 800)}`);
  return r.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
};

export const tests = [
  node('W6-S3-03 ai_trolley_fallback_positive_gain_preserving_seed1: 0 negative-gain rides across Start probes & 200-game batches while preserving seed-1 1-draw roll path', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      function probeStart(level, seed, stamps = [], tickets = 5) {
        q = []; now = 0; G.rng = makeRng(7);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => cb();
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level }, { kind: 'human' }], target: 6 });
        Game.stopAI();
        const t = G.state.trail, p = t.players[0];
        p.node = 0; p.stamps = stamps.slice(); p.tickets = tickets; p.lap = 0;
        t.phase = 'roll'; t.roll = null; t.dests = [];
        G.rng = makeRng(seed);
        Game.aiMaybe();
        const plan = Game.pendingPlan();
        const rngAfterDecide = G.rng.state;
        let rolledFace = null;
        if (plan?.kind === 'roll' && q.length) {
          q.shift().fn();
          rolledFace = t.roll;
        }
        Game.stopAI();
        return { kind: plan?.kind ?? null, target: plan?.target ?? null, rngAfterDecide, rolledFace };
      }

      // 1. Seed-1 contract (CD-WF6-25): exact single RNG draw to 1831565814 and rolls 1
      const seed1 = probeStart('medium', 1, [], 5);
      // 2. Seed 1831565814 (next() = 0.002736 < 0.3) at Start with 0 stamps (all stops gain <= 0): must NOT ride trolley
      const seed1831NoStamps = probeStart('medium', 1831565814, [], 5);
      // 3. Seed 1831565814 at Start with ['History'] (Arlington held, gain = 2 > 0): discretionary trolley rides to positive-gain stop
      const seed1831PosGain = probeStart('medium', 1831565814, ['History'], 5);
      // 4. Sweep 50 seeds where rng.next() < 0.3 at Start (0 stamps) for both Easy and Medium
      let startNegRides = 0, checkedLowSeeds = 0;
      for (let s = 1; checkedLowSeeds < 50 && s < 2000; s++) {
        if (makeRng(s).next() < 0.3) {
          checkedLowSeeds++;
          for (const lvl of ['easy', 'medium']) {
            if (probeStart(lvl, s, [], 5).kind === 'trolley') startNegRides++;
          }
        }
      }

      // 5. 200-game batches for Medium mirror and Easy vs Medium measuring total & negative-gain trolley rides
      function measureBatch(seats) {
        let rides = 0, negRides = 0, done = 0;
        for (let i = 0; i < 200; i++) {
          q = []; now = 0; G.rng = makeRng(1000 + i);
          G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
          G.hooks.moveToken = (p, pth, cb) => cb();
          G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
          Game.newTrail({ players: seats.map((l) => ({ kind: 'ai', level: l })), target: 6 });
          let guard = 0, seenKey = '';
          while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
            q.sort((a, b) => a.t - b.t || a.id - b.id);
            const next = q.shift(); if (!next) break; now = next.t;
            const tr = G.state.trail;
            if (tr.phase === 'roll') {
              const key = tr.round + ':' + tr.turn;
              if (key !== seenKey) {
                seenKey = key;
                const plan = Game.pendingPlan();
                if (plan?.kind === 'trolley' && plan.target != null) {
                  const p = tr.players[tr.turn];
                  const gain = Game.goalHops(p, p.node) - Game.goalHops(p, plan.target);
                  rides++;
                  if (gain <= 0) negRides++;
                }
              }
            }
            next.fn();
            if (tr.round > 400) break;
          }
          if (G.state.trail.phase === 'over') done++;
        }
        return { done, rides, negRides, perGame: +(rides / done).toFixed(2) };
      }

      const medMir = measureBatch(['medium', 'medium']);
      const easyMed = measureBatch(['easy', 'medium']);
      console.log(JSON.stringify({ seed1, seed1831NoStamps, seed1831PosGain, checkedLowSeeds, startNegRides, medMir, easyMed }));
    `);

    assert.equal(r.seed1.kind, 'roll', 'seed-1 Medium AI at Start decides roll');
    assert.equal(r.seed1.rngAfterDecide, 1831565814, 'seed-1 Medium AI consumes exact single RNG draw to 1831565814 (CD-WF6-25)');
    assert.equal(r.seed1.rolledFace, 1, 'seed-1 Medium AI rolls 1 (CD-WF6-25)');

    assert.equal(r.seed1831NoStamps.kind, 'roll', 'seed 1831565814 at Start with 0 stamps does NOT ride away to negative-gain stop');
    assert.equal(r.seed1831PosGain.kind, 'trolley', 'seed 1831565814 at Start with History stamp takes positive-gain discretionary trolley');
    assert.equal(r.checkedLowSeeds, 50, 'swept 50 low-draw (<0.3) seeds');
    assert.equal(r.startNegRides, 0, `0 negative-gain trolley rides from Start across 100 Easy/Medium low-draw probes (got ${r.startNegRides})`);

    assert.equal(r.medMir.done, 200, '200 Medium mirror games completed');
    assert.equal(r.medMir.negRides, 0, `0 negative-gain trolley rides in 200 Medium mirror games (got ${r.medMir.negRides}/${r.medMir.rides})`);
    assert.ok(r.medMir.perGame >= 0.5, `Medium mirror trolley utilization >= 0.5/game (got ${r.medMir.perGame})`);

    assert.equal(r.easyMed.done, 200, '200 Easy-vs-Medium games completed');
    assert.equal(r.easyMed.negRides, 0, `0 negative-gain trolley rides in 200 Easy-vs-Medium games (got ${r.easyMed.negRides}/${r.easyMed.rides})`);
    assert.ok(r.easyMed.perGame >= 0.5, `Easy-vs-Medium trolley utilization >= 0.5/game (got ${r.easyMed.perGame})`);
  }),

  node('W6-S3-03 npm run sim trolley >= 0.5/game and 0 warnings across 24/24 guardrails', () => {
    const econRows = runSim('econ-sim.mjs', ['200', '1,6,8', '--check']);
    const leadRows = runSim('lead-sim.mjs', ['400', '2p', '--check']);
    let pass = 0;
    for (const row of econRows) {
      assert.equal(row.stalled, 0, `${row.label}: 0 stalls`);
      assert.equal(row.guardrails.fail, 0, `${row.label}: 0 fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label}: 0 warnings (${JSON.stringify(row.guardrails.checks.filter((c) => c.status !== 'pass'))})`);
      assert.ok(row.per_game.trolley >= 0.5, `${row.label}: trolley ${row.per_game.trolley} >= 0.5/game`);
      pass += row.guardrails.pass;
    }
    for (const row of leadRows) {
      assert.equal(row.stalled, 0, `${row.label}: 0 stalls`);
      assert.equal(row.guardrails.fail, 0, `${row.label}: 0 fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label}: 0 warnings`);
      pass += row.guardrails.pass;
    }
    assert.equal(pass, 24, `24/24 npm run sim guardrails pass (got ${pass})`);
  }),
];
