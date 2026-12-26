// WF-7 Wave 8 Batch W8-B03 regression tests for W6-P-N02 (CD-WF1-12, CD-WF6-30, LEGACY-CD-WF4-07):
// Solo quiz finish achievements persist immediately in localStorage, list inline on #scene-results,
// stagger toast + sfx('achieve') cleanly past resultCadence (2200 ms win / 950 ms consolation) with
// zero t=0 stacking over sfx('win'|'consolation') and zero --toast-h shift on arrival, and cancel
// cleanly when leaving #scene-results via Title or Play again (both before firing and while active).
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const SHOT_DIR = process.env.W8_B03_SHOT_DIR || '';

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

function newCuesSince(st, played0) {
  const delta = Math.max(0, st.audio.played - played0);
  return delta > 0 ? st.audio.log.slice(-Math.min(delta, st.audio.log.length)) : [];
}

async function finishQuick10(t, { seed = 803, rights = 10 } = {}) {
  const page = t.page;
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await t.game('setState', {
    settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true },
  });
  await page.waitForTimeout(100);
  await t.game('newGame', { mode: 'quick', seed });
  await waitFor(t, (s) => s.scene === 'quiz' && s.question !== null, 4000, 'quick quiz started');
  for (let i = 0; i < 10; i++) {
    await t.game('act', 'answer', i < rights ? 'correct' : 'wrong');
    if (i === 9) {
      await page.waitForTimeout(100);
      const played0 = (await t.state()).audio.played;
      const tClick = Date.now();
      await page.locator('#scene-quiz [data-act="quiz-next"]').click();
      await waitFor(t, (s) => s.scene === 'results', 4000, 'results scene');
      return { played0, tClick };
    }
    await t.game('act', 'continue');
  }
  return { played0: 0, tClick: Date.now() };
}

async function toastSnapshot(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#toast');
    const card = document.querySelector('#scene-results .results-card');
    return {
      on: !!el?.classList.contains('on'),
      text: el?.textContent || '',
      toastH: getComputedStyle(document.body).getPropertyValue('--toast-h').trim(),
      cardTop: card ? +card.getBoundingClientRect().top.toFixed(1) : null,
    };
  });
}

