// WF-7 Wave 8 Batch W8-B03 regression tests for W6-S5-05:
// cancelCues() smoothly ramps already-started liveCues voices down over 12 ms
// (exponentialRampToValueAtTime(0.0001, t + 0.012) + stop(t + 0.017)) on live running-context
// pause, mute, and scene transitions while immediately cancelling future-scheduled voices,
// preserving parkHidden()'s 0 ms pre-suspend cut, and proving smooth click-free PCM decay on OfflineAudioContext.
import { H1, soloGame, waitFor } from './helpers.mjs';

function installCueCancelProbe() {
  if (window.__w8b03CancelProbe) return;
  const P = (window.__w8b03CancelProbe = {
    ctx: null,
    sources: [],
    expRamps: [],
    hardZeros: [],
    reset() {
      this.sources.length = 0;
      this.expRamps.length = 0;
      this.hardZeros.length = 0;
    },
  });

  const BaseAC = window.AudioContext || window.webkitAudioContext;
  if (BaseAC) {
    window.AudioContext = class extends BaseAC {
      constructor(...a) { super(...a); P.ctx = this; }
    };
  }

  for (const proto of [OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
    const origStart = proto.start;
    const origStop = proto.stop;
    const origDisc = proto.disconnect;
    proto.start = function (when = 0) {
      if (this.context && typeof this.context.startRendering !== 'function') {
        const rec = {
          kind: this instanceof OscillatorNode ? 'osc' : 'buf',
          ctxNowAtStart: this.context.currentTime,
          startAt: when || this.context.currentTime,
          stops: [],
          disconnectedAt: null,
        };
        this.__w8b03Rec = rec;
        P.sources.push(rec);
      }
      return origStart.apply(this, arguments);
    };
    proto.stop = function (when) {
      const rec = this.__w8b03Rec;
      if (rec) {
        rec.stops.push({
          rawWhen: when === undefined ? null : when,
          ctxNow: this.context.currentTime,
          dt: when === undefined ? 0 : +(when - this.context.currentTime).toFixed(4),
        });
      }
      return origStop.apply(this, arguments);
    };
    proto.disconnect = function () {
      const rec = this.__w8b03Rec;
      if (rec && rec.disconnectedAt === null) {
        rec.disconnectedAt = this.context.currentTime;
      }
      return origDisc.apply(this, arguments);
    };
  }

  const origExp = AudioParam.prototype.exponentialRampToValueAtTime;
  const origSet = AudioParam.prototype.setValueAtTime;
  const origHold = AudioParam.prototype.cancelAndHoldAtTime;
  AudioParam.prototype.setValueAtTime = function (value, startTime) {
    this.__w8b03LastTime = startTime;
    if (value === 0) P.hardZeros.push({ value, startTime });
    return origSet.apply(this, arguments);
  };
  if (origHold) {
    AudioParam.prototype.cancelAndHoldAtTime = function (cancelTime) {
      this.__w8b03LastTime = cancelTime;
      return origHold.apply(this, arguments);
    };
  }
  AudioParam.prototype.exponentialRampToValueAtTime = function (value, endTime) {
    if (P.ctx && typeof P.ctx.startRendering !== 'function' && value <= 0.0002) {
      const base = this.__w8b03LastTime ?? P.ctx.currentTime;
      P.expRamps.push({
        value,
        endTime,
        ctxNow: P.ctx.currentTime,
        dtFromBase: +(endTime - base).toFixed(4),
        dtFromNow: +(endTime - P.ctx.currentTime).toFixed(4),
      });
    }
    return origExp.apply(this, arguments);
  };
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

function decodeWavMono(b64) {
  const buf = Buffer.from(b64, 'base64');
  const rate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const dataLen = buf.readUInt32LE(40);
  const frames = Math.floor(dataLen / (2 * channels));
  const mono = new Float32Array(frames);
  let clipped = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const raw = buf.readInt16LE(44 + (i * channels + ch) * 2);
      if (Math.abs(raw) >= 32767) clipped++;
      sum += raw / 32768;
    }
    mono[i] = sum / channels;
  }
  return { rate, mono, clipped };
}

function windowRms(samples, rate, fromS, toS) {
  const a = Math.max(0, Math.floor(fromS * rate));
  const b = Math.min(samples.length, Math.floor(toS * rate));
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, b - a));
}

function maxSampleStep(samples, rate, fromS, toS) {
  const a = Math.max(1, Math.floor(fromS * rate));
  const b = Math.min(samples.length, Math.floor(toS * rate));
  let mx = 0;
  for (let i = a; i < b; i++) {
    const d = Math.abs(samples[i] - samples[i - 1]);
    if (d > mx) mx = d;
  }
  return mx;
}

