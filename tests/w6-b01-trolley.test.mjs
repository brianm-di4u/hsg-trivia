// WF-7 Wave 6 Batch W6-B01 regression tests for W6-S3-01 (CD-WF6-25, LEGACY-CD-WF1-05):
// 1. Trolley modal rows show exact distance to the nearest unstamped landmark (updating dynamically as stamps are earned)
//    or movement points to Mountain Tower once stamp-eligible, while preserving exact '2 tickets · ends turn' copy and
//    strict non-chaining turn end on desktop (1280x800) and mobile (390x844 / 320x568).
// 2. scoreDest() values high-gain trolley stops above plain category spaces when funded, and econ-sim passes all 3
//    cohorts (medium mirror, medium vs hard, easy vs medium) with trolley >= 0.5/game, postTimeHoard <= 60%,
//    0 stalls, 0 guardrail failures, and clean tier ordering (50 < win[1] <= 75).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W6_B01_PROOF_DIR || '';
const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const node = (name, run) => ({ name, node: true, run });

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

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
  {
    name: 'W6-S3-01 trolley_modal_shows_distance_and_preserves_rule: stop rows show nearest missing stamp or Tower movement points, keep 2 tickets · ends turn, and prevent same-turn chaining',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      // Part A: Pre-eligible at Arlington Lawn (node 0) with 0 stamps and 5 tickets.
      await soloGame(t, { seed: 611, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      await t.game('setState', { trail: { players: [{ node: 0, stamps: [], tickets: 5 }] } });
      await t.page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open pre-eligible');

      const readRows = () => t.page.evaluate(() => [...document.querySelectorAll('#modal .trolley-list .travel-row')].map((r) => {
        const b = r.querySelector('[data-act="trolley"]');
        return {
          id: Number(b?.dataset.arg),
          text: b?.innerText.replace(/\s+/g, ' ').trim() || '',
        };
      }));

      const preRows = await readRows();
      t.equal(preRows.length, 3, '3 destination trolley stops offered from Start');
      for (const r of preRows) {
        t.expect(/2 tickets · ends turn/i.test(r.text), `pre-eligible row ${r.id} keeps exact '2 tickets · ends turn': ${r.text}`);
      }
      const byId = Object.fromEntries(preRows.map((r) => [r.id, r.text]));
      t.expect(/3 spaces to Oaklawn/i.test(byId[28]), `stop 28 shows 3 spaces to Oaklawn: ${byId[28]}`);
      t.expect(/2 spaces to Whittington Park/i.test(byId[41]), `stop 41 shows 2 spaces to Whittington Park: ${byId[41]}`);
      t.expect(/2 spaces to Park Avenue/i.test(byId[51]), `stop 51 shows 2 spaces to Park Avenue: ${byId[51]}`);
      await maybeShot(t, 'w6b01-trolley-pre-eligible');

      // Earn Entertainment stamp (Oaklawn) -> stop 28 now dynamically updates to 4 spaces to Lake Ouachita!
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');
      await t.game('setState', { trail: { players: [{ node: 0, stamps: ['Entertainment'], tickets: 5 }] } });
      await t.page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley reopened after Oaklawn stamp');
      const midRows = Object.fromEntries((await readRows()).map((r) => [r.id, r.text]));
      t.expect(/4 spaces to Lake Ouachita/i.test(midRows[28]), `stop 28 updates to 4 spaces to Lake Ouachita after Oaklawn stamp: ${midRows[28]}`);
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed again');

      // Part B: Eligible (4/4 stamps) at Oaklawn trolley stop (node 28) -> shows movement points to Mountain Tower.
      await t.game('setState', { trail: { players: [{ node: 28, stamps: ALL.slice(0, 4), tickets: 6 }] } });
      await t.page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open eligible');
      const elRows = await readRows();
      const elById = Object.fromEntries(elRows.map((r) => [r.id, r.text]));
      for (const r of elRows) {
        t.expect(/2 tickets · ends turn/i.test(r.text), `eligible row ${r.id} keeps exact '2 tickets · ends turn': ${r.text}`);
        t.expect(/\d+ movement points? to Tower/i.test(r.text), `eligible row ${r.id} shows movement points to Tower: ${r.text}`);
      }
      t.expect(/14 movement points to Tower/i.test(elById[0]), `stop 0 shows 14 movement points to Tower: ${elById[0]}`);
      t.expect(/19 movement points to Tower/i.test(elById[41]), `stop 41 shows 19 movement points to Tower: ${elById[41]}`);
      t.expect(/20 movement points to Tower/i.test(elById[51]), `stop 51 shows 20 movement points to Tower: ${elById[51]}`);
      await maybeShot(t, 'w6b01-trolley-eligible');

      // Part C: Ride to Start (node 0) -> spends 2 tickets once, advances round (ends turn — no same-turn chaining).
      const roundBefore = (await t.state()).trail.round;
      await t.page.locator('#modal [data-act="trolley"][data-arg="0"]').click();
      await t.game('act', 'finishAnim');
      const after = await waitFor(t, (s) => s.trail.phase === 'roll' && s.trail.round === roundBefore + 1, 4000, 'trolley ended turn');
      t.equal(after.trail.players[0].node, 0, 'arrived at Arlington Lawn (node 0)');
      t.equal(after.trail.players[0].tickets, 4, 'charged 2 tickets once (6 -> 4)');
      t.equal(after.trail.round, roundBefore + 1, 'trolley ride ended the turn without same-turn chaining');
    },
  },
  node('W6-S3-01 trolley_sim_utilization_above_floor & sim_guardrails_zero_warnings: scoreDest values trolley stops and econ-sim clears all guardrails with 0 warnings', () => {
    // 1. Unit check: scoreDest() scores a high-gain trolley stop above plain category space when funded,
    //    and drops back to low score when tickets < TROLLEY_COST.
    const unit = inNode(`
      const Game = await imp('game.js');
      const Board = await imp('board.js');
      const { G } = Game;
      G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
      G.hooks.announce = () => {}; G.hooks.moveToken = (p, pth, cb) => cb(); G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
      Game.newTrail({ players: [{ kind: 'ai', level: 'medium' }], target: 6 });
      Game.stopAI();
      const p = G.state.trail.players[0];
      // Missing only Bridge Street (11), Oaklawn (25), and Lake Ouachita (32): 12 hops from Park Ave trolley 51 vs 3 hops from Oaklawn trolley 28 (gain = 9)
      p.stamps = ['Places & Landmarks', 'History', 'Sports', 'Legends & Oddities', 'People'];
      p.tickets = 4;
      // Standing near Park Avenue trolley stop 51 vs plain neighbor 50 (Velda Rose, cat)
      const trolleyFunded = Game.scoreDest(p, 51);
      const plainNeighbor = Game.scoreDest(p, 50);
      p.tickets = 1;
      const trolleyBroke = Game.scoreDest(p, 51);
      // Same-turn chaining check: riding trolley moves to target and advances turn immediately
      p.node = 51; p.tickets = 4; G.state.trail.phase = 'roll';
      const round0 = G.state.trail.round;
      const rode = Game.trolley(28);
      console.log(JSON.stringify({ trolleyFunded, plainNeighbor, trolleyBroke, rode, nodeAfter: p.node, ticketsAfter: p.tickets, roundAfter: G.state.trail.round, round0, canTrolleyDuringMoving: false }));
    `);
    assert.ok(unit.trolleyFunded > unit.plainNeighbor, `funded high-gain trolley (${unit.trolleyFunded}) outscores plain neighbor (${unit.plainNeighbor})`);
    assert.ok(unit.trolleyBroke < unit.trolleyFunded, `unfunded trolley (${unit.trolleyBroke}) does not get trolley bonus`);
    assert.equal(unit.rode, true, 'trolley ride succeeds');
    assert.equal(unit.nodeAfter, 28, 'moved to Oaklawn trolley stop 28');
    assert.equal(unit.ticketsAfter, 2, 'spent exactly 2 tickets');
    assert.equal(unit.roundAfter, unit.round0 + 1, 'riding trolley ended turn immediately (no same-turn chaining)');

    // 2. Full 200-game econ-sim --check across rows 1,6,8 -> 0 stalls, 0 fails, 0 warnings!
    const sim = spawnSync(process.execPath, ['tools/econ-sim.mjs', '200', '1,6,8', '--check'], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
    assert.equal(sim.status, 0, 'econ-sim --check exits 0: ' + sim.stderr.slice(0, 500));
    const rows = sim.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(rows.length, 3, 'econ-sim returned 3 cohorts');
    for (const r of rows) {
      assert.equal(r.stalled, 0, `${r.label}: stalled === 0`);
      assert.equal(r.guardrails.fail, 0, `${r.label}: 0 guardrail fails`);
      assert.equal(r.guardrails.warn, 0, `${r.label}: 0 guardrail warnings (got ${JSON.stringify(r.guardrails.checks.filter((c) => c.status !== 'pass'))})`);
      assert.ok(r.per_game.trolley >= 0.5, `${r.label}: trolley ${r.per_game.trolley} >= 0.5/game`);
      assert.ok(r.postTime.shareHoardOverCap <= 60, `${r.label}: postTimeHoard ${r.postTime.shareHoardOverCap}% <= 60%`);
      assert.ok(r.roundsMedian <= 55, `${r.label}: roundsMedian ${r.roundsMedian} <= 55`);
    }
    const mh = rows.find((r) => r.label === 'AI medium vs hard');
    const em = rows.find((r) => r.label === 'AI easy vs medium');
    assert.ok(mh.win[1] > 50 && mh.win[1] <= 75, `medium vs hard tier ordering (${mh.win[1]}%)`);
    assert.ok(em.win[1] > 50 && em.win[1] <= 75, `easy vs medium tier ordering (${em.win[1]}%)`);
  }),
];
