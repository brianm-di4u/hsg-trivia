// WF-7 Wave 12 Batch W12-B01 — W6-S5-03 (consolation_ducks_outgoing_music_immediately):
// Quiet 'consolation' ending cue ducks outgoing music by -6 dB immediately at onset
// for RESULT_CADENCE_MS.consolation (950 ms) with tag 'result' across both live
// Trail Game AI Summit defeat and Solo Quick 10 <70% finishes, cancels cleanly on
// immediate replay, releases cleanly when title music enters after 950 ms, and
// mirrors the exact -6 dB duck in offline audioRender('win-transition', ..., { kind: 'consolation' })
// with zero clipping (< 0.75 peak at default 0.7 volume, < 0.92 at 1.0 full volume).
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const STAMPS = ['History', 'Entertainment', 'Sports', 'People'];
const DUCK_6DB = 10 ** (-6 / 20); // ~0.50119

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

const audio = (t) => t.game('audioState');

async function untilAudio(t, pred, label, ms = 6000) {
  const end = Date.now() + ms;
  let a = await audio(t);
  while (Date.now() < end && !pred(a)) {
    await t.page.waitForTimeout(40);
    a = await audio(t);
  }
  t.expect(pred(a), `timed out waiting for ${label}: ${JSON.stringify(a)}`);
  return a;
}

function clippedCount(b64) {
  const b = Buffer.from(b64, 'base64');
  let clips = 0;
  for (let off = 44; off + 3 < b.length; off += 4) {
    const l = Math.abs(b.readInt16LE(off));
    const r = Math.abs(b.readInt16LE(off + 2));
    if (l >= 32767 || r >= 32767) clips++;
  }
  return clips;
}

async function triggerAiSummitDefeat(t, seed = 1203) {
  await soloGame(t, {
    seed,
    target: 4,
    players: [H1, { name: 'The Professor', kind: 'ai', level: 'hard' }],
    settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true },
  });
  await t.game('setState', {
    trail: {
      phase: 'roll',
      turn: 1,
      players: [
        { node: 0, stamps: STAMPS.slice(0, 2) },
        { node: 68, stamps: STAMPS.slice() },
      ],
    },
  });
  await t.game('act', 'stopAI');
  const tower = (await t.state()).board.tower;
  await landOn(t, tower);
  await phase(t, 'summit');
  await t.game('act', 'stopAI');
  await t.game('act', 'continue');
  await phase(t, 'question');
  await t.game('act', 'stopAI');
  await untilAudio(t, (a) => a.music === 'summit' && a.ambience === 'mountain', 'summit music before AI defeat');
  await t.page.waitForTimeout(100);
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'stopAI');
  await untilAudio(t, (a) => a.musicBus.activeDucks.length === 0 && a.musicBus.duck > 0.95, 'prior answer duck released before AI defeat results');
  const tClick = Date.now();
  await t.page.locator('#modal [data-act="proceed"]').click();
  await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'AI summit win scene');
  return tClick;
}

async function finishQuick10Consolation(t, seed = 1204) {
  await t.seed(seed);
  await t.game('setState', {
    settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: true, ambience: true },
  });
  await t.page.waitForTimeout(100);
  await t.game('newGame', { mode: 'quick', seed });
  await untilAudio(t, (a) => a.music === 'question', 'question music during Quick 10');
  for (let i = 0; i < 10; i++) {
    await t.game('act', 'answer', i < 6 ? 'correct' : 'wrong');
    if (i === 9) {
      await untilAudio(t, (a) => a.musicBus.activeDucks.length === 0 && a.musicBus.duck > 0.95, 'prior answer duck released before Quick 10 results');
      const tClick = Date.now();
      await t.page.locator('#scene-quiz [data-act="quiz-next"]').click();
      await waitFor(t, (s) => s.scene === 'results', 4000, 'Quick 10 results scene');
      return tClick;
    }
    await t.game('act', 'continue');
  }
  return Date.now();
}

