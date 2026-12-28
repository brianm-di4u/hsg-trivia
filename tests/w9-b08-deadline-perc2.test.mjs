// WF-7 Wave 9 Batch W9-B08 regression tests for W6-S5-01 (CD-WF4-15):
// Pre-scheduled SCORES.question deadline perc2 voices survive the 6 s soundscape tick
// (tensionCanceled === 0, tensionActiveVoices > 0 continuously once timeLeft <= 5.0 s
// with zero dead gap across all bar-phase offsets), while setClock(false) still retires
// all clockVoices and tensionVoices immediately on answer, timeout, or pause.
import assert from 'node:assert/strict';
import { makeAudioKit } from '../src/js/audiokit.js';
import { SCORES } from '../src/js/music.js';
import { soloGame, landOn, waitFor, phase } from './helpers.mjs';

const audio = (t) => t.page.evaluate(() => window.__game.audioState());
const unlock = async (t) => {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
};

async function untilAudio(t, pred, label, timeout = 5000) {
  const end = Date.now() + timeout;
  let a = await audio(t);
  while (Date.now() < end && !pred(a)) {
    await t.page.waitForTimeout(40);
    a = await audio(t);
  }
  t.expect(pred(a), `timed out waiting for ${label}: ${JSON.stringify(a)}`);
  return a;
}

// Deterministic minimal WebAudio mock tracking AudioParam timelines so unit tests can
// sweep all bar-phase offsets of SCORES.question and evaluate tensionBus.gain at hit time.
function makeFakeCtx() {
  const mkParam = (init = 0) => {
    const evs = [];
    let val = init;
    return {
      get value() { return val; },
      set value(v) { val = v; },
      evs,
      setValueAtTime(v, t) { evs.push({ op: 'set', v, t }); if (t <= ctx.currentTime + 1e-6) val = v; },
      linearRampToValueAtTime(v, t) { evs.push({ op: 'lin', v, t }); },
      exponentialRampToValueAtTime(v, t) { evs.push({ op: 'exp', v, t }); },
      setTargetAtTime(v, t, tc) { evs.push({ op: 'tgt', v, t, tc }); },
      cancelScheduledValues(t) {
        for (let i = evs.length - 1; i >= 0; i--) if (evs[i].t >= t - 1e-9) evs.splice(i, 1);
      },
      valueAt(t) {
        let cur = init;
        for (const e of evs) if (e.t <= t + 1e-6) cur = e.v;
        return cur;
      },
    };
  };
  const mkNode = () => ({ connect() {}, disconnect() {} });
  const gains = [];
  const ctx = {
    sampleRate: 22050,
    currentTime: 0,
    state: 'running',
    createBuffer(ch, len) { const arr = new Float32Array(len); return { getChannelData: () => arr }; },
    createGain() {
      const g = { ...mkNode(), gain: mkParam(1) };
      gains.push(g);
      return g;
    },
    createBiquadFilter() { return { ...mkNode(), type: 'lowpass', frequency: mkParam(400), Q: mkParam(0.7) }; },
    createStereoPanner() { return { ...mkNode(), pan: mkParam(0) }; },
    createDelay() { return { ...mkNode(), delayTime: mkParam(0) }; },
    createOscillator() {
      return { ...mkNode(), type: 'sine', frequency: mkParam(440), detune: mkParam(0), start() {}, stop() {} };
    },
    createBufferSource() {
      return { ...mkNode(), buffer: null, loop: false, start() {}, stop() {} };
    },
    _gains: gains,
  };
  return ctx;
}

