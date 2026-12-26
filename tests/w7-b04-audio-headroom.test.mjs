// WF-7 Wave 7 Batch W7-B04 regression tests for W6-S5-06 (and merged W6-S6-07):
// Calibrated default-volume (0.7) SFX headroom below the 0.75 soft-clip knee (<= 0.72),
// time-invariant offline vs live cue rendering (no cold-start limiter discrepancy),
// measurable separation between 0.7 and 1.0 busy/live-stamp mixes, 0 clipped samples at 1.0,
// balanced music tracks inside S5-01 bounds, and live AnalyserNode peaks <= 0.72.
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

function clippedCount(b64) {
  const b = Buffer.from(b64, 'base64');
  let clips = 0;
  for (let off = 44; off + 3 < b.length; off += 4) {
    if (Math.abs(b.readInt16LE(off)) >= 32767 || Math.abs(b.readInt16LE(off + 2)) >= 32767) clips++;
  }
  return clips;
}

function tapLiveAudioPeak() {
  window.__w7b04Audio = { peak: 0, samples: 0, active: false };
  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest) {
    const res = origConnect.apply(this, arguments);
    try {
      const ctx = this.context;
      if (ctx && typeof ctx.startRendering !== 'function' && dest === ctx.destination && !this.__w7b04Tapped) {
        this.__w7b04Tapped = true;
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        origConnect.call(this, an);
        const buf = new Float32Array(an.fftSize);
        const poll = () => {
          if (ctx.state === 'running') {
            an.getFloatTimeDomainData(buf);
            let p = 0;
            for (let i = 0; i < buf.length; i++) {
              const a = Math.abs(buf[i]);
              if (a > p) p = a;
            }
            if (p > window.__w7b04Audio.peak) window.__w7b04Audio.peak = p;
            window.__w7b04Audio.samples++;
          }
          requestAnimationFrame(poll);
        };
        window.__w7b04Audio.active = true;
        requestAnimationFrame(poll);
      }
    } catch (e) { /* ignore non-audio-node targets */ }
    return res;
  };
}

