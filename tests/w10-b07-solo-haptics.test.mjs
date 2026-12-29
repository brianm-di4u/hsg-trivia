// WF-7 Wave 10 Batch W10-B07 regression tests for W6-S5-01 (CD-WF6-19):
// Solo quiz modes (Quick 10, Daily Challenge, Era Express) emit coarse-pointer mobile
// haptic('miss') (20 ms) on wrong and timed-out answers and haptic('win') ([20, 50, 20, 50, 25])
// on winning (>= 70%) finishes, with 0 pulses on routine taps, right answers, < 70% consolation
// finishes, haptics: false, motion: 'reduced', and fine-pointer desktop viewports.
import { waitFor } from './helpers.mjs';

const recordVibration = () => {
  window.__vib = [];
  navigator.vibrate = (p) => { window.__vib.push(Array.isArray(p) ? p.slice() : p); return true; };
};

const clearVib = (t) => t.page.evaluate(() => { window.__vib.length = 0; });
const readVib = (t) => t.page.evaluate(() => window.__vib.slice());

async function answerRemaining(t, total, fromIdx, rightTotal, currentRights) {
  let rights = currentRights;
  for (let i = fromIdx; i < total; i++) {
    const needRight = rights < rightTotal;
    if (needRight) rights++;
    await t.game('act', 'answer', needRight ? 'correct' : 'wrong');
    if (i === total - 1) {
      await clearVib(t);
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.scene === 'results', 4000, 'quiz results');
    } else {
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.idx === i + 1, 4000, `question ${i + 1}`);
    }
  }
}