export const tests = [
  {
    name: 'W6-S5-01 [node] deadline_perc2_survives_6s_tick: unit scheduler preserves pre-scheduled perc2 across all 24 bar-phase offsets and 30 s Bar 11, while setClock(false) and downward intensity() retire immediately',
    node: true,
    run(t) {
      // Sweep 24 bar-phase offsets (every 0.10 s across the 2.4 s bar) on a 10 s countdown,
      // plus the default 30 s countdown crossing Bar 11 into the final 5 s.
      const cases = [];
      for (let k = 0; k < 24; k++) cases.push({ label: `10s+offset=${(k * 0.1).toFixed(1)}s`, timer: 10, offset: +(k * 0.1).toFixed(2) });
      cases.push({ label: '30s-default', timer: 30, offset: 0 });

      for (const c of cases) {
        const ctx = makeFakeCtx();
        const out = ctx.createGain();
        const kit = makeAudioKit(ctx, out, { seed: 9081 });
        kit.music.setClock(false, 0);
        kit.music.intensity(0);
        kit.music.play(SCORES.question, { at: 0, fade: 0.02 });

        // Advance `offset` seconds with clock off (simulating Q1 review / bar phase drift before Q2 starts).
        for (let step = 0; step * 0.025 < c.offset - 1e-6; step++) {
          ctx.currentTime = +(step * 0.025).toFixed(4);
          kit.scheduleUntil(ctx.currentTime + 0.35);
        }
        const qStart = c.offset;
        ctx.currentTime = qStart;

        // Countdown from c.timer down to 2.5 s remaining in 25 ms ticks, mirroring syncSoundscape().
        let lastKey = '';
        let maxDeadGapTicks = 0;
        let curGapTicks = 0;
        let sawUnder5 = 0;
        const cancelBeforeAnswer = [];

        for (let elapsed = 0; elapsed <= c.timer - 2.5 + 1e-6; elapsed = +(elapsed + 0.025).toFixed(4)) {
          ctx.currentTime = +(qStart + elapsed).toFixed(4);
          const timeLeft = Math.max(0, +(c.timer - elapsed).toFixed(4));
          const tension = timeLeft <= 5 ? 1 : 0;
          const key = `${tension}|${Math.ceil(timeLeft)}`;
          if (key !== lastKey) {
            lastKey = key;
            kit.music.setClock(true, timeLeft);
            kit.music.intensity(tension);
          }
          kit.scheduleUntil(ctx.currentTime + 0.35);

          const dl = kit.music.deadlineInfo();
          if (dl.tensionCanceled > 0) cancelBeforeAnswer.push({ timeLeft, canceled: dl.tensionCanceled });
          if (timeLeft <= 5.0) {
            sawUnder5++;
            if (dl.tensionActiveVoices === 0) {
              curGapTicks++;
              if (curGapTicks > maxDeadGapTicks) maxDeadGapTicks = curGapTicks;
            } else {
              curGapTicks = 0;
            }
          }
        }

        assert.equal(cancelBeforeAnswer.length, 0,
          `${c.label}: zero premature tensionCanceled during countdown (saw ${JSON.stringify(cancelBeforeAnswer.slice(0, 3))})`);
        assert.ok(sawUnder5 >= 95, `${c.label}: sampled >= 95 ticks under 5 s (got ${sawUnder5})`);
        assert.equal(maxDeadGapTicks, 0,
          `${c.label}: tensionActiveVoices > 0 continuously once timeLeft <= 5.0 s (max dead gap = ${maxDeadGapTicks * 25} ms)`);
        const beforeAns = kit.music.deadlineInfo();
        assert.ok(beforeAns.tensionScheduled >= 4, `${c.label}: scheduled >= 4 perc2 voices (got ${beforeAns.tensionScheduled})`);

        // Answer at 2.5 s remaining: setClock(false) + intensity(0) immediately retires all voices (CD-WF4-15).
        kit.music.setClock(false, 0);
        kit.music.intensity(0);
        const afterAns = kit.music.deadlineInfo();
        assert.equal(afterAns.clockOn, false, `${c.label}: answer clears clockOn`);
        assert.equal(afterAns.clockActiveVoices, 0, `${c.label}: answer clears clockActiveVoices`);
        assert.equal(afterAns.tensionActiveVoices, 0, `${c.label}: answer clears tensionActiveVoices`);
      }

      // Verify early answer at timeLeft = 5.5 s (after playBar pre-scheduled perc2 while inten === 0)
      // still retires pre-scheduled tensionVoices immediately via setClock(false).
      {
        const ctx = makeFakeCtx();
        const kit = makeAudioKit(ctx, ctx.createGain(), { seed: 9082 });
        kit.music.setClock(true, 6.7);
        kit.music.intensity(0);
        kit.music.play(SCORES.question, { at: 0, fade: 0.02 });
        kit.scheduleUntil(0.35);
        assert.ok(kit.music.deadlineInfo().tensionActiveVoices > 0, 'pre-scheduled perc2 voices exist at timeLeft=6.7 s');
        ctx.currentTime = 1.2; // timeLeft = 5.5 s, still inten = 0
        kit.music.setClock(false, 0);
        kit.music.intensity(0);
        const dl = kit.music.deadlineInfo();
        assert.equal(dl.clockActiveVoices, 0, 'early answer at 5.5 s retires clockVoices');
        assert.equal(dl.tensionActiveVoices, 0, 'early answer at 5.5 s retires pre-scheduled tensionVoices');
        assert.ok(dl.tensionCanceled > 0, 'early answer at 5.5 s cancels pre-scheduled future tensionVoices');
      }

      // Verify downward intensity transition (1 -> 0 while clock stays on) still retires tensionVoices.
      {
        const ctx = makeFakeCtx();
        const kit = makeAudioKit(ctx, ctx.createGain(), { seed: 9083 });
        kit.music.setClock(true, 4.0);
        kit.music.intensity(1);
        kit.music.play(SCORES.question, { at: 0, fade: 0.02 });
        kit.scheduleUntil(0.35);
        assert.ok(kit.music.deadlineInfo().tensionActiveVoices > 0, 'tension voices active at inten=1');
        ctx.currentTime = 0.2;
        kit.music.setClock(true, 10.0);
        kit.music.intensity(0);
        assert.equal(kit.music.deadlineInfo().tensionActiveVoices, 0, 'downward intensity(1 -> 0) retires tensionVoices immediately');
      }

      t.log(`Verified 25 countdown phase profiles (24x 10s offsets + 30s default) + early answer + downward intensity`);
    },
  },
  {
    name: 'W6-S5-01 deadline_perc2_survives_6s_tick: live Quick 10 (Q2 after ~1.15 s offset) polls audioState().deadline every 100 ms across 6 s -> 5 s with 0 premature cancels, 0 dead gap, and clean stop on answer',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await unlock(t);
      await t.game('setState', { settings: { timer: 10, sound: true, effects: true, music: true, ambience: true, motion: 'reduced', seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 9084 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 4000, 'quiz Q1');
      await untilAudio(t, (a) => a.music === 'question' && a.deadline?.clockScheduled > 0, 'Q1 question score running');

      // Offset Q1 by ~1.15 s before answering and advancing to Q2 so Q2's bar boundary lands
      // inside the 6.05..7.40 s pre-schedule window.
      await t.page.waitForTimeout(1150);
      await t.game('act', 'answer', 'correct');
      await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, 'Q1 feedback');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 4000, 'quiz Q2');
      await untilAudio(t, (a) => a.want.clock === 1 && a.want.tension === 0, 'Q2 fresh clock');

      // Jump cleanly to 7.45 s so the countdown crosses 7.4 -> 6.0 -> 5.0 -> 2.5 s in ~5 s real time,
      // polling audioState().deadline every 100 ms.
      const baseCanceled = (await audio(t)).deadline.tensionCanceled;
      await t.game('setState', { question: { timeMax: 10, timeLeft: 7.45 } });

      const samples = [];
      let answered = false;
      const deadlineEnd = Date.now() + 8000;
      while (Date.now() < deadlineEnd) {
        const snap = await t.page.evaluate(() => ({
          timeLeft: window.__game.getState().question?.timeLeft ?? null,
          a: window.__game.audioState(),
        }));
        if (snap.timeLeft === null) break;
        samples.push({
          timeLeft: +snap.timeLeft.toFixed(3),
          tension: snap.a.want.tension,
          clockOn: snap.a.deadline.clockOn,
          active: snap.a.deadline.tensionActiveVoices,
          scheduled: snap.a.deadline.tensionScheduled,
          canceledDelta: snap.a.deadline.tensionCanceled - baseCanceled,
        });
        if (snap.timeLeft <= 2.5) {
          await t.game('act', 'answer', 'correct');
          answered = true;
          break;
        }
        await t.page.waitForTimeout(100);
      }
      t.expect(answered, 'answered Q2 at <= 2.5 s remaining');

      const preCancel = samples.filter((s) => s.canceledDelta > 0);
      const under5 = samples.filter((s) => s.timeLeft <= 5.0);
      const zeroUnder5 = under5.filter((s) => s.active === 0);

      t.log(`Q2 polled ${samples.length} samples (${under5.length} at <=5.0s); preCancel=${preCancel.length}, zeroUnder5=${zeroUnder5.length}`);
      t.equal(preCancel.length, 0, `zero premature tensionCanceled across 6.0 s -> 2.5 s: ${JSON.stringify(preCancel.slice(0, 3))}`);
      t.expect(under5.length >= 15, `collected >= 15 live polls at timeLeft <= 5.0 s (got ${under5.length})`);
      t.equal(zeroUnder5.length, 0, `tensionActiveVoices > 0 continuously once timeLeft <= 5.0 s: ${JSON.stringify(zeroUnder5.slice(0, 3))}`);

      // Immediate cleanup on answer + zero new deadline percussion during feedback review (CD-WF4-15).
      const afterAns = await audio(t);
      t.equal(afterAns.want.clock, 0, 'answer clears want.clock');
      t.equal(afterAns.want.tension, 0, 'answer clears want.tension');
      t.equal(afterAns.deadline.clockOn, false, 'answer sets clockOn=false');
      t.equal(afterAns.deadline.clockActiveVoices, 0, 'answer drops clockActiveVoices to 0 immediately');
      t.equal(afterAns.deadline.tensionActiveVoices, 0, 'answer drops tensionActiveVoices to 0 immediately');

      const schedClock = afterAns.deadline.clockScheduled;
      const schedTension = afterAns.deadline.tensionScheduled;
      await t.page.waitForTimeout(900);
      const afterReview = await audio(t);
      t.equal(afterReview.deadline.clockScheduled, schedClock, 'zero new clock percussion during untimed review');
      t.equal(afterReview.deadline.tensionScheduled, schedTension, 'zero new tension percussion during untimed review');
    },
  },
  {
    name: 'W6-S5-01 deadline_perc2_survives_6s_tick: live Trail Game 30 s timed question preserves pre-scheduled perc2 across 6 s tick and stops on answer',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      await soloGame(t, { seed: 9085, settings: { timer: 30, sound: true, effects: true, music: true, ambience: true, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await untilAudio(t, (a) => a.music === 'question' && a.deadline?.clockScheduled > 0, 'Trail timed question running');

      // Offset by ~1.1 s then step near the 7.3 s pre-schedule window (matching Bar 11 phase of 30 s timer).
      await t.page.waitForTimeout(1100);
      const baseCanceled = (await audio(t)).deadline.tensionCanceled;
      await t.game('setState', { question: { timeMax: 30, timeLeft: 7.35 } });

      const under5 = [];
      let preCanceled = 0;
      let answered = false;
      const end = Date.now() + 8000;
      while (Date.now() < end) {
        const snap = await t.page.evaluate(() => ({
          timeLeft: window.__game.getState().question?.timeLeft ?? null,
          a: window.__game.audioState(),
        }));
        if (snap.timeLeft === null) break;
        const cd = snap.a.deadline.tensionCanceled - baseCanceled;
        if (cd > preCanceled) preCanceled = cd;
        if (snap.timeLeft <= 5.0) under5.push({ timeLeft: +snap.timeLeft.toFixed(3), active: snap.a.deadline.tensionActiveVoices });
        if (snap.timeLeft <= 2.5) {
          await t.game('act', 'answer', 'correct');
          answered = true;
          break;
        }
        await t.page.waitForTimeout(100);
      }
      t.expect(answered, 'Trail question answered at <= 2.5 s');
      t.equal(preCanceled, 0, `Trail 30 s question had 0 premature tensionCanceled (got ${preCanceled})`);
      t.expect(under5.length >= 15, `Trail sampled >= 15 polls at <= 5.0 s (got ${under5.length})`);
      t.equal(under5.filter((x) => x.active === 0).length, 0, `Trail tensionActiveVoices > 0 continuously under 5 s: ${JSON.stringify(under5.filter((x) => x.active === 0))}`);

      const afterAns = await audio(t);
      t.equal(afterAns.deadline.clockActiveVoices, 0, 'Trail answer clears clockActiveVoices');
      t.equal(afterAns.deadline.tensionActiveVoices, 0, 'Trail answer clears tensionActiveVoices');
    },
  },
];
