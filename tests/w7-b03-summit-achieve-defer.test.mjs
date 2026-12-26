// WF-7 Wave 7 Batch W7-B03 regression tests for W6-P-N04 (LEGACY-CD-WF4-07, CD-WF1-12):
// Answering the climactic Summit question correctly persists win achievements immediately
// (save.data.ach['first-summit']), fires sfx('correct') cleanly without a simultaneous t = 0
// sfx('achieve') or #toast.on popup over the Summit feedback card, lists 'Achievement: Top of
// the Mountain' immediately on #scene-win after clicking Celebrate, staggers the win achievement
// toast/chime past the win fanfare peak without t = 0 stacking, and cancels unshown win toasts
// cleanly on immediate Play again or Save & quit to title.
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const SAVE_KEY = 'hs-trivia-v1';

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function setupSummitQuestion(t, { seed = 704, settings = {} } = {}) {
  await t.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await soloGame(t, {
    seed,
    target: 4,
    players: [H1],
    settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true, ...settings },
  });
  const s0 = await t.state();
  await t.game('setState', { trail: { phase: 'roll', players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 6 }] } });
  await moveTo(t, 68, 1, s0.board.tower);
  await phase(t, 'summit');
  await t.game('act', 'continue');
  await phase(t, 'question');
}

function newCuesSince(st, played0) {
  const delta = Math.max(0, st.audio.played - played0);
  return delta > 0 ? st.audio.log.slice(-Math.min(delta, st.audio.log.length)) : [];
}

export const tests = [
  {
    name: 'W6-P-N04 w6p_n04_summit_win_no_t0_achieve_stack: Summit-win feedback fires correct without t=0 achieve/toast, persists first-summit immediately, lists on #scene-win, and staggers chime after Celebrate',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await unlockAudio(t);
      await setupSummitQuestion(t, { seed: 704 });

      const played0 = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      const stFb = await phase(t, 'feedback');

      // Immediately after answer(): sfx('correct') fired, ZERO sfx('achieve'), ZERO #toast.on.
      const fbCues0 = newCuesSince(stFb, played0).map((c) => c.name);
      const fbToast0 = await page.evaluate(() => ({
        on: !!document.querySelector('#toast')?.classList.contains('on'),
        text: document.querySelector('#toast')?.textContent || '',
      }));
      const savedFb = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);

      t.expect(fbCues0.includes('correct'), `Summit feedback logged sfx('correct'): [${fbCues0.join(', ')}]`);
      t.equal(fbCues0.filter((n) => n === 'achieve').length, 0,
        `zero t=0 sfx('achieve') during Summit feedback (got [${fbCues0.join(', ')}])`);
      t.equal(fbToast0.on, false, `no #toast.on popup over Summit feedback card (text=${JSON.stringify(fbToast0.text)})`);
      t.expect(typeof savedFb?.ach?.['first-summit'] === 'string' && savedFb.ach['first-summit'].length === 10,
        `save.data.ach['first-summit'] persists immediately on answer (CD-WF1-12): ${JSON.stringify(savedFb?.ach)}`);

      // Hold 450 ms on Summit feedback -> achievement chime and toast must remain held until Celebrate.
      await page.waitForTimeout(450);
      const stFbLater = await t.state();
      const fbCuesLater = newCuesSince(stFbLater, played0).map((c) => c.name);
      const fbToastLater = await page.evaluate(() => !!document.querySelector('#toast')?.classList.contains('on'));
      t.equal(fbCuesLater.filter((n) => n === 'achieve').length, 0, 'sfx(achieve) remains deferred while on Summit feedback');
      t.equal(fbToastLater, false, '#toast remains hidden while on Summit feedback');

      // Click Celebrate -> enter #scene-win.
      const tCelebrate = Date.now();
      await page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail?.phase === 'over', 4000, 'win scene after Celebrate');

      // Immediately upon entering #scene-win: inline achievement listed, win fanfare fired, zero t=0 achieve stack.
      const winText = await page.locator('#scene-win').innerText();
      t.expect(winText.includes('Achievement: Top of the Mountain'),
        'inline #scene-win lists Achievement: Top of the Mountain immediately');
      const stWinNow = await t.state();
      const winCuesNow = newCuesSince(stWinNow, played0).map((c) => c.name);
      t.expect(winCuesNow.includes('win'), `Celebrate fired sfx('win'): [${winCuesNow.join(', ')}]`);
      t.equal(winCuesNow.filter((n) => n === 'achieve').length, 0,
        `sfx('achieve') does not stack at t=0 over sfx('win') on Celebrate (got [${winCuesNow.join(', ')}])`);

      // Deferred win achievement toast + chime arrive cleanly after the win fanfare peak.
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Top of the Mountain'),
        null,
        { timeout: 5000 },
      );
      const achieveElapsed = Date.now() - tCelebrate;
      const stWinLater = await t.state();
      const winCuesLater = newCuesSince(stWinLater, played0).map((c) => c.name);
      t.expect(achieveElapsed >= 1500, `win achievement toast/chime staggered past fanfare peak (${achieveElapsed} ms >= 1500 ms)`);
      t.equal(winCuesLater.filter((n) => n === 'achieve').length, 1,
        `sfx('achieve') fires exactly once after Celebrate (got [${winCuesLater.join(', ')}])`);
    },
  },
  {
    name: 'W6-P-N04 immediate Play again on #scene-win cancels unshown win achievement toast so it never leaks onto Turn 1',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await unlockAudio(t);
      await setupSummitQuestion(t, { seed: 705 });

      const played0 = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail?.phase === 'over', 4000, 'win scene');

      // Immediately click Play again before the staggered win achievement toast fires.
      await page.locator('#scene-win [data-act="restart"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 4000, 'restarted game');
      // Roll to retire Departure, then wait past the old 2200 ms stagger window.
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await page.waitForTimeout(2500);

      const leaked = await page.evaluate(() => ({
        on: !!document.querySelector('#toast')?.classList.contains('on'),
        text: document.querySelector('#toast')?.textContent || '',
      }));
      const cues = newCuesSince(await t.state(), played0).map((c) => c.name);
      t.equal(leaked.on, false, `no stale win achievement leaked into new trip (text=${JSON.stringify(leaked.text)})`);
      t.equal(cues.filter((n) => n === 'achieve').length, 0, 'cancelled win achievement never chimed in restarted trip');
    },
  },
];
