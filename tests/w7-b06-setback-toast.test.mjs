// WF-7 Wave 7 Batch W7-B06 regression tests for W6-S1-02 (no-achievement-toast-on-setback-or-question):
// 1. Celebratory achievement toasts never fire during active 'question', Time Warp 'order', or wrong-answer
//    'feedback' (including Summit-miss setback).
// 2. An achievement toast already shown for >= 1200 ms OR interrupted by gameplay progression / a later turn
//    retires cleanly and never replays over a later Summit miss or Grand Promenade trailhead recovery.
// 3. Preserves same-turn quick-Passport resume (tests/w2-b04-notices.test.mjs:139-148) without repeating
//    sfx('achieve') or live announcements.
import { H1, soloGame, landOn, moveTo, phase, waitFor } from './helpers.mjs';

const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

function countAchieveCues(st, played0) {
  const delta = Math.max(0, st.audio.played - played0);
  const recent = delta > 0 ? st.audio.log.slice(-Math.min(delta, st.audio.log.length)) : [];
  return recent.filter((c) => c.name === 'achieve').length;
}

async function toastSnapshot(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#toast');
    const cs = el ? getComputedStyle(el) : null;
    return {
      on: !!el?.classList.contains('on'),
      visible: !!el?.classList.contains('on') && cs?.visibility !== 'hidden' && parseFloat(cs?.opacity || '0') > 0.01,
      kind: el?.dataset?.kind || '',
      text: el?.textContent?.trim() || '',
    };
  });
}

export const tests = [
  {
    name: 'W6-S1-02 no-achievement-toast-on-setback-or-question: earlier-turn achievement never replays over Summit question, Summit-miss setback, or trailhead recovery while quick same-turn Passport resume stays intact',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await unlockAudio(t);
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 706,
        settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: false, ambience: false },
      });

      const played0 = (await t.state()).audio.played;

      // 1. Earn first stamp -> 'Ink on the Passport' displays on right-answer feedback.
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'),
        null,
        { timeout: 4000 },
      );
      t.equal(countAchieveCues(await t.state(), played0), 1, 'achieve chime fires once on first display');

      // 2. Quick same-turn Passport open/close (< 1200 ms) still resumes cleanly on Roll without re-chiming.
      await page.waitForTimeout(150);
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('act', 'ui', 'passport');
      t.equal((await toastSnapshot(page)).on, false, 'achievement hides while Passport is open');
      await t.game('act', 'ui', 'close-modal');
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'),
        null,
        { timeout: 3000 },
      );
      t.equal(countAchieveCues(await t.state(), played0), 1, 'same-turn quick Passport resume never replays achieve chime');

      // 3. Advance to Mountain Tower -> Summit intro -> active Summit question.
      const s0 = await t.state();
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL4, tickets: 6 }] } });
      await moveTo(t, 68, 1, s0.board.tower);
      await phase(t, 'summit');
      t.equal((await toastSnapshot(page)).on, false, 'no achievement toast over Summit intro modal');

      await t.game('act', 'continue');
      await phase(t, 'question');
      await page.waitForTimeout(200);
      const qToast1 = await toastSnapshot(page);
      t.equal(qToast1.on, false, `no earlier achievement toast over active Summit question (got ${JSON.stringify(qToast1.text)})`);

      // Even a newly queued achievement stays blocked during active Summit question.
      await t.game('act', 'toastAchievements', ['streak5'], { delayMs: 0 });
      await page.waitForTimeout(150);
      const qToast2 = await toastSnapshot(page);
      t.equal(qToast2.on, false, `queued achievement stays blocked over active Summit question (got ${JSON.stringify(qToast2.text)})`);

      // 4. Submit WRONG Summit answer -> setback feedback card must stay free of celebratory achievement banners.
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await page.waitForTimeout(250);
      const stMiss = await t.state();
      const missToast = await toastSnapshot(page);
      const missCard = await page.locator('#modal .qcard').innerText();
      t.equal(stMiss.question.correct, false, 'Summit-miss feedback records question.correct === false');
      t.expect(/Back to Grand Promenade trailhead/i.test(missCard),
        `Summit-miss setback card names Grand Promenade trailhead recovery (got ${JSON.stringify(missCard.slice(0, 140))})`);
      t.equal(missToast.on, false, `no celebratory achievement toast over Summit-miss feedback (got ${JSON.stringify(missToast.text)})`);
      await t.shot(phone ? 'w7b06-s102-summit-miss-mobile' : 'w7b06-s102-summit-miss-desktop', { wait: false });

      // 5. Continue to Grand Promenade trailhead -> earlier-turn achievement must NOT replay over recovery turn.
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await page.waitForTimeout(350);
      const stRec = await t.state();
      const recToast = await toastSnapshot(page);
      t.equal(stRec.trail.players[0].node, 6, 'Summit miss returns traveler to Grand Promenade trailhead (node 6)');
      t.equal(recToast.on, false, `no celebratory achievement replays on Grand Promenade trailhead recovery (got ${JSON.stringify(recToast.text)})`);
      await t.shot(phone ? 'w7b06-s102-trailhead-recovery-mobile' : 'w7b06-s102-trailhead-recovery-desktop', { wait: false });
    },
  },
  {
    name: 'W6-S1-02 retirement >= 1200 ms + active question / Time Warp order / ordinary wrong-answer feedback block',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 707,
        settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false },
      });

      // A. Achievement seen for >= 1200 ms retires on Passport open and does NOT replay on close.
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'),
        null,
        { timeout: 4000 },
      );
      await page.waitForTimeout(1300);
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('act', 'ui', 'passport');
      t.equal((await toastSnapshot(page)).on, false, 'achievement hides on Passport open after >= 1200 ms');
      await t.game('act', 'ui', 'close-modal');
      await page.waitForTimeout(300);
      const afterSeen = await toastSnapshot(page);
      t.equal(afterSeen.on, false, `achievement seen >= 1200 ms retires and never replays on Passport close (got ${JSON.stringify(afterSeen.text)})`);

      // B. Time Warp 'order' phase blocks queued achievements.
      const stB = await t.state();
      const warpNode = stB.board.types.findIndex((k) => k === 'warp');
      t.expect(warpNode >= 0, 'board exposes a Time Warp space');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'toastAchievements', ['time-warp'], { delayMs: 0 });
      await page.waitForTimeout(150);
      const orderToast = await toastSnapshot(page);
      t.equal(orderToast.on, false, `queued achievement stays blocked during Time Warp order (got ${JSON.stringify(orderToast.text)})`);

      // C. Ordinary district question and wrong-answer feedback both block queued achievements.
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: 11, stamps: [], tickets: 5 }] } });
      await landOn(t, 12);
      await phase(t, 'question');
      await t.game('act', 'toastAchievements', ['express'], { delayMs: 0 });
      await page.waitForTimeout(150);
      t.equal((await toastSnapshot(page)).on, false, 'queued achievement stays blocked during active district question');

      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await page.waitForTimeout(250);
      const wrongFbToast = await toastSnapshot(page);
      t.equal(wrongFbToast.on, false, `queued achievement stays blocked during wrong-answer feedback (got ${JSON.stringify(wrongFbToast.text)})`);
    },
  },
];
