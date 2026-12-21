// WF-7 Wave 3 Batch W3-B05 — W4-S5-01 (absorbs W4-S1-13, W4-S2-18, W4-S3-14, W4-S4-13):
// Each completed Trail Summit win and solo quiz result owns one cancellable cadence:
// outgoing music fades briskly while the place bed stays, title waits until the earned
// ending contour finishes (including the 3.15 s tier-2 pad), and immediate replay,
// early exit, mute, or hide/resume cancels pending title entry with zero stale restart.
import { H1, soloGame, landOn, waitFor, phase } from './helpers.mjs';

const ALL = ['Sports', 'Entertainment', 'Nature & Lakes', 'People', 'History', 'Places & Landmarks', 'Food & Culture', 'Legends & Oddities'];
const SHOT_DIR = process.env.W3_B05_SHOT_DIR || '';

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

const audio = (t) => t.game('audioState');

async function untilAudio(t, pred, label, ms = 6000) {
  const end = Date.now() + ms;
  let a = await audio(t);
  while (Date.now() < end && !pred(a)) {
    await t.page.waitForTimeout(50);
    a = await audio(t);
  }
  t.expect(pred(a), `timed out waiting for ${label}: ${JSON.stringify(a)}`);
  return a;
}

async function setHidden(t, hidden) {
  await t.page.evaluate((value) => {
    Object.defineProperties(document, {
      visibilityState: { configurable: true, value: value ? 'hidden' : 'visible' },
      hidden: { configurable: true, value },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function winSummit(t, settings = { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true }) {
  await soloGame(t, { seed: 17, target: 4, players: [H1], settings });
  const s0 = await t.state();
  await t.game('setState', { trail: { phase: 'roll', players: [{ tickets: 6, node: 68, stamps: ALL.slice(0, 4) }] } });
  await landOn(t, s0.board.tower);
  await phase(t, 'summit');
  await t.game('act', 'continue');
  await phase(t, 'question');
  if (settings.sound && settings.music) {
    await untilAudio(t, (a) => a.music === 'summit' && a.ambience === 'mountain', 'summit + mountain before win');
  }
  await t.page.waitForTimeout(100);
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  const tWin = Date.now();
  await t.page.locator('#modal [data-act="proceed"]').click();
  await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'podium win scene');
  return tWin;
}

async function finishQuickQuiz(t, rights, settings = { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true }) {
  await t.seed(23);
  await t.game('setState', { settings });
  await t.page.waitForTimeout(100);
  await t.game('newGame', { mode: 'quick' });
  if (settings.sound && settings.music) {
    await untilAudio(t, (a) => a.music === 'question', 'question music during quiz');
  }
  for (let i = 0; i < 10; i++) {
    await t.game('act', 'answer', i < rights ? 'correct' : 'wrong');
    if (i === 9) {
      await t.page.waitForTimeout(100);
      const tEnd = Date.now();
      await t.page.locator('#scene-quiz [data-act="quiz-next"]').click();
      await waitFor(t, (s) => s.scene === 'results', 4000, 'quiz results');
      return tEnd;
    }
    await t.game('act', 'continue');
  }
  return Date.now();
}

export const tests = [
  {
    name: 'W4-S5-01 Summit win holds title past 3.15s tier-2 pad, keeps place bed and live podium controls, and preserves 4 score keys',
    async run(t) {
      await unlockAudio(t);
      const tWin = await winSummit(t);

      // Immediately upon entering podium: title waits, mountain bed holds, win tier 2 sounded, podium controls live.
      const onEntry = await audio(t);
      t.equal(onEntry.music, null, 'title music does not overlap the Summit fanfare');
      t.equal(onEntry.ambience, 'mountain', 'mountain place bed stays under the fanfare');
      t.expect(!!onEntry.cadence && onEntry.cadence.scene === 'win' && onEntry.cadence.kind === 'win' && onEntry.cadence.tier === 2,
        'tier-2 win cadence active: ' + JSON.stringify(onEntry.cadence));
      t.expect(onEntry.cadence.ms >= 3150, `tier-2 cadence (${onEntry.cadence.ms} ms) clears 3.15 s long pad`);

      const winLog = (await t.state()).audio.log.filter((c) => c.name === 'win');
      t.expect(winLog.length >= 1 && winLog[winLog.length - 1].tier === 2, 'tier-2 win cue logged');

      // Podium controls remain immediately interactive while fanfare plays.
      const btns = await t.page.evaluate(() => ({
        again: !document.querySelector('#scene-win [data-act="restart"]')?.disabled,
        record: !document.querySelector('#scene-win [data-arg="record"]')?.disabled,
        title: !document.querySelector('#scene-win [data-arg="title"]')?.disabled,
      }));
      t.equal(btns, { again: true, record: true, title: true }, 'podium controls remain live during fanfare');

      if (SHOT_DIR) {
        await t.page.screenshot({ path: `${SHOT_DIR}/podium-win-${t.viewport}.png` });
      }

      // Still waiting midway through the 3.15 s pad (~1.8 s after win).
      await t.page.waitForTimeout(1800);
      const mid = await audio(t);
      t.equal(mid.music, null, 'title still waits during the 3.15 s pad');
      t.expect(!!mid.cadence, 'cadence still active at ~1.8 s');

      // Title enters cleanly only after the full cadence resolves.
      const after = await untilAudio(t, (a) => a.cadence === null && a.music === 'title', 'title music after tier-2 cadence', 4000);
      const elapsed = Date.now() - tWin;
      t.expect(elapsed >= 3150, `title entered after ${elapsed} ms (>= 3150 ms)`);
      t.equal(after.ambience, 'valley', 'ambience settles to valley when title enters');

      // All 4 score keys remain untouched.
      const list = await t.game('audioList');
      t.equal(list.music, ['board', 'question', 'summit', 'title'], 'exact 4 score keys preserved');
    },
  },

  {
    name: 'W4-S5-01 solo quiz tiers (<70%, 70%, 90%, 100%) hold title for each earned contour and never overlap',
    async run(t) {
      await unlockAudio(t);
      const cases = [
        { rights: 6, kind: 'consolation', tier: 0, minMs: 850 },
        { rights: 7, kind: 'win', tier: 0, minMs: 1950 },
        { rights: 9, kind: 'win', tier: 1, minMs: 1950 },
        { rights: 10, kind: 'win', tier: 2, minMs: 3150 },
      ];
      for (const tc of cases) {
        const tEnd = await finishQuickQuiz(t, tc.rights);
        const onEntry = await audio(t);
        t.equal(onEntry.music, null, `${tc.rights}/10: title waits on results entry`);
        t.expect(!!onEntry.cadence && onEntry.cadence.kind === tc.kind && onEntry.cadence.tier === tc.tier,
          `${tc.rights}/10: expected ${tc.kind} tier ${tc.tier}, got ${JSON.stringify(onEntry.cadence)}`);
        const resLog = (await t.state()).audio.log.filter((c) => c.name === 'win' || c.name === 'consolation').pop();
        t.equal(resLog?.name, tc.kind, `${tc.rights}/10: earned cue ${tc.kind} logged`);
        if (tc.kind === 'win') t.equal(resLog?.tier, tc.tier, `${tc.rights}/10: tier ${tc.tier} logged`);

        const resolved = await untilAudio(t, (a) => a.cadence === null && a.music === 'title', `${tc.rights}/10 title after cadence`, 5000);
        const elapsed = Date.now() - tEnd;
        t.expect(elapsed >= tc.minMs, `${tc.rights}/10: title waited ${elapsed} ms (>= ${tc.minMs} ms)`);
        t.equal(resolved.music, 'title', `${tc.rights}/10: title active after cadence`);
      }
    },
  },

  {
    name: 'W4-S5-01 immediate replay, early exit, hide/resume, and independent Music/Effects/Mute settings prevent stale title intrusion',
    async run(t) {
      await unlockAudio(t);

      // 1. Immediate replay from Summit win: cancels cadence, starts board, no late title hijack after 3.6 s.
      await winSummit(t);
      t.expect(!!(await audio(t)).cadence, 'Summit cadence active before replay');
      await t.page.locator('#scene-win [data-act="restart"]').click();
      await waitFor(t, (s) => s.scene === 'game', 4000, 'immediate restart into game');
      const rightAfterReplay = await audio(t);
      t.equal(rightAfterReplay.cadence, null, 'replay immediately cancels result cadence');
      await untilAudio(t, (a) => a.music === 'board', 'board music on replay');
      await t.page.waitForTimeout(3500);
      const afterOldWindow = await audio(t);
      t.equal(afterOldWindow.music, 'board', 'previous Summit win cannot start title later over replayed board');

      // 2. Immediate replay from perfect quiz: cancels cadence, keeps question score past old 3.25 s window.
      await finishQuickQuiz(t, 10);
      t.expect(!!(await audio(t)).cadence, 'perfect quiz cadence active before replay');
      await t.page.locator('#scene-results [data-act="quick"]').click();
      await waitFor(t, (s) => s.scene === 'quiz', 4000, 'immediate quiz replay');
      t.equal((await audio(t)).cadence, null, 'quiz replay cancels result cadence');
      await untilAudio(t, (a) => a.music === 'question', 'question music on quiz replay');
      await t.page.waitForTimeout(3500);
      t.equal((await audio(t)).music, 'question', 'previous perfect quiz cannot start title later over new quiz');

      // 3. Hide & resume mid-cadence on Summit win: silences while hidden, cancels stale cadence, resumes one clean title scene.
      await winSummit(t);
      t.expect(!!(await audio(t)).cadence, 'cadence active before hide');
      const winCountBeforeHide = (await t.state()).audio.log.filter((c) => c.name === 'win').length;
      await setHidden(t, true);
      await untilAudio(t, (a) => a.held === true && a.cadence === null && a.gains.master === 0, 'hidden cancels cadence and silences output');
      await t.page.waitForTimeout(150);
      await setHidden(t, false);
      await untilAudio(t, (a) => !a.held && a.music === 'title' && a.cadence === null, 'resume restores one clean title scene');
      const winCountAfterShow = (await t.state()).audio.log.filter((c) => c.name === 'win').length;
      t.equal(winCountAfterShow, winCountBeforeHide, 'hide/resume never replays stale win fanfare');

      // 4. Music disabled, Effects enabled: ending plays, music stays null past cadence.
      await winSummit(t, { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: false, ambience: true });
      await t.page.waitForTimeout(3400);
      const musicOff = await audio(t);
      t.equal(musicOff.music, null, 'disabled music layer stays off after cadence');
      t.equal(musicOff.ambience, 'valley', 'enabled ambience layer survives');

      // 5. Effects disabled, Music enabled: no fanfare logged, title enters cleanly without blocking podium.
      const playedBeforeNoFx = (await t.state()).audio.played;
      await winSummit(t, { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: false, music: true, ambience: true });
      const noFxState = await audio(t);
      t.equal((await t.state()).audio.played, playedBeforeNoFx, 'zero cues with Effects off');
      t.equal(noFxState.cadence, null, 'no silent cadence delay when Effects off');
      await untilAudio(t, (a) => a.music === 'title', 'title enters cleanly with Effects off');

      // 6. Master mute: zero cues, zero music, podium readable and operable.
      const playedBeforeMute = (await t.state()).audio.played;
      await winSummit(t, { timer: 0, motion: 'reduced', seenCoach: true, sound: false, effects: true, music: true, ambience: true });
      t.equal((await t.state()).audio.played, playedBeforeMute, 'zero cues when muted');
      t.equal((await audio(t)).music, null, 'zero music when muted');
      const heading = await t.page.locator('#scene-win h1, #scene-win h2').first().innerText();
      t.expect(heading.trim().length > 0, 'podium remains readable in mute: ' + heading);
      await t.page.locator('#scene-win [data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'podium remains operable in mute');
    },
  },

  {
    name: 'W4-S5-01 rendered win-transition offline waveform peaks below 0.95 at default and full volume with zero clipping',
    viewports: ['desktop'],
    async run(t) {
      for (const vol of [0.7, 1.0]) {
        const r = await t.game('audioRender', 'win-transition', 9, true, vol, { winAt: 2, tier: 2 });
        t.log(`win-transition vol=${vol}: peak=${r.peak}, rmsDb=${r.rmsDb}, built=${JSON.stringify(r.built)}`);
        t.expect(r.peak < 0.95, `win-transition vol=${vol} peak ${r.peak} < 0.95`);
        t.equal(r.built.outgoingFade, 0.35, 'outgoing fade is 0.35 s');
        t.equal(r.built.titleAt, 5.25, 'title enters at winAt + 3.25 s');
        // Verify zero clipped samples in rendered 16-bit PCM WAV.
        const buf = Buffer.from(r.wav, 'base64');
        let clipped = 0;
        for (let i = 44; i < buf.length; i += 2) {
          const s = buf.readInt16LE(i);
          if (s >= 32767 || s <= -32768) clipped++;
        }
        t.equal(clipped, 0, `win-transition vol=${vol} has 0 clipped samples`);
      }
    },
  },
];
