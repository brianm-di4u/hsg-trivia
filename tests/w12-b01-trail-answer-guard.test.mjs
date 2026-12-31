// WF-7 Wave 12 Batch W12-B01 regression tests for W6-S5-01 (CD-WF6-45):
// In Trail Game under reduced motion, keyboard answer digits (1-4) and Grand Tour
// all-in 'a' respect the 250 ms ui.revealGuardAt guard on synchronous transitions
// (choose '1' -> question, wager '1' -> question, Grand Tour all-in 'a' -> question),
// unlock immediately after 50/50 lifeline clears ui.revealGuardAt, and NEVER delay
// immediate explicit a-d answer letters in Solo Quick 10 (CD-WF6-45).
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

async function doubleKeyInPage(t, key, gapMs = 80) {
  return t.page.evaluate(({ k, gap }) => new Promise((resolve) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const s1 = window.__game.getState();
    const t1 = performance.now();
    const step = () => {
      const dt = performance.now() - t1;
      if (dt < gap) return requestAnimationFrame(step);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      const s2 = window.__game.getState();
      resolve({
        dt: Math.round(dt),
        phase1: s1.trail?.phase,
        chosen1: s1.question?.chosen ?? null,
        wager1: s1.question?.wager ?? null,
        phase2: s2.trail?.phase,
        chosen2: s2.question?.chosen ?? null,
      });
    };
    requestAnimationFrame(step);
  }), { k: key, gap: gapMs });
}

