// WF-7 Wave 2 Batch W2-B06 regression tests for W1-S4-05 (merged W1-S1-05, W1-S2-08, W6-S6-10, W6-S3-06):
// Solo quizzes lock their starting timer across local Settings edits and synchronized storage updates,
// distinguish consecutive streak count from the capped +50% bonus, keep Off speed bonus at 0, and apply new settings to the next quiz.
// Trail Game keeps future-card timer live while persisting sticky mixed provenance across change, reversion, sync, and legacy resume,
// preserving open-card limits on reload and freezing a finishSnapshot with sorted opponent table composition.
import { soloGame, phase, waitFor, H1, H2 } from './helpers.mjs';

const MULT = { easy: 1, medium: 1.5, hard: 2 };
const stored = (t) => t.page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || 'null'));

export const tests = [
  {
    name: 'W1-S4-05 Quick 10, Era Express, and counted Daily lock starting timer across local Settings & cross-tab sync, score Off accurately with +50% streak cap, and apply edits next quiz',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- 1. Quick 10: start at 30 s, switch to Off via Settings UI after Q1, then sync another tab write to 10 s ---
      await t.game('setState', { settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true } });
      await t.seed(41);
      await t.game('newGame', { mode: 'quick', seed: 41 });
      let s = await t.state();
      t.equal(s.question.timeMax, 30, 'Quick Q1 starts with 30 s');
      t.equal(s.quiz.timer, 30, 'Quick records starting timer 30');

      // Open Settings via UI and verify explanation, then switch to Off (0)
      await t.page.click('#btn-settings');
      const noteBefore = (await t.page.locator('#timer-note').innerText()).replace(/\s+/g, ' ');
      t.expect(/30 s timer/i.test(noteBefore) && /next quiz/i.test(noteBefore), 'Settings explains quiz keeps starting timer: ' + noteBefore);
      await t.page.click('[data-act="set"][data-arg="timer=0"]');
      const noteAfter = (await t.page.locator('#timer-note').innerText()).replace(/\s+/g, ' ');
      t.expect(/30 s timer/i.test(noteAfter) && /no timer/i.test(noteAfter) && /next quiz/i.test(noteAfter),
        'Settings notes new choice applies next quiz: ' + noteAfter);
      await t.shot('w2b06-settings-quiz-timer-note');
      await t.page.click('#scene-settings [data-act="back"]');
      s = await t.state();
      t.equal(s.scene, 'quiz', 'returned to Quick 10');
      t.equal(s.settings.timer, 0, 'saved setting updated to Off');
      t.equal(s.question.timeMax, 30, 'open Q1 still has 30 s');

      // Answer Q1, then simulate a synchronized write from another tab setting timer=10 before Q2
      await t.game('act', 'answer', 'correct');
      await t.page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem('hs-trivia-v1'));
        raw.settings.timer = 10;
        localStorage.setItem('hs-trivia-v1', JSON.stringify(raw));
      });
      await t.game('act', 'continue');

      const quickMaxes = [30];
      for (let i = 1; i < 10; i++) {
        s = await t.state();
        quickMaxes.push(s.question.timeMax);
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      t.equal(quickMaxes, Array(10).fill(30), 'every Quick 10 card stayed at 30 s despite local & synced edits');
      s = await t.state();
      t.equal(s.scene, 'results', 'Quick 10 finished');
      t.equal(s.quiz.timer, 30, 'Quick 10 finished timer remains 30');
      const quickScoreLine = (await t.page.locator('#scene-results .score').innerText()).replace(/\s+/g, ' ');
      t.expect(/30 s timer/i.test(quickScoreLine), 'Quick results show 30 s timer: ' + quickScoreLine);
      let sv = await stored(t);
      t.equal(sv.bestMeta.quick.timer, 30, 'Quick bestMeta records 30');

      // --- 2. Next Quick 10 honors the latest setting (switch to Off, test 6 consecutive + miss + zero speed bonus) ---
      await t.game('setState', { settings: { timer: 0 } });
      await t.seed(42);
      await t.game('newGame', { mode: 'quick', seed: 42 });
      const offMaxes = [];
      const outcomes = [];
      let expectedTotal = 0;
      let streak = 0;
      for (let i = 0; i < 10; i++) {
        s = await t.state();
        offMaxes.push(s.question.timeMax);
        const diff = s.question.difficulty;
        const right = i !== 6; // Q1..Q6 right (6 consecutive), Q7 miss, Q8..Q10 right
        await t.game('act', 'answer', right ? 'correct' : 'wrong');
        s = await t.state();
        outcomes.push(s.question.outcome[0]);
        if (right) {
          streak++;
          const base = 100 * MULT[diff];
          const bonus = Math.min(0.5, 0.1 * (streak - 1));
          const pts = Math.round(base * (1 + bonus)); // Off => 0 speed bonus
          expectedTotal += pts;
          t.equal(s.quiz.results[i].points, pts, `Off Q${i + 1} (${diff}, streak ${streak}) exact points with 0 speed bonus`);
        } else {
          streak = 0;
          t.equal(s.quiz.results[i].points, 0, 'missed Q7 scores 0');
        }
        await t.game('act', 'continue');
      }
      t.equal(offMaxes, Array(10).fill(0), 'next Quick 10 uses Off (0) for all 10 cards');
      t.equal(outcomes[5].includes('streak 6 (+50%)'), true, '6th consecutive shows streak 6 (+50%), not multiplier: ' + outcomes[5]);
      t.expect(!outcomes.some((o) => /streak ×/i.test(o)), 'no outcome uses misleading streak × multiplier label');
      t.equal(outcomes[6], 'Streak reset', 'miss resets streak');
      s = await t.state();
      t.equal(s.quiz.score, expectedTotal, 'total Off score matches exact base + capped streak sum');
      const offLine = (await t.page.locator('#scene-results .score').innerText()).replace(/\s+/g, ' ');
      t.expect(/no timer/i.test(offLine), 'Off results label says no timer: ' + offLine);

      // --- 3. Era Express: start at 20 s, switch to 10 s after Q1, verify all 10 cards stay 20 s & next Era uses 10 s ---
      await t.game('setState', { settings: { timer: 20 } });
      await t.seed(43);
      await t.game('newGame', { mode: 'era', era: 'gilded-spa', seed: 43 });
      const eraMaxes = [];
      for (let i = 0; i < 10; i++) {
        s = await t.state();
        eraMaxes.push(s.question.timeMax);
        if (i === 0) await t.game('setState', { settings: { timer: 10 } });
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      t.equal(eraMaxes, Array(10).fill(20), 'Era Express stays on starting 20 s across mid-run change');
      sv = await stored(t);
      t.equal(sv.bestMeta.era['gilded-spa'].timer, 20, 'Era bestMeta records 20');
      await t.game('newGame', { mode: 'era', era: 'roaring', seed: 44 });
      t.equal((await t.state()).question.timeMax, 10, 'next Era Express honors new 10 s setting');

      // --- 4. Counted Daily: start at 30 s, switch to Off after Q1, verify all 7 cards stay 30 s & next day's Daily uses Off ---
      await t.page.evaluate(() => { window.__TEST_DATE__ = '2026-12-12'; });
      await t.game('setState', { settings: { timer: 30 } });
      await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
      const dailyMaxes = [];
      for (let i = 0; i < 7; i++) {
        s = await t.state();
        dailyMaxes.push(s.question.timeMax);
        if (i === 0) await t.game('setState', { settings: { timer: 0 } });
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      t.equal(dailyMaxes, Array(7).fill(30), 'counted Daily stays on starting 30 s for all 7 cards');
      s = await t.state();
      t.equal(s.quiz.timer, 30, 'counted Daily result timer stays 30');
      t.equal(s.quiz.practice, false, 'counted Daily remained counted');
      await t.page.evaluate(() => { window.__TEST_DATE__ = '2026-12-13'; });
      await t.game('newGame', { mode: 'daily', date: '2026-12-13' });
      t.equal((await t.state()).question.timeMax, 0, 'next Daily honors new Off setting');
    },
  },

  {
    name: 'W1-S4-05 Trail tracks constant timer, sticky mixed across reversion/sync/legacy reload, open-card limit, and frozen finishSnapshot with sorted table',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      async function winAtSummit(players, target = 4) {
        const s0 = await t.state();
        const cats = Object.keys(s0.board.landmarks).slice(0, target);
        await t.game('setState', { trail: { phase: 'summit', turn: 0, pending: { kind: 'summit', cat: cats[0] }, players: [{ node: s0.board.tower, stamps: cats }] } });
        await t.game('act', 'continue'); // opens hard Summit question
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        return waitFor(t, (x) => x.scene === 'win', 4000, 'win scene');
      }

      // --- 1. Constant 30 s trip with repeated AI tiers (easy + medium + medium) + reload at open question ---
      await soloGame(t, {
        seed: 51, target: 4,
        players: [H1, { kind: 'ai', level: 'medium' }, { kind: 'ai', level: 'easy' }, { kind: 'ai', level: 'medium' }],
        settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true, passScreen: false },
      });
      let s = await t.state();
      t.equal(s.trail.timerStart, 30, 'new Trail records timerStart 30');
      t.equal(s.trail.timerMixed, false, 'new Trail starts unmixed');
      t.equal(s.trail.timer, '30', 'constant Trail reports 30');

      // Open a question on a district space, let clock sit at 18 s, reload, continue-trail
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const catDest = (await t.state()).trail.dests.find((id) => s.board.types[id] === 'cat');
      await t.game('act', 'choose', catDest);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('setState', { question: { timeLeft: 18 } });
      await t.page.reload();
      await t.page.waitForFunction(() => !!window.__game);
      await t.game('act', 'ui', 'continue-trail');
      s = await phase(t, 'question');
      t.equal(s.question.timeMax, 30, 'resumed open card keeps timeMax 30');
      t.expect(s.question.timeLeft > 0 && s.question.timeLeft <= 18.1, 'resumed open card keeps remaining time: ' + s.question.timeLeft);
      t.equal(s.trail.timer, '30', 'unchanged resumed Trail stays 30');

      s = await winAtSummit();
      t.equal(s.trail.finishSnapshot.board, 'trail', 'finishSnapshot board is trail');
      t.equal(s.trail.finishSnapshot.dimensions.timer, '30', 'constant 30 trip reports timer 30');
      t.equal(s.trail.finishSnapshot.dimensions.table, 'easy-medium-medium', 'table sorts human,easy,medium,hard keeping repeats');
      t.equal(s.trail.finishSnapshot.dimensions.stamps, '4', 'stamps string 4');
      t.equal(s.trail.finishSnapshot.dimensions.difficulty, 'adaptive', 'difficulty adaptive');
      t.expect(typeof s.trail.finishSnapshot.runId === 'string' && s.trail.finishSnapshot.runId.length > 0, 'runId issued for human win');

      // Changing timer AFTER win must not mutate frozen finishSnapshot
      await t.game('setState', { settings: { timer: 0 } });
      const afterWinEdit = await t.state();
      t.equal(afterWinEdit.trail.finishSnapshot.dimensions.timer, '30', 'post-win edit does not mutate frozen finishSnapshot');

      // --- 2. Constant Off solo trip ---
      await soloGame(t, { seed: 52, target: 4, players: [H1], settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });
      s = await winAtSummit();
      t.equal(s.trail.finishSnapshot.dimensions.timer, 'off', 'constant Off trip reports off');
      t.equal(s.trail.finishSnapshot.dimensions.table, 'solo', 'solo win reports table solo');

      // --- 3. Reverted trip (20 -> 10 -> 20 via Settings UI), save & reload at open question, win with human + hard rival ---
      await soloGame(t, {
        seed: 53, target: 4,
        players: [H1, { kind: 'ai', level: 'hard' }, H2],
        settings: { timer: 20, motion: 'reduced', sound: false, seenCoach: true, passScreen: false },
      });
      await t.page.click('#btn-settings');
      await t.page.click('[data-act="set"][data-arg="timer=10"]');
      await t.page.click('[data-act="set"][data-arg="timer=20"]');
      await t.page.click('#scene-settings [data-act="back"]');
      s = await t.state();
      t.equal(s.trail.timerMixed, true, '20 -> 10 -> 20 marks timerMixed true');
      t.equal(s.trail.timer, 'mixed', 'reverted trip reports mixed');

      // Open a question (at 20 s), switch to Off while open (open card stays 20 s), reload & resume
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const catDest2 = (await t.state()).trail.dests.find((id) => s.board.types[id] === 'cat');
      await t.game('act', 'choose', catDest2);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('setState', { question: { timeLeft: 14 } });
      await t.page.click('#btn-settings');
      await t.page.click('[data-act="set"][data-arg="timer=0"]');
      await t.page.click('#scene-settings [data-act="back"]');
      s = await t.state();
      t.equal(s.question.timeMax, 20, 'open card keeps its prior 20 s limit after Settings edit');
      await t.page.reload();
      await t.page.waitForFunction(() => !!window.__game);
      await t.game('act', 'ui', 'continue-trail');
      s = await phase(t, 'question');
      t.equal(s.question.timeMax, 20, 'reloaded open card keeps prior 20 s limit');
      t.equal(s.trail.timer, 'mixed', 'reloaded reverted trip remains mixed');
      // Finish question and check next human question uses new live Off (0) timer
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      s = await winAtSummit();
      t.equal(s.trail.finishSnapshot.dimensions.timer, 'mixed', 'reverted trip finishSnapshot reports mixed');
      t.equal(s.trail.finishSnapshot.dimensions.table, 'human-hard', 'table includes human and hard rivals in canonical order');

      // --- 3b. Cross-tab synchronized timer write during Trail (10 -> 0 from another tab) ---
      await soloGame(t, { seed: 56, target: 4, players: [H1], settings: { timer: 10, motion: 'reduced', sound: false, seenCoach: true } });
      await t.page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem('hs-trivia-v1'));
        raw.settings.timer = 0;
        localStorage.setItem('hs-trivia-v1', JSON.stringify(raw));
      });
      await t.game('act', 'roll', 1); // commits decision -> syncSavedSettings reads timer=0 -> marks mixed
      await phase(t, 'choose');
      const afterSync = await t.state();
      t.equal(afterSync.settings.timer, 0, 'synced timer 0 applied on commit');
      t.equal(afterSync.trail.timerMixed, true, 'synced timer change marks Trail mixed');
      t.equal(afterSync.trail.timer, 'mixed', 'synced Trail reports mixed');
      const syncCat = afterSync.trail.dests.find((id) => afterSync.board.types[id] === 'cat');
      await t.game('act', 'choose', syncCat);
      await t.game('act', 'finishAnim');
      const syncQ = await phase(t, 'question');
      t.equal(syncQ.question.timeMax, 0, 'future Trail question uses new live synced Off timer');

      // --- 4. Legacy save lacking timerStart / timerMixed (even when settings.timer === 10) ---
      await soloGame(t, { seed: 54, target: 4, players: [H1], settings: { timer: 10, motion: 'reduced', sound: false, seenCoach: true } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const catDest3 = (await t.state()).trail.dests.find((id) => (s.board.types[id] === 'cat'));
      await t.game('act', 'choose', catDest3);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      // Strip timerStart and timerMixed in localStorage to simulate a legacy save from an older build
      await t.page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem('hs-trivia-v1'));
        delete raw.trail.timerStart;
        delete raw.trail.timerMixed;
        localStorage.setItem('hs-trivia-v1', JSON.stringify(raw));
      });
      await t.page.reload();
      await t.page.waitForFunction(() => !!window.__game);
      await t.game('act', 'ui', 'continue-trail');
      s = await phase(t, 'question');
      t.equal(s.question.timeMax, 10, 'legacy open card preserves its 10 s limit');
      t.equal(s.trail.timerMixed, true, 'legacy save without timer history is marked mixed');
      t.equal(s.trail.timer, 'mixed', 'legacy save reports mixed');
      s = await winAtSummit();
      t.equal(s.trail.finishSnapshot.dimensions.timer, 'mixed', 'legacy save win reports mixed even at final setting 10');

      // --- 5. AI win never creates finishSnapshot / runId ---
      await soloGame(t, { seed: 55, target: 4, players: [{ kind: 'ai', level: 'medium' }, H1], settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });
      await t.game('act', 'stopAI');
      const sAi = await t.state();
      const cats4 = Object.keys(sAi.board.landmarks).slice(0, 4);
      await t.game('setState', { trail: { phase: 'summit', turn: 0, pending: { kind: 'summit', cat: cats4[0] }, players: [{ node: sAi.board.tower, stamps: cats4 }] } });
      await t.game('act', 'stopAI');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      await t.game('act', 'continue');
      const aiWin = await waitFor(t, (x) => x.scene === 'win', 4000, 'AI win scene');
      t.equal(aiWin.trail.winner, 0, 'AI won');
      t.equal(aiWin.trail.finishSnapshot, null, 'AI win produces no finishSnapshot');
      t.equal(aiWin.trail.runId ?? null, null, 'AI win produces no runId');
    },
  },
];
