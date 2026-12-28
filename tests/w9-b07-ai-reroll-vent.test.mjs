// WF-7 Wave 9 Batch W9-B07 regression test for W6-S3-02 (LEGACY-CD-WF6-03, CD-WF6-29):
// scoreDest() evaluates positive-gain vents using partner goalHops(p, to), and decideAI() gates
// re-rolls on actual progress gain (re-rolling forced downhill retreats like 63->62 and weak <=2
// plain off-spur moves, never discarding strong >=4 advances, Tower, uncollected landmarks, or
// positive-gain vent shortcuts), while preserving AI_ACC, AI_SUMMIT_HINT_KEEP, and 24/24 sim guardrails.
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
  node('W6-S3-02 ai_reroll_respects_progress_and_shortcuts (unit + telemetry): Hard AI keeps 6-roll & 15-hop vent shortcut, re-rolls 63->62 retreat, and preserves AI_ACC/AI_SUMMIT_HINT_KEEP', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const B = await imp('board.js');
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;
      const ALL = B.DISTRICTS.map((d) => d.cat);

      function probe(target, setup) {
        q = []; now = 0; G.rng = makeRng(17);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => cb();
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level: 'hard' }, { kind: 'ai', level: 'medium' }], target });
        Game.stopAI();
        const t = G.state.trail, p = t.players[0];
        p.tickets = 6; t.rerolled = false;
        const face = setup(t, p);
        Game.roll(face);
        const plan = Game.pendingPlan();
        const best = t.dests[0]?.node ?? null;
        const score = best != null ? Game.scoreDest(p, best) : null;
        Game.stopAI();
        return { best, score, plan: plan?.kind ?? null, target: plan?.target ?? null };
      }

      // (A) Eligible Hard AI at Lake Ouachita (32) rolling 6 -> direct commit to node 26 (+6 progress)
      const caseA = probe(6, (t, p) => { p.stamps = ALL.slice(0, 6); p.node = 32; return 6; });
      // (B) Hard AI needing only Lake Ouachita at node 2 rolling 1 -> Display Spring vent (3, partner 30, +15 shortcut)
      const caseB = probe(8, (t, p) => { p.stamps = ALL.filter((c) => c !== 'Nature & Lakes'); p.node = 2; return 1; });
      // (C) Eligible Hard AI on Short Cut (63) rolling 1 -> forced retreat to Trail fork (62, -2 progress) triggers reroll
      const caseC = probe(6, (t, p) => { p.stamps = ALL.slice(0, 6); p.node = 63; return 1; });
      // Extra guards: direct Tower arrival (68 roll 1 -> 69), direct missing landmark (4 roll 1 -> 5), weak plain off-spur roll (32 roll 1 eligible -> reroll)
      const caseTower = probe(6, (t, p) => { p.stamps = ALL.slice(0, 6); p.node = 68; return 1; });
      const caseLandmark = probe(6, (t, p) => { p.stamps = []; p.node = 4; return 1; });
      const caseWeakOffSpur = probe(6, (t, p) => { p.stamps = ALL.slice(0, 6); p.node = 32; return 1; });

      // 150-game Hard mirror telemetry: zero wasted re-rolls on gain>=4 or positive vents; 100% funded 63->62 retreats re-rolled.
      let strongRerolls = 0, ventRerolls = 0, retreatOpp = 0, retreatRerolled = 0;
      for (let i = 0; i < 150; i++) {
        q = []; now = 0; G.rng = makeRng(6000 + i);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => cb();
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level: 'hard' }, { kind: 'ai', level: 'hard' }], target: 6 });
        let guard = 0, seenKey = '';
        while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
          q.sort((a, b) => a.t - b.t || a.id - b.id);
          const next = q.shift(); if (!next) break; now = next.t;
          const tr = G.state.trail;
          if (tr.phase === 'choose' && tr.dests.length) {
            const key = tr.round + ':' + tr.turn + ':' + tr.rollSeq + ':' + tr.rerolled;
            if (key !== seenKey) {
              seenKey = key;
              const p = tr.players[tr.turn];
              const best = tr.dests[0].node;
              const bn = B.NODES[best];
              const plan = Game.pendingPlan();
              const gain = Game.goalHops(p, p.node) - Game.goalHops(p, best);
              const funded = !tr.rerolled && p.tickets >= Game.rerollCost(p) + Game.ECON.AI_REROLL_KEEP;
              if (plan?.kind === 'reroll') {
                if (gain >= 4 && bn.type !== 'jury') strongRerolls++;
                if (bn.type === 'vent' && Game.goalHops(p, best) > Game.goalHops(p, B.ventPartner(best))) ventRerolls++;
              }
              if (funded && p.node === 63 && best === 62) {
                retreatOpp++;
                if (plan?.kind === 'reroll') retreatRerolled++;
              }
            }
          }
          next.fn();
          if (tr.round > 400) break;
        }
      }

      console.log(JSON.stringify({
        caseA, caseB, caseC, caseTower, caseLandmark, caseWeakOffSpur,
        telemetry: { strongRerolls, ventRerolls, retreatOpp, retreatRerolled },
        acc: Game.AI_ACC,
        summitKeep: Game.ECON.AI_SUMMIT_HINT_KEEP,
      }));
    `);

    assert.equal(r.caseA.best, 26, 'Case A best destination is node 26');
    assert.equal(r.caseA.plan, 'choose', 'Case A commits directly to node 26 without re-rolling a +6 advance');
    assert.equal(r.caseA.target, 26, 'Case A chooses node 26');

    assert.equal(r.caseB.best, 3, 'Case B best destination is Display Spring vent (3)');
    assert.ok(r.caseB.score >= 35, `Case B vent scores by partner proximity (got ${r.caseB.score}, was 11)`);
    assert.equal(r.caseB.plan, 'choose', 'Case B commits directly to Display Spring vent (3) without re-rolling');
    assert.equal(r.caseB.target, 3, 'Case B chooses node 3');

    assert.equal(r.caseC.best, 62, 'Case C forced retreat destination is Trail fork (62)');
    assert.equal(r.caseC.plan, 'reroll', 'Case C triggers re-roll to avoid forced 63->62 downhill retreat');

    assert.equal(r.caseTower.plan, 'choose', 'Direct Tower arrival never re-rolls');
    assert.equal(r.caseTower.target, 69, 'Direct Tower arrival commits to 69');
    assert.equal(r.caseLandmark.plan, 'choose', 'Direct missing landmark never re-rolls');
    assert.equal(r.caseLandmark.target, 5, 'Direct missing landmark commits to 5');
    assert.equal(r.caseWeakOffSpur.plan, 'reroll', 'Weak gain<=2 plain off-spur move still re-rolls when funded');

    assert.equal(r.telemetry.strongRerolls, 0, `0 Hard re-rolls discarding gain>=4 advances (got ${r.telemetry.strongRerolls})`);
    assert.equal(r.telemetry.ventRerolls, 0, `0 Hard re-rolls discarding positive-gain vents (got ${r.telemetry.ventRerolls})`);
    assert.ok(r.telemetry.retreatOpp > 0, `observed ${r.telemetry.retreatOpp} funded 63->62 retreat opportunities`);
    assert.equal(r.telemetry.retreatRerolled, r.telemetry.retreatOpp, `100% of funded 63->62 retreats re-rolled (${r.telemetry.retreatRerolled}/${r.telemetry.retreatOpp})`);

    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC untouched (LEGACY-CD-WF6-03)');
    assert.deepEqual(r.summitKeep, { easy: 4, medium: 3, hard: 0 }, 'AI_SUMMIT_HINT_KEEP untouched (CD-WF6-29)');
  }),

  node('W6-S3-02 npm run sim guardrails (24/24 pass, 0 warn, 0 fail): econ-sim 200 1,6,8 and lead-sim 400 2p pass cleanly', () => {
    const econRows = runSim('econ-sim.mjs', ['200', '1,6,8', '--check']);
    const leadRows = runSim('lead-sim.mjs', ['400', '2p', '--check']);
    let totalPass = 0;
    for (const row of [...econRows, ...leadRows]) {
      assert.equal(row.stalled, 0, `${row.label}: stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label}: 0 fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label}: 0 warnings (${JSON.stringify(row.guardrails.checks.filter((c) => c.status !== 'pass'))})`);
      totalPass += row.guardrails.pass;
    }
    assert.equal(totalPass, 24, `exact 24/24 npm run sim guardrails pass (got ${totalPass})`);
  }),
];