export const tests = [
  {
    name: 'W6-S5-06 default_volume_headroom_below_soft_clip_knee & default_volume_busy_mix_headroom: offline time-invariance, 0.7 headroom <= 0.72/0.82, 1.0 separation & 0 clips, music balance',
    viewports: ['desktop'],
    async run(t) {
      const render = (name, secs, wav, vol, opts) =>
        t.page.evaluate(([n, s, w, v, o]) => window.__game.audioRender(n, s, w, v, o), [name, secs, wav, vol, opts]);

      // 1. Time-invariance: offline cue at t=0 matches delayed cue at t=0.5 (no cold-start limiter drop).
      // Use a 3-seed median so sub-quantum oscillator+noise phase luck cancels out while catching any >12% cold-start boost.
      const med3 = (a) => a.slice().sort((x, y) => x - y)[1];
      for (const c of ['hop', 'stamp', 'chip', 'gavel', 'click', 'turn', 'page', 'correct']) {
        const p0 = [], p1 = [];
        for (const seed of [42, 43, 44]) {
          p0.push((await render('cue:' + c, 2, false, 0.7, { seed, i: 2, streak: 1, pan: 0 })).peak);
          p1.push((await render('cue:' + c, 2.5, false, 0.7, { seed, at: 0.5, i: 2, streak: 1, pan: 0 })).peak);
        }
        const m0 = med3(p0), m1 = med3(p1);
        const ratio = m1 / Math.max(m0, 1e-6);
        t.log(`time-inv ${c}: med@0=${m0} med@0.5=${m1} ratio=${ratio.toFixed(3)}`);
        t.expect(ratio >= 0.82 && ratio <= 1.18, `cue:${c} median peak is time-invariant (at0=${m0} vs at0.5=${m1}, ratio=${ratio.toFixed(3)})`);
      }

      // 2. Default (0.7) vs Full (1.0) staged & stress mixes: headroom, separation, and zero clips.
      const res = {};
      for (const key of ['live-stamp', 'live-stamp-reduced', 'busy', 'final-lap', 'mix', 'win-transition']) {
        const rDef = await render(key, 9, true, 0.7, {});
        const rFull = await render(key, 9, true, 1.0, {});
        const clipsDef = clippedCount(rDef.wav);
        const clipsFull = clippedCount(rFull.wav);
        res[key] = { def: rDef.peak, full: rFull.peak, sep: +(rFull.peak - rDef.peak).toFixed(4), clipsDef, clipsFull };
        t.log(`${key}: @0.7=${rDef.peak} (clips=${clipsDef}) | @1.0=${rFull.peak} (clips=${clipsFull}) | sep=${res[key].sep}`);
        t.equal(clipsDef, 0, `${key} @0.7 has 0 clipped samples`);
        t.equal(clipsFull, 0, `${key} @1.0 has 0 clipped samples`);
        t.expect(rFull.peak <= 0.92, `${key} @1.0 peak ${rFull.peak} <= 0.92`);
      }

      t.expect(res['live-stamp'].def <= 0.72, `live-stamp @0.7 peak ${res['live-stamp'].def} <= 0.72 (below 0.75 soft-clip knee)`);
      t.expect(res['live-stamp-reduced'].def <= 0.72, `live-stamp-reduced @0.7 peak ${res['live-stamp-reduced'].def} <= 0.72`);
      t.expect(res.busy.def <= 0.82, `busy @0.7 peak ${res.busy.def} <= 0.82`);
      t.expect(res['final-lap'].def <= 0.82, `final-lap @0.7 peak ${res['final-lap'].def} <= 0.82`);
      t.expect(res.busy.sep >= 0.10, `busy keeps measurable dynamic separation @1.0 vs @0.7 (${res.busy.sep} >= 0.10)`);
      t.expect(res['live-stamp'].sep >= 0.10, `live-stamp keeps measurable dynamic separation @1.0 vs @0.7 (${res['live-stamp'].sep} >= 0.10)`);

      // 3. Music tracks remain inside S5-01 limits while sitting comfortably balanced under calibrated SFX.
      const rmsList = [];
      for (const track of ['board', 'question', 'summit', 'title']) {
        const m = await render(track, 60, false, 0.7, {});
        rmsList.push(m.rmsDb);
        t.log(`music ${track}: peak=${m.peak} rmsDb=${m.rmsDb}`);
        t.expect(m.peak >= 0.06 && m.peak <= 0.16, `music ${track} peak ${m.peak} within [0.06, 0.16]`);
        t.expect(m.rmsDb >= -40 && m.rmsDb <= -28, `music ${track} rmsDb ${m.rmsDb} within [-40, -28]`);
      }
      const meanMusicRms = rmsList.reduce((a, b) => a + b, 0) / rmsList.length;
      t.log(`music mean rmsDb: ${meanMusicRms.toFixed(2)}`);
      t.expect(meanMusicRms >= -35.0, `music mean rmsDb ${meanMusicRms.toFixed(2)} >= -35.0 dBFS`);
    },
  },
  {
    name: 'W6-S5-06 live play outputPeak at default volume (0.7) stays <= 0.72 across hop-and-land and landmark-stamp',
    viewports: ['desktop'],
    initScript: tapLiveAudioPeak,
    async run(t) {
      const page = t.page;
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, {
        seed: 706,
        target: 4,
        players: [H1],
        settings: { motion: 'full', sound: true, effects: true, music: true, ambience: true, volume: 0.7, timer: 0, seenCoach: true },
      });

      const resetPeak = () => page.evaluate(() => { window.__w7b04Audio.peak = 0; window.__w7b04Audio.samples = 0; });
      const readPeak = () => page.evaluate(() => ({ peak: +window.__w7b04Audio.peak.toFixed(4), samples: window.__w7b04Audio.samples, active: window.__w7b04Audio.active }));

      // 1. Live hop-and-land (multi-step hop + district question ask)
      await resetPeak();
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: 0 }] } });
      await t.game('act', 'roll', 4);
      const sChoose = await phase(t, 'choose');
      await t.game('act', 'choose', sChoose.trail.dests[0]);
      await waitFor(t, (s) => s.trail.phase !== 'moving', 6000, 'live hop end');
      await page.waitForTimeout(350);
      const hopRes = await readPeak();
      t.log(`live hop-and-land @0.7: ${JSON.stringify(hopRes)}`);
      t.expect(hopRes.active && hopRes.samples > 5, 'live audio peak analyser sampled running audio');
      t.expect(hopRes.peak > 0.05 && hopRes.peak <= 0.72, `live hop-and-land peak ${hopRes.peak} in (0.05, 0.72]`);

      // Finish any open modal/question cleanly before landmark stamp
      const sAfterHop = await t.state();
      if (sAfterHop.trail.phase === 'question') {
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
      }
      if (['feedback', 'postcard', 'order', 'wager', 'jury', 'skipped', 'stuck'].includes((await t.state()).trail.phase)) {
        await t.game('act', 'continue');
      }

      // 2. Live landmark-stamp (correct verdict + thump stamp + coin + Final Lap bell + streak 3!)
      await t.game('setState', {
        trail: { phase: 'roll', players: [{ node: 4, tickets: 5, streak: 2, stamps: ['History', 'Sports', 'People'] }] },
      });
      await landOn(t, 5); // Quapaw Baths landmark -> 4th stamp = Final Lap + streak 3
      await phase(t, 'question');
      await page.waitForTimeout(200);
      await resetPeak();
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForTimeout(1200); // cover full verdict -> stamp -> coin -> bell -> streak timeline
      const stampRes = await readPeak();
      t.log(`live landmark-stamp @0.7: ${JSON.stringify(stampRes)}`);
      t.expect(stampRes.peak > 0.08 && stampRes.peak <= 0.72, `live landmark-stamp peak ${stampRes.peak} in (0.08, 0.72]`);
    },
  },
];