export const tests = [
  {
    name: 'W6-S5-01 solo_quiz_miss_and_win_haptics_mobile_gated: Quick 10, Daily, and Era Express pulse on mobile miss/timeout/win (>=70%) and stay silent on right, consolation, reduced motion, haptics off, and desktop',
    viewports: ['desktop', 'mobile'],
    initScript: recordVibration,
    async run(t) {
      const page = t.page;
      const isCoarse = await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);
      t.equal(isCoarse, t.viewport === 'mobile', `expected coarse=${t.viewport === 'mobile'}, got ${isCoarse}`);

      // 1. Quick 10 (motion: full, haptics: true, timer: 10): right -> wrong -> real timeout -> finish 7/10 (>=70% win).
      await t.seed(1071);
      await t.game('setState', { settings: { motion: 'full', haptics: true, timer: 10, sound: false, seenCoach: true } });
      await clearVib(t);
      await t.game('newGame', { mode: 'quick' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question !== null, 4000, 'quick 10 Q1');
      t.equal((await readVib(t)).length, 0, 'starting Quick 10 emits 0 vibrate calls');

      // Q1: right answer -> 0 vibrate calls
      await t.game('act', 'answer', 'correct');
      await waitFor(t, (s) => s.question?.chosen !== null, 2000, 'Q1 answered');
      t.equal((await readVib(t)).length, 0, 'solo right answer emits 0 vibrate calls');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 1, 3000, 'Q2');
      t.equal((await readVib(t)).length, 0, 'routine Next click emits 0 vibrate calls');

      // Q2: wrong answer via real DOM click -> 1x 20 ms on mobile, 0 on desktop
      const wrongIdx = await page.evaluate(() => {
        const q = window.__game.getState().question;
        return [0, 1, 2, 3].find((k) => k !== q.correctIndex);
      });
      await page.locator(`#scene-quiz [data-act="answer"][data-arg="${wrongIdx}"]`).click();
      await waitFor(t, (s) => s.question?.chosen === wrongIdx, 2000, 'Q2 wrong settled');
      const afterWrong = await readVib(t);
      if (isCoarse) t.equal(afterWrong, [20], `mobile wrong answer emits [20], got ${JSON.stringify(afterWrong)}`);
      else t.equal(afterWrong.length, 0, `desktop wrong answer emits 0, got ${JSON.stringify(afterWrong)}`);

      await clearVib(t);
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 2, 3000, 'Q3');

      // Q3: natural timer expiry -> 1x 20 ms on mobile, 0 on desktop
      await t.game('setState', { question: { timeLeft: 0.12 } });
      await waitFor(t, (s) => s.question?.chosen === -1, 3000, 'Q3 timed out');
      const afterTimeout = await readVib(t);
      if (isCoarse) t.equal(afterTimeout, [20], `mobile timeout emits [20], got ${JSON.stringify(afterTimeout)}`);
      else t.equal(afterTimeout.length, 0, `desktop timeout emits 0, got ${JSON.stringify(afterTimeout)}`);

      await clearVib(t);
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 3, 3000, 'Q4');

      // Finish Q4..Q10 with 6 more right answers -> 7/10 (70% win) -> win pattern on finish
      await answerRemaining(t, 10, 3, 7, 1);
      const afterWin = await readVib(t);
      if (isCoarse) t.equal(afterWin, [[20, 50, 20, 50, 25]], `mobile 70% Quick 10 win emits win pattern, got ${JSON.stringify(afterWin)}`);
      else t.equal(afterWin.length, 0, `desktop 70% Quick 10 win emits 0, got ${JSON.stringify(afterWin)}`);

      // 2. Quick 10 losing finish (6/10 = 60% < 70% consolation): 0 win pulse (CD-WF6-19)
      await t.seed(1072);
      await t.game('setState', { settings: { motion: 'full', haptics: true, timer: 0, sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.idx === 0, 3000, 'losing Q1');
      await answerRemaining(t, 10, 0, 6, 0);
      const afterLoss = await readVib(t);
      t.equal(afterLoss.length, 0, `60% consolation finish emits 0 win pulses (CD-WF6-19), got ${JSON.stringify(afterLoss)}`);

      // 3. Daily Challenge: 5/7 (>=70%) emits win pattern on mobile; 4/7 (<70%) emits 0 win pulses
      await t.game('newGame', { mode: 'daily', date: '2026-12-20' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'daily', 3000, 'daily win run');
      await answerRemaining(t, 7, 0, 5, 0);
      const afterDailyWin = await readVib(t);
      if (isCoarse) t.equal(afterDailyWin, [[20, 50, 20, 50, 25]], `mobile Daily 5/7 emits win pattern, got ${JSON.stringify(afterDailyWin)}`);
      else t.equal(afterDailyWin.length, 0, `desktop Daily 5/7 emits 0, got ${JSON.stringify(afterDailyWin)}`);

      await t.game('newGame', { mode: 'daily', date: '2026-12-21' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'daily', 3000, 'daily loss run');
      await answerRemaining(t, 7, 0, 4, 0);
      t.equal((await readVib(t)).length, 0, 'Daily 4/7 consolation emits 0 win pulses');

      // 4. Era Express: wrong pulses [20] and 7/10 pulses win on mobile, 0 on desktop
      await t.seed(1073);
      await t.game('newGame', { mode: 'era', era: 'roaring' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'era', 3000, 'era Q1');
      await clearVib(t);
      await t.game('act', 'answer', 'wrong');
      const eraWrong = await readVib(t);
      if (isCoarse) t.equal(eraWrong, [20], `mobile Era Express wrong emits [20], got ${JSON.stringify(eraWrong)}`);
      else t.equal(eraWrong.length, 0, `desktop Era Express wrong emits 0, got ${JSON.stringify(eraWrong)}`);
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 1, 3000, 'era Q2');
      await answerRemaining(t, 10, 1, 7, 0);
      const eraWin = await readVib(t);
      if (isCoarse) t.equal(eraWin, [[20, 50, 20, 50, 25]], `mobile Era Express 7/10 emits win pattern, got ${JSON.stringify(eraWin)}`);
      else t.equal(eraWin.length, 0, `desktop Era Express 7/10 emits 0, got ${JSON.stringify(eraWin)}`);

      // 5. Gates: haptics: false and motion: 'reduced' emit 0 vibrate calls across wrong, timeout, and winning finish
      for (const gate of [
        { label: 'haptics:false', patch: { motion: 'full', haptics: false, timer: 10 } },
        { label: 'motion:reduced', patch: { motion: 'reduced', haptics: true, timer: 10 } },
      ]) {
        await t.seed(1074);
        await t.game('setState', { settings: { ...gate.patch, sound: false, seenCoach: true } });
        await clearVib(t);
        await t.game('newGame', { mode: 'quick' });
        await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.idx === 0, 3000, `${gate.label} Q1`);
        await t.game('act', 'answer', 'wrong');
        t.equal((await readVib(t)).length, 0, `${gate.label}: wrong emits 0 pulses`);
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.quiz?.idx === 1, 3000, `${gate.label} Q2`);
        await t.game('setState', { question: { timeLeft: 0.12 } });
        await waitFor(t, (s) => s.question?.chosen === -1, 3000, `${gate.label} Q2 timeout`);
        t.equal((await readVib(t)).length, 0, `${gate.label}: timeout emits 0 pulses`);
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.quiz?.idx === 2, 3000, `${gate.label} Q3`);
        await answerRemaining(t, 10, 2, 8, 0);
        t.equal((await readVib(t)).length, 0, `${gate.label}: winning finish emits 0 pulses`);
      }
    },
  },
];
