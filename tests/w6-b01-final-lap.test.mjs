// WF-7 Wave 6 Batch W6-B01 regression tests for W6-S3-02:
// 1. A qualified trailing traveler (stamps >= target) off the Mountain Spur with leftover Final Lap free rides (p.lap >= 1)
//    sees the free Express offer to Grand Promenade trailhead (node 6) and roster free-ride badge in lockstep, rides for
//    0 tickets (decrementing p.lap by 1) and ends the turn at node 6 without bypassing the 8-point Mountain Spur or landing
//    on Mountain Tower, hides Express/badge on trailhead & spur, and cannot use paid Express once p.lap reaches 0.
// 2. 400-game 2p & 4p Medium lead-sim --check clears 2p firstToCollectWins <= 65%, 4p <= 50%, 0 stalls, 0 fails, 0 warnings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { H1, H2, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W6_B01_PROOF_DIR || '';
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
    name: 'W6-S3-02 final_lap_trailhead_ride_respects_spur_climb (UI): qualified rival off-spur rides leftover Final Lap free Express to Grand Promenade (0 tickets, ends turn) and cannot use paid Express at 0 rides',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { target: 4, seed: 621, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, passScreen: false, sound: false, timer: 0 } });
      const s0 = await t.state();
      const cats = Object.keys(s0.board.landmarks);
      const adaFourth = s0.board.landmarks[cats[3]];
      const adaAdj = (await t.game('act', 'adj', adaFourth))[0];
      const outerCat = 'Nature & Lakes';
      const outerNode = s0.board.landmarks[outerCat]; // Lake Ouachita (node 32)
      const outerAdj = (await t.game('act', 'adj', outerNode))[0];
      const boThree = cats.filter((c) => c !== outerCat).slice(0, 3);

      // Step 1: Ada earns her 4th stamp -> rings Final Lap bell, granting Bo 3 free rides.
      await t.game('setState', {
        trail: {
          phase: 'roll',
          turn: 0,
          players: [
            { stamps: cats.slice(0, 3), tickets: 3 },
            { stamps: boThree, tickets: 0, node: outerAdj },
          ],
        },
      });
      await moveTo(t, adaAdj, 1, adaFourth);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');

      // Step 2: Bo (3 free rides, 0 tickets) lands on Lake Ouachita (outer landmark) and earns their 4th stamp, keeping lap = 2 via setState/natural turn.
      await waitFor(t, (s) => s.trail.turn === 1 && s.trail.phase === 'roll', 4000, 'Bo turn with 3 free rides');
      t.equal((await t.state()).trail.players[1].lap, 3, 'Bo received 3 Final Lap free rides');
      await t.game('setState', { trail: { players: [{}, { lap: 2, tickets: 0 }] } });
      await moveTo(t, outerAdj, 1, outerNode);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');

      // Ada takes a quick Postcard turn so Bo starts their next turn qualified at Lake Ouachita with lap = 2.
      await waitFor(t, (s) => s.trail.turn === 0 && s.trail.phase === 'roll', 4000, 'Ada turn after Bo qualified');
      const pcNode = s0.board.types.indexOf('postcard');
      const pcAdj = (await t.game('act', 'adj', pcNode))[0];
      await moveTo(t, pcAdj, 1, pcNode);
      await phase(t, 'postcard');
      await t.game('act', 'continue');

      const boTurn = await waitFor(t, (s) => s.trail.turn === 1 && s.trail.phase === 'roll', 4000, 'Bo qualified turn off-spur');
      const bo = boTurn.trail.players[1];
      t.equal(bo.stamps.length, 4, 'Bo holds 4/4 stamps (qualified)');
      t.equal(bo.node, outerNode, 'Bo stands off-spur at Lake Ouachita');
      t.equal(bo.lap, 2, 'Bo has 2 leftover Final Lap free rides');
      const ticketsBefore = bo.tickets;

      // Verify expressOffer() and lapTag in lockstep on the HUD.
      const expBtn = t.page.locator('#panel [data-act="express"]');
      t.equal(await expBtn.count(), 1, 'Free Final Lap Express to Grand Promenade is offered to qualified off-spur rival');
      t.expect(await expBtn.isEnabled(), 'Grand Promenade free Final Lap Express button is enabled');
      const label = (await expBtn.innerText()).replace(/\s+/g, ' ').trim();
      const aria = await expBtn.ariaSnapshot();
      const rosterText = (await t.page.locator('#panel .players .pl').nth(1).innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Express to Grand Promenade/i.test(label), `Button names Grand Promenade trailhead: ${label}`);
      t.expect(/free, Final Lap/i.test(label) && /2 left/i.test(label), `Button shows free Final Lap & 2 left: ${label}`);
      t.expect(/ends turn/i.test(label) && !/landmark question/i.test(label), `Button clarifies ends turn (not landmark question): ${label}`);
      t.expect(/2 free rides/i.test(aria) && /ends turn/i.test(aria), `Accessible name includes free rides & ends turn: ${aria}`);
      t.expect(/2 free rides/i.test(rosterText) && /to Tower/i.test(rosterText), `Roster shows free-ride badge alongside Tower climb distance: ${rosterText}`);
      await maybeShot(t, 'w6b01-final-lap-trailhead');

      // Execute the free Final Lap Express -> moves to Grand Promenade (node 6), spends 0 tickets, decrements lap 2 -> 1, ends turn.
      await expBtn.click();
      await t.game('act', 'finishAnim');
      const afterRide = await waitFor(t, (s) => s.trail.turn === 0 && s.trail.phase === 'roll', 4000, 'turn ended after trailhead Express');
      t.equal(afterRide.trail.players[1].node, s0.board.trailhead, 'Bo arrived at Grand Promenade trailhead (node 6)');
      t.expect(afterRide.trail.players[1].node !== s0.board.tower, 'Bo did not land on Mountain Tower');
      t.equal(afterRide.trail.players[1].tickets, ticketsBefore, 'Trailhead free Final Lap Express spent 0 tickets');
      t.equal(afterRide.trail.players[1].lap, 1, 'Trailhead free Final Lap Express decremented lap 2 -> 1');
      t.equal(afterRide.question, null, 'No landmark question opened at trailhead');

      // At Grand Promenade (node 6) with lap = 1 and 8 tickets: no Express offered and roster hides free-ride badge.
      await t.game('setState', { trail: { turn: 1, phase: 'roll', players: [{}, { node: s0.board.trailhead, lap: 1, tickets: 8 }] } });
      await waitFor(t, (s) => s.trail.turn === 1 && s.trail.phase === 'roll' && s.trail.players[1].node === s0.board.trailhead, 3000, 'Bo at trailhead');
      t.equal(await t.page.locator('#panel [data-act="express"]').count(), 0, 'No Express button at Grand Promenade trailhead');
      const rosterAtTH = (await t.page.locator('#panel .players .pl').nth(1).innerText()).replace(/\s+/g, ' ').trim();
      t.expect(!/free ride/i.test(rosterAtTH), `Roster hides free-ride badge once at trailhead: ${rosterAtTH}`);

      // On Mountain Spur (node 60) with lap = 1 and 8 tickets: no Express offered, spur climb cannot be bypassed.
      await t.game('setState', { trail: { turn: 1, phase: 'roll', players: [{}, { node: 60, lap: 1, tickets: 8 }] } });
      await waitFor(t, (s) => s.trail.players[1].node === 60, 3000, 'Bo on spur node 60');
      t.equal(await t.page.locator('#panel [data-act="express"]').count(), 0, 'No Express button on Mountain Spur');
      const rosterSpur = (await t.page.locator('#panel .players .pl').nth(1).innerText()).replace(/\s+/g, ' ').trim();
      t.expect(!/free ride/i.test(rosterSpur), `Roster hides free-ride badge on Mountain Spur: ${rosterSpur}`);

      // Back off-spur (Lake Ouachita) with lap = 0 and 8 tickets while qualified: paid Express is forbidden.
      await t.game('setState', { trail: { turn: 1, phase: 'roll', players: [{}, { node: outerNode, lap: 0, tickets: 8 }] } });
      await waitFor(t, (s) => s.trail.players[1].node === outerNode && s.trail.players[1].lap === 0, 3000, 'Bo off-spur lap 0');
      t.equal(await t.page.locator('#panel [data-act="express"]').count(), 0, 'Qualified player cannot use paid Express once lap reaches 0');
    },
  },
  node('W6-S3-02 final_lap_trailhead_ride_respects_spur_climb & lead_sim_2p_snowball_under_65_pct: state machine guards and 400-game 2p/4p lead-sim --check pass with 0 warnings', () => {
    // 1. State-machine unit check for trailhead free Express, 8-point spur preservation, and paid Express block at lap === 0.
    const unit = inNode(`
      const Game = await imp('game.js');
      const Board = await imp('board.js');
      const { G } = Game;
      let savedEvents = null;
      G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
      G.hooks.announce = () => {}; G.hooks.moveToken = (p, pth, cb) => cb(); G.hooks.scene = () => {}; G.hooks.effect = () => {};
      G.hooks.save = (opts) => { if (opts?.events) savedEvents = opts.events; }; G.hooks.update = () => {};
      Game.newTrail({ players: [{ kind: 'human', name: 'Ada' }, { kind: 'human', name: 'Bo' }], target: 4 });
      Game.stopAI();
      const t = G.state.trail;
      const cats = Board.DISTRICTS.slice(0, 4).map((d) => d.cat);
      t.lapBell = true;
      t.players[0].stamps = cats.slice();
      t.players[0].node = 61;
      t.players[1].stamps = cats.slice();
      t.players[1].node = 32; // Lake Ouachita (outer landmark, off-spur)
      t.players[1].tickets = 0;
      t.players[1].lap = 2;
      t.turn = 1; t.phase = 'roll';

      const targetOffSpur = Game.expressTarget(t.players[1]);
      const canOffSpur = Game.canExpress(t.players[1]);
      const costOffSpur = Game.expressCost(t.players[1]);
      const rode = Game.express();
      const afterNode = t.players[1].node;
      const afterLap = t.players[1].lap;
      const afterTickets = t.players[1].tickets;
      const afterTurn = t.turn;
      const afterQ = G.state.question;
      const remToTower = Board.hops(afterNode, Board.TOWER, true);

      // At trailhead (node 6) with lap = 1 left -> blocked
      t.turn = 1; t.phase = 'roll';
      const targetAtTH = Game.expressTarget(t.players[1]);
      const canAtTH = Game.canExpress(t.players[1]);

      // On spur (node 62) with lap = 1 left -> blocked
      t.players[1].node = 62;
      const targetOnSpur = Game.expressTarget(t.players[1]);
      const canOnSpur = Game.canExpress(t.players[1]);

      // Off-spur (node 32) with lap = 0 and 10 tickets while eligible -> paid Express blocked
      t.players[1].node = 32; t.players[1].lap = 0; t.players[1].tickets = 10;
      const targetPaidEligible = Game.expressTarget(t.players[1]);
      const canPaidEligible = Game.canExpress(t.players[1]);

      console.log(JSON.stringify({
        trailhead: Board.TRAILHEAD, tower: Board.TOWER,
        targetOffSpur, canOffSpur, costOffSpur, rode,
        afterNode, afterLap, afterTickets, afterTurn, afterQ, remToTower,
        savedExpressEvent: !!savedEvents?.some((e) => e.ev === 'express'),
        targetAtTH, canAtTH, targetOnSpur, canOnSpur, targetPaidEligible, canPaidEligible,
      }));
    `);
    assert.equal(unit.targetOffSpur, unit.trailhead, 'expressTarget returns Grand Promenade trailhead (node 6) for qualified off-spur rival with lap > 0');
    assert.equal(unit.canOffSpur, true, 'canExpress is true at 0 tickets with lap > 0');
    assert.equal(unit.costOffSpur, 0, 'expressCost is 0 with lap > 0');
    assert.equal(unit.rode, true, 'express() executes cleanly');
    assert.equal(unit.afterNode, unit.trailhead, 'player lands on Grand Promenade trailhead (node 6)');
    assert.notEqual(unit.afterNode, unit.tower, 'player does not land on Mountain Tower');
    assert.equal(unit.remToTower, 8, 'full 8-point Mountain Spur climb remains ahead');
    assert.equal(unit.afterLap, 1, 'p.lap decremented by 1 (2 -> 1)');
    assert.equal(unit.afterTickets, 0, '0 tickets deducted');
    assert.equal(unit.afterTurn, 0, 'turn ended cleanly (advanced back to player 0)');
    assert.equal(unit.afterQ, null, 'no landmark question opened');
    assert.equal(unit.savedExpressEvent, true, 'human express trail event saved on trailhead ride');
    assert.equal(unit.targetAtTH, null, 'expressTarget is null when already at Grand Promenade');
    assert.equal(unit.canAtTH, false, 'canExpress is false when already at Grand Promenade');
    assert.equal(unit.targetOnSpur, null, 'expressTarget is null when on Mountain Spur');
    assert.equal(unit.canOnSpur, false, 'canExpress is false when on Mountain Spur');
    assert.equal(unit.targetPaidEligible, null, 'expressTarget is null for qualified player with lap === 0');
    assert.equal(unit.canPaidEligible, false, 'qualified player cannot use paid Express once lap === 0');

    // 2. Full 400-game 2p & 4p Medium lead-sim --check -> 2p <= 65%, 4p <= 50%, 0 stalls, 0 fails, 0 warnings!
    const sim = spawnSync(process.execPath, ['tools/lead-sim.mjs', '400', 'both', '--check'], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
    assert.equal(sim.status, 0, 'lead-sim 400 both --check exits 0: ' + sim.stderr.slice(0, 500));
    const rows = sim.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(rows.length, 2, 'lead-sim returned 2p and 4p rows');
    for (const r of rows) {
      assert.equal(r.stalled, 0, `${r.label}: stalled === 0`);
      assert.equal(r.guardrails.fail, 0, `${r.label}: 0 guardrail fails`);
      assert.equal(r.guardrails.warn, 0, `${r.label}: 0 guardrail warnings (got ${JSON.stringify(r.guardrails.checks.filter((c) => c.status !== 'pass'))})`);
    }
    const r2 = rows.find((r) => r.label === '2p medium');
    const r4 = rows.find((r) => r.label === '4p medium');
    assert.ok(r2 && r2.firstToCollectWins <= 65, `2p firstToCollectWins ${r2?.firstToCollectWins}% <= 65%`);
    assert.ok(r4 && r4.firstToCollectWins <= 50, `4p firstToCollectWins ${r4?.firstToCollectWins}% <= 50%`);
  }),
];
