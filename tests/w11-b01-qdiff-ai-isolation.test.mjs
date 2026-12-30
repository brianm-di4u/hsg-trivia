// WF-7 Wave 11 Batch W11-B01 regression tests for W6-S3-01 (CD-WF6-48, LEGACY-CD-WF6-03):
// QDIFF (Relaxed / Adaptive / Expert) scales human turns only while AI turns stay on clamp(p.skill, 0, 1)
// (using p?.kind === 'ai' so unit callers passing { skill } without kind remain green and AI_ACC stays locked),
// QDIFF_HINT clarifies human question scaling vs AI seat tier, and econ-sim enforces QDIFF AI invariance,
// tierOrdering across relaxed/adaptive/expert, and Casual-vs-Medium Relaxed relief.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runSimRowsAsync } from './sim-cache.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W11_PROOF_DIR ? path.resolve(process.env.W11_PROOF_DIR) : null;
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
  node('W6-S3-01 questionSkill_ai_isolation_and_locked_ai_acc: AI stays invariant across QDIFF while human and unit {skill} callers scale cleanly', () => {
    const r = inNode(`
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G, questionSkill, QDIFF, AI_ACC } = Game;

      const aiVals = {}, humanVals = {}, bareVals = {};
      for (const qd of Object.keys(QDIFF)) {
        aiVals[qd] = [0.05, 0.35, 0.5, 0.95].map((s) => +questionSkill({ kind: 'ai', skill: s }, { qdiff: qd }).toFixed(3));
        humanVals[qd] = [0.05, 0.35, 0.5, 0.95].map((s) => +questionSkill({ kind: 'human', skill: s }, { qdiff: qd }).toFixed(3));
        bareVals[qd] = [0.05, 0.35, 0.5, 0.95].map((s) => +questionSkill({ skill: s }, { qdiff: qd }).toFixed(3));
      }
      const aiClamp = [
        questionSkill({ kind: 'ai', skill: -0.2 }, { qdiff: 'expert' }),
        questionSkill({ kind: 'ai', skill: 1.4 }, { qdiff: 'relaxed' }),
      ];

      // Live Trail draw check: same seed across relaxed/adaptive/expert yields identical question IDs & difficulties for AI,
      // while human draws shift toward easy on relaxed and hard on expert.
      const drawSample = (kind, qdiff) => {
        G.rng = makeRng(4242);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => cb();
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: [{ kind, level: 'medium' }], target: 6, qdiff });
        Game.stopAI();
        const t = G.state.trail;
        const p = t.players[0];
        p.skill = 0.5;
        const counts = { easy: 0, medium: 0, hard: 0 };
        const ids = [];
        for (let i = 0; i < 60; i++) {
          G.state.asked.length = 0;
          t.phase = 'roll';
          p.node = 1; // district cat space
          Game.roll(1);
          Game.choose(t.dests.find((d) => Game.NODES[d.node].type === 'cat')?.node ?? t.dests[0].node);
          Game.stopAI();
          if (t.phase === 'question' && G.state.question) {
            counts[G.state.question.difficulty]++;
            ids.push(G.state.question.id);
          }
          G.state.question = null;
          t.pending = null;
          p.skill = 0.5;
        }
        return { counts, ids };
      };

      const aiDraws = { relaxed: drawSample('ai', 'relaxed'), adaptive: drawSample('ai', 'adaptive'), expert: drawSample('ai', 'expert') };
      const humanDraws = { relaxed: drawSample('human', 'relaxed'), adaptive: drawSample('human', 'adaptive'), expert: drawSample('human', 'expert') };

      // Prosecutor's exact inversion seed window (2000..2149, 150 games of AI medium vs hard on relaxed vs adaptive).
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const runWindow = (qdiff) => {
        const wins = [0, 0], ans = [0, 0], cor = [0, 0];
        for (let i = 0; i < 150; i++) {
          q = []; now = 0; G.rng = makeRng(2000 + i);
          G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
          G.hooks.announce = () => {}; G.hooks.moveToken = (p, pth, cb) => cb();
          G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
          Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }, { kind: 'ai', level: 'hard' }], target: 6, qdiff });
          let guard = 0;
          while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
            q.sort((a, b) => a.t - b.t || a.id - b.id);
            const nxt = q.shift(); if (!nxt) break; now = nxt.t; nxt.fn();
            if (G.state.trail.round > 400) break;
          }
          const tr = G.state.trail;
          wins[tr.winner]++;
          tr.players.forEach((pl, k) => { ans[k] += pl.answered; cor[k] += pl.correct; });
        }
        return { win: wins.map((w) => +(100 * w / 150).toFixed(1)), acc: cor.map((c, k) => +(100 * c / ans[k]).toFixed(1)) };
      };
      const win2000 = { relaxed: runWindow('relaxed'), adaptive: runWindow('adaptive'), expert: runWindow('expert') };

      console.log(JSON.stringify({ aiVals, humanVals, bareVals, aiClamp, aiDraws, humanDraws, win2000, acc: AI_ACC }));
    `);

    // 1. AI questionSkill invariant across all three QDIFF settings
    assert.deepEqual(r.aiVals.relaxed, [0.05, 0.35, 0.5, 0.95], 'AI questionSkill stays raw skill on relaxed');
    assert.deepEqual(r.aiVals.adaptive, [0.05, 0.35, 0.5, 0.95], 'AI questionSkill stays raw skill on adaptive');
    assert.deepEqual(r.aiVals.expert, [0.05, 0.35, 0.5, 0.95], 'AI questionSkill stays raw skill on expert');
    assert.deepEqual(r.aiClamp, [0, 1], 'AI questionSkill still clamps out-of-range skill to [0, 1]');

    // 2. Human and unit { skill } callers (CD-WF6-48) both scale per QDIFF
    assert.deepEqual(r.humanVals.relaxed, [0.025, 0.175, 0.25, 0.475], 'human scales on relaxed');
    assert.deepEqual(r.humanVals.adaptive, [0.05, 0.35, 0.5, 0.95], 'human stays adaptive on adaptive');
    assert.deepEqual(r.humanVals.expert, [0.525, 0.675, 0.75, 0.975], 'human scales on expert');
    assert.deepEqual(r.bareVals, r.humanVals, 'unit { skill } callers without kind scale identically to human (CD-WF6-48)');

    // 3. Locked AI_ACC untouched (LEGACY-CD-WF6-03)
    assert.deepEqual(r.acc, {
      easy: { easy: 0.72, medium: 0.52, hard: 0.32 },
      medium: { easy: 0.8, medium: 0.6, hard: 0.4 },
      hard: { easy: 0.82, medium: 0.63, hard: 0.43 },
    }, 'AI_ACC remains untouched (LEGACY-CD-WF6-03)');

    // 4. Live draw invariance for AI vs QDIFF scaling for humans
    assert.deepEqual(r.aiDraws.relaxed.ids, r.aiDraws.adaptive.ids, 'AI draws identical question sequence under relaxed vs adaptive');
    assert.deepEqual(r.aiDraws.expert.ids, r.aiDraws.adaptive.ids, 'AI draws identical question sequence under expert vs adaptive');
    assert.ok(r.humanDraws.relaxed.counts.easy > r.humanDraws.adaptive.counts.easy,
      `human draws more easy questions on relaxed (${r.humanDraws.relaxed.counts.easy} > ${r.humanDraws.adaptive.counts.easy})`);
    assert.ok(r.humanDraws.expert.counts.hard > r.humanDraws.adaptive.counts.hard,
      `human draws more hard questions on expert (${r.humanDraws.expert.counts.hard} > ${r.humanDraws.adaptive.counts.hard})`);

    // 5. Prosecutor's 150-game seed window (2000..2149): no longer inverts under relaxed or expert
    assert.deepEqual(r.win2000.relaxed, r.win2000.adaptive, 'AI med vs hard (seeds 2000..2149) identical under relaxed and adaptive');
    assert.deepEqual(r.win2000.expert, r.win2000.adaptive, 'AI med vs hard (seeds 2000..2149) identical under expert and adaptive');
    assert.ok(r.win2000.relaxed.win[1] > 50 && r.win2000.relaxed.win[1] <= 75,
      `Hard beats Medium on seeds 2000..2149 under relaxed (got ${r.win2000.relaxed.win[1]}%)`);
  }),

  node('W6-S3-01 qdiff_ai_independent_relaxed_relief: econ-sim proves Medium AI accuracy consistency, Relaxed relief for Casual, and Hard > Medium tierOrdering across all QDIFF modes', async () => {
    const rows = await runSimRowsAsync('econ-sim.mjs', ['200', '6,15,16,17,18,19', '--check']);
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));

    for (const row of rows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.guardrails.fail, 0, `${row.label} has 0 guardrail fails: ${JSON.stringify(row.guardrails.checks.filter((c) => c.status === 'fail'))}`);
    }

    const aiAd = byLabel['AI medium vs hard'];
    const aiRx = byLabel['AI medium vs hard (relaxed)'];
    const aiEx = byLabel['AI medium vs hard (expert)'];
    assert.ok(aiAd && aiRx && aiEx, 'all three AI medium vs hard QDIFF rows present');

    // AI Medium vs Hard stays within tierOrdering (50 < win[1] <= 75) and bit-identical across all three QDIFF settings
    for (const r of [aiAd, aiRx, aiEx]) {
      assert.ok(r.win[1] > 50 && r.win[1] <= 75, `${r.label} tierOrdering 50 < ${r.win[1]} <= 75`);
    }
    assert.deepEqual(aiRx.win, aiAd.win, 'AI med vs hard win split identical in relaxed vs adaptive');
    assert.deepEqual(aiEx.win, aiAd.win, 'AI med vs hard win split identical in expert vs adaptive');
    assert.deepEqual(aiRx.acc, aiAd.acc, 'AI med vs hard accuracy identical in relaxed vs adaptive');
    assert.deepEqual(aiEx.acc, aiAd.acc, 'AI med vs hard accuracy identical in expert vs adaptive');

    const cAd = byLabel['HUMAN casual vs Medium AI (adaptive)'];
    const cRx = byLabel['HUMAN casual vs Medium AI (relaxed)'];
    const cEx = byLabel['HUMAN casual vs Medium AI (expert)'];
    assert.ok(cAd && cRx && cEx, 'all three HUMAN casual vs Medium AI QDIFF rows present');

    // Medium AI realized accuracy stays consistent across Relaxed, Adaptive, and Expert (<= 3.0 pp spread)
    const medAiAccs = [cRx.acc[1], cAd.acc[1], cEx.acc[1]];
    const aiSpread = +(Math.max(...medAiAccs) - Math.min(...medAiAccs)).toFixed(1);
    assert.ok(aiSpread <= 3.0, `Medium AI accuracy stays consistent across QDIFF: relaxed=${cRx.acc[1]}%, adaptive=${cAd.acc[1]}%, expert=${cEx.acc[1]}% (spread ${aiSpread}pp <= 3.0pp)`);

    // Casual human gets clear competitive relief under Relaxed (> Adaptive + 5pp) and tougher challenge under Expert (< Adaptive)
    assert.ok(cRx.win[0] > cAd.win[0] + 5, `Casual win rate higher on Relaxed (${cRx.win[0]}%) than Adaptive (${cAd.win[0]}%) by > 5pp`);
    assert.ok(cAd.win[0] > cEx.win[0], `Casual win rate higher on Adaptive (${cAd.win[0]}%) than Expert (${cEx.win[0]}%)`);
    assert.ok(cRx.acc[0] > cAd.acc[0] && cAd.acc[0] > cEx.acc[0],
      `Casual human realized accuracy monotonic across QDIFF: relaxed=${cRx.acc[0]}% > adaptive=${cAd.acc[0]}% > expert=${cEx.acc[0]}%`);
  }),

  {
    name: 'W6-S3-01 qdiff_hint_clarifies_human_only_and_ai_tier: Setup #qdiff-hint explains human question difficulty and independent AI seat tier across desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('scene', 'setup');
      await t.waitForStable(8000);
      const hint = () => t.page.locator('#scene-setup #qdiff-hint').innerText();

      // Default Adaptive preserves existing regex contracts and notes AI seat tier
      const ad = await hint();
      t.expect(/Adaptive: harder as you win/i.test(ad), 'Adaptive hint preserves contract copy: ' + ad);
      t.expect(/AI.*(seat tier|tier|level)/i.test(ad), 'Adaptive hint notes AI keeps its tier: ' + ad);

      // Relaxed clarifies human question difficulty while AI keeps its seat tier
      await t.page.locator('#scene-setup [data-act="qdiff"][data-arg="relaxed"]').click();
      const rx = await hint();
      t.expect(/Relaxed:/i.test(rx) && /easy and medium/i.test(rx), 'Relaxed hint names easy and medium mix: ' + rx);
      t.expect(/human/i.test(rx) && /AI.*(seat tier|tier|level)/i.test(rx), 'Relaxed hint clarifies human questions vs AI seat tier: ' + rx);
      await t.checkLayout({ allowScrollY: true });
      if (PROOF_DIR) {
        fs.mkdirSync(PROOF_DIR, { recursive: true });
        await t.page.screenshot({ path: path.join(PROOF_DIR, `w11b01-setup-relaxed-${t.viewport}.png`) });
      }

      // Expert clarifies human question difficulty while AI keeps its seat tier
      await t.page.locator('#scene-setup [data-act="qdiff"][data-arg="expert"]').click();
      const ex = await hint();
      t.expect(/Expert:/i.test(ex) && /medium and hard/i.test(ex), 'Expert hint names medium and hard mix: ' + ex);
      t.expect(/human/i.test(ex) && /AI.*(seat tier|tier|level)/i.test(ex), 'Expert hint clarifies human questions vs AI seat tier: ' + ex);
      await t.checkLayout({ allowScrollY: true });
    },
  },
];
