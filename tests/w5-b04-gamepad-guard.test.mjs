// WF-7 Wave 5 Batch W5-B04 — W6-P-N02:
// Gamepad A (button 0) enforces KEY_GUARD_MS (250 ms) double-press protection across
// non-choose transitions (Time Warp orderResult -> warp, solo feedback -> roll, Pass
// the device -> roll, and Roll A -> X re-roll) while allowing deliberate presses once
// the guard window expires.
import { H1, H2, soloGame, landOn, phase, waitFor } from './helpers.mjs';

function fakePad() {
  window.__pad = {};
  window.__padPolls = 0;
  navigator.getGamepads = () => {
    window.__padPolls++;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad[i] })) }];
  };
}

// Fire one button press and release synchronized to actual pollPad() frames inside the page.
async function padTap(t, btn) {
  return t.page.evaluate((b) => new Promise((resolve) => {
    const waitPolls = (n, done) => {
      const target = window.__padPolls + n;
      const step = () => (window.__padPolls >= target ? done() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    };
    window.__pad[b] = true;
    waitPolls(1, () => {
      const pressedAt = performance.now();
      const afterDown = window.__game.getState();
      window.__pad[b] = false;
      waitPolls(1, () => resolve({ pressedAt, state: afterDown }));
    });
  }), btn);
}

// Fire two button presses ~gapMs apart inside the page so CDP round-trip latency cannot
// drift past the 250 ms KEY_GUARD_MS window.
async function padDoubleTap(t, btn1, btn2, gapMs = 80) {
  return t.page.evaluate(({ b1, b2, gap }) => new Promise((resolve) => {
    const waitPolls = (n, done) => {
      const target = window.__padPolls + n;
      const step = () => (window.__padPolls >= target ? done() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    };
    window.__pad[b1] = true;
    waitPolls(1, () => {
      const t1 = performance.now();
      const s1 = window.__game.getState();
      const focus1 = document.activeElement?.dataset?.key || null;
      window.__pad[b1] = false;
      waitPolls(1, () => {
        const waitGap = () => {
          if (performance.now() - t1 < gap) return requestAnimationFrame(waitGap);
          const guardBefore2 = window.__game.getState().ui.keyGuard;
          window.__pad[b2] = true;
          waitPolls(1, () => {
            const t2 = performance.now();
            const s2 = window.__game.getState();
            const focus2 = document.activeElement?.dataset?.key || null;
            window.__pad[b2] = false;
            waitPolls(1, () => resolve({
              dt: Math.round(t2 - t1),
              guardAfter1: s1.ui.keyGuard,
              guardBefore2,
              phase1: s1.trail?.phase,
              phase2: s2.trail?.phase,
              rerolled2: !!s2.trail?.rerolled,
              tickets2: s2.trail?.players?.[0]?.tickets,
              focus1,
              focus2,
            }));
          });
        };
        requestAnimationFrame(waitGap);
      });
    });
  }), { b1: btn1, b2: btn2, gap: gapMs });
}

export const tests = [
  {
    name: 'W6-P-N02 gamepad_a_enforces_key_guard_on_warp_and_roll_transitions: 80 ms Gamepad A double-tap is blocked on orderResult->warp, feedback->roll, pass->roll, and Roll A->X re-roll, and works after KEY_GUARD_MS',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      // 1. Time Warp orderResult (ok === true, Continue focused) -> warp (first landmark focused).
      await soloGame(t, { seed: 91, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const s0 = await t.state();
      t.equal(s0.ui.keyGuardMs, 250, 'default KEY_GUARD_MS is 250 ms');
      const warpNode = s0.board.types.lastIndexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await waitFor(t, (s) => s.ui.focus === 'proceed:' && s.ui.keyGuard === 0, 3000, 'Continue focused on orderResult');

      const warpDouble = await padDoubleTap(t, 0, 0, 80);
      t.expect(warpDouble.dt >= 75 && warpDouble.dt < 250, `orderResult double-tap gap inside 250 ms (${warpDouble.dt} ms)`);
      t.equal(warpDouble.phase1, 'warp', 'first A transitions orderResult -> warp');
      t.expect(warpDouble.guardAfter1 > 0, `first A stamps keyGuard (${warpDouble.guardAfter1} ms)`);
      t.expect(warpDouble.guardBefore2 > 0, `keyGuard still active before 80 ms second A (${warpDouble.guardBefore2} ms)`);
      t.equal(warpDouble.phase2, 'warp', '80 ms second A is ignored and does not commit the auto-focused landmark warp');
      t.expect(/^warp:/.test(warpDouble.focus2 || ''), `first warp destination remains focused (${warpDouble.focus2})`);

      // Wait for KEY_GUARD_MS to expire via game state, then deliberate A commits the warp.
      await waitFor(t, (s) => s.ui.keyGuard === 0, 3000, 'keyGuard clears on warp');
      await padTap(t, 0);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');

      // 2. Solo feedback (Continue focused) -> roll (Roll focused).
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await waitFor(t, (s) => s.ui.focus === 'proceed:' && s.ui.keyGuard === 0, 3000, 'Continue focused on feedback');

      const rollDouble = await padDoubleTap(t, 0, 0, 80);
      t.expect(rollDouble.dt >= 75 && rollDouble.dt < 250, `feedback double-tap gap inside 250 ms (${rollDouble.dt} ms)`);
      t.equal(rollDouble.phase1, 'roll', 'first A transitions feedback -> roll');
      t.expect(rollDouble.guardAfter1 > 0, `first A stamps keyGuard on feedback -> roll (${rollDouble.guardAfter1} ms)`);
      t.equal(rollDouble.phase2, 'roll', '80 ms second A is ignored and does not immediately fire Roll');
      t.equal(rollDouble.focus2, 'roll:', 'Roll button stays focused after ignored double-tap');

      // Deliberate A after KEY_GUARD_MS rolls cleanly into choose.
      await waitFor(t, (s) => s.ui.keyGuard === 0, 3000, 'keyGuard clears on roll');
      const rollTicketsBefore = (await t.state()).trail.players[0].tickets;
      const rollThenX = await padDoubleTap(t, 0, 2, 80);
      t.expect(rollThenX.dt >= 75 && rollThenX.dt < 250, `roll A -> X gap inside 250 ms (${rollThenX.dt} ms)`);
      t.equal(rollThenX.phase1, 'choose', 'deliberate A after guard rolls into choose');
      t.equal(rollThenX.phase2, 'choose', '80 ms X after Roll A stays in choose');
      t.equal(rollThenX.rerolled2, false, '80 ms X after Roll A does not re-roll');
      t.equal(rollThenX.tickets2, rollTicketsBefore, '80 ms X after Roll A spends zero tickets');

      // Deliberate X after KEY_GUARD_MS re-rolls normally.
      await waitFor(t, (s) => s.ui.keyGuard === 0, 3000, 'keyGuard clears before deliberate X re-roll');
      await padTap(t, 2);
      const afterReroll = await t.state();
      t.equal(afterReroll.trail.rerolled, true, 'deliberate X after guard re-rolls');
      t.equal(afterReroll.trail.players[0].tickets, rollTicketsBefore - 1, 'deliberate X spends 1 ticket');

      // 3. Hot-seat Pass the device (Continue focused) -> roll (Roll focused).
      await t.seed(92);
      await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, timer: 0, passScreen: true } });
      await t.game('newGame', { mode: 'trail', players: [H1, H2], target: 6, seed: 92 });
      await phase(t, 'pass');
      await waitFor(t, (s) => s.ui.focus === 'pass:' && s.ui.keyGuard === 0, 3000, 'Pass button focused');
      const passDouble = await padDoubleTap(t, 0, 0, 80);
      t.expect(passDouble.dt >= 75 && passDouble.dt < 250, `pass double-tap gap inside 250 ms (${passDouble.dt} ms)`);
      t.equal(passDouble.phase1, 'roll', 'first A dismisses Pass the device to roll');
      t.equal(passDouble.phase2, 'roll', '80 ms second A on Pass -> roll does not fire Roll');
      await waitFor(t, (s) => s.ui.keyGuard === 0, 3000, 'keyGuard clears after Pass');
      await padTap(t, 0);
      await phase(t, 'choose');
    },
  },
  {
    name: 'W6-P-N03 gamepad_lifeline_clears_reveal_guard_parity: L1/R1 50/50 lifeline clears ui.revealGuardAt so immediate follow-up gamepad face button submits inside widened 8000 ms guard',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      await soloGame(t, { seed: 93, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ tickets: 6 }] } });
      const catNode = (await t.state()).board.types.indexOf('cat');

      // Widen guard to 8000 ms so ui.revealAt stays active well past the L1 -> face-button sequence.
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await landOn(t, catNode);
      await phase(t, 'question');

      // Control: immediate face button without lifeline is blocked inside the 8000 ms reveal guard.
      const beforeBlock = await t.state();
      t.expect(beforeBlock.ui.revealGuard > 1000, `revealGuard active on fresh question (${beforeBlock.ui.revealGuard} ms)`);
      await padTap(t, 1);
      t.equal((await t.state()).question.chosen, null, 'unassisted gamepad B is blocked inside revealGuard');

      // Press L1 (button 4 -> lifeline): eliminates 2 wrong choices and clears ui.revealGuardAt.
      const ticketsBefore = (await t.state()).trail.players[0].tickets;
      await padTap(t, 4);
      const afterHint = await waitFor(t, (s) => s.question && s.question.removed.length === 2, 3000, 'L1 activates 50/50 lifeline');
      t.equal(afterHint.trail.players[0].tickets, ticketsBefore - 2, 'L1 lifeline spends 2 tickets');
      t.equal(afterHint.ui.revealGuard, 0, 'L1 lifeline clears ui.revealGuardAt immediately');
      const revealElapsed = await t.page.evaluate(() => Math.round(performance.now() - window.__game.getState().ui.revealAt));
      t.expect(revealElapsed < 8000, `still well inside ui.revealAt 8000 ms window (${revealElapsed} ms elapsed)`);

      // Immediately press gamepad face button for a remaining non-removed answer choice.
      const liveIdx = [0, 1, 2, 3].find((idx) => !afterHint.question.removed.includes(idx));
      await padTap(t, liveIdx);
      const afterAns = await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, 'immediate gamepad face button submits after L1 lifeline');
      t.equal(afterAns.question.chosen, liveIdx, `gamepad face button ${liveIdx} submitted immediately after L1 lifeline cleared revealGuardAt`);
      t.equal(afterAns.trail.phase, 'feedback', 'advanced cleanly to feedback');

      // Also verify R1 (button 5) parity on a second question.
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await landOn(t, catNode);
      await phase(t, 'question');
      await padTap(t, 5);
      const afterR1 = await waitFor(t, (s) => s.question && s.question.removed.length === 2, 3000, 'R1 activates 50/50 lifeline');
      t.equal(afterR1.ui.revealGuard, 0, 'R1 lifeline clears ui.revealGuardAt immediately');
      const liveIdx2 = [0, 1, 2, 3].find((idx) => !afterR1.question.removed.includes(idx));
      await padTap(t, liveIdx2);
      const afterAns2 = await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, 'immediate gamepad face button submits after R1 lifeline');
      t.equal(afterAns2.question.chosen, liveIdx2, `gamepad face button ${liveIdx2} submitted immediately after R1 lifeline`);
    },
  },
];

