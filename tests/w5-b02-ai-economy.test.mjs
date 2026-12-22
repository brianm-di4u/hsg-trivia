// WF-7 Wave 5 Batch W5-B02 regression tests for W6-S3-05 (merged W6-S1-06):
// Easy and Medium AI never spend 2-ticket 50/50 hints on routine 1-ticket easy districts,
// Medium AI exercises bounded paid Express and landmark-pursuit re-rolls,
// Post Time hoard saturation and 50/50 spam drop substantially,
// Easy < Medium < Hard win-rate separation improves, and AI_ACC stays untouched (LEGACY-CD-WF6-03).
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
  return r.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
};

export const tests = [
  node('W6-S3-05 ai_lifeline_restraint_on_routine_districts: scoped 50/50 rules and AI_ACC preservation', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      function asksHint(level, purpose, difficulty, tickets = 12, wager = 0) {
        q = []; now = 0;
        G.rng = makeRng(17);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level }], target: 6 });
        Game.stopAI();
        const t = G.state.trail;
        const p = t.players[0];
        p.tickets = tickets;
        t.phase = 'question';
        G.state.question = {
          id: 'test-q', category: 'History', difficulty, purpose, wager,
          prompt: 'Q', choices: ['A', 'B', 'C', 'D'], correctIndex: 0,
          chosen: null, correct: null, removed: [], timeMax: 0, timeLeft: 0,
        };
        Game.aiMaybe();
        const plan = Game.pendingPlan();
        Game.stopAI();
        return plan?.kind === 'question-hint';
      }

      const matrix = {
        easy_dist_easy: asksHint('easy', 'district', 'easy', 12),
        easy_dist_med: asksHint('easy', 'district', 'medium', 12),
        easy_dist_hard: asksHint('easy', 'district', 'hard', 12),
        easy_landmark_easy: asksHint('easy', 'landmark', 'easy', 12),
        easy_summit_hard: asksHint('easy', 'summit', 'hard', 12),
        med_dist_easy: asksHint('medium', 'district', 'easy', 12),
        med_dist_med: asksHint('medium', 'district', 'medium', 12),
        med_dist_hard: asksHint('medium', 'district', 'hard', 12),
        med_landmark_easy: asksHint('medium', 'landmark', 'easy', 12),
        med_wager_med: asksHint('medium', 'wager', 'medium', 12, 2),
        med_wager_reserve_block: asksHint('medium', 'wager', 'hard', 6, 3),
        med_jury_easy: asksHint('medium', 'jury', 'easy', 12),
        med_steep_hard: asksHint('medium', 'steepClimb', 'hard', 12),
        med_summit_hard: asksHint('medium', 'summit', 'hard', 12),
        hard_dist_hard: asksHint('hard', 'district', 'hard', 12),
        hard_landmark_med: asksHint('hard', 'landmark', 'medium', 12),
        hard_landmark_hard: asksHint('hard', 'landmark', 'hard', 12),
        hard_wager_hard: asksHint('hard', 'wager', 'hard', 12, 3),
        hard_summit_hard: asksHint('hard', 'summit', 'hard', 12),
      };
      console.log(JSON.stringify({ matrix, acc: Game.AI_ACC, scope: Game.ECON.AI_HINT_SCOPE }));
    `);

    // Easy and Medium NEVER buy 50/50 on routine 1-ticket easy or 2-ticket medium district questions
    assert.equal(r.matrix.easy_dist_easy, false, 'Easy never spends 2-ticket 50/50 on 1-ticket easy district');
    assert.equal(r.matrix.easy_dist_med, false, 'Easy never spends 2-ticket 50/50 on routine medium district');
    assert.equal(r.matrix.med_dist_easy, false, 'Medium never spends 2-ticket 50/50 on 1-ticket easy district');
    assert.equal(r.matrix.med_dist_med, false, 'Medium never spends 2-ticket 50/50 on routine medium district');

    // Easy and Medium DO use 50/50 on landmarks, wagers, jury, steepClimb, hard questions, and Summit
    assert.equal(r.matrix.easy_landmark_easy, true, 'Easy uses 50/50 on landmarks');
    assert.equal(r.matrix.easy_dist_hard, true, 'Easy uses 50/50 on 3-ticket hard questions');
    assert.equal(r.matrix.easy_summit_hard, true, 'Easy uses Summit hint when funded');
    assert.equal(r.matrix.med_landmark_easy, true, 'Medium uses 50/50 on landmarks');
    assert.equal(r.matrix.med_wager_med, true, 'Medium uses 50/50 on Post Time wagers');
    assert.equal(r.matrix.med_wager_reserve_block, false, 'Medium respects AI_HINT_KEEP reserve on pledged wagers');
    assert.equal(r.matrix.med_jury_easy, true, 'Medium uses 50/50 on Grand Jury');
    assert.equal(r.matrix.med_steep_hard, true, 'Medium uses 50/50 on steepClimb');
    assert.equal(r.matrix.med_dist_hard, true, 'Medium uses 50/50 on 3-ticket hard questions');
    assert.equal(r.matrix.med_summit_hard, true, 'Medium uses Summit hint when funded');

    // Hard stays strictly on hard landmarks and Summit
    assert.equal(r.matrix.hard_dist_hard, false, 'Hard skips district 50/50');
    assert.equal(r.matrix.hard_landmark_med, false, 'Hard skips medium landmark 50/50');
    assert.equal(r.matrix.hard_landmark_hard, true, 'Hard uses 50/50 on hard landmarks');
    assert.equal(r.matrix.hard_wager_hard, false, 'Hard skips wager 50/50');
    assert.equal(r.matrix.hard_summit_hard, true, 'Hard uses Summit hint');

    // LEGACY-CD-WF6-03: AI_ACC untouched
    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC remains untouched (LEGACY-CD-WF6-03)');
  }),

  node('W6-S3-05 medium_ai_exercises_travel_economy_without_tier_inversion: bounded Express/reroll decisions and 200-game economy verification', () => {
    // 1. Direct decision check for Medium Express (when far with tickets), Medium re-roll, and Easy restraint
    const unit = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const Board = await imp('board.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const ALL = Board.DISTRICTS.map((d) => d.cat);
      let medExp = 0, medExpNear = 0, easyExp = 0, medReroll = 0, easyReroll = 0;

      for (let seed = 1; seed <= 40; seed++) {
        // Medium far from missing landmark (only missing Lake Ouachita, standing at Start node 0, goalHops >= 4) with 6 tickets
        q = []; now = 0; G.rng = makeRng(seed);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }], target: 6 });
        Game.stopAI();
        const p = G.state.trail.players[0];
        p.node = 0; p.tickets = 6; p.stamps = ALL.filter((c) => c !== 'Nature & Lakes').slice(0, 5);
        G.state.trail.phase = 'roll';
        Game.aiMaybe();
        if (Game.pendingPlan()?.kind === 'express') medExp++;
        Game.stopAI();

        // Medium right next to missing landmark (Arlington Hotel at 21, 1 hop from node 0) -> should NOT burn Express
        q = []; now = 0; G.rng = makeRng(seed);
        Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }], target: 6 });
        Game.stopAI();
        const pNear = G.state.trail.players[0];
        pNear.node = 0; pNear.tickets = 6; pNear.stamps = [];
        G.state.trail.phase = 'roll';
        Game.aiMaybe();
        if (Game.pendingPlan()?.kind === 'express') medExpNear++;
        Game.stopAI();

        // Easy far from missing landmark with 10 tickets -> never buys paid Express
        q = []; now = 0; G.rng = makeRng(seed);
        Game.newTrail({ players: [{ kind: 'ai', level: 'easy' }], target: 6 });
        Game.stopAI();
        const pe = G.state.trail.players[0];
        pe.node = 0; pe.tickets = 10; pe.stamps = ALL.filter((c) => c !== 'Nature & Lakes').slice(0, 5);
        G.state.trail.phase = 'roll';
        Game.aiMaybe();
        if (Game.pendingPlan()?.kind === 'express') easyExp++;
        Game.stopAI();

        // Medium on choose with low-score destinations (< 15) and excess tickets (8) -> bounded re-roll
        q = []; now = 0; G.rng = makeRng(seed);
        Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }], target: 6 });
        Game.stopAI();
        const pr = G.state.trail.players[0];
        pr.node = 10; pr.tickets = 8; pr.stamps = ALL.filter((c) => c !== 'Nature & Lakes').slice(0, 5);
        G.state.trail.phase = 'choose'; G.state.trail.rerolled = false;
        G.state.trail.dests = [{ node: 10, path: [10] }];
        Game.aiMaybe();
        if (Game.pendingPlan()?.kind === 'reroll') medReroll++;
        Game.stopAI();

        // Easy on choose with low-score destinations and 10 tickets -> never re-rolls
        q = []; now = 0; G.rng = makeRng(seed);
        Game.newTrail({ players: [{ kind: 'ai', level: 'easy' }], target: 6 });
        Game.stopAI();
        const per = G.state.trail.players[0];
        per.node = 10; per.tickets = 10; per.stamps = ALL.filter((c) => c !== 'Nature & Lakes').slice(0, 5);
        G.state.trail.phase = 'choose'; G.state.trail.rerolled = false;
        G.state.trail.dests = [{ node: 10, path: [10] }];
        Game.aiMaybe();
        if (Game.pendingPlan()?.kind === 'reroll') easyReroll++;
        Game.stopAI();
      }
      console.log(JSON.stringify({ medExp, medExpNear, easyExp, medReroll, easyReroll }));
    `);

    assert.ok(unit.medExp > 0 && unit.medExp < 40, `Medium Express is bounded (0 < ${unit.medExp} < 40)`);
    assert.equal(unit.medExpNear, 0, 'Medium does not waste Express when already adjacent to a missing landmark');
    assert.equal(unit.easyExp, 0, 'Easy never buys paid Express');
    assert.ok(unit.medReroll > 0 && unit.medReroll < 40, `Medium landmark-pursuit re-roll is bounded (0 < ${unit.medReroll} < 40)`);
    assert.equal(unit.easyReroll, 0, 'Easy never re-rolls');

    // 2. Full 200-game economy simulation confirming metrics and Easy < Medium < Hard ordering
    const [med, mh, em] = runSim('econ-sim.mjs', ['200', '1,6,8']);
    assert.ok(med.per_game.fifty <= 20, `Medium mirror 50/50 spam reduced sharply (got ${med.per_game.fifty}, was 33.5-37.0)`);
    assert.ok(med.per_game.reroll >= 1.0, `Medium executes non-zero re-rolls (${med.per_game.reroll})`);
    assert.ok(med.per_game.express >= 5.0, `Medium executes paid Express beyond Final Lap (${med.per_game.express})`);
    assert.ok(med.postTime.shareHoardOverCap < 65, `Medium Post Time over-cap hoarding dropped (${med.postTime.shareHoardOverCap}%, was 76.3-77.5%)`);
    assert.ok(em.per_game.fifty <= 24, `Easy vs Medium 50/50 volume reduced (${em.per_game.fifty}, was 34.4-37.0)`);
    assert.ok(mh.per_game.fifty <= 12, `Medium vs Hard 50/50 volume reduced (${mh.per_game.fifty}, was 16.7)`);
    assert.ok(em.win[1] > 58 && em.win[1] <= 75, `Clean Medium > Easy separation (${em.win[1]}%)`);
    assert.ok(mh.win[1] > 58 && mh.win[1] <= 75, `Clean Hard > Medium separation (${mh.win[1]}%)`);
  }),
];
