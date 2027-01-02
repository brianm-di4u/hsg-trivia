// WF-7 Wave 15 Batch W15-B01 regression tests for W6-S3-01 (CD-WF6-66):
// Blocking overlays (ui.confirm, ui.saveConflict, ui.crash) over an unanswered timed solo quiz
// pause q.timeLeft AND mask #scene-quiz .qcard (visibility: hidden + #scene-quiz aria-hidden="true")
// while preserving layout/scroll, restoring immediately on dismiss or exit, and leaving untimed
// and already-answered solo quiz cards unmasked.
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';
import { controlledFrames, step } from './w1-b03-frames.mjs';

const SHOT_DIR = process.env.W15_B01_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function tapOrClick(t, loc) {
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

async function readMask(page) {
  return page.evaluate(() => {
    const qz = document.querySelector('#scene-quiz');
    const card = qz?.querySelector('.qcard') || null;
    const text = qz?.querySelector('.qtext') || null;
    const answers = qz?.querySelector('.answers') || null;
    const ans = [...(qz?.querySelectorAll('.ans') || [])];
    const modal = document.querySelector('#modal');
    return {
      bodyMasked: document.body.classList.contains('quiz-masked'),
      ariaHidden: qz?.getAttribute('aria-hidden') ?? null,
      scenesInert: !!document.querySelector('#scenes')?.inert,
      modalBlocking: !!modal && !modal.hidden && modal.classList.contains('blocking'),
      modalHidden: !!modal?.hidden,
      cardVis: card ? getComputedStyle(card).visibility : null,
      textVis: text ? getComputedStyle(text).visibility : null,
      answersVis: answers ? getComputedStyle(answers).visibility : null,
      ansVis: ans.map((el) => getComputedStyle(el).visibility),
      cardHeight: card ? Math.round(card.getBoundingClientRect().height) : 0,
      scrollTop: qz ? Math.round(qz.scrollTop) : 0,
    };
  });
}

async function advanceMs(t, totalMs, chunkMs = 500) {
  let left = totalMs;
  let st = null;
  while (left > 0) {
    const d = Math.min(chunkMs, left);
    st = await step(t, d);
    left -= d;
  }
  return st;
}

export const tests = [
  {
    name: 'W6-S3-01 solo_quiz_confirm_masks_timed_question: Escape, Quit, Home & Android Back mask timed Daily/Quick/Era cards while paused and restore on Cancel',
    viewports: ['desktop', 'mobile'],
    initScript: controlledFrames,
    async run(t) {
      const page = t.page;
      await page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
        window.__TEST_DATE__ = '2026-12-29';
        advance(0);
      });
      await t.game('setState', { settings: { timer: 30, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });

      // 1. Timed Daily Challenge (30 s) on Q1: Escape opens blocking confirm, pauses countdown, masks .qcard + aria-hidden.
      await t.game('newGame', { mode: 'daily', seed: 1501 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'daily' && s.question?.timeMax === 30, 3000, 'timed Daily started');
      await step(t, 0); // prime frame clock
      const sTick = await advanceMs(t, 1000);
      t.equal(sTick.question.timeLeft, 29, 'Daily countdown decrements from 30 s to 29 s');

      const beforeEsc = await readMask(page);
      t.equal(beforeEsc.bodyMasked, false, 'unmasked before Escape');
      t.equal(beforeEsc.ariaHidden, null, '#scene-quiz has no aria-hidden before Escape');
      t.equal(beforeEsc.cardVis, 'visible', '.qcard visible before Escape');
      t.equal(beforeEsc.textVis, 'visible', '.qtext visible before Escape');
      t.equal(beforeEsc.answersVis, 'visible', '.answers visible before Escape');
      t.expect(beforeEsc.cardHeight > 100, `Daily .qcard has positive height (${beforeEsc.cardHeight})`);

      await page.keyboard.press('Escape');
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const maskedEsc = await readMask(page);
      t.equal(maskedEsc.modalBlocking, true, 'Escape opens #modal.blocking');
      t.equal(maskedEsc.bodyMasked, true, 'body.quiz-masked active while quit confirm open');
      t.equal(maskedEsc.ariaHidden, 'true', '#scene-quiz aria-hidden="true" while quit confirm open');
      t.equal(maskedEsc.cardVis, 'hidden', '#scene-quiz .qcard computed visibility is hidden');
      t.equal(maskedEsc.textVis, 'hidden', '#scene-quiz .qtext computed visibility is hidden');
      t.equal(maskedEsc.answersVis, 'hidden', '#scene-quiz .answers computed visibility is hidden');
      t.expect(maskedEsc.ansVis.length >= 2 && maskedEsc.ansVis.every((v) => v === 'hidden'), `all .ans buttons hidden (${JSON.stringify(maskedEsc.ansVis)})`);
      t.equal(maskedEsc.cardHeight, beforeEsc.cardHeight, 'visibility:hidden preserves .qcard layout height');
      t.equal(maskedEsc.scrollTop, beforeEsc.scrollTop, 'visibility:hidden preserves #scene-quiz scrollTop');

      await maybeShot(page, `w15b01-daily-masked-${t.viewport}`);

      // Wait 2.0 s of deterministic game frames while dialog is open: countdown stays paused and card stays masked.
      const sPaused = await advanceMs(t, 2000);
      t.equal(sPaused.question.timeLeft, 29, 'countdown stays paused at 29 s across 2 s while confirm dialog is open');
      const stillMasked = await readMask(page);
      t.equal(stillMasked.cardVis, 'hidden', '.qcard remains hidden throughout 2 s pause');

      // Select Cancel: question reappears immediately and countdown resumes from 29 s.
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      const afterCancel = await readMask(page);
      t.equal(afterCancel.bodyMasked, false, 'Cancel clears body.quiz-masked');
      t.equal(afterCancel.ariaHidden, null, 'Cancel clears #scene-quiz aria-hidden');
      t.equal(afterCancel.cardVis, 'visible', 'Cancel restores .qcard visibility');
      t.equal(afterCancel.textVis, 'visible', 'Cancel restores .qtext visibility');
      t.equal(afterCancel.answersVis, 'visible', 'Cancel restores .answers visibility');
      t.equal(afterCancel.scrollTop, beforeEsc.scrollTop, 'Cancel preserves scrollTop');

      await maybeShot(page, `w15b01-daily-restored-${t.viewport}`);

      await step(t, 0); // release frame
      const sResumed = await step(t, 500);
      t.equal(sResumed.question.timeLeft, 28.5, 'countdown resumes from paused 29 s to 28.5 s after Cancel');

      // 2. Dark theme + #btn-home + Quit button + Android Back on timed Daily Q1 all mask & restore cleanly.
      await t.game('setState', { settings: { theme: 'dark' } });
      await tapOrClick(t, page.locator('#btn-home'));
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const darkHome = await readMask(page);
      t.equal(darkHome.bodyMasked, true, 'Dark #btn-home masks timed Daily');
      t.equal(darkHome.ariaHidden, 'true', 'Dark #btn-home sets aria-hidden="true"');
      t.equal(darkHome.cardVis, 'hidden', 'Dark #btn-home hides .qcard');
      if (t.viewport === 'desktop') await maybeShot(page, 'w15b01-daily-masked-dark-desktop');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      t.equal((await readMask(page)).cardVis, 'visible', 'Dark #btn-home Cancel restores .qcard');
      await t.game('setState', { settings: { theme: 'light' } });

      // Quit button
      await tapOrClick(t, page.locator('#scene-quiz [data-act="quiz-quit"]'));
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const quitMask = await readMask(page);
      t.equal([quitMask.bodyMasked, quitMask.ariaHidden, quitMask.cardVis], [true, 'true', 'hidden'], 'Quit button masks timed Daily');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      t.equal((await readMask(page)).cardVis, 'visible', 'Quit button Cancel restores .qcard');

      // Android Back on counted Daily
      await t.game('backGuard', { android: true, arm: true });
      await page.evaluate(() => history.back());
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const backMask = await readMask(page);
      t.equal([backMask.bodyMasked, backMask.ariaHidden, backMask.cardVis], [true, 'true', 'hidden'], 'Android Back masks timed Daily');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      t.equal((await readMask(page)).cardVis, 'visible', 'Android Back Escape restores .qcard');
      await t.game('backGuard', { android: false });

      // 3. Timed Quick 10 (Q2) & Era Express (Q2): Quit confirm masks, Cancel restores on Quick 10, Confirm Quit clears mask on Title.
      await t.game('newGame', { mode: 'quick', seed: 1502 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'quick', 3000, 'Quick 10 started');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 1 && s.question?.chosen === null, 3000, 'Quick 10 Q2');
      await step(t, 0);
      await advanceMs(t, 500);
      const q2Before = (await t.state()).question.timeLeft;
      t.equal(q2Before, 29.5, 'Quick 10 Q2 timer running');

      await tapOrClick(t, page.locator('#scene-quiz [data-act="quiz-quit"]'));
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const q2Mask = await readMask(page);
      t.equal([q2Mask.bodyMasked, q2Mask.ariaHidden, q2Mask.cardVis], [true, 'true', 'hidden'], 'Quick 10 Q2 masked during Quit confirm');
      t.equal((await advanceMs(t, 2000)).question.timeLeft, q2Before, 'Quick 10 Q2 timer stays paused for 2 s');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      const q2Restored = await readMask(page);
      t.equal([q2Restored.bodyMasked, q2Restored.ariaHidden, q2Restored.cardVis], [false, null, 'visible'], 'Quick 10 Q2 restored on Cancel');

      // Era Express Q2 -> Escape -> confirm-yes exits cleanly with body.quiz-masked & aria-hidden cleared.
      await t.game('newGame', { mode: 'era', era: 'gilded-spa', seed: 1503 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.mode === 'era', 3000, 'Era Express started');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.quiz?.idx === 1 && s.question?.chosen === null, 3000, 'Era Express Q2');
      await page.keyboard.press('Escape');
      await page.locator('#modal.blocking [data-act="confirm-yes"]').waitFor({ state: 'visible', timeout: 3000 });
      const eraMask = await readMask(page);
      t.equal([eraMask.bodyMasked, eraMask.ariaHidden, eraMask.cardVis], [true, 'true', 'hidden'], 'Era Express Q2 masked during Escape confirm');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-yes"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Era Express confirmed quit to Title');
      const atTitle = await readMask(page);
      t.equal([atTitle.bodyMasked, atTitle.ariaHidden], [false, null], 'confirm-yes clears body.quiz-masked and #scene-quiz aria-hidden');
    },
  },
  {
    name: 'W6-S3-01 crash overlay masks timed quiz while untimed and answered quiz cards stay unmasked',
    viewports: ['desktop', 'mobile'],
    initScript: controlledFrames,
    async run(t) {
      const page = t.page;
      await page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
        window.__TEST_DATE__ = '2026-12-30';
        advance(0);
      });

      // 1. Untimed Daily (timer: 0): Escape confirm does NOT mask .qcard or set aria-hidden on #scene-quiz.
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'daily', seed: 1504 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.timeMax === 0, 3000, 'untimed Daily started');
      await page.keyboard.press('Escape');
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const untimed = await readMask(page);
      t.equal(untimed.modalBlocking, true, 'untimed Daily opens blocking confirm');
      t.equal([untimed.bodyMasked, untimed.ariaHidden, untimed.cardVis], [false, null, 'visible'], 'untimed quiz stays unmasked');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });

      // 2. Answered timed Daily (chosen !== null): Escape confirm does NOT mask feedback card.
      await page.evaluate(() => { localStorage.clear(); window.__TEST_DATE__ = '2026-12-31'; });
      await t.game('setState', { settings: { timer: 30, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'daily', seed: 1505 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.timeMax === 30, 3000, 'timed Daily for answered check');
      await t.game('act', 'answer', 'correct');
      await waitFor(t, (s) => s.question?.chosen !== null, 3000, 'Daily Q1 answered');
      await page.keyboard.press('Escape');
      await page.locator('#modal.blocking [data-act="confirm-no"]').waitFor({ state: 'visible', timeout: 3000 });
      const answered = await readMask(page);
      t.equal(answered.modalBlocking, true, 'answered timed Daily opens blocking confirm');
      t.equal([answered.bodyMasked, answered.ariaHidden, answered.cardVis], [false, null, 'visible'], 'answered feedback card stays unmasked');
      await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
      await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });

      // 3. UI.showCrash() during unanswered timed Quick 10 masks .qcard + pauses countdown, and crash-quit clears mask.
      await t.game('newGame', { mode: 'quick', seed: 1506 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.timeMax === 30 && s.question?.chosen === null, 3000, 'timed Quick 10 for crash check');
      await step(t, 0);
      const tBeforeCrash = (await advanceMs(t, 1000)).question.timeLeft;
      t.equal(tBeforeCrash, 29, 'Quick 10 timer at 29 s before crash');

      await page.evaluate(() => window.dispatchEvent(new Event('error')));
      await page.locator('#modal.blocking [data-act="crash-quit"]').waitFor({ state: 'visible', timeout: 3000 });
      const crashed = await readMask(page);
      t.equal([crashed.bodyMasked, crashed.ariaHidden, crashed.cardVis, crashed.textVis, crashed.answersVis],
        [true, 'true', 'hidden', 'hidden', 'hidden'], 'crash overlay masks unanswered timed Quick 10');
      t.equal((await advanceMs(t, 2000)).question.timeLeft, tBeforeCrash, 'crash overlay keeps timer paused for 2 s');

      await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'crash-quit returns to Title');
      const afterCrash = await readMask(page);
      t.equal([afterCrash.bodyMasked, afterCrash.ariaHidden], [false, null], 'crash-quit clears body.quiz-masked and #scene-quiz aria-hidden');
    },
  },
];
