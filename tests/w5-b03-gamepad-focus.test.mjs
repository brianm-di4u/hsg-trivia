// WF-7 Wave 5 Batch W5-B03 — W6-S5-01:
// On Trail Game questions, Gamepad D-pad stepping moves focus across Local claim, Choices A-D,
// and 50/50 lifeline, and pressing A activates the focused control (opening Local claim without
// answering, submitting Choice C when C is focused, or activating lifeline) while preserving
// direct A/B/X/Y answering when D-pad has not stepped away. In Solo Quizzes (Quick 10, Era Express,
// Daily Challenge), D-pad steps across quiz card controls including Local claim and Quit, and
// pressing A on Quit activates the quit flow without answering Choice A.
import fs from 'node:fs';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const BANK = JSON.parse(fs.readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8')).questions;
const CLAIM_Q = BANK.find((q) => q.confidence === 'claim');

function fakePad() {
  window.__pad = {};
  window.__padPolls = 0;
  navigator.getGamepads = () => {
    window.__padPolls++;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad[i] })) }];
  };
}

async function press(t, btn) {
  await t.page.evaluate((b) => { window.__pad[b] = true; }, btn);
  const p0 = await t.page.evaluate(() => window.__padPolls);
  await t.page.waitForFunction((n) => window.__padPolls >= n + 2, p0, { timeout: 4000 });
  await t.page.evaluate((b) => { window.__pad[b] = false; }, btn);
  const p1 = await t.page.evaluate(() => window.__padPolls);
  await t.page.waitForFunction((n) => window.__padPolls >= n + 2, p1, { timeout: 4000 });
}

async function focusKey(t) {
  return t.page.evaluate(() => document.activeElement?.dataset?.key || null);
}

async function stepUntil(t, targetKey, dir = 13, maxSteps = 12) {
  for (let i = 0; i < maxSteps; i++) {
    if ((await focusKey(t)) === targetKey) return true;
    await press(t, dir);
  }
  return (await focusKey(t)) === targetKey;
}

