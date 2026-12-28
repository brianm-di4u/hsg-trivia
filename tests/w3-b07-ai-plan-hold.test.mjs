// W3-B07 (W4-P-N03 / merged W6-S3-03): separate AI decision from presentation scheduling,
// retain pending plan, remaining delay and RNG state across holds/detours, execute once on
// resume or skip, and discard cleanly on genuine turn/phase/trip supersession.
import assert from 'node:assert/strict';
import { phase, waitFor, H1 } from './helpers.mjs';

async function setHidden(t, hidden) {
  await t.page.evaluate((value) => {
    Object.defineProperties(document, {
      visibilityState: { configurable: true, value: value ? 'hidden' : 'visible' },
      hidden: { configurable: true, value },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function skipViaInput(t) {
  if (t.viewport === 'mobile') {
    const r = await t.page.locator('#board').boundingBox();
    await t.tap([r.x + r.width / 2, r.y + r.height / 2]);
  } else {
    await t.page.keyboard.press('x');
  }
}

async function setupMediumAtStart(t, { seed = 1, tickets = 5, stamps = [], aiSpeed = 'normal', stretch = 1 } = {}) {
  await t.page.evaluate((st) => { window.__TEST_BEAT_STRETCH = st; }, stretch);
  await t.game('scene', 'title');
  await t.game('setState', { settings: { passScreen: false, aiSpeed, timer: 0, motion: 'reduced', seenCoach: true } });
  await t.game('newGame', { mode: 'trail', players: [{ kind: 'ai', level: 'medium' }, H1], target: 6, seed: 7 });
  await t.game('act', 'stopAI');
  await t.game('setState', {
    trail: {
      phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0, pending: null, turn: 0, round: 1,
      players: [{ node: 0, stamps, lap: 0, tickets }, { node: 0, stamps: [], lap: 0, tickets: 3 }],
    },
  });
  await t.seed(seed);
  // Enter game scene to schedule exactly once from the seeded state.
  await t.game('scene', 'game');
  return waitFor(t, (s) => s.ui.aiPlan && s.ui.waits.length === 1, 3000, 'scheduled AI roll plan');
}

async function setupEasyChoose(t, { seed = 19, aiSpeed = 'normal', stretch = 1 } = {}) {
  await t.page.evaluate((st) => { window.__TEST_BEAT_STRETCH = st; }, stretch);
  await t.game('scene', 'title');
  await t.game('setState', { settings: { passScreen: false, aiSpeed, timer: 0, motion: 'reduced', seenCoach: true } });
  await t.game('newGame', { mode: 'trail', players: [{ kind: 'ai', level: 'easy' }, H1], target: 6, seed: 7 });
  await t.game('act', 'stopAI');
  await t.game('setState', {
    trail: {
      phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0, pending: null, turn: 0, round: 1,
      players: [{ node: 0, stamps: [], lap: 0, tickets: 3 }, { node: 0, stamps: [], lap: 0, tickets: 3 }],
    },
  });
  // Seed right before roll(1) so aiMaybe() on choose draws from seed 19 (0.0585 < 0.1 -> random idx 1 of 4).
  await t.seed(seed);
  await t.game('act', 'roll', 1);
  return waitFor(t, (s) => s.trail.phase === 'choose' && s.ui.aiPlan?.kind === 'choose' && s.ui.waits.length === 1, 3000, 'scheduled Easy choose plan');
}

const ORDER_EVENTS = [
  { y: 1832, e: 'Hot Springs Reservation set aside by Congress' },
  { y: 1922, e: 'Quapaw Bathhouse opens on Bathhouse Row' },
  { y: 1936, e: 'First Arkansas Derby runs at Oaklawn' },
];

async function setupMediumOrder(t, { seed = 1, aiSpeed = 'normal', stretch = 1 } = {}) {
  await t.page.evaluate((st) => { window.__TEST_BEAT_STRETCH = st; }, stretch);
  await t.game('scene', 'title');
  await t.game('setState', { settings: { passScreen: false, aiSpeed, timer: 0, motion: 'reduced', seenCoach: true } });
  await t.game('newGame', { mode: 'trail', players: [{ kind: 'ai', level: 'medium' }, H1], target: 6, seed: 7 });
  await t.game('act', 'stopAI');
  await t.game('setState', {
    trail: {
      phase: 'order', roll: 2, rerolled: false, dests: [], sel: 0, turn: 0, round: 1,
      pending: { kind: 'order', events: ORDER_EVENTS.map((e) => ({ ...e })), picks: [] },
      players: [{ node: 37, stamps: [], lap: 0, tickets: 5 }, { node: 0, stamps: [], lap: 0, tickets: 3 }],
    },
  });
  await t.seed(seed);
  await t.game('scene', 'game');
  return waitFor(t, (s) => s.trail.phase === 'order' && s.ui.aiPlan?.kind === 'order' && s.ui.waits.length === 1, 3000, 'scheduled Medium order plan');
}

export const tests = [
  {
    name: 'W4-P-N03 w4p-ai-plan-hold: Medium seed-1 at Start with 5 tickets rolls 1 without trolley across menu, hide, Passport, Help and skip',
    async run(t) {
      // 1. Uninterrupted control (fast cap 220 ms so timer fires naturally)
      const ctrlInit = await setupMediumAtStart(t, { seed: 1, tickets: 5, aiSpeed: 'fast', stretch: 1 });
      t.equal(ctrlInit.ui.aiPlan.kind, 'roll', 'control decides roll (0.627 >= 0.3), not trolley');
      t.equal(ctrlInit.ui.rng, 1831565814, 'control advances RNG once from seed 1 for trolley decision');
      const ctrlAfterRoll = await waitFor(t, (s) => s.trail.phase === 'choose', 3000, 'control Medium rolls');
      const ctrlSnap = {
        phase: ctrlAfterRoll.trail.phase,
        roll: ctrlAfterRoll.trail.roll,
        dests: ctrlAfterRoll.trail.dests,
        tickets: ctrlAfterRoll.trail.players[0].tickets,
        rng: ctrlAfterRoll.ui.rng,
        turn: ctrlAfterRoll.trail.turn,
        gaugeCues: ctrlAfterRoll.audio.log.filter((c) => c.name === 'gauge').slice(-1),
        debitCues: ctrlAfterRoll.audio.log.filter((c) => c.name === 'debit' || c.name === 'trolley').length,
      };
      t.equal(ctrlSnap.roll, 1, 'control Medium rolls 1');
      t.equal(ctrlSnap.tickets, 5, 'control Medium spends 0 tickets (no trolley)');
      t.equal(ctrlSnap.debitCues, 0, 'control emits no debit or trolley cue');
      await t.game('act', 'stopAI');

      // 2. Held run A: Pause menu + hidden + show + resume (natural timer completion after resume)
      const heldA = await setupMediumAtStart(t, { seed: 1, tickets: 5, aiSpeed: 'fast', stretch: 1 });
      t.equal(heldA.ui.aiPlan.kind, 'roll', 'heldA decides roll');
      t.equal(heldA.ui.rng, 1831565814, 'heldA matches initial RNG state');

      await t.game('act', 'ui', 'menu');
      const atMenu = await t.state();
      t.equal(atMenu.ui.held, true, 'menu holds game');
      await setHidden(t, true);
      await t.page.waitForTimeout(350);
      const whileHidden = await t.state();
      t.equal(whileHidden.trail.phase, 'roll', 'nothing resolves while menu + hidden');
      t.equal(whileHidden.ui.rng, 1831565814, 'RNG untouched while held');
      t.equal(whileHidden.ui.waits.length, 1, 'one beat retained while held');
      await setHidden(t, false);
      await t.page.waitForTimeout(260);
      const stillMenu = await t.state();
      t.equal(stillMenu.trail.phase, 'roll', 'showing tab while menu still open does not advance');
      await t.shot('w3-b07-medium-held');

      await t.game('act', 'ui', 'close-modal');
      const resA = await waitFor(t, (s) => s.trail.phase === 'choose', 3000, 'heldA rolls after resume');
      t.equal(resA.trail.roll, ctrlSnap.roll, 'heldA rolls 1 matching control');
      t.equal(resA.trail.dests, ctrlSnap.dests, 'heldA legal choices match control');
      t.equal(resA.trail.players[0].tickets, ctrlSnap.tickets, 'heldA keeps 5 tickets without trolley purchase');
      t.equal(resA.ui.rng, ctrlSnap.rng, 'heldA RNG matches control after roll');
      t.equal(resA.trail.turn, ctrlSnap.turn, 'heldA active actor matches control');
      t.equal(resA.audio.log.filter((c) => c.name === 'debit' || c.name === 'trolley').length, 0, 'heldA emits no debit/trolley cue');
      await t.game('act', 'stopAI');

      // 3. Held run B: Passport + Help detours + skip after resume (stretched wait so only skip advances)
      const heldB = await setupMediumAtStart(t, { seed: 1, tickets: 5, aiSpeed: 'normal', stretch: 100 });
      t.equal(heldB.ui.rng, 1831565814, 'heldB initial RNG state');

      await t.game('act', 'ui', 'passport');
      await t.page.waitForTimeout(120);
      t.equal((await t.state()).ui.held, true, 'Passport holds AI');
      t.equal((await t.state()).trail.phase, 'roll', 'no advance behind Passport');
      await t.game('act', 'ui', 'close-modal');

      await t.game('act', 'ui', 'goto', 'help');
      await t.page.waitForTimeout(120);
      t.equal((await t.state()).ui.held, true, 'Help detour holds AI');
      t.equal((await t.state()).ui.waits.length, 1, 'single AI beat kept across Help');
      await t.game('act', 'ui', 'back');

      const beforeSkip = await t.state();
      t.equal(beforeSkip.trail.phase, 'roll', 'still waiting before skip');
      t.equal(beforeSkip.ui.rng, 1831565814, 'RNG unchanged across Passport and Help');
      t.equal(beforeSkip.ui.aiPlan.kind, 'roll', 'same roll plan preserved after detours');

      await skipViaInput(t);
      const resB = await waitFor(t, (s) => s.trail.phase === 'choose', 3000, 'skip executes pending roll beat once');
      t.equal(resB.trail.roll, 1, 'skip after detours rolls 1');
      t.equal(resB.trail.dests, ctrlSnap.dests, 'skip legal choices match control');
      t.equal(resB.trail.players[0].tickets, 5, 'skip spends 0 tickets');
      t.equal(resB.ui.rng, ctrlSnap.rng, 'skip RNG matches control');
      t.equal(resB.ui.waits.length, 1, 'only the new choose beat is pending (no leftover roll beat)');
      await t.game('act', 'stopAI');
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 1; });
    },
  },
  {
    name: 'W4-P-N03 w4p-ai-plan-hold: Easy selected route remains fixed when interrupted before and after selection highlight',
    async run(t) {
      // 1. Control: Easy with seed 19 picks non-0 index 1 of 4 destinations on roll 1
      const ctrl0 = await setupEasyChoose(t, { seed: 19, aiSpeed: 'fast', stretch: 1 });
      const chosenTarget = ctrl0.ui.aiPlan.target;
      const expectedNode = ctrl0.trail.dests[1];
      t.equal(chosenTarget, expectedNode, 'Easy seed 19 selects non-zero random route index 1');
      t.equal(ctrl0.ui.rng, 3663131645, 'Easy random-move RNG consumed once at decision');
      const ctrlLanded = await waitFor(t, (s) => s.trail.phase !== 'choose' && s.trail.phase !== 'moving', 4000, 'control Easy lands on chosen route');
      const ctrlNode = ctrlLanded.trail.players[0].node;
      t.equal(ctrlNode, expectedNode, 'control Easy lands on exact planned node');
      await t.game('act', 'stopAI');

      // 2. Held Easy run: interrupt Beat 1 (before highlight), skip to Beat 2 (after route selected), interrupt Beat 2 via menu/hide/Passport/Help, then skip once to commit
      const held0 = await setupEasyChoose(t, { seed: 19, aiSpeed: 'normal', stretch: 100 });
      t.equal(held0.ui.aiPlan.stage, 'highlight', 'Beat 1 is highlight stage');
      t.equal(held0.ui.aiPlan.target, expectedNode, 'Beat 1 locks target node');

      // Interrupt Beat 1
      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await t.page.waitForTimeout(100);
      await setHidden(t, false);
      await t.game('act', 'ui', 'close-modal');
      t.equal((await t.state()).ui.aiPlan.target, expectedNode, 'Beat 1 target preserved after pause/hide');

      // Advance Beat 1 -> Easy highlights its selected route (sel === 1), enters Beat 2 (commit)
      await skipViaInput(t);
      const afterHighlight = await waitFor(t, (s) => s.trail.sel === 1 && s.ui.aiPlan?.stage === 'commit', 3000, 'Easy selects route and waits to commit');
      t.equal(afterHighlight.trail.phase, 'choose', 'still in choose during post-selection wait');
      t.equal(afterHighlight.ui.aiPlan.target, expectedNode, 'Beat 2 locks exact selected node');
      t.equal(afterHighlight.ui.rng, 3663131645, 'no extra RNG draw on Beat 1 highlight');
      await t.shot('w3-b07-easy-route-held');

      // Interrupt Beat 2 after Easy has selected its route: menu + hide + Passport + Help
      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await t.page.waitForTimeout(150);
      t.equal((await t.state()).trail.phase, 'choose', 'Beat 2 does not commit while menu + hidden');
      await setHidden(t, false);
      await t.game('act', 'ui', 'close-modal');

      await t.game('act', 'ui', 'passport');
      await t.page.waitForTimeout(100);
      await t.game('act', 'ui', 'close-modal');

      await t.game('act', 'ui', 'goto', 'help');
      await t.page.waitForTimeout(100);
      await t.game('act', 'ui', 'back');

      const postHold = await t.state();
      t.equal(postHold.trail.phase, 'choose', 'still in choose after Beat 2 holds');
      t.equal(postHold.trail.sel, 1, 'selected Easy route index stays fixed');
      t.equal(postHold.ui.aiPlan.stage, 'commit', 'Beat 2 commit plan stays intact');
      t.equal(postHold.ui.aiPlan.target, expectedNode, 'Beat 2 target stays fixed');
      t.equal(postHold.ui.rng, 3663131645, 'RNG state unchanged through Beat 2 holds');

      // Skip advances Beat 2 once -> moves to exact node
      await skipViaInput(t);
      await t.game('act', 'finishAnim');
      const heldLanded = await waitFor(t, (s) => s.trail.phase !== 'choose' && s.trail.phase !== 'moving', 4000, 'held Easy lands');
      t.equal(heldLanded.trail.players[0].node, ctrlNode, 'held Easy lands on exact same node as control');
      t.equal(heldLanded.trail.players[0].tickets, ctrlLanded.trail.players[0].tickets, 'Easy tickets match control');
      await t.game('act', 'stopAI');
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 1; });
    },
  },
  {
    name: 'W4-P-N03 w6s3-ai-hold: Medium order phase (seed 1) and seeded discretionary trolley fare match control across pause, hide, hostHold and skip',
    async run(t) {
      // Part A: Medium order phase, seed 1 (0.627 >= 0.6 -> scrambled timeline, ok === false)
      const ordCtrl0 = await setupMediumOrder(t, { seed: 1, aiSpeed: 'fast', stretch: 1 });
      t.equal(ordCtrl0.ui.aiPlan.ok, false, 'control order plan decides scramble (ok=false) from seed 1');
      t.equal(ordCtrl0.ui.aiPlan.picks, [1, 0, 2], 'control order picks match [1,0,2]');
      t.equal(ordCtrl0.ui.rng, 1831565814, 'control order draws once');
      const ordCtrlRes = await waitFor(t, (s) => s.trail.phase === 'orderResult', 3000, 'control order finishes');
      const ordCtrlSnap = {
        ok: ordCtrlRes.trail.pending.ok,
        picks: ordCtrlRes.trail.pending.picks,
        rng: ordCtrlRes.ui.rng,
        turn: ordCtrlRes.trail.turn,
        tickets: ordCtrlRes.trail.players[0].tickets,
      };
      t.equal(ordCtrlSnap.ok, false, 'control orderResult is false (scrambled)');
      await t.game('act', 'stopAI');

      // Held order phase: pause menu + hidden + pagehide/pageshow + hostHold + blocked skip attempt + skip after release
      const ordHeld0 = await setupMediumOrder(t, { seed: 1, aiSpeed: 'normal', stretch: 100 });
      t.equal(ordHeld0.ui.aiPlan.ok, false, 'held order plan decides scramble');
      t.equal(ordHeld0.ui.rng, 1831565814, 'held order RNG matches control');

      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await t.page.waitForTimeout(260);
      t.equal((await t.state()).trail.phase, 'order', 'order does not advance while hidden + paused');
      await t.page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      await setHidden(t, false);
      await t.game('act', 'hostHold', true);
      await t.game('act', 'ui', 'close-modal');
      // Try skipping while hostHold is active: must be ignored!
      await skipViaInput(t);
      await t.page.waitForTimeout(100);
      const stillBlocked = await t.state();
      t.equal(stillBlocked.ui.held, true, 'hostHold still active after menu closes');
      t.equal(stillBlocked.trail.phase, 'order', 'skip ignored while hostHold active');
      t.equal(stillBlocked.ui.rng, 1831565814, 'RNG unchanged across all holds');

      // Release hostHold, skip once -> commits order once with no duplicate callback
      await t.game('act', 'hostHold', false);
      await skipViaInput(t);
      const ordHeldRes = await waitFor(t, (s) => s.trail.phase === 'orderResult', 3000, 'held order finishes once on skip');
      t.equal(ordHeldRes.trail.pending.ok, ordCtrlSnap.ok, 'held orderResult ok matches control');
      t.equal(ordHeldRes.trail.pending.picks, ordCtrlSnap.picks, 'held orderResult picks match control');
      t.equal(ordHeldRes.ui.rng, ordCtrlSnap.rng, 'held orderResult RNG matches control');
      t.equal(ordHeldRes.trail.turn, ordCtrlSnap.turn, 'held orderResult turn matches control');
      t.equal(ordHeldRes.trail.players[0].tickets, ordCtrlSnap.tickets, 'held orderResult tickets match control');
      t.equal(ordHeldRes.ui.waits.length, 1, 'exactly one orderResult beat queued (no duplicate order callback)');
      await t.game('act', 'stopAI');

      // Part B: Rival travel with seeded discretionary trolley fare (state 1831565814 -> 0.002736 < 0.3 -> trolley with positive gain=2!)
      const trolCtrl0 = await setupMediumAtStart(t, { seed: 1831565814, tickets: 5, stamps: ['History'], aiSpeed: 'fast', stretch: 1 });
      t.equal(trolCtrl0.ui.aiPlan.kind, 'trolley', 'seed 1831565814 chooses discretionary trolley fare');
      const trolTarget = trolCtrl0.ui.aiPlan.target;
      const trolCtrlDone = await waitFor(t, (s) => s.trail.turn === 1, 5000, 'control trolley finishes turn');
      const trolCtrlSnap = {
        node: trolCtrlDone.trail.players[0].node,
        tickets: trolCtrlDone.trail.players[0].tickets,
        turn: trolCtrlDone.trail.turn,
        rng: trolCtrlDone.ui.rng,
      };
      t.equal(trolCtrlSnap.node, trolTarget, 'control arrived at planned trolley stop');
      t.equal(trolCtrlSnap.tickets, 3, 'control paid exact 2-ticket trolley fare (5 -> 3)');

      const trolHeld0 = await setupMediumAtStart(t, { seed: 1831565814, tickets: 5, stamps: ['History'], aiSpeed: 'normal', stretch: 100 });
      t.equal(trolHeld0.ui.aiPlan.kind, 'trolley', 'held chooses same trolley plan');
      t.equal(trolHeld0.ui.aiPlan.target, trolTarget, 'held locks same trolley stop');

      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await t.page.waitForTimeout(260);
      t.equal((await t.state()).trail.players[0].tickets, 5, 'fare not debited while held');
      await setHidden(t, false);
      await t.game('act', 'ui', 'close-modal');
      await t.game('act', 'ui', 'goto', 'help');
      await t.game('act', 'ui', 'back');
      t.equal((await t.state()).ui.aiPlan.target, trolTarget, 'trolley target preserved after holds');
      await skipViaInput(t);
      await t.game('act', 'finishAnim');
      const trolHeldDone = await waitFor(t, (s) => s.trail.turn === 1, 4000, 'held trolley finishes turn once');
      t.equal(trolHeldDone.trail.players[0].node, trolCtrlSnap.node, 'held trolley stop matches control');
      t.equal(trolHeldDone.trail.players[0].tickets, trolCtrlSnap.tickets, 'held trolley debit matches control (3 tickets)');
      t.equal(trolHeldDone.trail.turn, trolCtrlSnap.turn, 'held next actor matches control');
      t.equal(trolHeldDone.ui.rng, trolCtrlSnap.rng, 'held RNG matches control');
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 1; });
    },
  },
  {
    name: 'W4-P-N03 lifecycle supersession: manual proceed retires stale beat, direct scene(help) holds, continue-trail schedules once, and trip replacement discards old plan',
    async run(t) {
      // 1. Manual Enter/Space proceed during AI orderResult retires stale orderResult beat so next skip advances warp cleanly
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 100; });
      await t.game('scene', 'title');
      await t.game('setState', { settings: { passScreen: false, aiSpeed: 'normal', timer: 0, motion: 'reduced', seenCoach: true } });
      await t.game('newGame', { mode: 'trail', players: [{ kind: 'ai', level: 'medium' }, H1], target: 6, seed: 7 });
      await t.game('act', 'stopAI');
      await t.game('setState', {
        trail: {
          phase: 'orderResult', turn: 0, round: 1,
          pending: { kind: 'order', events: ORDER_EVENTS, picks: [0, 1, 2], ok: true },
          players: [{ node: 37, stamps: [], lap: 0, tickets: 5 }, { node: 0, stamps: [], lap: 0, tickets: 3 }],
        },
      });
      await t.game('scene', 'game');
      await waitFor(t, (s) => s.ui.aiPlan?.phase === 'orderResult' && s.ui.waits.length === 1, 3000, 'orderResult scheduled');
      await t.page.keyboard.press('Enter');
      const atWarp = await waitFor(t, (s) => s.trail.phase === 'warp', 3000, 'manual Enter advanced to warp');
      t.equal(atWarp.ui.waits.length, 1, 'stale orderResult beat retired on manual proceed (only 1 warp beat remains)');
      t.equal(atWarp.ui.aiPlan.phase, 'warp', 'aiPlan updated to warp');

      // 2. Direct scene('help') detour holds gameplay and freezes waits
      await t.game('scene', 'help');
      const atDirectHelp = await t.state();
      t.equal(atDirectHelp.ui.held, true, 'direct scene(help) holds AI');
      t.equal(atDirectHelp.ui.waits.length, 1, 'warp beat kept across direct scene(help)');
      await t.game('act', 'ui', 'back');
      t.equal((await t.state()).ui.held, false, 'back releases direct scene(help) hold');
      t.equal((await t.state()).ui.aiPlan.phase, 'warp', 'warp plan preserved after direct help return');

      // 3. Trip replacement discards old Easy choose Beat 2 plan so it never fires on the new trip
      await setupEasyChoose(t, { seed: 19, aiSpeed: 'normal', stretch: 100 });
      await skipViaInput(t);
      await waitFor(t, (s) => s.ui.aiPlan?.stage === 'commit', 3000, 'Easy choose Beat 2 armed');
      await t.game('newGame', { mode: 'trail', players: [H1], target: 6, seed: 3 });
      const newTrip = await t.state();
      t.equal(newTrip.ui.waits.length, 0, 'new human trip discarded old AI Beat 2');
      t.equal(newTrip.ui.aiPlan, null, 'no stale AI plan on new human trip');

      // 4. continue-trail on an AI turn schedules exactly one beat (never double-calls aiMaybe)
      await t.game('scene', 'title');
      await t.page.evaluate(() => {
        const cur = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}');
        cur.v = 1;
        cur.trail = {
          target: 6, qdiff: 'adaptive', timerStart: 0, timerMixed: false,
          round: 1, turn: 0, phase: 'roll', roll: null, rollSeq: 0, rerolled: false, dests: [], sel: 0,
          players: [
            { id: 0, name: 'Miss Promenade', persona: 'Miss Promenade', kind: 'ai', level: 'medium', shape: 'circle', color: '#D7263D', node: 0, stamps: [], tickets: 5, rerolls: 0, skill: 0.35, skip: false, correct: 0, answered: 0, catStats: {}, streak: 0 },
            { id: 1, name: 'Ada', kind: 'human', level: 'medium', shape: 'square', color: '#1D5BD6', node: 0, stamps: [], tickets: 3, rerolls: 0, skill: 0.35, skip: false, correct: 0, answered: 0, catStats: {}, streak: 0 },
          ],
          pending: null, log: ['A new trip begins.'], winner: null, lastTurnAt: Date.now(),
        };
        cur.asked = []; cur.rng = 1;
        localStorage.setItem('hs-trivia-v1', JSON.stringify(cur));
      });
      await t.reload();
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 100; });
      await t.game('act', 'ui', 'continue-trail');
      const cont = await waitFor(t, (s) => s.scene === 'game' && s.trail && s.ui.waits.length > 0, 3000, 'continued AI trip');
      t.equal(cont.ui.waits.length, 1, 'continue-trail on AI turn schedules exactly 1 beat (no duplicate aiMaybe)');
      assert.ok(cont.ui.aiPlan && cont.ui.aiPlan.phase === 'roll', 'continue-trail holds one valid roll plan');
      await t.game('act', 'stopAI');
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 1; });
    },
  },
];
