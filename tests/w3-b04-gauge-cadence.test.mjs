// WF-7 Wave 3 Batch W3-B04 — W4-P-N04 (w4p-latest-roll-cadence):
// A committed paid reroll routes each gauge sequence through a cancellable output bus,
// retiring obsolete future roll-6 notes (including its 640 ms high settle) with a brief
// 12 ms release while starting the replacement sequence (even on equal face 1->1 or within
// 80 ms), distinguishing fresh paid rolls from duplicate dispatch, preserving immediate
// selection across desktop/mobile/muted/Reduced, and proving suppression in the actual WAV.
import { soloGame, phase, waitFor } from './helpers.mjs';

const F1 = 440;
const F6 = 440 * 2 ** (5 / 6); // ~783.99 Hz

function goertzelPower(b64, freq, from, to) {
  const b = Buffer.from(b64, 'base64');
  const rate = b.readUInt32LE(24);
  const start = Math.max(0, Math.floor(from * rate));
  const end = Math.min((b.length - 44) / 4, Math.floor(to * rate));
  const w = (2 * Math.PI * freq) / rate;
  let re = 0, im = 0;
  for (let i = start; i < end; i++) {
    const x = b.readInt16LE(44 + i * 4) / 32768;
    re += x * Math.cos(w * i);
    im += x * Math.sin(w * i);
  }
  return (re * re + im * im) / Math.max(1, end - start);
}

function clippedCount(b64) {
  const b = Buffer.from(b64, 'base64');
  let clips = 0;
  for (let off = 44; off + 3 < b.length; off += 4) {
    if (Math.abs(b.readInt16LE(off)) >= 32767 || Math.abs(b.readInt16LE(off + 2)) >= 32767) clips++;
  }
  return clips;
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 8000, 'audio running');
}

async function installGaugeProbe(page) {
  await page.evaluate(() => {
    if (window.__w3b04Gauge) {
      window.__w3b04Gauge.oscs.length = 0;
      return;
    }
    const probe = { oscs: [] };
    if (!OscillatorNode.prototype.__w3b04GaugePatched) {
      OscillatorNode.prototype.__w3b04GaugePatched = true;
      const origStart = OscillatorNode.prototype.start;
      const origStop = OscillatorNode.prototype.stop;
      const origDisc = OscillatorNode.prototype.disconnect;
      OscillatorNode.prototype.start = function (when = 0) {
        if (this.context && typeof this.context.startRendering !== 'function') {
          const rec = {
            ctxNow: this.context.currentTime,
            startAt: when || this.context.currentTime,
            stopAt: null,
            freq: this.frequency.value,
            type: this.type,
            disconnected: false,
            canceledBeforeStart: false,
          };
          this.__w3b04GRec = rec;
          probe.oscs.push(rec);
        }
        return origStart.apply(this, arguments);
      };
      OscillatorNode.prototype.stop = function (when = 0) {
        const rec = this.__w3b04GRec;
        if (rec) {
          const stopAt = when || this.context.currentTime;
          rec.stopAt = stopAt;
          if (stopAt <= rec.startAt + 0.002) rec.canceledBeforeStart = true;
        }
        return origStop.apply(this, arguments);
      };
      OscillatorNode.prototype.disconnect = function () {
        const rec = this.__w3b04GRec;
        if (rec) rec.disconnected = true;
        return origDisc.apply(this, arguments);
      };
    }
    window.__w3b04Gauge = probe;
  });
}

