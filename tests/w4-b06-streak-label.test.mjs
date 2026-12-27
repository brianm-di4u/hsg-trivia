// W4-B06 (W5-P-N05 / w5p-streak-label):
// Verify streak count reads as consecutive answers (no multiplier × sign), capped at +50%
// (untimed Medium: 150 -> 165 at streak 2 -> 225 at streaks 6 & 7), timed retains separate
// speed bonus, and a miss resets the active streak while preserving best streak on the postcard.
import { waitFor } from './helpers.mjs';

const OFF_POINTS = [150, 165, 180, 195, 210, 225, 225];
const TIMED_SPEED = 25; // Math.round(50 * 15 / 30)
const fmtPts = (n) => Number(n).toLocaleString('en-US');

async function settleControlledMedium(page, verdict, timeLeft = null) {
  return page.evaluate(({ verdict: v, timeLeft: tl }) => {
    const patch = { difficulty: 'medium' };
    if (tl !== null) patch.timeLeft = tl;
    window.__game.setState({ question: patch });
    return window.__game.act('answer', v);
  }, { verdict, timeLeft });
}

async function readFeedback(page) {
  return page.evaluate(() => ({
    strip: (document.querySelector('.qt-score')?.textContent || '').replace(/\s+/g, ' ').trim(),
    outcome: (document.querySelector('.fb .outcome')?.textContent || '').replace(/\s+/g, ' ').trim(),
  }));
}