export const tests = [
  {
    name: 'W6-S5-03 consolation_ducks_outgoing_music_immediately [live]: AI Summit defeat and Quick 10 <70% schedule 6 dB result duck for 950 ms, release for title, and cancel on immediate replay',
    viewports: ['desktop'],
    async run(t) {
      await unlockAudio(t);

      // 1. Live Trail Game AI Summit defeat -> consolation schedules 6 dB 'result' duck (~950 ms) immediately.
      const tAi = await triggerAiSummitDefeat(t, 1203);
      const onAi = await audio(t);
      t.equal(onAi.music, null, 'AI defeat: outgoing summit fades out while title waits');
      t.expect(onAi.cadence?.kind === 'consolation' && onAi.cadence?.ms === 950,
        `AI defeat: 950 ms consolation cadence active (${JSON.stringify(onAi.cadence)})`);
      const aiDuck = onAi.musicBus?.activeDucks?.find((d) => d.tag === 'result' && d.db === 6);
      t.expect(!!aiDuck, `AI defeat: active 6 dB 'result' duck scheduled on consolation onset (${JSON.stringify(onAi.musicBus)})`);
      t.expect(Math.abs((aiDuck.end - aiDuck.start) - 0.95) < 0.04,
        `AI defeat: consolation duck span ~0.95 s (got ${(aiDuck.end - aiDuck.start).toFixed(3)} s)`);

      // Attenuation takes hold promptly during the 350 ms outgoing fade.
      await t.page.waitForTimeout(100);
      const duringAi = await audio(t);
      t.expect(duringAi.musicBus.duck < 0.62,
        `AI defeat: musicBus.duck attenuates promptly during 350 ms fade (duck=${duringAi.musicBus.duck.toFixed(3)}, target=${DUCK_6DB.toFixed(3)})`);

      // Title enters cleanly after 950 ms cadence and duck releases to unity.
      const afterAi = await untilAudio(
        t,
        (a) => a.cadence === null && a.music === 'title' && a.musicBus.activeDucks.length === 0 && a.musicBus.duck > 0.92,
        'AI defeat title entry + duck release',
        4500,
      );
      t.expect(Date.now() - tAi >= 900, `AI defeat: title waited past consolation cadence (${Date.now() - tAi} ms)`);
      t.equal(afterAi.music, 'title', 'AI defeat: title music active after release');

      // 2. Immediate replay from AI Summit defeat cancels the active 'result' duck immediately.
      await triggerAiSummitDefeat(t, 1205);
      const beforeReplay = await audio(t);
      t.expect(beforeReplay.musicBus.activeDucks.some((d) => d.tag === 'result' && d.db === 6),
        'pre-replay AI defeat has active 6 dB result duck');
      await t.page.locator('#scene-win [data-act="restart"]').click();
      await waitFor(t, (s) => s.scene === 'game', 4000, 'immediate restart into Trail');
      const afterReplay = await audio(t);
      t.equal(afterReplay.cadence, null, 'immediate replay cancels consolation cadence');
      t.expect(!afterReplay.musicBus.activeDucks.some((d) => d.tag === 'result'),
        `immediate replay clears result duck (${JSON.stringify(afterReplay.musicBus.activeDucks)})`);
      await untilAudio(t, (a) => a.music === 'board' && a.musicBus.duck > 0.94, 'replayed board music at unity duck');

      // 3. Live Solo Quick 10 <70% (6/10) -> consolation schedules 6 dB 'result' duck (~950 ms) and releases cleanly.
      const tQuiz = await finishQuick10Consolation(t, 1206);
      const onQuiz = await audio(t);
      t.equal(onQuiz.music, null, 'Quick 10 6/10: outgoing question score fades out while title waits');
      t.expect(onQuiz.cadence?.kind === 'consolation' && onQuiz.cadence?.ms === 950,
        `Quick 10 6/10: 950 ms consolation cadence active (${JSON.stringify(onQuiz.cadence)})`);
      const qDuck = onQuiz.musicBus?.activeDucks?.find((d) => d.tag === 'result' && d.db === 6);
      t.expect(!!qDuck, `Quick 10 6/10: active 6 dB 'result' duck scheduled on consolation onset (${JSON.stringify(onQuiz.musicBus)})`);
      t.expect(Math.abs((qDuck.end - qDuck.start) - 0.95) < 0.04,
        `Quick 10 6/10: consolation duck span ~0.95 s (got ${(qDuck.end - qDuck.start).toFixed(3)} s)`);

      await t.page.waitForTimeout(100);
      const duringQuiz = await audio(t);
      t.expect(duringQuiz.musicBus.duck < 0.62,
        `Quick 10 6/10: musicBus.duck attenuates promptly during outgoing fade (duck=${duringQuiz.musicBus.duck.toFixed(3)})`);

      const afterQuiz = await untilAudio(
        t,
        (a) => a.cadence === null && a.music === 'title' && a.musicBus.activeDucks.length === 0 && a.musicBus.duck > 0.92,
        'Quick 10 6/10 title entry + duck release',
        4500,
      );
      t.expect(Date.now() - tQuiz >= 900, `Quick 10 6/10: title waited past consolation cadence (${Date.now() - tQuiz} ms)`);
      t.equal(afterQuiz.music, 'title', 'Quick 10 6/10: title music active after release');
    },
  },
  {
    name: 'W6-S5-03 consolation_ducks_outgoing_music_immediately [offline]: audioRender win-transition (consolation) schedules -6 dB duck at winAt for 950 ms with clean headroom and 0 clipped samples',
    viewports: ['desktop'],
    async run(t) {
      // Spy on OfflineAudioContext musicBus duck setTargetAtTime schedules during offline win-transition render.
      await t.page.evaluate(() => {
        const orig = AudioParam.prototype.setTargetAtTime;
        window.__w12b01Targets = [];
        window.__w12b01Restore = () => { AudioParam.prototype.setTargetAtTime = orig; };
        AudioParam.prototype.setTargetAtTime = function (target, startTime, tc) {
          if (tc === 0.02 || tc === 0.25) {
            window.__w12b01Targets.push({ target: +target.toFixed(5), startTime: +startTime.toFixed(4), tc });
          }
          return orig.apply(this, arguments);
        };
      });
      try {
        for (const from of ['summit', 'question']) {
          for (const [vol, peakCap] of [[0.7, 0.75], [1.0, 0.92]]) {
            await t.page.evaluate(() => { window.__w12b01Targets.length = 0; });
            const r = await t.game('audioRender', 'win-transition', 5, true, vol, { kind: 'consolation', winAt: 2, from });
            const evs = await t.page.evaluate(() => window.__w12b01Targets.slice());
            const dip = evs.find((e) => e.tc === 0.02 && Math.abs(e.target - DUCK_6DB) < 0.01 && Math.abs(e.startTime - 2) < 0.01);
            const rel = evs.find((e) => e.tc === 0.25 && e.target === 1 && Math.abs(e.startTime - 2.95) < 0.01);
            const clips = clippedCount(r.wav);
            t.log(`win-transition consolation from=${from} vol=${vol}: peak=${r.peak} rmsDb=${r.rmsDb} clips=${clips} dip=${JSON.stringify(dip)} rel=${JSON.stringify(rel)}`);
            t.equal(r.built.kind, 'consolation', `${from} vol=${vol}: kind=consolation`);
            t.equal(r.built.titleAt, 2.95, `${from} vol=${vol}: title enters at winAt + 0.95 s`);
            t.equal(r.built.outgoingFade, 0.35, `${from} vol=${vol}: outgoing fade is 0.35 s`);
            t.expect(!!dip, `${from} vol=${vol}: offline render schedules -6 dB duck at winAt=2.0 s (${JSON.stringify(evs)})`);
            t.expect(!!rel, `${from} vol=${vol}: offline render releases duck at 2.95 s (${JSON.stringify(evs)})`);
            t.expect(r.peak > 0.12 && r.peak < peakCap, `${from} vol=${vol}: peak ${r.peak} in (0.12, ${peakCap})`);
            t.equal(clips, 0, `${from} vol=${vol}: 0 clipped samples`);
          }
        }
      } finally {
        await t.page.evaluate(() => window.__w12b01Restore?.());
      }
    },
  },
];