export const tests = [
  {
    name: 'W4-P-N04 w4p-latest-roll-cadence: 6->1 at ~300ms and 1->1 equal-face reroll retire obsolete high ending, emit three 80ms ticks + 240ms settle, throttle duplicate dispatch, and keep immediate list selection in Full/Reduced/Muted',
    async run(t) {
      const page = t.page;
      await installGaugeProbe(page);
      await unlockAudio(t);

      // 1. Seed 44 (6->1) with ~300 ms delay before paid reroll, AND seed 7 (1->1) equal-face immediate reroll
      for (const motion of ['full', 'reduced']) {
        for (const [label, seed, firstFace, waitMs] of [
          ['6->1 @300ms', 44, 6, 300],
          ['6->1 immediate', 44, 6, 0],
          ['1->1 equal-face', 7, 1, 0],
        ]) {
          // Disable music/ambience during raw oscillator-count probe so background bar ticks cannot pollute counts.
          await soloGame(t, {
            seed,
            settings: { seenCoach: true, motion, sound: true, effects: true, music: false, ambience: false },
          });
          await page.waitForTimeout(90); // clear any prior per-name MIN_GAP
          await page.evaluate(() => { window.__w3b04Gauge.oscs.length = 0; });
          const logBefore = (await t.state()).audio.log.filter((x) => x.name === 'gauge').length;

          await page.locator('#panel [data-act="roll"]').click();
          const s1 = await phase(t, 'choose');
          t.equal(s1.trail.roll, firstFace, `${motion} ${label}: first roll is ${firstFace}`);
          t.equal(s1.trail.players[0].tickets, 3, `${motion} ${label}: starts with 3 tickets`);
          const firstSeq = s1.trail.rollSeq;
          const firstCount = await page.evaluate(() => window.__w3b04Gauge.oscs.length);
          const expectedFirst = (firstFace + 2) + 3;
          t.equal(firstCount, expectedFirst, `${motion} ${label}: roll ${firstFace} scheduled ${expectedFirst} oscillators`);

          if (waitMs > 0) await page.waitForTimeout(waitMs);

          const res = await page.evaluate(() => {
            const countBefore = window.__w3b04Gauge.oscs.length;
            document.querySelector('#panel [data-act="reroll"]').click();
            const secondTry = window.__game.act('reroll');
            const st = window.__game.getState();
            return {
              secondTry,
              roll: st.trail.roll,
              rollSeq: st.trail.rollSeq,
              tickets: st.trail.players[0].tickets,
              dests: st.trail.dests.slice(),
              firstOscs: window.__w3b04Gauge.oscs.slice(0, countBefore),
              secondOscs: window.__w3b04Gauge.oscs.slice(countBefore),
              gaugeLogs: st.audio.log.filter((x) => x.name === 'gauge'),
              debitLogs: st.audio.log.filter((x) => x.name === 'debit'),
            };
          });

          t.equal(res.roll, 1, `${motion} ${label}: replacement face is 1`);
          t.expect(res.rollSeq > firstSeq, `${motion} ${label}: accepted rollSeq incremented (${firstSeq} -> ${res.rollSeq})`);
          t.equal(res.tickets, 2, `${motion} ${label}: exactly 1 ticket charged`);
          t.equal(res.secondTry, false, `${motion} ${label}: second reroll rejected`);
          t.equal(res.gaugeLogs.length - logBefore, 2, `${motion} ${label}: paid replacement bypassed 80ms throttle`);
          t.equal(res.gaugeLogs[res.gaugeLogs.length - 1].n, 1, `${motion} ${label}: latest gauge log carries n=1`);
          t.expect(res.debitLogs.length >= 1, `${motion} ${label}: separate debit cue emitted`);

          // Verify ALL future roll-6 oscillators (including 640 ms high settle) were canceled & disconnected!
          if (firstFace === 6) {
            const cutTime = res.secondOscs[0]?.ctxNow ?? 0;
            const unstartedOld = res.firstOscs.filter((o) => o.startAt > cutTime + 0.002);
            t.expect(unstartedOld.length >= 3, `${motion} ${label}: roll 6 had unstarted future notes (${unstartedOld.length})`);
            t.expect(unstartedOld.every((o) => o.canceledBeforeStart && o.disconnected),
              `${motion} ${label}: every future roll-6 note (including 640ms high settle) was canceled before start & disconnected`);
          }

          // Verify replacement 1 emits 3 ticks 80ms apart (0, 80, 160ms) + low settle at 240ms
          // (reroll emits debit's 2 triangle oscs followed by gauge's 6 oscs).
          const gOscs = res.secondOscs.slice(-6);
          t.equal(gOscs.length, 6, `${motion} ${label}: replacement 1 scheduled 6 gauge oscillators`);
          const t0 = gOscs[0].startAt;
          const rel = gOscs.map((o) => Math.round((o.startAt - t0) * 1000));
          t.equal(rel, [0, 80, 160, 240, 240, 240], `${motion} ${label}: replacement 1 cadence is 0/80/160ms ticks + 240ms settle`);

          // Current destination list works immediately without waiting for gauge finish!
          const firstDest = res.dests[0];
          await page.locator('#panel .dest').first().click();
          await t.game('act', 'finishAnim');
          const afterChoose = await waitFor(t, (x) => x.trail.phase !== 'choose' && x.trail.phase !== 'moving', 4000, `${motion} ${label}: immediate choose`);
          t.equal(afterChoose.trail.players[0].node, firstDest, `${motion} ${label}: destination committed immediately`);
        }
      }

      // 2. Duplicate non-replace dispatch within 80ms is STILL throttled (unlike fresh paid roll!)
      await page.waitForTimeout(100);
      const playedBase = (await t.state()).audio.played;
      await page.evaluate(() => {
        window.__game.cue('gauge', { n: 2 });
        window.__game.cue('gauge', { n: 2 });
        window.__game.cue('gauge', { n: 2 });
      });
      t.equal((await t.state()).audio.played - playedBase, 1, 'duplicate non-replace gauge dispatch within 80ms stays throttled to 1');

      // 3. Muted run: 6->1 and 1->1 work identically with zero audio and immediate selection
      await soloGame(t, { seed: 44, settings: { seenCoach: true, motion: 'reduced', sound: false } });
      const playedMute = (await t.state()).audio.played;
      await page.locator('#panel [data-act="roll"]').click();
      let sm = await phase(t, 'choose');
      t.equal(sm.trail.roll, 6, 'muted: first roll is 6');
      await page.locator('#panel [data-act="reroll"]').click();
      sm = await waitFor(t, (x) => x.trail.rerolled === true, 3000, 'muted reroll');
      t.equal(sm.trail.roll, 1, 'muted: replacement face is 1');
      t.equal(sm.trail.players[0].tickets, 2, 'muted: single ticket charged');
      t.equal(sm.audio.played, playedMute, 'muted: zero cues played');
      const mDest = sm.trail.dests[0];
      await page.locator('#panel .dest').first().click();
      await t.game('act', 'finishAnim');
      const mAfter = await waitFor(t, (x) => x.trail.phase !== 'choose' && x.trail.phase !== 'moving', 4000, 'muted choose');
      t.equal(mAfter.trail.players[0].node, mDest, 'muted: destination committed immediately');
    },
  },
  {
    name: 'W4-P-N04 w4p-latest-roll-cadence: actual rendered WAV proves replaced 6->1 at 300ms resolves at 440Hz (540ms) with zero stale 784Hz high settle at 640ms',
    viewports: ['desktop'],
    async run(t) {
      // Isolated uninterrupted references
      const iso6 = await t.game('audioRender', 'cue:gauge', 1.4, true, 0.7, { n: 6 });
      const iso1 = await t.game('audioRender', 'cue:gauge', 1.4, true, 0.7, { n: 1 });
      const rep61 = await t.game('audioRender', 'reroll-6-1', 1.4, true, 0.7, { rerollAt: 0.3 });
      const rep61Full = await t.game('audioRender', 'reroll-6-1', 1.4, true, 1.0, { rerollAt: 0.3 });

      const iso6High = goertzelPower(iso6.wav, F6, 0.65, 0.98);
      const iso6Low = goertzelPower(iso6.wav, F1, 0.65, 0.98);
      const iso1Low = goertzelPower(iso1.wav, F1, 0.25, 0.58);
      const iso1High = goertzelPower(iso1.wav, F6, 0.25, 0.58);

      // In replaced 6->1 (reroll at 0.30 s): replacement 1 settles at 0.54 s (440 Hz); discarded 6 would have settled at 0.64 s (784 Hz).
      const repLow = goertzelPower(rep61.wav, F1, 0.55, 0.88);
      const repHigh = goertzelPower(rep61.wav, F6, 0.65, 0.98);
      const suppressDb = 10 * Math.log10(Math.max(iso6High, 1e-12) / Math.max(repHigh, 1e-12));

      t.log(`iso6@650-980ms: F6=${iso6High.toExponential(2)} F1=${iso6Low.toExponential(2)}; iso1@250-580ms: F1=${iso1Low.toExponential(2)} F6=${iso1High.toExponential(2)}`);
      t.log(`reroll-6-1@550-880ms F1=${repLow.toExponential(2)}; @650-980ms F6=${repHigh.toExponential(2)} (stale F6 suppressed by ${suppressDb.toFixed(1)} dB)`);

      t.expect(iso6High > iso6Low * 20, 'isolated uninterrupted 6 resolves at high F6 (784 Hz) after 640 ms');
      t.expect(iso1Low > iso1High * 20, 'isolated uninterrupted 1 resolves at low F1 (440 Hz) after 240 ms');
      t.expect(repLow > repHigh * 15, 'replaced 6->1 waveform resolves strongly at low F1 (440 Hz) after 540 ms');
      t.expect(suppressDb > 15, `stale roll-6 784 Hz settle at 640 ms suppressed by >15 dB (got ${suppressDb.toFixed(1)} dB)`);

      t.expect(rep61.peak > 0.15 && rep61.peak < 0.95, `reroll-6-1 default vol peak=${rep61.peak} < 0.95`);
      t.expect(rep61Full.peak > 0.2 && rep61Full.peak < 0.95, `reroll-6-1 full vol peak=${rep61Full.peak} < 0.95`);
      t.equal(clippedCount(rep61Full.wav), 0, 'reroll-6-1 full vol has zero clipped samples');
    },
  },
];