export const tests = [
  {
    name: 'W6-S5-01 pad_question_focus_respects_dpad_and_claim: Trail question D-pad opens Local claim, uses 50/50, submits focused Choice C, and preserves direct face buttons when unstepped',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      await soloGame(t, { seed: 81, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ tickets: 6 }] } });
      const catNode = (await t.state()).board.types.indexOf('cat');
      await landOn(t, catNode);
      await phase(t, 'question');

      // Load a real Local claim question from the audited bank onto the open Trail question card.
      await t.game('setState', {
        question: {
          id: CLAIM_Q.id,
          category: CLAIM_Q.category,
          text: CLAIM_Q.question,
          choices: [CLAIM_Q.answer, ...CLAIM_Q.wrong],
          correctIndex: 0,
          confidence: 'claim',
          explanation: CLAIM_Q.explanation,
          source: CLAIM_Q.source,
          removed: [],
          chosen: null,
        },
      });
      await t.page.waitForTimeout(300); // past 250 ms reveal guard

      // Step via D-pad to Local claim badge and press A -> opens #cnote-live without answering.
      t.equal(await stepUntil(t, 'badge-live', 13), true, 'D-pad reaches Local claim badge on Trail question');
      await press(t, 0);
      const afterClaim = await t.state();
      t.equal(afterClaim.question.chosen, null, 'pressing A on focused Local claim does not answer the question');
      t.equal(await t.page.locator('#cnote-live').isVisible(), true, '#cnote-live disclosure is visible after A');

      // Step via D-pad to Choice C (ans2) and press A -> submits Choice C (chosen === 2, NOT Choice A).
      t.equal(await stepUntil(t, 'ans2', 13), true, 'D-pad steps from Local claim to Choice C (ans2)');
      await press(t, 0);
      const afterC = await t.state();
      t.equal(afterC.question.chosen, 2, 'pressing A on D-pad-focused Choice C submits Choice C (2), not Choice A (0)');
      await phase(t, 'feedback');
      await press(t, 0);
      await phase(t, 'roll');

      // Second question: D-pad to 50/50 lifeline and press A activates lifeline without submitting Choice A.
      await landOn(t, catNode);
      await phase(t, 'question');
      await t.page.waitForTimeout(300);
      t.equal(await stepUntil(t, 'lifeline:', 13), true, 'D-pad reaches 50/50 lifeline button');
      const ticketsBefore = (await t.state()).trail.players[0].tickets;
      await press(t, 0);
      const afterHint = await t.state();
      t.equal(afterHint.question.chosen, null, 'pressing A on focused lifeline does not answer Choice A');
      t.equal(afterHint.question.removed.length, 2, 'lifeline removed 2 wrong choices');
      t.equal(afterHint.trail.players[0].tickets, ticketsBefore - 2, 'lifeline spent 2 tickets');
      // Direct face button (e.g. next question without D-pad) still answers directly.
      const liveIdx = [0, 1, 2, 3].find((i) => !afterHint.question.removed.includes(i));
      await t.game('act', 'answer', liveIdx);
      await phase(t, 'feedback');
      await press(t, 0);
      await phase(t, 'roll');

      // Third question: no D-pad step -> direct X (button 2) still answers C (chosen === 2) after reveal guard.
      await landOn(t, catNode);
      await phase(t, 'question');
      await t.page.waitForTimeout(300);
      await press(t, 2);
      t.equal((await t.state()).question.chosen, 2, 'unstepped direct X face button still answers C (2)');
    },
  },
  {
    name: 'W6-S5-01 pad_solo_quiz_dpad_reaches_quit_and_claim: Quick 10 D-pad steps across choices, Local claim, and Quit, and A on Quit exits without answering Choice A',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      await t.seed(83);
      await t.game('setState', { settings: { motion: 'reduced', timer: 0 } });
      await t.game('newGame', { mode: 'quick' });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick 10 Q1');

      // Place a real Local claim question on Q1 so both Local claim and Quit are exercised in solo quiz.
      await t.game('setState', {
        question: {
          id: CLAIM_Q.id,
          category: CLAIM_Q.category,
          text: CLAIM_Q.question,
          choices: [CLAIM_Q.answer, ...CLAIM_Q.wrong],
          correctIndex: 0,
          confidence: 'claim',
          explanation: CLAIM_Q.explanation,
          source: CLAIM_Q.source,
          removed: [],
          chosen: null,
        },
      });
      await t.page.waitForTimeout(300);

      // Step through quiz card controls with D-pad Down and verify focus changes visibly across choices, Quit, and Local claim.
      const seen = [];
      for (let i = 0; i < 8; i++) {
        seen.push(await focusKey(t));
        await press(t, 13);
      }
      t.expect(seen.includes('ans0') && seen.includes('ans1') && seen.includes('ans2') && seen.includes('ans3'),
        `solo quiz D-pad visits all 4 answers: ${seen.join(', ')}`);
      t.expect(seen.includes('badge-live'), `solo quiz D-pad visits Local claim badge: ${seen.join(', ')}`);
      t.expect(seen.includes('quiz-quit:'), `solo quiz D-pad visits Quit button: ${seen.join(', ')}`);

      // Press A on Local claim badge -> opens #cnote-live without answering.
      t.equal(await stepUntil(t, 'badge-live', 13), true, 'D-pad focuses Local claim in Quick 10');
      await press(t, 0);
      t.equal((await t.state()).question.chosen, null, 'A on solo Local claim does not answer');
      t.equal(await t.page.locator('#cnote-live').isVisible(), true, 'solo #cnote-live is visible');

      // Step to Quit and press A -> activates quit flow (leaves to title on Q1) without answering Choice A.
      t.equal(await stepUntil(t, 'quiz-quit:', 13), true, 'D-pad focuses Quit button in Quick 10');
      await press(t, 0);
      await waitFor(t, (s) => s.scene === 'title', 3000, 'A on Quit leaves Quick 10 Q1 to title');
      const afterQuit = await t.state();
      t.equal(afterQuit.scene, 'title', 'Quick 10 Quit exited to title');
      t.equal(afterQuit.quiz, null, 'W6-P-N01: Quick 10 Quit cleared quiz state');
      t.equal(afterQuit.question, null, 'W6-P-N01: Quick 10 Quit cleared question state');
      t.equal(afterQuit.mode, null, 'W6-P-N01: Quick 10 Quit cleared mode state');
      const totalSavedQuizAns = await t.page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}');
        return Object.values(d.quizCat || {}).reduce((n, [, a]) => n + (a || 0), 0);
      });
      t.equal(totalSavedQuizAns, 0, 'Quit did not submit Choice A before leaving');
    },
  },
];
