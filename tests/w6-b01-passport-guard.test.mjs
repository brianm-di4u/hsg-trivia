// WF-7 Wave 6 Batch W6-B01 regression tests for W6-P-N01 (CD-WF6-26):
// Block opening Passport during unanswered human Trail questions (district, landmark, Summit)
// and active Time Warp chronological ordering (phase === 'order') across keyboard P,
// Gamepad Select (button 8), #panel Passport button, and ACTIONS.passport, so the timer
// continues counting down and Passport journal/blurb facts cannot be consulted mid-prompt,
// while keeping Escape Pause Menu intact and keeping Passport openable on feedback,
// orderResult, roll, choose, and AI turns with clean focus return.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, moveTo, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W6_B01_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

function padDriver() {
  window.__w6b01Edge = -1;
  navigator.getGamepads = () => {
    window.__w6b01Polled = window.__w6b01Edge;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.__w6b01Edge })) }];
  };
}
async function padSelect(t) {
  await t.page.evaluate(() => { window.__w6b01Edge = 8; });
  await t.page.waitForFunction(() => window.__w6b01Polled === 8, null, { timeout: 4000 });
  await t.page.evaluate(() => { window.__w6b01Edge = -1; });
  await t.page.waitForFunction(() => window.__w6b01Polled === -1, null, { timeout: 4000 });
}