export const tests = [
  {
    name: 'W6-P-N02 solo_quiz_achieve_staggered_past_result_cadence: Quick 10 10/10 persists immediately, lists inline, avoids t=0 achieve/shift, and staggers chime >= 1500 ms',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await unlockAudio(t);
      const { played0, tClick } = await finishQuick10(t, { seed: 8031, rights: 10 });

      // t=0 on #scene-results: persisted immediately, inline listed, zero t=0 achieve, zero #toast.on / --toast-h shift.
      const st0 = await t.state();
      const cues0 = newCuesSince(st0, played0).map((c) => c.name);
      const toast0 = await toastSnapshot(page);
      const saved0 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);
      const resText = await page.locator('#scene-results').innerText();

      t.expect(typeof saved0?.ach?.['perfect-ten'] === 'string' && saved0.ach['perfect-ten'].length === 10,
        `Perfect Ten persists immediately in localStorage (CD-WF1-12): ${JSON.stringify(saved0?.ach)}`);
      t.expect(resText.includes('Achievement: Perfect Ten'),
        'inline #scene-results lists newly earned Perfect Ten immediately on arrival');
      t.expect(cues0.includes('win'), `Quick 10 10/10 logged sfx('win'): [${cues0.join(', ')}]`);
      t.equal(cues0.filter((n) => n === 'achieve').length, 0,
        `zero t=0 sfx('achieve') stacking over win fanfare (got [${cues0.join(', ')}])`);
      t.equal(toast0.on, false, `no #toast.on at t=0 on #scene-results (text=${JSON.stringify(toast0.text)})`);
      t.equal(toast0.toastH, '0px', `--toast-h stays 0px on arrival (no 95-117px shift; got ${toast0.toastH})`);

      if (SHOT_DIR) {
        await page.screenshot({ path: `${SHOT_DIR}/w8b03-pn02-quick10-arrival-${t.viewport}.png` });
      }

      // Hold 450 ms -> achievement remains deferred during fanfare.
      await page.waitForTimeout(450);
      const cuesMid = newCuesSince(await t.state(), played0).map((c) => c.name);
      const toastMid = await toastSnapshot(page);
      t.equal(cuesMid.filter((n) => n === 'achieve').length, 0, 'achieve remains staggered at 450 ms');
      t.equal(toastMid.on, false, '#toast stays off at 450 ms');

      // Wait for staggered achievement toast + chime after cadence window (>= 1500 ms).
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Perfect Ten'),
        null,
        { timeout: 5000 },
      );
      const elapsed = Date.now() - tClick;
      const cuesAfter = newCuesSince(await t.state(), played0).map((c) => c.name);
      t.expect(elapsed >= 1500, `win achievement toast/chime staggered >= 1500 ms (got ${elapsed} ms)`);
      t.equal(cuesAfter.filter((n) => n === 'achieve').length, 1,
        `sfx('achieve') fires exactly once after cadence (got [${cuesAfter.join(', ')}])`);

      if (SHOT_DIR) {
        await page.screenshot({ path: `${SHOT_DIR}/w8b03-pn02-quick10-toast-${t.viewport}.png` });
      }
    },
  },
  {
    name: 'W6-P-N02 solo_quiz_achieve_staggered_past_result_cadence: Day 7 Daily consolation (<70%) persists Daily Habit immediately, lists Cover: Emerald inline, and staggers chime >= 700 ms',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await unlockAudio(t);

      // Seed a 6-day Daily streak ending yesterday (2026-12-11) and reload cleanly so save store loads it.
      const priorDays = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
      const seedSave = {
        v: 1,
        settings: { sound: true, effects: true, music: true, ambience: true, volume: 0.7, timer: 0, motion: 'reduced', seenCoach: true },
        best: { quick: 0, era: {} },
        daily: { last: '2026-12-11', streak: 6, results: Object.fromEntries(priorDays.map((d) => [d, { right: 5, score: 600, marks: '1111100' }])) },
        trail: null,
        stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 0, summits: 0, fastest: {}, stars: {} },
        ach: {},
        profile: { title: null, cover: null },
        journal: {},
      };
      await page.evaluate(({ k, sv }) => {
        localStorage.setItem(k, JSON.stringify(sv));
      }, { k: SAVE_KEY, sv: seedSave });
      await t.reload();
      await page.evaluate(() => { window.__TEST_DATE__ = '2026-12-12'; });
      await unlockAudio(t);

      await page.waitForTimeout(100);
      await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'daily' && s.question !== null, 4000, 'daily started');

      let played0 = 0, tClick = 0;
      for (let i = 0; i < 7; i++) {
        // 3 of 7 right (< 70%) -> consolation cadence (950 ms) while still completing Day 7 streak!
        await t.game('act', 'answer', i < 3 ? 'correct' : 'wrong');
        if (i === 6) {
          await page.waitForTimeout(100);
          played0 = (await t.state()).audio.played;
          tClick = Date.now();
          await page.locator('#scene-quiz [data-act="quiz-next"]').click();
          await waitFor(t, (s) => s.scene === 'results', 4000, 'daily results');
        } else {
          await t.game('act', 'continue');
        }
      }

      const st0 = await t.state();
      const cues0 = newCuesSince(st0, played0).map((c) => c.name);
      const toast0 = await toastSnapshot(page);
      const saved0 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);
      const resText = await page.locator('#scene-results').innerText();

      t.equal(saved0?.ach?.['daily-7'], '2026-12-12', `Daily Habit persists immediately in localStorage: ${JSON.stringify(saved0?.ach)}`);
      t.expect(resText.includes('Achievement: Daily Habit') && resText.includes('Cover: Emerald'),
        'inline #scene-results lists Daily Habit and unlocked Cover: Emerald');
      t.expect(cues0.includes('consolation'), `Day 7 <70% logged consolation: [${cues0.join(', ')}]`);
      t.equal(cues0.filter((n) => n === 'achieve').length, 0,
        `zero t=0 sfx('achieve') over consolation (got [${cues0.join(', ')}])`);
      t.equal(toast0.on, false, `no #toast.on at t=0 on Daily consolation arrival (text=${JSON.stringify(toast0.text)})`);
      t.equal(toast0.toastH, '0px', `--toast-h stays 0px on arrival (got ${toast0.toastH})`);

      if (SHOT_DIR) {
        await page.screenshot({ path: `${SHOT_DIR}/w8b03-pn02-daily7-arrival-desktop.png` });
      }

      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Daily Habit'),
        null,
        { timeout: 4000 },
      );
      const elapsed = Date.now() - tClick;
      const cuesAfter = newCuesSince(await t.state(), played0).map((c) => c.name);
      t.expect(elapsed >= 700, `consolation achievement toast/chime staggered >= 700 ms (got ${elapsed} ms)`);
      t.equal(cuesAfter.filter((n) => n === 'achieve').length, 1,
        `sfx('achieve') fires once after consolation (got [${cuesAfter.join(', ')}])`);
    },
  },
  {
    name: 'W6-P-N02 solo_quiz_finish_toast_cancelled_on_scene_exit: clicking Title or Play again cancels pending and active finish achievement toasts with zero leak or stray chime',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await unlockAudio(t);

      // 1. Leave immediately to Title BEFORE staggered toast fires.
      const run1 = await finishQuick10(t, { seed: 8032, rights: 10 });
      await page.locator('#scene-results [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title after immediate exit');
      await page.waitForTimeout(2500);
      const t1 = await toastSnapshot(page);
      const c1 = newCuesSince(await t.state(), run1.played0).map((c) => c.name);
      t.equal(t1.on, false, `no Perfect Ten toast leaked onto #scene-title (text=${JSON.stringify(t1.text)})`);
      t.equal(t1.toastH, '0px', '#scene-title --toast-h stays 0px');
      t.equal(c1.filter((n) => n === 'achieve').length, 0,
        `zero stray sfx('achieve') after leaving to Title (got [${c1.join(', ')}])`);

      // 2. Leave immediately via Play again BEFORE staggered toast fires.
      const run2 = await finishQuick10(t, { seed: 8033, rights: 10 });
      await page.locator('#scene-results [data-act="quick"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.idx === 0, 4000, 'next quiz after Play again');
      await page.waitForTimeout(2500);
      const t2 = await toastSnapshot(page);
      const c2 = newCuesSince(await t.state(), run2.played0).map((c) => c.name);
      t.equal(t2.on, false, `no Perfect Ten toast leaked onto next quiz (text=${JSON.stringify(t2.text)})`);
      t.equal(c2.filter((n) => n === 'achieve').length, 0,
        `zero stray sfx('achieve') after Play again (got [${c2.join(', ')}])`);

      // 3. Wait until finish toast IS ACTIVE on #scene-results, then click Title -> clears immediately with zero leak.
      await finishQuick10(t, { seed: 8034, rights: 10 });
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Perfect Ten'),
        null,
        { timeout: 5000 },
      );
      await page.locator('#scene-results [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title after active toast exit');
      const t3 = await toastSnapshot(page);
      t.equal(t3.on, false, `active Perfect Ten toast cleared immediately on leaving to Title (text=${JSON.stringify(t3.text)})`);
      t.equal(t3.toastH, '0px', '#scene-title --toast-h reset to 0px after active toast cancellation');
    },
  },
];
