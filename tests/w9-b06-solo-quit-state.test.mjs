// WF-7 Wave 9 Batch W9-B06 regression test for W6-P-N01:
// Quitting Quick 10 (immediate Q1 Quit), Daily Challenge (Settings detour -> #btn-home -> Leave the Daily),
// or Era Express (after Q2 -> Quit -> Quit the quiz) clears G.state.mode, G.state.quiz, and G.state.question
// to null so Title -> Settings renders neutral no-active-quiz #timer-note copy, while active in-quiz
// Settings detours preserve the active-quiz timer copy and settingsHTML() guards on underlying scene === 'quiz'.
import { waitFor } from './helpers.mjs';

const NEUTRAL_NOTE = 'Quizzes keep their starting timer; changes apply to the next quiz. In Trail Game, changes apply to future questions.';

async function tapOrClick(t, locator) {
  if (t.viewport === 'mobile') {
    await locator.scrollIntoViewIfNeeded();
    await locator.tap();
  } else {
    await locator.click();
  }
}

export const tests = [
  {
    name: 'W6-P-N01 solo_quit_clears_quiz_state: quitting Quick 10, Daily (via Settings -> Home), and Era Express nulls mode/quiz/question and shows neutral Title Settings #timer-note',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); window.__TEST_DATE__ = '2026-12-28'; });
      await page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'fresh title');
      await t.game('setState', { settings: { timer: 30, motion: 'reduced', sound: false, seenCoach: true } });

      // 1. Start Quick 10 -> verify in-quiz Settings DOES show active-quiz note -> return -> Quit on Q1 -> Title -> Settings.
      await tapOrClick(t, page.locator('#scene-title [data-act="quick"]'));
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'quick', 3000, 'Quick 10 started');

      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'in-quiz Settings open');
      const liveNote = (await page.locator('#timer-note').innerText()).trim();
      t.expect(/This quiz stays on 30 s timer/.test(liveNote), `in-quiz Settings shows active-quiz copy: ${liveNote}`);
      await tapOrClick(t, page.locator('#scene-settings [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'quiz', 3000, 'back to Quick 10');

      await tapOrClick(t, page.locator('#scene-quiz [data-act="quiz-quit"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Quick 10 Q1 quit to Title');

      const stQuick = await t.state();
      t.equal(stQuick.mode, null, 'Quick 10 Q1 quit clears mode to null');
      t.equal(stQuick.quiz, null, 'Quick 10 Q1 quit clears quiz to null');
      t.equal(stQuick.question, null, 'Quick 10 Q1 quit clears question to null');

      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Title Settings after Quick 10 quit');
      await tapOrClick(t, page.locator('#scene-settings [data-act="set"][data-arg="timer=10"]'));
      const noteQuick = (await page.locator('#timer-note').innerText()).trim();
      t.equal(noteQuick, NEUTRAL_NOTE, `Title Settings after Quick 10 quit shows neutral timer note (got: ${noteQuick})`);
      await tapOrClick(t, page.locator('#scene-settings [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'back to Title');

      // 2. Start Daily Challenge -> detour to Settings -> #btn-home -> confirm 'Leave the Daily' -> Title -> Settings -> 20 s.
      await tapOrClick(t, page.locator('#scene-title [data-act="daily"]'));
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'daily', 3000, 'Daily started');
      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Daily Settings detour');
      await tapOrClick(t, page.locator('#btn-home'));
      await page.locator('#modal [data-act="confirm-yes"]').waitFor({ timeout: 3000 });
      t.expect(/Leave the Daily/.test(await page.locator('#modal [data-act="confirm-yes"]').innerText()), 'confirm button says Leave the Daily');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-yes"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Daily confirmed quit to Title');

      const stDaily = await t.state();
      t.equal(stDaily.mode, null, 'Daily confirm-yes quit clears mode to null');
      t.equal(stDaily.quiz, null, 'Daily confirm-yes quit clears quiz to null');
      t.equal(stDaily.question, null, 'Daily confirm-yes quit clears question to null');

      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Title Settings after Daily quit');
      await tapOrClick(t, page.locator('#scene-settings [data-act="set"][data-arg="timer=20"]'));
      const noteDaily = (await page.locator('#timer-note').innerText()).trim();
      t.equal(noteDaily, NEUTRAL_NOTE, `Title Settings after Daily quit shows neutral timer note (got: ${noteDaily})`);
      await tapOrClick(t, page.locator('#scene-settings [data-act="back"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'back to Title after Daily Settings');

      // 3. Era Express -> answer Q1 -> Q2 -> Quit -> confirm-yes -> Title -> Settings -> 30 s.
      await t.game('newGame', { mode: 'era', era: 'gilded-spa', seed: 19 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'era', 3000, 'Era Express started');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 1, 3000, 'Era Express Q2');
      await tapOrClick(t, page.locator('#scene-quiz [data-act="quiz-quit"]'));
      await page.locator('#modal [data-act="confirm-yes"]').waitFor({ timeout: 3000 });
      await tapOrClick(t, page.locator('#modal [data-act="confirm-yes"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Era Express quit to Title');

      const stEra = await t.state();
      t.equal(stEra.mode, null, 'Era Express quit clears mode to null');
      t.equal(stEra.quiz, null, 'Era Express quit clears quiz to null');
      t.equal(stEra.question, null, 'Era Express quit clears question to null');

      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Title Settings after Era quit');
      await tapOrClick(t, page.locator('#scene-settings [data-act="set"][data-arg="timer=30"]'));
      t.equal((await page.locator('#timer-note').innerText()).trim(), NEUTRAL_NOTE, 'Title Settings after Era quit shows neutral timer note');

      // 4. Direct settingsHTML() underlying-scene guard: navigating from quiz -> title via __game.scene('title')
      //    (without leaveQuiz) still treats Settings from Title as non-active-quiz (underlying scene !== 'quiz').
      await t.game('newGame', { mode: 'quick', seed: 29 });
      await waitFor(t, (s) => s.scene === 'quiz', 3000, 'Quick 10 for scene guard check');
      await t.game('scene', 'title');
      await tapOrClick(t, page.locator('#btn-settings'));
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Settings from Title with uncleaned scene()');
      t.equal((await page.locator('#timer-note').innerText()).trim(), NEUTRAL_NOTE, 'settingsHTML() guards activeQuiz on underlying scene === quiz');
    },
  },
];
