// WF-7 Wave 12 Batch W12-B01 regression tests for W6-P-N03:
// Non-question keyboard digit shortcuts (choose 1-9, order 1-3, warp 1-9, routes 1-9,
// and trolley 1-N) respect KEY_GUARD_MS (250 ms) transition guards and unlock
// immediately on intentional Arrow navigation.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

// Dispatch a real keydown inside the page at an exact elapsed delay from an in-page anchor
// so browser/CDP latency cannot drift across the 250 ms KEY_GUARD_MS window.
async function waitElapsed(t, anchorFn, ms) {
  await t.page.evaluate(({ src, target }) => new Promise((resolve) => {
    const getAnchor = new Function('return (' + src + ')()');
    const step = () => {
      if (performance.now() - getAnchor() >= target) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), { src: anchorFn.toString(), target: ms });
}

export const tests = [
  {
    name: 'W6-P-N03 choose_and_order_digit_keys_respect_transition_guard: real 250 ms guard blocks 60 ms choose digit and 60 ms choose->order double-tap bounce, then allows deliberate digit after 260 ms',
    viewports: ['desktop'],
    async run(t) {
      // Node 36 (Ban Johnson Field) roll 1 puts Time Warp (node 37) at destination 1 (index 0).
      await soloGame(t, { seed: 1201, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ node: 36, tickets: 6 }] } });
      const s0 = await t.state();
      t.equal(s0.ui.keyGuardMs, 250, 'default KEY_GUARD_MS is 250 ms');

      // Run roll + 60 ms press '1' inside page to guarantee sub-250 ms timing.
      const chooseEarly = await t.page.evaluate(() => new Promise((resolve) => {
        window.__game.act('roll', 1);
        const listAt = window.__game.getState().ui.listAt;
        const step = () => {
          const dt = performance.now() - listAt;
          if (dt < 60) return requestAnimationFrame(step);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
          const st = window.__game.getState();
          resolve({ dt: Math.round(dt), phase: st.trail.phase, node: st.trail.players[0].node, dest0: st.trail.dests[0] });
        };
        requestAnimationFrame(step);
      }));
      t.expect(chooseEarly.dt >= 55 && chooseEarly.dt < 250, `early choose '1' fired inside 250 ms window (${chooseEarly.dt} ms)`);
      t.equal(chooseEarly.dest0, 37, 'destination 1 is Time Warp (node 37)');
      t.equal(chooseEarly.phase, 'choose', '60 ms digit 1 inside ui.listAt does not commit movement');
      t.equal(chooseEarly.node, 36, 'traveler stays on node 36');

      // Wait past 260 ms from ui.listAt, then fire '1' twice 60 ms apart:
      // first '1' lands on Time Warp and enters 'order'; 60 ms bounce '1' must NOT pick Event 1.
      const doubleTap = await t.page.evaluate(() => new Promise((resolve) => {
        const listAt = window.__game.getState().ui.listAt;
        const waitReady = () => {
          if (performance.now() - listAt < 265) return requestAnimationFrame(waitReady);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
          const after1 = window.__game.getState();
          const t1 = performance.now();
          const waitBounce = () => {
            const dt = performance.now() - t1;
            if (dt < 60) return requestAnimationFrame(waitBounce);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
            const after2 = window.__game.getState();
            resolve({
              dt: Math.round(dt),
              phase1: after1.trail.phase,
              node1: after1.trail.players[0].node,
              picks1: after1.trail.pending?.picks || [],
              phase2: after2.trail.phase,
              picks2: after2.trail.pending?.picks || [],
            });
          };
          requestAnimationFrame(waitBounce);
        };
        requestAnimationFrame(waitReady);
      }));
      t.expect(doubleTap.dt >= 55 && doubleTap.dt < 250, `order bounce '1' fired inside 250 ms (${doubleTap.dt} ms)`);
      t.equal(doubleTap.phase1, 'order', 'deliberate digit 1 after 260 ms enters Time Warp order phase');
      t.equal(doubleTap.node1, 37, 'traveler moved onto Time Warp (37)');
      t.equal(doubleTap.picks1, [], 'order opens with empty picks');
      t.equal(doubleTap.phase2, 'order', '60 ms bounce stays in order');
      t.equal(doubleTap.picks2, [], '60 ms bounce digit 1 does not lock Event 1 inside transition guard');

      // After 265 ms past order entry, deliberate '1' picks Event 1 cleanly.
      await waitElapsed(t, () => window.__game.getState().ui.promptAt || 0, 265);
      await t.page.keyboard.press('1');
      const afterOrderPick = await t.state();
      t.equal(afterOrderPick.trail.pending.picks, [0], 'deliberate digit 1 after 250 ms guard locks Event 1');
    },
  },
  {
    name: 'W6-P-N03 warp_routes_trolley_and_arrow_unlock: warp, routes, and trolley digit shortcuts respect transition guard and clear immediately on Arrow navigation',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, { seed: 1202, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const s0 = await t.state();
      const trolleyStart = s0.board.trolleys[0];
      await t.game('setState', {
        trail: {
          players: [{
            node: trolleyStart,
            tickets: 8,
            stamps: ['Food & Culture', 'History', 'Entertainment', 'Nature & Lakes'],
          }],
        },
      });
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });

      // 1) Trolley modal: digit '1' blocked inside guard; ArrowDown unlocks immediately, then '1' rides.
      await t.page.keyboard.press('t');
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley modal opens');
      await t.page.keyboard.press('1');
      let st = await t.state();
      t.equal(st.ui.modal, 'trolley', 'trolley digit 1 blocked inside guard');
      t.equal(st.trail.players[0].node, trolleyStart, 'trolley did not depart inside guard');
      t.equal(st.trail.players[0].tickets, 8, 'trolley did not spend tickets inside guard');

      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('1');
      await waitFor(t, (s) => s.ui.modal === null && s.trail.players[0].node !== trolleyStart, 3000, 'trolley digit 1 commits after Arrow unlock');
      t.equal((await t.state()).trail.players[0].tickets, 6, 'trolley spent 2 tickets after deliberate Arrow + digit 1');

      // 2) Warp phase: digit '1' blocked inside guard; routes modal over warp also blocks digit '1' inside guard; Arrow unlocks routes digit '1'.
      const warpNode = s0.board.types.lastIndexOf('warp');
      await t.game('setState', { trail: { phase: 'order', pending: { kind: 'order', events: [{ y: 1832, e: 'A', s: 'S' }, { y: 1900, e: 'B', s: 'S' }, { y: 1950, e: 'C', s: 'S' }], picks: [] } } });
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      const sWarp = await phase(t, 'warp');
      const warpOpts = sWarp.trail.pending.options;
      t.expect(warpOpts.includes(6) && warpOpts.includes(5), `warp options include trailhead (6) and Quapaw Baths (5): ${warpOpts.join(',')}`);

      await t.page.keyboard.press('1');
      st = await t.state();
      t.equal(st.trail.phase, 'warp', 'warp digit 1 blocked inside guard');

      // Open 'routes' modal by clicking midpoint of nodes 6 and 5 on the board.
      if (st.ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(6000);
      const pt = await t.page.evaluate(() => {
        const a = __game.act('screenOf', 6);
        const b = __game.act('screenOf', 5);
        return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
      });
      await t.page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'routes modal opens over warp');

      // Digit '1' inside routes modal is blocked inside guard.
      await t.page.keyboard.press('1');
      st = await t.state();
      t.equal(st.ui.modal, 'routes', 'routes digit 1 blocked inside guard');
      t.equal(st.trail.phase, 'warp', 'routes digit 1 did not commit warp inside guard');

      // Intentional ArrowDown clears routes guard -> digit '1' commits cleanly.
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('1');
      await waitFor(t, (s) => s.ui.modal === null && s.trail.phase !== 'warp', 3000, 'routes digit 1 commits after Arrow unlock');

      // 3) Choose phase Arrow unlock: roll into choose, verify '1' blocked, ArrowDown unlocks '1'.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, pending: null, players: [{ node: 36 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.page.keyboard.press('1');
      t.equal((await t.state()).trail.phase, 'choose', 'choose digit 1 blocked inside 8000 ms guard');
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('1');
      await phase(t, 'order');
      t.equal((await t.state()).trail.players[0].node, 37, 'choose digit 1 commits immediately after Arrow key clears ui.listAt');
    },
  },
];