export const tests = [
  {
    name: 'W5-P-N05 controlled Medium streaks (2, 6, 7) show consecutive count + capped bonus for Off and Timed, reset on miss, and match postcard',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- 1. Untimed (timer: 0) ---
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 101 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'untimed quiz start');

      let runningOff = 0;
      const offOutcomes = [];
      for (let i = 0; i < 7; i++) {
        await settleControlledMedium(t.page, 'correct');
        const st = await t.state();
        const ui = await readFeedback(t.page);
        const wantPts = OFF_POINTS[i];
        runningOff += wantPts;
        offOutcomes.push(ui.outcome);

        t.equal(st.quiz.results[i].points, wantPts, `Off Q${i + 1} Medium streak ${i + 1} earns ${wantPts}`);
        t.equal(st.quiz.streak, i + 1, `Off Q${i + 1} active streak is ${i + 1}`);
        t.equal(st.quiz.bestStreak, i + 1, `Off Q${i + 1} best streak is ${i + 1}`);
        t.expect(!/[×x]\s*\d/i.test(ui.outcome) && !/[×x]\s*\d/i.test(ui.strip), `Off Q${i + 1} uses no multiplier sign: ${ui.outcome} | ${ui.strip}`);

        if (i === 1) {
          t.equal(ui.outcome, '+165 points · streak 2 (+10%)', 'Off streak 2 feedback shows consecutive count and +10% bonus');
          t.equal(ui.strip, `${fmtPts(runningOff)} pts · streak 2`, 'Off streak 2 strip shows plain consecutive count');
        } else if (i === 5) {
          t.equal(ui.outcome, '+225 points · streak 6 (+50%)', 'Off streak 6 feedback hits +50% cap (225 pts)');
          t.equal(ui.strip, `${fmtPts(runningOff)} pts · streak 6`, 'Off streak 6 strip shows plain count 6');
        } else if (i === 6) {
          t.equal(ui.outcome, '+225 points · streak 7 (+50%)', 'Off streak 7 stays capped at +50% (225 pts)');
          t.equal(ui.strip, `${fmtPts(runningOff)} pts · streak 7`, 'Off streak 7 strip shows plain count 7');
        }
        await t.game('act', 'continue');
      }

      // Q8 miss resets active streak while preserving bestStreak = 7
      await settleControlledMedium(t.page, 'wrong');
      let st = await t.state();
      let ui = await readFeedback(t.page);
      t.equal(st.quiz.results[7].points, 0, 'Off Q8 miss earns 0');
      t.equal(st.quiz.streak, 0, 'Off Q8 miss resets streak to 0');
      t.equal(st.quiz.bestStreak, 7, 'Off Q8 miss preserves bestStreak 7');
      t.equal(ui.outcome, 'Streak reset', 'Off Q8 feedback reads Streak reset');
      t.equal(ui.strip, `${fmtPts(runningOff)} pts`, 'Off Q8 strip drops streak label after miss');
      await t.game('act', 'continue');

      // Complete Q9 and Q10 as misses so final ledger total is deterministic
      for (let i = 8; i < 10; i++) {
        await settleControlledMedium(t.page, 'wrong');
        await t.game('act', 'continue');
      }
      st = await waitFor(t, (s) => s.scene === 'results', 4000, 'untimed postcard');
      const offLedgerSum = st.quiz.results.reduce((sum, r) => sum + r.points, 0);
      t.equal(offLedgerSum, runningOff, 'Off answer ledger sums to 1350');
      t.equal(st.quiz.score, offLedgerSum, 'Off final score equals answer ledger sum');
      t.equal(st.quiz.bestStreak, 7, 'Off postcard state preserves bestStreak 7');
      const offScoreLine = (await t.page.locator('#scene-results .score').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(offScoreLine.includes('1,350 points') && offScoreLine.includes('7 of 10 right, no timer') && offScoreLine.includes('best streak 7'),
        'Off postcard matches ledger and best streak: ' + offScoreLine);

      // --- 2. Timed (timer: 30, controlled timeLeft: 15 -> +25 speed bonus per correct answer) ---
      await t.game('setState', { settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 102 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'timed quiz start');

      let runningTimed = 0;
      for (let i = 0; i < 7; i++) {
        await settleControlledMedium(t.page, 'correct', 15);
        st = await t.state();
        ui = await readFeedback(t.page);
        const wantPts = OFF_POINTS[i] + TIMED_SPEED;
        runningTimed += wantPts;

        t.equal(st.quiz.results[i].points, wantPts, `Timed Q${i + 1} Medium streak ${i + 1} earns ${OFF_POINTS[i]} + ${TIMED_SPEED} speed = ${wantPts}`);
        t.expect(!/[×x]\s*\d/i.test(ui.outcome) && !/[×x]\s*\d/i.test(ui.strip), `Timed Q${i + 1} uses no multiplier sign: ${ui.outcome} | ${ui.strip}`);

        if (i === 1) {
          t.equal(ui.outcome, '+190 points · streak 2 (+10%)', 'Timed streak 2 keeps separate +25 speed contribution (165 + 25 = 190)');
          t.equal(ui.strip, `${fmtPts(runningTimed)} pts · streak 2`, 'Timed streak 2 strip shows plain count');
        } else if (i === 5) {
          t.equal(ui.outcome, '+250 points · streak 6 (+50%)', 'Timed streak 6 keeps separate +25 speed contribution (225 + 25 = 250)');
          t.equal(ui.strip, `${fmtPts(runningTimed)} pts · streak 6`, 'Timed streak 6 strip shows plain count');
        } else if (i === 6) {
          t.equal(ui.outcome, '+250 points · streak 7 (+50%)', 'Timed streak 7 stays capped at +50% + 25 speed (250)');
          t.equal(ui.strip, `${fmtPts(runningTimed)} pts · streak 7`, 'Timed streak 7 strip shows plain count');
        }
        await t.game('act', 'continue');
      }

      await settleControlledMedium(t.page, 'wrong', 15);
      st = await t.state();
      ui = await readFeedback(t.page);
      t.equal(st.quiz.results[7].points, 0, 'Timed Q8 miss earns 0');
      t.equal(st.quiz.streak, 0, 'Timed Q8 miss resets active streak');
      t.equal(st.quiz.bestStreak, 7, 'Timed Q8 miss preserves bestStreak 7');
      t.equal(ui.outcome, 'Streak reset', 'Timed Q8 miss feedback reads Streak reset');
      t.equal(ui.strip, `${fmtPts(runningTimed)} pts`, 'Timed Q8 strip removes streak after miss');
      await t.game('act', 'continue');

      for (let i = 8; i < 10; i++) {
        await settleControlledMedium(t.page, 'wrong', 15);
        await t.game('act', 'continue');
      }
      st = await waitFor(t, (s) => s.scene === 'results', 4000, 'timed postcard');
      const timedLedgerSum = st.quiz.results.reduce((sum, r) => sum + r.points, 0);
      t.equal(timedLedgerSum, runningTimed, 'Timed answer ledger sums to 1525');
      t.equal(st.quiz.score, timedLedgerSum, 'Timed final score equals answer ledger sum');
      t.equal(st.quiz.bestStreak, 7, 'Timed postcard preserves bestStreak 7');
      const timedScoreLine = (await t.page.locator('#scene-results .score').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(timedScoreLine.includes('1,525 points') && timedScoreLine.includes('7 of 10 right, 30 s timer') && timedScoreLine.includes('best streak 7'),
        'Timed postcard matches ledger, timer, and best streak: ' + timedScoreLine);
    },
  },
];