export const tests = [
  {
    name: 'W6-S5-05 cancel_cues_soft_ramps_on_live_pause_and_mute: live pause, mute, and scene exit schedule 12 ms exponential ramps on started voices while parkHidden keeps 0 ms cut',
    viewports: ['desktop', 'mobile'],
    initScript: installCueCancelProbe,
    async run(t) {
      const page = t.page;
      await unlockAudio(t);

      // Helper to run one live cancel trigger ~80 ms into a sustained cue (music & ambience off to isolate liveCues).
      async function runTrigger({ label, cueName, cueOpts, triggerFn, restoreFn }) {
        await soloGame(t, {
          seed: 805,
          target: 4,
          players: [H1],
          settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true, effects: true, music: false, ambience: false },
        });
        await page.waitForTimeout(100); // clear MIN_GAP
        await page.evaluate(() => window.__w8b03CancelProbe.reset());

        await t.game('cue', cueName, cueOpts);
        await page.waitForTimeout(80);

        const snap = await page.evaluate(() => {
          const P = window.__w8b03CancelProbe;
          return {
            tBefore: P.ctx.currentTime,
            rampCountBefore: P.expRamps.length,
            sourceCount: P.sources.length,
          };
        });
        t.expect(snap.sourceCount >= 1, `${label}: cue ${cueName} created active sources (${snap.sourceCount})`);

        await triggerFn();

        const res = await page.evaluate((before) => {
          const P = window.__w8b03CancelProbe;
          const tBefore = before.tBefore;
          const tAfter = P.ctx.currentTime;
          const newRamps = P.expRamps.slice(before.rampCountBefore);
          const cueSources = P.sources.slice(0, before.sourceCount);
          const started = cueSources.filter((s) => s.startAt <= tBefore);
          const future = cueSources.filter((s) => s.startAt > tAfter + 0.005);
          return {
            tBefore,
            tAfter,
            started,
            future,
            newRamps,
            audio: window.__game.audioState(),
          };
        }, snap);

        if (restoreFn) await restoreFn();
        return res;
      }

      const hasSoftStop = (s, rampEnd) => s.stops.some(
        (st) => st.rawWhen !== null && st.rawWhen >= rampEnd + 0.004 && st.rawWhen <= rampEnd + 0.015 && st.dt >= 0.006 && st.dt <= 0.03,
      );

      // 1. Live Pause (setAudioPaused(true) via Pause menu) during win tier 2:
      const pauseRes = await runTrigger({
        label: 'pause/win',
        cueName: 'win',
        cueOpts: { tier: 2 },
        triggerFn: () => t.game('act', 'ui', 'menu'),
        restoreFn: () => t.game('act', 'ui', 'close-modal'),
      });
      t.expect(pauseRes.started.length >= 2, `pause/win: found started voices (${pauseRes.started.length})`);
      t.expect(pauseRes.future.length >= 3, `pause/win: found future voices (${pauseRes.future.length})`);
      const pauseStartedRamps = pauseRes.newRamps.filter((r) => r.value <= 0.0002 && r.dtFromBase >= 0.009 && r.dtFromBase <= 0.018);
      t.expect(pauseStartedRamps.length >= 1,
        `pause/win: scheduled ~12 ms exponential ramp to <=0.0001 on started voices: ${JSON.stringify(pauseRes.newRamps)}`);
      t.expect(pauseRes.started.every((s) => s.disconnectedAt === null),
        `pause/win: zero immediate 0 ms disconnect on started voices: ${JSON.stringify(pauseRes.started)}`);
      t.expect(pauseRes.started.every((s) => hasSoftStop(s, pauseStartedRamps[0].endTime)),
        `pause/win: started voices schedule stop(~tNow+17ms) after 12ms ramp: ${JSON.stringify(pauseRes.started)}`);
      t.expect(pauseRes.future.every((s) => s.disconnectedAt !== null),
        `pause/win: future-scheduled voices canceled and disconnected immediately`);

      // 2. Live Mute (setAudio({ on: false })) during sustained steam sweep:
      const muteRes = await runTrigger({
        label: 'mute/steam',
        cueName: 'steam',
        cueOpts: {},
        triggerFn: () => t.game('setState', { settings: { sound: false } }),
        restoreFn: () => t.game('setState', { settings: { sound: true } }),
      });
      t.expect(muteRes.started.length >= 1, `mute/steam: found started steam buffer source (${muteRes.started.length})`);
      const muteRamps = muteRes.newRamps.filter((r) => r.value <= 0.0002 && r.dtFromBase >= 0.009 && r.dtFromBase <= 0.018);
      t.expect(muteRamps.length >= 1,
        `mute/steam: scheduled ~12 ms exponential ramp on started steam voice: ${JSON.stringify(muteRes.newRamps)}`);
      t.expect(muteRes.started.every((s) => s.disconnectedAt === null),
        `mute/steam: zero immediate 0 ms disconnect on running context`);
      t.expect(muteRes.started.every((s) => hasSoftStop(s, muteRamps[0].endTime)),
        `mute/steam: started steam schedules stop(~tNow+17ms) after ramp`);

      // 3. Live Scene exit (scene('title')) during win tier 2:
      const sceneRes = await runTrigger({
        label: 'scene/win',
        cueName: 'win',
        cueOpts: { tier: 2 },
        triggerFn: () => t.game('scene', 'title'),
      });
      t.expect(sceneRes.started.length >= 2, `scene/win: found started voices (${sceneRes.started.length})`);
      const sceneRamps = sceneRes.newRamps.filter((r) => r.value <= 0.0002 && r.dtFromBase >= 0.009 && r.dtFromBase <= 0.018);
      t.expect(sceneRamps.length >= 1,
        `scene/win: scheduled ~12 ms exponential ramp on started voices during scene('title'): ${JSON.stringify(sceneRes.newRamps)}`);
      t.expect(sceneRes.started.every((s) => s.disconnectedAt === null),
        `scene/win: zero immediate 0 ms disconnect on started voices during scene('title')`);
      t.expect(sceneRes.started.every((s) => hasSoftStop(s, sceneRamps[0].endTime)),
        `scene/win: started voices schedule stop(~tNow+17ms) after 12ms ramp during scene('title')`);

      // 4. Hidden tab parkHidden(): MUST retain immediate 0 ms stop() + disconnect() with zero 12 ms ramp before suspend!
      const hideRes = await runTrigger({
        label: 'parkHidden/win',
        cueName: 'win',
        cueOpts: { tier: 2 },
        triggerFn: async () => {
          await page.evaluate(() => {
            Object.defineProperties(document, {
              visibilityState: { configurable: true, value: 'hidden' },
              hidden: { configurable: true, value: true },
            });
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await page.waitForFunction(() => window.__w8b03CancelProbe.ctx.state === 'suspended', null, { timeout: 3000 });
        },
        restoreFn: async () => {
          await page.evaluate(() => {
            Object.defineProperties(document, {
              visibilityState: { configurable: true, value: 'visible' },
              hidden: { configurable: true, value: false },
            });
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await page.waitForFunction(() => window.__w8b03CancelProbe.ctx.state === 'running', null, { timeout: 3000 });
        },
      });
      const hideSoftRamps = hideRes.newRamps.filter((r) => r.dtFromBase >= 0.009 && r.dtFromBase <= 0.018);
      t.equal(hideSoftRamps.length, 0, `parkHidden: zero 12 ms ramps scheduled before suspend: ${JSON.stringify(hideSoftRamps)}`);
      t.expect(hideRes.started.every((s) => s.disconnectedAt !== null && s.stops.some((st) => st.rawWhen === null)),
        `parkHidden: started voices cut immediately at 0 ms (stop() + disconnect()): ${JSON.stringify(hideRes.started)}`);
      t.equal(hideRes.audio.gains.master, 0, 'parkHidden: master gain zeroed immediately');
    },
  },
  {
    name: 'W6-S5-05 offline PCM step-discontinuity check: 12 ms soft cancel eliminates 0 ms hard-cut step click on win tier 2 and steam with zero clipping',
    viewports: ['desktop'],
    async run(t) {
      // Test win tier 2 (dry) at a non-zero-crossing cancel point (choose best peak phase across 0.080..0.082 s)
      // and steam (dry) + win tier 2 (full room at 1.0 volume).
      const render = (name, secs, vol, opts) =>
        t.page.evaluate(([n, s, v, o]) => window.__game.audioRender(n, s, true, v, o), [name, secs, vol, opts]);

      // Probe 4 offsets in [0.080, 0.082] for win tier 2 to hit peak non-zero amplitude at cut time.
      // Window covers [cancelAt, cancelAt + 0.015] to include SOFT_CLIP 4x oversampler (~8.8 ms) FIR group delay.
      let bestHardJump = 0, bestSoftJump = 0, bestAt = 0.08, bestSoftWav = null, bestHardWav = null;
      for (const cancelAt of [0.08, 0.0806, 0.0812, 0.0818]) {
        const soft = await render('cue:win', 0.4, 0.7, { seed: 8051, tier: 2, cancelAt, immediate: false, _room: { dry: true, wet: false } });
        const hard = await render('cue:win', 0.4, 0.7, { seed: 8051, tier: 2, cancelAt, immediate: true, _room: { dry: true, wet: false } });
        const sw = decodeWavMono(soft.wav);
        const hw = decodeWavMono(hard.wav);
        const hj = maxSampleStep(hw.mono, hw.rate, cancelAt, cancelAt + 0.015);
        const sj = maxSampleStep(sw.mono, sw.rate, cancelAt, cancelAt + 0.015);
        if (hj > bestHardJump) {
          bestHardJump = hj;
          bestSoftJump = sj;
          bestAt = cancelAt;
          bestSoftWav = sw;
          bestHardWav = hw;
        }
      }

      const preStep = maxSampleStep(bestSoftWav.mono, bestSoftWav.rate, 0.04, bestAt);
      const softB1 = windowRms(bestSoftWav.mono, bestSoftWav.rate, bestAt + 0.0085, bestAt + 0.0125);
      const softB2 = windowRms(bestSoftWav.mono, bestSoftWav.rate, bestAt + 0.0125, bestAt + 0.0165);
      const softB3 = windowRms(bestSoftWav.mono, bestSoftWav.rate, bestAt + 0.0165, bestAt + 0.0205);
      const softTail = windowRms(bestSoftWav.mono, bestSoftWav.rate, bestAt + 0.032, 0.38);
      const hardMid = windowRms(bestHardWav.mono, bestHardWav.rate, bestAt + 0.010, bestAt + 0.020);

      t.log(`win tier 2 @${bestAt}s: preMaxStep=${preStep.toFixed(4)}, hardCutStep=${bestHardJump.toFixed(4)}, softRampStep=${bestSoftJump.toFixed(4)}, fadeRms=[${softB1.toFixed(4)}, ${softB2.toFixed(4)}, ${softB3.toFixed(4)}], tailRms=${softTail.toFixed(6)}, hardMidRms=${hardMid.toFixed(6)}`);

      t.expect(bestHardJump > preStep * 2.5, `hard 0 ms control exhibits large step click (${bestHardJump.toFixed(4)} > 2.5x ${preStep.toFixed(4)})`);
      t.expect(bestSoftJump < bestHardJump * 0.25, `12 ms soft cancel cuts PCM step discontinuity >4x (${bestSoftJump.toFixed(4)} vs ${bestHardJump.toFixed(4)})`);
      t.expect(bestSoftJump <= preStep * 1.15, `12 ms soft cancel stays continuous with natural waveform slope (${bestSoftJump.toFixed(4)} <= 1.15x ${preStep.toFixed(4)})`);
      t.expect(softB1 > softB2 && softB2 > softB3 && softB3 > 0.0001, '12 ms soft cancel decays monotonically across the 12 ms release');
      t.expect(hardMid < 0.0005, `hard 0 ms control drops instantly to silence (${hardMid.toFixed(6)})`);
      t.expect(softTail < 0.0005, `12 ms soft cancel retires cleanly and suppresses all future win notes (tailRms=${softTail.toFixed(6)})`);
      t.equal(bestSoftWav.clipped, 0, 'soft-canceled win tier 2 has 0 clipped samples');

      // Steam sweep (dry) at 0.22 s (after 0.18 s attack peak): soft cancel vs hard cut + full-volume headroom check.
      const steamSoft = await render('cue:steam', 0.5, 0.7, { seed: 8052, cancelAt: 0.22, immediate: false, _room: { dry: true, wet: false } });
      const steamHard = await render('cue:steam', 0.5, 0.7, { seed: 8052, cancelAt: 0.22, immediate: true, _room: { dry: true, wet: false } });
      const ssw = decodeWavMono(steamSoft.wav);
      const shw = decodeWavMono(steamHard.wav);
      const stSoftRamp = windowRms(ssw.mono, ssw.rate, 0.230, 0.240);
      const stHardMid = windowRms(shw.mono, shw.rate, 0.230, 0.240);
      const stTail = windowRms(ssw.mono, ssw.rate, 0.255, 0.48);
      t.log(`steam @0.22s: softRampRms=${stSoftRamp.toFixed(4)}, hardMidRms=${stHardMid.toFixed(6)}, tailRms=${stTail.toFixed(6)}`);
      t.expect(stSoftRamp > 0.005 && stHardMid < 0.0005, 'steam soft cancel ramps down over 12 ms instead of 0 ms hard drop');
      t.expect(stTail < 0.0005, `steam soft cancel retires cleanly after 17 ms (tailRms=${stTail.toFixed(6)})`);

      // Full volume (1.0) with room enabled: zero clipping and peak < 0.95.
      const fullWin = await render('cue:win', 0.5, 1.0, { seed: 8051, tier: 2, cancelAt: 0.08, immediate: false });
      const fullWav = decodeWavMono(fullWin.wav);
      t.expect(fullWin.peak < 0.95 && fullWav.clipped === 0, `full-vol soft-canceled win peak=${fullWin.peak} < 0.95, clips=${fullWav.clipped}`);
    },
  },
];