export const tests = [
  {
    name: 'W6-S5-01 trail_digit_and_allin_reveal_guard_without_breaking_quiz_letters: blocks 80 ms duplicate Trail digit 1 and Grand Tour all-in a, unlocks after 250 ms or 50/50 lifeline, and keeps Solo Quick 10 explicit b/c/d immediate',
    viewports: ['desktop'],
    async run(t) {
      // 1) Trail choose -> question synchronous double-tap '1' (under reduced motion, default 250 ms guard)
      await soloGame(t, { seed: 1211, target: 8, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ node: 0, tickets: 12 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      // Wait past listAt guard so the first '1' commits travel into a question.
      await t.page.waitForFunction(() => performance.now() - window.__game.getState().ui.listAt >= window.__game.getState().ui.keyGuardMs + 15, null, { timeout: 3000 });

      const chooseDup = await doubleKeyInPage(t, '1', 80);
      t.expect(chooseDup.dt >= 75 && chooseDup.dt < 250, `choose->question dup gap inside 250 ms (${chooseDup.dt} ms)`);
      t.equal(chooseDup.phase1, 'question', 'first digit 1 from choose opens Trail question synchronously');
      t.equal(chooseDup.chosen1, null, 'question starts unanswered');
      t.equal(chooseDup.phase2, 'question', '80 ms duplicate digit 1 keeps question open');
      t.equal(chooseDup.chosen2, null, '80 ms duplicate digit 1 does not submit Choice A');

      // After 250 ms revealGuard expires, deliberate '1' submits Choice A.
      await waitFor(t, (s) => s.ui.revealGuard === 0, 3000, 'revealGuard expires on choose question');
      await t.page.keyboard.press('1');
      const afterChooseAns = await phase(t, 'feedback');
      t.equal(afterChooseAns.question.chosen, 0, 'deliberate digit 1 after 250 ms submits Choice A');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 2) Post Time wager '1' -> question synchronous double-tap '1', then immediate unlock via 50/50 lifeline ('f')
      const wagerNode = (await t.state()).board.types.indexOf('wager');
      await landOn(t, wagerNode);
      await phase(t, 'wager');
      const wagerDup = await doubleKeyInPage(t, '1', 80);
      t.expect(wagerDup.dt >= 75 && wagerDup.dt < 250, `wager->question dup '1' gap inside 250 ms (${wagerDup.dt} ms)`);
      t.equal(wagerDup.phase1, 'question', 'first wager digit 1 opens Post Time question');
      t.equal(wagerDup.wager1, 1, 'wager set to 1 ticket');
      t.equal(wagerDup.chosen2, null, '80 ms duplicate digit 1 does not submit Choice A on Post Time question');

      // Widen guard to prove 50/50 ('f') immediately unlocks digit answer inside guard window.
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await t.page.keyboard.press('2');
      t.equal((await t.state()).question.chosen, null, 'digit 2 still guarded inside widened window');
      await t.page.keyboard.press('f');
      const afterHint = await waitFor(t, (s) => s.question && s.question.removed.length === 2, 3000, '50/50 lifeline removes 2 wrong choices');
      t.equal(afterHint.ui.revealGuard, 0, '50/50 lifeline clears revealGuard immediately');
      const liveIdx = [0, 1, 2, 3].find((i) => !afterHint.question.removed.includes(i));
      await t.page.keyboard.press(String(liveIdx + 1));
      const afterHintAns = await phase(t, 'feedback');
      t.equal(afterHintAns.question.chosen, liveIdx, `digit ${liveIdx + 1} submits immediately after 50/50 lifeline clears revealGuardAt`);
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 3) Grand Tour all-in 'a' -> question synchronous double-tap 'a' (default 250 ms guard)
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = undefined; });
      await t.game('setState', { trail: { players: [{ tickets: 12 }] } });
      await landOn(t, wagerNode);
      await phase(t, 'wager');
      const allInDup = await doubleKeyInPage(t, 'a', 80);
      t.expect(allInDup.dt >= 75 && allInDup.dt < 250, `all-in->question dup 'a' gap inside 250 ms (${allInDup.dt} ms)`);
      t.equal(allInDup.phase1, 'question', 'first key a places Grand Tour all-in wager and opens question');
      t.equal(allInDup.wager1, 12, 'all-in stakes all 12 tickets');
      t.equal(allInDup.chosen2, null, '80 ms duplicate key a does not submit Choice A after Grand Tour all-in');

      // After 250 ms expires, deliberate 'a' submits Choice A cleanly.
      await waitFor(t, (s) => s.ui.revealGuard === 0, 3000, 'revealGuard expires on all-in question');
      await t.page.keyboard.press('a');
      const afterAllInAns = await phase(t, 'feedback');
      t.equal(afterAllInAns.question.chosen, 0, 'deliberate key a after 250 ms submits Choice A');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // Non-colliding explicit 'b' right after all-in 'a' still submits immediately.
      await t.game('setState', { trail: { players: [{ tickets: 12 }] } });
      await landOn(t, wagerNode);
      await phase(t, 'wager');
      const allInThenB = await t.page.evaluate(() => new Promise((resolve) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
        const t1 = performance.now();
        const step = () => {
          if (performance.now() - t1 < 60) return requestAnimationFrame(step);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true }));
          resolve(window.__game.getState().question?.chosen ?? null);
        };
        requestAnimationFrame(step);
      }));
      t.equal(allInThenB, 1, 'explicit non-colliding letter b after all-in a submits immediately');

      // 4) CD-WF6-45: Solo Quick 10 launched via Enter/Space STILL accepts immediate explicit b/c/d inside 100 ms!
      for (const [launchKey, letter, idx] of [['Enter', 'b', 1], ['Space', 'c', 2], ['Enter', 'd', 3]]) {
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title', 3000, 'title');
        await t.page.locator('#scene-title [data-act="quick"]').focus();
        await t.page.keyboard.press(launchKey);
        await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `Quick 10 launched via ${launchKey}`);
        const quickFast = await t.page.evaluate((ch) => {
          const dt = Math.round(performance.now() - window.__game.getState().ui.revealAt);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
          const st = window.__game.getState();
          return { dt, chosen: st.question?.chosen ?? null, count: st.quiz?.results?.length ?? 0 };
        }, letter);
        t.expect(quickFast.dt < 250, `Quick 10 explicit ${letter} sent inside 250 ms (${quickFast.dt} ms)`);
        t.equal(quickFast.chosen, idx, `CD-WF6-45: Quick 10 explicit ${letter} submits index ${idx} immediately`);
        t.equal(quickFast.count, 1, `Quick 10 explicit ${letter} records exactly 1 result`);
      }
    },
  },
];