async function unlockJournalRow(t) {
  // Earn Quapaw Baths stamp on Bathhouse Row so G.save.data.journal.row is genuinely unlocked.
  await soloGame(t, { seed: 601, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
  await landOn(t, 5);
  await phase(t, 'question');
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await phase(t, 'roll');
}

async function readPassportBtn(t) {
  return t.page.evaluate(() => {
    const b = document.querySelector('#panel [data-act="passport"]');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return {
      disabled: !!b.disabled,
      ariaDisabled: b.getAttribute('aria-disabled'),
      title: b.getAttribute('title') || '',
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      w: r.width,
      h: r.height,
    };
  });
}

async function tryAllPassportTriggers(t, { pointerClick = false } = {}) {
  await t.page.keyboard.press('p');
  await padSelect(t);
  if (pointerClick) {
    const btn = await readPassportBtn(t);
    if (btn && btn.w > 0 && btn.h > 0) await t.page.mouse.click(btn.x, btn.y);
  }
  await t.page.evaluate(() => {
    const b = document.querySelector('#panel [data-act="passport"]');
    if (b) b.click();
  });
  await t.game('act', 'ui', 'passport');
}

export const tests = [
  {
    name: 'W6-P-N01 w6p_n01_block_passport_on_question: P, Select, #panel, and action block Passport on live unanswered district/landmark/Summit questions while timer runs, then reopen on feedback/roll',
    viewports: ['desktop', 'mobile'],
    initScript: padDriver,
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await unlockJournalRow(t);

      // Start a 20 s timed Trail Game with the unlocked Passport Journal page intact.
      await soloGame(t, { seed: 602, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 20 } });
      const s0 = await t.state();
      const catNode = s0.board.types.indexOf('cat');
      const lmNode = s0.board.landmarks['Places & Landmarks'];
      const tower = s0.board.tower;
      const all4 = Object.keys(s0.board.landmarks).slice(0, 4);

      const checkBlockedOnQuestion = async (label, expectedPurpose) => {
        const q0 = await phase(t, 'question');
        t.equal(q0.question.purpose, expectedPurpose, `${label}: entered ${expectedPurpose} question`);
        t.equal(q0.question.chosen, null, `${label}: question is unanswered`);
        t.equal(q0.question.timeMax, 20, `${label}: 20 s timer is active`);

        const btn = await readPassportBtn(t);
        t.equal(btn?.disabled, true, `${label}: #panel Passport button is disabled`);
        t.equal(btn?.ariaDisabled, 'true', `${label}: #panel Passport button sets aria-disabled="true"`);
        t.expect(btn?.title?.length > 0, `${label}: #panel Passport button has explanatory title (${btn?.title})`);

        const tStart = q0.question.timeLeft;
        await tryAllPassportTriggers(t);

        const afterTry = await t.state();
        t.equal(afterTry.ui.modal, null, `${label}: ui.modal stays null after P/Select/#panel/action`);
        t.equal(afterTry.ui.held, false, `${label}: game is not paused by blocked Passport attempts`);
        t.equal(afterTry.trail.phase, 'question', `${label}: stays on live question`);

        // Confirm answer countdown continues decrementing normally.
        const ticked = await waitFor(t, (s) => s.question && s.question.timeLeft < tStart - 0.15, 3000, `${label} timer continues decrementing`);
        t.expect(tStart - ticked.question.timeLeft > 0.1, `${label}: timeLeft decremented (${tStart.toFixed(2)} -> ${ticked.question.timeLeft.toFixed(2)})`);
      };

      // 1. Live unanswered district question.
      await landOn(t, catNode);
      await checkBlockedOnQuestion('district', 'district');

      // Escape Pause Menu still works during an unanswered question (hiding the question without exposing facts).
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true && s.ui.held === true, 3000, 'Escape still opens Pause menu');
      const pausedText = await t.page.locator('#modal').innerText();
      t.expect(/Paused/i.test(pausedText) && !/Show \d+ facts/i.test(pausedText), 'Pause menu hides question without exposing Passport facts');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === false && s.ui.held === false, 3000, 'Escape resumes question');

      // Answer the district question -> feedback re-enables Passport cleanly.
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const btnFb = await readPassportBtn(t);
      t.equal(btnFb?.disabled, false, 'feedback: #panel Passport button re-enables');
      await t.page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'feedback: P opens Passport once answered');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'feedback: Escape closes Passport back to feedback');
      t.equal((await t.state()).trail.phase, 'feedback', 'feedback phase preserved after Passport close');
      t.expect(/^proceed:/.test((await t.state()).ui.focus || ''), 'feedback focus returns cleanly to Continue: ' + (await t.state()).ui.focus);

      // Continue to roll -> P opens Passport and returns focus cleanly to Roll/opener.
      await t.game('act', 'continue');
      await phase(t, 'roll');
      const focusBeforeRollPp = (await t.state()).ui.focus;
      await t.page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'roll: P opens Passport');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'roll: Escape closes Passport');
      t.equal((await t.state()).ui.focus, focusBeforeRollPp, 'roll: focus restores cleanly on Passport close');

      // 2. Live unanswered landmark question.
      await landOn(t, lmNode);
      await checkBlockedOnQuestion('landmark', 'landmark');
      await maybeShot(t, 'w6b01-passport-blocked-question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 3. Live unanswered hard Summit climax question.
      await t.game('setState', { trail: { phase: 'roll', players: [{ stamps: all4, tickets: 6 }] } });
      const nb = (await t.game('act', 'adj', tower)).find((n) => s0.board.types[n] === 'trail');
      await moveTo(t, nb, 1, tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await checkBlockedOnQuestion('summit', 'summit');
    },
  },
  {
    name: 'W6-P-N01 w6p_n01_block_passport_on_order: P, Select, and #panel pointer click cannot open Passport during Time Warp order, then reopen on orderResult',
    viewports: ['desktop', 'mobile'],
    initScript: padDriver,
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await unlockJournalRow(t);
      await soloGame(t, { seed: 603, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 20 } });
      const warpNode = (await t.state()).board.types.indexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');

      const btnOrder = await readPassportBtn(t);
      t.equal(btnOrder?.disabled, true, 'order: #panel Passport button is disabled');
      t.equal(btnOrder?.ariaDisabled, 'true', 'order: #panel Passport button sets aria-disabled="true"');
      t.expect(btnOrder?.title?.length > 0, 'order: #panel Passport button has explanatory title');
      await maybeShot(t, 'w6b01-passport-blocked-order');

      // Attempt keyboard P, Gamepad Select, real pointer click on desktop #panel, and direct action before any pick.
      await tryAllPassportTriggers(t, { pointerClick: t.viewport === 'desktop' });
      let st = await t.state();
      t.equal(st.ui.modal, null, 'order (0 picks): ui.modal stays null across P, Select, #panel click, and action');
      t.equal(st.trail.phase, 'order', 'order (0 picks): stays in order phase');

      // Make 1st and 2nd picks -> still phase === 'order' -> Passport remains blocked.
      await t.page.locator('#modal [data-act="order-pick"]').nth(0).click();
      await waitFor(t, (s) => s.trail.pending?.picks?.length === 1, 3000, 'first order pick');
      await tryAllPassportTriggers(t, { pointerClick: t.viewport === 'desktop' });
      st = await t.state();
      t.equal(st.ui.modal, null, 'order (1 pick): Passport remains blocked');
      t.equal((await readPassportBtn(t))?.disabled, true, 'order (1 pick): #panel Passport button stays disabled');

      // Complete 2nd & 3rd picks -> enters orderResult -> Passport re-enables and opens cleanly.
      await t.page.locator('#modal [data-act="order-pick"]').nth(1).click();
      await waitFor(t, (s) => s.trail.pending?.picks?.length === 2, 3000, 'second order pick');
      await t.page.locator('#modal [data-act="order-pick"]').nth(2).click();
      await phase(t, 'orderResult');

      t.equal((await readPassportBtn(t))?.disabled, false, 'orderResult: #panel Passport button re-enables');
      await t.page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'orderResult: P opens Passport once order resolves');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'orderResult: Escape closes Passport cleanly');
      t.equal((await t.state()).trail.phase, 'orderResult', 'orderResult preserved after Passport close');
    },
  },
];
