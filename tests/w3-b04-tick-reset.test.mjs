// WF-7 Wave 3 Batch W3-B04 — W4-S4-04 (w4s4-consecutive-five, already fixed in 1c1d7ad):
// Answering a timed card during the 5-second tick must reset tickSec and warned for the next
// timed card (solo quiz, Trail, and replayed bank IDs), emitting exact 5, 4, 3, 2, 1 rising
// ticks and one timeout, preserving markers across advice, pause, and viewport rotation, and
// keeping Timer Off completely clear.
import { soloGame, waitFor } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 8000, 'audio running');
}

export const tests = [
  {
    name: 'W4-S4-04 w4s4-consecutive-five: answering at 5s resets ticks (5..1 + timeout) & warnings on next solo card, Trail same bank ID, pause/rotation, and Timer Off',
    initScript: controlledFrames,
    async run(t) {
      const page = t.page, mobile = t.viewport === 'mobile';
      const origVp = page.viewportSize();
      await page.evaluate(() => {
        window.__liveWarnings = [];
        new MutationObserver((recs) => {
          for (const r of recs) for (const n of r.addedNodes) {
            if (/seconds left|Time is up/.test(n.textContent)) window.__liveWarnings.push(n.textContent);
          }
        }).observe(document.querySelector('#live'), { childList: true });
        advance(16);
      });
      await unlockAudio(t);

      const newAudioSince = async (played0) => {
        const s = await t.state();
        const count = Math.min(s.audio.played - played0, s.audio.log.length);
        return count > 0 ? s.audio.log.slice(-count) : [];
      };
      const tickStep = async (ms) => {
        await page.waitForTimeout(90); // real wall time past 80ms MIN_GAP while game clock advances deterministically
        return step(t, ms);
      };

      // ---- 1. Two 10-second solo quiz cards: answer Card 1 while 5 is visible; pause + rotate Card 2 in last seconds ----
      await t.game('setState', { settings: { timer: 10, sound: true, effects: true, music: false, ambience: false, motion: 'reduced', seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 101 });
      await step(t, 16); // bind clockCard & start lastT
      const playedC1 = (await t.state()).audio.played;
      const warnC1 = await page.evaluate(() => window.__liveWarnings.length);

      // Count Card 1 down from 10 to ~4.75 s (so 5 s is visible and tick 5 fires)
      for (let i = 0; i < 10; i++) await step(t, 500);
      await tickStep(250); // timeLeft ~ 4.75 -> ceil = 5!
      const c1Vis = await page.locator('#scene-quiz .timer .tnum').innerText();
      t.equal(c1Vis, '5 s', 'Card 1 visible clock is 5 s');
      const c1Cues = await newAudioSince(playedC1);
      t.equal(c1Cues.filter((c) => c.name === 'tick').map((c) => c.sec), [5], 'Card 1 emitted tick sec=5');
      t.equal(await page.evaluate((n) => window.__liveWarnings.slice(n), warnC1), ['5 seconds left.'], 'Card 1 emitted 5-second warning once');

      // Answer Card 1 while 5 is visible (keyboard on desktop, touch tap on mobile), then advance to Card 2
      if (mobile) {
        await press(t, 'answer', 0);
        await press(t, 'quiz-next');
      } else {
        await page.keyboard.press('a');
        await page.waitForTimeout(270); // clear 250ms keyGuard
        await page.keyboard.press('Enter');
      }
      await step(t, 16); // bind Card 2

      const playedC2 = (await t.state()).audio.played;
      const warnC2 = await page.evaluate(() => window.__liveWarnings.length);
      // Step Card 2 down from 10 through 6 (5.0 s elapsed)
      for (let i = 0; i < 10; i++) await step(t, 500);
      // Now step through 5, 4, 3 (pause + rotate at 3), 2, 1, timeout
      const seenDigits = [];
      for (const sec of [5, 4, 3, 2, 1]) {
        await tickStep(250);
        seenDigits.push(await page.locator('#scene-quiz .timer .tnum').innerText());
        if (sec === 3) {
          // Pause via Help detour, rotate viewport, and return
          await page.locator('#btn-help').click();
          await step(t, 500);
          await page.setViewportSize({ width: origVp.height, height: origVp.width });
          await step(t, 250);
          await press(t, 'back');
          await step(t, 0); // release frame without charging pause time
          await page.setViewportSize(origVp);
          await tickStep(100); // still in sec=3 -> must NOT repeat tick 3 or 5s warning!
        }
        await step(t, 500);
        await step(t, sec === 3 ? 150 : 250);
      }
      await tickStep(500); // expire -> timeout

      const c2Cues = await newAudioSince(playedC2);
      t.equal(seenDigits, ['5 s', '4 s', '3 s', '2 s', '1 s'], 'Card 2 visible clock transitions 5..1');
      t.equal(c2Cues.filter((c) => c.name === 'tick').map((c) => c.sec), [5, 4, 3, 2, 1],
        'Card 2 emits exact rising ticks [5, 4, 3, 2, 1] after Card 1 answered at 5');
      t.equal(c2Cues.filter((c) => c.name === 'timeout').length, 1, 'Card 2 emits exactly one timeout');
      t.equal(await page.evaluate((n) => window.__liveWarnings.slice(n), warnC2), ['5 seconds left.', 'Time is up.'],
        'Card 2 emits 5s warning and Time is up once without repeating after pause/rotation');

      // ---- 2. Trail + replay of the EXACT SAME bank ID ----
      let bankId = null;
      for (let encounter = 1; encounter <= 2; encounter++) {
        await soloGame(t, { seed: 297, settings: { timer: 10, sound: true, effects: true, music: false, ambience: false, motion: 'reduced', seenCoach: true } });
        await t.game('setState', { asked: [], trail: { players: [{ node: 4, tickets: 5 }] } });
        await t.game('act', 'roll', 1);
        await press(t, 'choose', 5);
        await t.game('act', 'finishAnim');
        await step(t, 16);
        const q = (await t.state()).question;
        if (encounter === 1) bankId = q.id;
        else t.equal(q.id, bankId, `Trail encounter 2 replayed the exact same bank ID (${bankId})`);

        const playedE = (await t.state()).audio.played;
        const warnE = await page.evaluate(() => window.__liveWarnings.length);
        for (let i = 0; i < 10; i++) await step(t, 500);

        if (encounter === 1) {
          await tickStep(250); // sec === 5
          const e1Cues = await newAudioSince(playedE);
          t.equal(e1Cues.filter((c) => c.name === 'tick').map((c) => c.sec), [5], 'Trail encounter 1 emitted tick 5');
          await press(t, 'answer', 0);
        } else {
          for (const sec of [5, 4, 3, 2, 1]) {
            await tickStep(250);
            if (sec === 5) {
              // Advice (lifeline) must retain markers on the same card
              await press(t, 'lifeline');
              await tickStep(100);
            } else if (sec === 4) {
              // Pause via menu + rotate
              await t.game('act', 'ui', 'menu');
              await step(t, 500);
              await page.setViewportSize({ width: origVp.height, height: origVp.width });
              await t.game('act', 'ui', 'close-modal');
              await step(t, 0);
              await page.setViewportSize(origVp);
              await tickStep(100);
            }
            await step(t, 500);
            await step(t, sec === 5 || sec === 4 ? 150 : 250);
          }
          await tickStep(500);
          const e2Cues = await newAudioSince(playedE);
          t.equal(e2Cues.filter((c) => c.name === 'tick').map((c) => c.sec), [5, 4, 3, 2, 1],
            'Replayed Trail bank ID emits full [5, 4, 3, 2, 1] ticks with no repeats across advice/pause/rotation');
          t.equal(e2Cues.filter((c) => c.name === 'timeout').length, 1, 'Replayed Trail bank ID emits one timeout');
          t.equal(await page.evaluate((n) => window.__liveWarnings.slice(n), warnE), ['5 seconds left.', 'Time is up.'],
            'Replayed Trail bank ID emits 5s warning once and Time is up once');
        }
      }

      // ---- 3. Timer-off control: zero ticks, zero timeout, zero live warnings ----
      await t.game('setState', { settings: { timer: 0 } });
      await t.game('newGame', { mode: 'quick', seed: 102 });
      await step(t, 16);
      const playedOff = (await t.state()).audio.played;
      const warnOff = await page.evaluate(() => window.__liveWarnings.length);
      for (let i = 0; i < 24; i++) await step(t, 500); // 12 seconds of stepped time
      const offCues = await newAudioSince(playedOff);
      t.equal(offCues.filter((c) => c.name === 'tick' || c.name === 'timeout').length, 0, 'Timer Off emits zero tick or timeout cues');
      t.equal(await page.evaluate((n) => window.__liveWarnings.slice(n), warnOff), [], 'Timer Off emits zero timer warnings');
      t.equal(await page.locator('#scene-quiz .timer').count(), 0, 'Timer Off shows no countdown bar');
    },
  },
];
