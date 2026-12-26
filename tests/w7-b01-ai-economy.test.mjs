// WF-7 Wave 7 Batch W7-B01 regression test for W6-S3-05 (LEGACY-CD-WF6-03):
// Easy/Medium AI scales Post Time wagers when holding surplus tickets, curbs 50/50 hint spam
// (<= 22/game in easy mirror and 4p medium), keeps Post Time hoarding <= 60% across easy mirror
// and easy vs medium, preserves Easy < Medium < Hard tier ordering (50 < win[1] <= 75), keeps
// lead-sim guardrails green, and leaves AI_ACC and human ticket economics untouched.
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
  node('W6-S3-05 surplus_wager_scaling_and_hint_restraint: Easy/Medium scale Post Time wagers with surplus tickets without changing AI_ACC or human economics', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      function wagerFor(level, tickets, behind = false) {
        q = []; now = 0; G.rng = makeRng(29);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level }, { kind: 'ai', level: 'medium' }], target: 6 });
        Game.stopAI();
        const t = G.state.trail;
        t.phase = 'wager';
        t.pending = { kind: 'wager' };
        t.players[0].tickets = tickets;
        if (behind) t.players[1].stamps = ['History'];
        Game.aiMaybe();
        // Execute the scheduled wager beat to observe actual setWager amount
        const next = q.shift();
        next.fn();
        Game.stopAI();
        return G.state.question?.wager ?? null;
      }

      function asksHint(level, purpose, difficulty, tickets = 12, hadStamp = false) {
        q = []; now = 0; G.rng = makeRng(17);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level }], target: 6 });
        Game.stopAI();
        const t = G.state.trail;
        t.players[0].tickets = tickets;
        t.phase = 'question';
        G.state.question = {
          id: 'test-q', category: 'History', difficulty, purpose, wager: 0, hadStamp,
          prompt: 'Q', choices: ['A', 'B', 'C', 'D'], correctIndex: 0,
          chosen: null, correct: null, removed: [], timeMax: 0, timeLeft: 0,
        };
        Game.aiMaybe();
        const plan = Game.pendingPlan();
        Game.stopAI();
        return plan?.kind === 'question-hint';
      }

      console.log(JSON.stringify({
        easy5: wagerFor('easy', 5),
        easy8: wagerFor('easy', 8),
        easy12: wagerFor('easy', 12),
        med5: wagerFor('medium', 5, true),
        med8Behind: wagerFor('medium', 8, true),
        med12Behind: wagerFor('medium', 12, true),
        med12Lead: wagerFor('medium', 12, false),
        easyHeldLandmarkHint: asksHint('easy', 'landmark', 'easy', 12, true),
        easyFreshLandmarkHint: asksHint('easy', 'landmark', 'easy', 12, false),
        easyWagerMedHint: asksHint('easy', 'wager', 'medium', 12, false),
        easyHardLowReserve: asksHint('easy', 'district', 'hard', 5, false),
        easyHardSurplus: asksHint('easy', 'district', 'hard', 6, false),
        acc: Game.AI_ACC,
        humanEcon: {
          start: Game.ECON.START_TICKETS,
          express: Game.ECON.EXPRESS_COST,
          trolley: Game.ECON.TROLLEY_COST,
          lifeline: Game.ECON.LIFELINE_COST,
          summitHint: Game.ECON.SUMMIT_HINT_COST,
        },
      }));
    `);

    assert.equal(r.easy5, 1, 'Easy bets 1 at normal bankroll (5)');
    assert.ok(r.easy8 >= 2, `Easy scales wager up at surplus >= 8 (got ${r.easy8})`);
    assert.ok(r.easy12 >= 3, `Easy scales wager up further at surplus >= 12 (got ${r.easy12})`);
    assert.equal(r.med5, 2, 'Medium bets 2 at normal bankroll (5)');
    assert.ok(r.med8Behind >= 3, `Trailing Medium scales wager up at surplus >= 8 (got ${r.med8Behind})`);
    assert.ok(r.med12Behind >= 4, `Trailing Medium scales wager up further at surplus >= 12 (got ${r.med12Behind})`);
    assert.equal(r.med12Lead, 2, 'Non-trailing Medium holds base cap 2 to avoid Post Time leader snowball');
    assert.equal(r.easyHeldLandmarkHint, false, 'Easy skips 50/50 on already-held landmark stamps');
    assert.equal(r.easyFreshLandmarkHint, true, 'Easy still uses 50/50 on unstamped landmarks');
    assert.equal(r.easyWagerMedHint, false, 'Easy skips 50/50 on non-hard Post Time wagers');
    assert.equal(r.easyHardLowReserve, false, 'Easy holds off non-landmark hard 50/50 below surplus reserve');
    assert.equal(r.easyHardSurplus, true, 'Easy uses non-landmark hard 50/50 once surplus reserve is met');

    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC untouched (LEGACY-CD-WF6-03)');
    assert.deepEqual(r.humanEcon, { start: 3, express: 6, trolley: 2, lifeline: 2, summitHint: 4 }, 'human ticket economics untouched');
  }),

  node('W6-S3-05 ai_hoard_and_fifty_guardrails_pass: econ-sim easy mirror, easy vs medium, 4p medium, medium mirror, medium vs hard, and lead-sim pass with zero warnings', () => {
    const econRows = runSim('econ-sim.mjs', ['200', '0,1,3,6,7,8', '--check']);
    const byLabel = Object.fromEntries(econRows.map((r) => [r.label, r]));

    for (const row of econRows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label} has 0 guardrail fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label} has 0 guardrail warnings: ${JSON.stringify(row.guardrails.checks.filter((c) => c.status !== 'pass'))}`);
    }

    const easyMir = byLabel['AI easy mirror'];
    const easyMed = byLabel['AI easy vs medium'];
    const med4p = byLabel['AI 4p medium'];
    const medHard = byLabel['AI medium vs hard'];

    assert.ok(easyMed.postTime.shareHoardOverCap <= 60, `easy vs medium postTimeHoard <= 60% (got ${easyMed.postTime.shareHoardOverCap}%)`);
    assert.ok(easyMir.postTime.shareHoardOverCap <= 60, `easy mirror postTimeHoard <= 60% (got ${easyMir.postTime.shareHoardOverCap}%)`);
    assert.ok(easyMir.per_game.fifty <= 22, `easy mirror fifty <= 22/game (got ${easyMir.per_game.fifty})`);
    assert.ok(med4p.per_game.fifty <= 22, `4p medium fifty <= 22/game (got ${med4p.per_game.fifty})`);
    assert.ok(easyMed.win[1] > 50 && easyMed.win[1] <= 75, `easy vs medium tier ordering 50 < ${easyMed.win[1]} <= 75`);
    assert.ok(medHard.win[1] > 50 && medHard.win[1] <= 75, `medium vs hard tier ordering 50 < ${medHard.win[1]} <= 75`);

    const leadRows = runSim('lead-sim.mjs', ['400', 'both', '--check']);
    for (const row of leadRows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label} 0 fails`);
      assert.equal(row.guardrails.warn, 0, `${row.label} 0 warnings`);
    }
  }),
];
