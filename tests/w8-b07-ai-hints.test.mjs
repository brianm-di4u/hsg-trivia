// WF-7 Wave 8 Batch W8-B07 regression tests for W6-S3-02 (CD-WF6-29, LEGACY-CD-WF6-03, CD-WF6-25):
// AI never spends 2-ticket 50/50 hints on strictly zero-gain non-stamp prompts (already-stamped
// landmarks, upper Short Cut node-64 steepClimb, or spurPrep), preserves node-63 steepClimb
// uphill-stride 50/50 and Easy's surplus hard-district 50/50 (tests/w7-b01-ai-economy.test.mjs:117),
// applies a monotonic tiered Summit hint reserve (hard: 0 < medium: 3 < easy: 4), keeps AI_ACC
// untouched, and passes econ-sim + lead-sim with 0 warnings/fails and >= 57% Hard > Medium edge.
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

const runSim = (script, args) => {
  const r = spawnSync(process.execPath, ['tools/' + script, ...args], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
  if (r.status !== 0) throw new Error(`${script} failed (exit ${r.status}): ${r.stderr.slice(0, 800)}`);
  return r.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
};

export const tests = [
  node('W6-S3-02 ai_no_zero_gain_5050_and_tiered_summit_unit: decideAI skips zero-gain 50/50 prompts, preserves Easy hard-district surplus & node-63 steepClimb, and applies tiered Summit hint reserves', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      function asksHint(level, purpose, difficulty, { tickets = 12, hadStamp = false, node = 0, wager = 0, oppStamps = null } = {}) {
        q = []; now = 0; G.rng = makeRng(23);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        const players = oppStamps === null ? [{ kind: 'ai', level }] : [{ kind: 'ai', level }, { kind: 'ai', level: 'medium' }];
        Game.newTrail({ players, target: 6 });
        Game.stopAI();
        const t = G.state.trail;
        const p = t.players[0];
        p.node = node;
        p.tickets = tickets;
        if (oppStamps !== null) t.players[1].stamps = ['History', 'Sports', 'People', 'Entertainment', 'Nature & Lakes', 'Food & Culture'].slice(0, oppStamps);
        t.phase = 'question';
        G.state.question = {
          id: 'test-q', category: 'History', difficulty, purpose, wager, hadStamp,
          prompt: 'Q', choices: ['A', 'B', 'C', 'D'], correctIndex: 0,
          chosen: null, correct: null, removed: [], timeMax: 0, timeLeft: 0,
        };
        Game.aiMaybe();
        const plan = Game.pendingPlan();
        Game.stopAI();
        return plan?.kind === 'question-hint';
      }

      const zeroGain = {};
      for (const level of ['easy', 'medium', 'hard']) {
        for (const purpose of ['landmark', 'warpLandmark', 'expressLandmark']) {
          for (const diff of ['easy', 'medium', 'hard']) {
            zeroGain[level + ':' + purpose + ':hadStamp:' + diff] = asksHint(level, purpose, diff, { tickets: 12, hadStamp: true, node: 5 });
          }
        }
        zeroGain[level + ':steepClimb:64:hard'] = asksHint(level, 'steepClimb', 'hard', { tickets: 12, node: 64 });
        for (const diff of ['easy', 'medium', 'hard']) {
          zeroGain[level + ':spurPrep:61:' + diff] = asksHint(level, 'spurPrep', diff, { tickets: 12, node: 61 });
        }
      }

      const preserved = {
        medSteep63: asksHint('medium', 'steepClimb', 'hard', { tickets: 12, node: 63 }),
        easyHardDistrict5: asksHint('easy', 'district', 'hard', { tickets: 5, node: 1 }),
        easyHardDistrict6: asksHint('easy', 'district', 'hard', { tickets: 6, node: 1 }),
        easyFreshLandmark: asksHint('easy', 'landmark', 'easy', { tickets: 12, hadStamp: false, node: 5 }),
        medFreshLandmark: asksHint('medium', 'landmark', 'medium', { tickets: 12, hadStamp: false, node: 5 }),
        hardFreshHardLandmark: asksHint('hard', 'landmark', 'hard', { tickets: 12, hadStamp: false, node: 5 }),
      };

      const summit = {
        hard3: asksHint('hard', 'summit', 'hard', { tickets: 3, node: 69, oppStamps: 3 }),
        hard4: asksHint('hard', 'summit', 'hard', { tickets: 4, node: 69, oppStamps: 3 }),
        medRace6: asksHint('medium', 'summit', 'hard', { tickets: 6, node: 69, oppStamps: 6 }),
        medRace7: asksHint('medium', 'summit', 'hard', { tickets: 7, node: 69, oppStamps: 6 }),
        medLead8: asksHint('medium', 'summit', 'hard', { tickets: 8, node: 69, oppStamps: 4 }),
        medLead9: asksHint('medium', 'summit', 'hard', { tickets: 9, node: 69, oppStamps: 4 }),
        easy7: asksHint('easy', 'summit', 'hard', { tickets: 7, node: 69, oppStamps: 6 }),
        easy8: asksHint('easy', 'summit', 'hard', { tickets: 8, node: 69, oppStamps: 6 }),
      };

      // Instrumented 60-game 2p Medium mirror verifying 0 zero-gain 50/50s in real simulated play
      let simZeroGain = 0, simSummitBought = 0, simSummitAffordable = 0;
      for (let i = 0; i < 60; i++) {
        q = []; now = 0; G.rng = makeRng(2000 + i);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }, { kind: 'ai', level: 'medium' }], target: 6 });
        let guard = 0, seenQ = null;
        while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
          q.sort((a, b) => a.t - b.t || a.id - b.id);
          const next = q.shift(); if (!next) break; now = next.t;
          const tr = G.state.trail;
          if (tr.phase === 'question' && G.state.question && G.state.question !== seenQ) {
            seenQ = G.state.question;
            const curP = tr.players[tr.turn];
            const plan = Game.pendingPlan();
            const isZeroGain = seenQ.purpose === 'spurPrep'
              || (seenQ.purpose === 'steepClimb' && curP.node === 64)
              || (['landmark', 'warpLandmark', 'expressLandmark'].includes(seenQ.purpose) && seenQ.hadStamp);
            if (isZeroGain && plan?.kind === 'question-hint') simZeroGain++;
            if (seenQ.purpose === 'summit' && curP.tickets >= 4) {
              simSummitAffordable++;
              if (plan?.kind === 'question-hint') simSummitBought++;
            }
          }
          next.fn();
          if (tr.round > 200) break;
        }
      }

      console.log(JSON.stringify({
        zeroGain,
        preserved,
        summit,
        sim: { simZeroGain, simSummitBought, simSummitAffordable },
        summitKeep: Game.ECON.AI_SUMMIT_HINT_KEEP || null,
        acc: Game.AI_ACC,
      }));
    `);

    const badZero = Object.entries(r.zeroGain).filter(([, v]) => v);
    assert.deepEqual(badZero, [], `AI must make 0 zero-gain 50/50 purchases (got: ${JSON.stringify(badZero)})`);

    assert.equal(r.preserved.medSteep63, true, 'Medium preserves 50/50 on lower Short Cut node-63 steepClimb (+1 uphill stride)');
    assert.equal(r.preserved.easyHardDistrict5, false, 'Easy holds off hard-district 50/50 below surplus threshold (5 tickets)');
    assert.equal(r.preserved.easyHardDistrict6, true, 'Easy preserves surplus hard-district 50/50 at 6 tickets (CD-WF6-29)');
    assert.equal(r.preserved.easyFreshLandmark, true, 'Easy preserves unstamped landmark 50/50');
    assert.equal(r.preserved.medFreshLandmark, true, 'Medium preserves unstamped landmark 50/50');
    assert.equal(r.preserved.hardFreshHardLandmark, true, 'Hard preserves unstamped hard landmark 50/50');

    assert.ok(r.summitKeep && r.summitKeep.hard === 0 && r.summitKeep.medium === 3 && r.summitKeep.easy === 4,
      `tiered monotonic AI_SUMMIT_HINT_KEEP { easy: 4, medium: 3, hard: 0 } (got ${JSON.stringify(r.summitKeep)})`);
    assert.equal(r.summit.hard3, false, 'Hard skips Summit hint at 3 tickets');
    assert.equal(r.summit.hard4, true, 'Hard buys Summit hint at 4 tickets (reserve 0)');
    assert.equal(r.summit.medRace6, false, 'Medium skips Summit hint at 6 tickets under race pressure (reserve 3)');
    assert.equal(r.summit.medRace7, true, 'Medium buys Summit hint at 7 tickets under race pressure (reserve 3)');
    assert.equal(r.summit.medLead8, false, 'Medium keeps +2 unchallenged solo-leader Summit cushion at 8 tickets (reserve 5)');
    assert.equal(r.summit.medLead9, true, 'Medium buys Summit hint at 9 tickets when racing unchallenged (reserve 5)');
    assert.equal(r.summit.easy7, false, 'Easy skips Summit hint at 7 tickets (reserve 4)');
    assert.equal(r.summit.easy8, true, 'Easy buys Summit hint at 8 tickets (reserve 4)');

    assert.equal(r.sim.simZeroGain, 0, `simulated 60-game Medium mirror has 0 zero-gain 50/50s (got ${r.sim.simZeroGain})`);
    assert.ok(r.sim.simSummitAffordable > 0 && r.sim.simSummitBought / r.sim.simSummitAffordable >= 0.25,
      `Medium Summit hint uptake improves materially (${r.sim.simSummitBought}/${r.sim.simSummitAffordable})`);

    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC untouched (LEGACY-CD-WF6-03)');
  }),

  node('W6-S3-02 ai_no_zero_gain_5050_and_tiered_summit_sim_green: econ-sim 200 0,1,3,6,7,8 and lead-sim 400 both exit PASS with 0 warnings/fails and >= 57% Hard > Medium', () => {
    const econRows = runSim('econ-sim.mjs', ['200', '0,1,3,6,7,8', '--check']);
    const byLabel = Object.fromEntries(econRows.map((row) => [row.label, row]));
    for (const row of econRows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label} has 0 guardrail fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label} has 0 guardrail warnings: ${JSON.stringify(row.guardrails.checks.filter((c) => c.status !== 'pass'))}`);
    }
    const medMir = byLabel['AI medium mirror'];
    const medHard = byLabel['AI medium vs hard'];
    const easyMed = byLabel['AI easy vs medium'];
    const easyHard = byLabel['AI easy vs hard'];
    assert.ok(medMir.per_game.hint >= 0.6, `2p Medium mirror Summit hint uptake rose from 0.3 (got ${medMir.per_game.hint})`);
    assert.ok(medHard.win[1] >= 57 && medHard.win[1] <= 75, `AI medium vs hard >= 57% (got ${medHard.win[1]}%)`);
    assert.ok(easyMed.win[1] > 58 && easyMed.win[1] <= 75, `AI easy vs medium > 58% (got ${easyMed.win[1]}%)`);
    assert.ok(easyHard.win[1] > 65 && easyHard.win[1] < 97, `AI easy vs hard intact (got ${easyHard.win[1]}%)`);

    const leadRows = runSim('lead-sim.mjs', ['400', 'both', '--check']);
    for (const row of leadRows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label} 0 fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label} 0 warnings`);
    }
  }),
];
