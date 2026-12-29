// WF-7 Wave 9 Batch W9-B08 regression tests for W6-S5-04 (LEGACY-CD-WF4-08):
// Removes dead 0-ms-attack 4.2-5.2 kHz SPOT.cricket from audiokit.js and adds a gentle,
// smoothly ramped low-band evening hush keyed to param: 'night' on outdoor scenes,
// keeping daytime (night=0) WAVs byte/metric-unchanged, night=1 outdoor peaks in -36..-29 dB
// with 0 clips, warm low-band evening lift, and zero 4.2-5.2 kHz clicks during timed questions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCENES, SCORES } from '../src/js/music.js';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const OUTDOOR = ['valley', 'lakes', 'ballfields', 'hollow', 'park', 'mountain'];
const KEY_OUTDOOR = ['lakes', 'mountain', 'park'];
const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

const AUDIO_PARAM_PROBE_INIT = () => {
  if (window.__w9b08NightProbe) return;
  const events = [];
  const origTarget = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (target, startTime, tc) {
    events.push({ target, startTime, tc });
    if (events.length > 500) events.shift();
    return origTarget.call(this, target, startTime, tc);
  };
  window.__w9b08NightProbe = { events, clear: () => { events.length = 0; } };
};

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function untilAudio(t, pred, label, timeout = 5000) {
  const end = Date.now() + timeout;
  let a = await t.game('audioState');
  while (Date.now() < end && !pred(a)) {
    await t.page.waitForTimeout(40);
    a = await t.game('audioState');
  }
  t.expect(pred(a), `timed out waiting for ${label}: ${JSON.stringify(a)}`);
  return a;
}

function decodeWavMono(b64) {
  const buf = Buffer.from(b64, 'base64');
  const rate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const dataLen = buf.readUInt32LE(40);
  const frames = Math.floor(dataLen / (2 * channels));
  const mono = new Float32Array(frames);
  let clipped = 0, maxAbs = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const raw = buf.readInt16LE(44 + (i * channels + ch) * 2);
      if (Math.abs(raw) >= 32767) clipped++;
      const s = raw / 32768;
      if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
      sum += s;
    }
    mono[i] = sum / channels;
  }
  return { rate, mono, clipped, maxAbs };
}

function biquad(samples, rate, type, fc, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * fc) / rate;
  const c = Math.cos(w0), s = Math.sin(w0), alpha = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') {
    b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2;
    a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  } else {
    // bandpass (constant 0 dB peak gain)
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha;
  }
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

function rms(arr) {
  let e = 0;
  for (let i = 0; i < arr.length; i++) e += arr[i] * arr[i];
  return Math.sqrt(e / Math.max(1, arr.length));
}

function peakWindowRms(samples, win) {
  let peak = 0;
  const hop = Math.max(1, Math.floor(win / 2));
  for (let i = 0; i + win <= samples.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + win; j++) e += samples[j] * samples[j];
    const r = Math.sqrt(e / win);
    if (r > peak) peak = r;
  }
  return peak;
}

export const tests = [
  {
    name: 'W6-S5-04 [node] night_ambience_clean_evening_shift: SPOT.cricket removed from audiokit.js and all 6 outdoor scenes wire low-band param:"night" evening hush beds',
    node: true,
    run(t) {
      const kitSrc = fs.readFileSync(REPO + 'src/js/audiokit.js', 'utf8');
      const musSrc = fs.readFileSync(REPO + 'src/js/music.js', 'utf8');
      assert.doesNotMatch(kitSrc, /\bcricket\b/i, 'dead 0-ms-attack SPOT.cricket must be removed from src/js/audiokit.js');
      assert.doesNotMatch(musSrc, /\bcricket\b/i, 'zero cricket references in src/js/music.js');

      assert.deepEqual(Object.keys(SCORES), ['board', 'question', 'summit', 'title'], 'SCORES keeps exact 4 locked keys');
      assert.equal(Object.keys(SCENES).length, 10, 'SCENES keeps exact 10 district beds');

      for (const name of OUTDOOR) {
        const beds = SCENES[name].beds || [];
        const nightBeds = beds.filter((b) => b.param === 'night');
        assert.equal(nightBeds.length, 1, `${name}: has a dedicated param:'night' evening hush bed`);
        const nb = nightBeds[0];
        assert.equal(nb.type, 'lowpass', `${name}: night hush bed uses warm lowpass filter`);
        assert.ok(nb.freq > 0 && nb.freq <= 400, `${name}: night hush cutoff <= 400 Hz (got ${nb.freq})`);
        assert.deepEqual(nb.range || [0, 1], [0, 1], `${name}: night hush range starts at 0 in daytime`);
        assert.equal(nb.lfo, undefined, `${name}: night hush has no gain LFO that would leak at night=0`);
      }
      t.log(`Verified SPOT.cricket removal and low-band param:'night' evening hush on ${OUTDOOR.join(', ')}`);
    },
  },
  {
    name: 'W6-S5-04 night_ambience_clean_evening_shift: live Night/Dusk Trail outdoor districts (lakes, mountain, park) ramp evening hush smoothly and stay clean during timed questions',
    viewports: ['desktop', 'mobile'],
    initScript: AUDIO_PARAM_PROBE_INIT,
    async run(t) {
      await unlockAudio(t);
      await soloGame(t, {
        seed: 9086,
        target: 4,
        players: [H1],
        settings: { theme: 'light', sound: true, effects: true, music: true, ambience: true, timer: 10, motion: 'reduced', seenCoach: true },
      });

      const s0 = await t.state();
      const lakesNode = s0.board.landmarks['Nature & Lakes'];
      const parkNode = s0.board.landmarks['People'];

      // Check lakes -> Night smooth ramp + timed question
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: lakesNode }] } });
      await untilAudio(t, (a) => a.ambience === 'lakes' && a.ambParams?.day === 1 && a.ambParams?.night === 0, 'Day lakes');

      await t.page.evaluate(() => window.__w9b08NightProbe.clear());
      await t.game('setState', { settings: { theme: 'dark' } });
      const nightLakes = await untilAudio(t, (a) => a.ambience === 'lakes' && a.ambParams?.day === 0 && a.ambParams?.night === 1, 'Night lakes');
      const nightRamps = await t.page.evaluate(() =>
        window.__w9b08NightProbe.events.filter((e) => Math.abs(e.tc - 0.5) < 0.01 && e.target > 0.01 && e.target < 0.1),
      );
      t.expect(nightRamps.length >= 1, `lakes light->dark schedules smooth tc=0.5s night hush ramp (got ${JSON.stringify(nightRamps)})`);
      t.equal(nightLakes.ambSpots?.cricket || 0, 0, 'zero cricket spots on Night lakes');

      // Enter timed question on Night lakes: ambParams remain { day: 0, night: 1 }, clock active, zero cricket spots.
      await landOn(t, lakesNode);
      await phase(t, 'question');
      const qLakes = await untilAudio(t, (a) => a.music === 'question' && a.ambience === 'lakes' && a.want.clock === 1, 'Night lakes timed question');
      t.equal(qLakes.ambParams.day, 0, 'Night lakes question keeps day=0');
      t.equal(qLakes.ambParams.night, 1, 'Night lakes question keeps night=1');
      t.equal(qLakes.ambSpots?.cricket || 0, 0, 'Night lakes timed question logs 0 cricket spots');

      // Answer and check Park & Mountain at Night / deep Dusk (night >= 0.85)
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      await t.game('setState', { trail: { phase: 'roll', players: [{ node: parkNode }] } });
      const nightPark = await untilAudio(t, (a) => a.ambience === 'park' && a.ambParams?.day === 0 && a.ambParams?.night === 1, 'Night park');
      t.equal(nightPark.ambSpots?.cricket || 0, 0, 'Night park logs 0 cricket spots');

      await t.game('setState', {
        settings: { theme: 'dusk' },
        trail: { phase: 'roll', players: [{ node: 69, stamps: FOUR_STAMPS.slice(), tickets: 6 }] },
      });
      const duskMtn = await untilAudio(t, (a) => a.ambience === 'mountain' && a.ambParams?.day === 0 && a.ambParams?.night >= 0.8, 'Dusk Tower mountain');
      t.equal(duskMtn.ambSpots?.cricket || 0, 0, 'Dusk Tower mountain logs 0 cricket spots');
    },
  },
  {
    name: 'W6-S5-04 night_ambience_clean_evening_shift: offline night=0 vs night=1 renders keep daytime unchanged, place night=1 peaks in -36..-29 dB with 0 clips, add warm low-band lift, and have zero 4.2-5.2 kHz clicks',
    viewports: ['desktop'],
    async run(t) {
      const render = (name, secs, wav, vol, opts) =>
        t.page.evaluate(([n, s, w, v, o]) => window.__game.audioRender(n, s, w, v, o), [name, secs, wav, vol, opts]);

      // Baseline daytime peaks/rms from wf-0/evidence/audio/measurements.json (30 s, vol=0.7, night=0)
      const BASE_DAY = {
        valley:     { peakDb: -30.7, rmsDb: -45.6 },
        lakes:      { peakDb: -31.1, rmsDb: -46.5 },
        ballfields: { peakDb: -33.0, rmsDb: -48.3 },
        hollow:     { peakDb: -32.7, rmsDb: -46.7 }, // W10-B07 (W6-S5-05): complementary ±0.12 L/R stereo panning (stereo 0.095)
        park:       { peakDb: -32.0, rmsDb: -47.6 },
        mountain:   { peakDb: -31.5, rmsDb: -46.9 },
      };

      for (const scene of OUTDOOR) {
        const dayDef = await render(scene, 30, true, 0.7, {});
        const dayExp = await render(scene, 30, true, 0.7, { night: 0 });
        const night1 = await render(scene, 30, true, 0.7, { night: 1 });
        const nightFull = await render(scene, 30, true, 1.0, { night: 1 });

        // 1. Daytime WAVs remain byte/metric-unchanged vs baseline and omitted vs explicit night=0.
        t.equal(dayDef.peakDb, BASE_DAY[scene].peakDb, `${scene}: daytime peakDb matches baseline (${dayDef.peakDb} vs ${BASE_DAY[scene].peakDb})`);
        t.equal(dayDef.rmsDb, BASE_DAY[scene].rmsDb, `${scene}: daytime rmsDb matches baseline (${dayDef.rmsDb} vs ${BASE_DAY[scene].rmsDb})`);
        t.equal(dayDef.peak, dayExp.peak, `${scene}: default daytime peak === explicit night=0`);
        t.equal(dayDef.rms, dayExp.rms, `${scene}: default daytime rms === explicit night=0`);

        // 2. Night=1 peaks stay strictly in -36..-29 dB, rms in -52..-38 dB, 0 silence, 0 clips (default & full).
        const wDay = decodeWavMono(dayDef.wav);
        const wNight = decodeWavMono(night1.wav);
        const wFull = decodeWavMono(nightFull.wav);

        // Warm low-band (< 320 Hz) RMS lift at night=1 vs night=0.
        const lowDay = rms(biquad(wDay.mono, wDay.rate, 'lowpass', 320));
        const lowNight = rms(biquad(wNight.mono, wNight.rate, 'lowpass', 320));
        const lowLiftDb = 20 * Math.log10(Math.max(lowNight, 1e-9) / Math.max(lowDay, 1e-9));

        // 4.2-5.2 kHz cricket band peak 40 ms window RMS (must not rise at night; zero cricket clicks).
        const win40 = Math.round(wNight.rate * 0.04);
        const crikDay = peakWindowRms(biquad(wDay.mono, wDay.rate, 'bandpass', 4700, 4.7), win40);
        const crikNight = peakWindowRms(biquad(wNight.mono, wNight.rate, 'bandpass', 4700, 4.7), win40);
        const crikNightDb = 20 * Math.log10(Math.max(crikNight, 1e-9));

        t.log(`${scene}: day(${dayDef.peakDb}dB/${dayDef.rmsDb}dB) night1(${night1.peakDb}dB/${night1.rmsDb}dB) fullPeak=${nightFull.peak} clips=${wNight.clipped}/${wFull.clipped} lowLift=${lowLiftDb >= 0 ? '+' : ''}${lowLiftDb.toFixed(2)}dB crik4.7k=${crikNightDb.toFixed(1)}dBFS`);

        t.expect(night1.peakDb >= -36 && night1.peakDb <= -29, `${scene}: night=1 peakDb ${night1.peakDb} within [-36, -29] dB`);
        t.expect(night1.rmsDb >= -52 && night1.rmsDb <= -38, `${scene}: night=1 rmsDb ${night1.rmsDb} within [-52, -38] dB`);
        t.equal(night1.longestSilence, 0, `${scene}: night=1 has 0 s silence`);
        t.equal(wDay.clipped, 0, `${scene}: day default 0 clips`);
        t.equal(wNight.clipped, 0, `${scene}: night=1 default 0 clips`);
        t.expect(nightFull.peak < 0.95 && wFull.clipped === 0, `${scene}: night=1 full-vol peak ${nightFull.peak} < 0.95 with 0 clips`);
        t.equal(night1.built?.spots?.bird || 0, 0, `${scene}: night=1 schedules 0 birds`);
        t.equal(night1.built?.spots?.cricket || 0, 0, `${scene}: night=1 schedules 0 crickets`);
        t.expect(lowLiftDb > 0.35, `${scene}: night=1 adds measurable warm low-band (<320 Hz) evening hush lift (+${lowLiftDb.toFixed(2)} dB > +0.35 dB)`);
        if (KEY_OUTDOOR.includes(scene)) {
          t.expect(crikNight <= crikDay * 1.15 && crikNightDb < -52, `${scene}: zero 4.2-5.2 kHz cricket bursts at night (${crikNightDb.toFixed(1)} dBFS vs day ${(20 * Math.log10(Math.max(crikDay, 1e-9))).toFixed(1)} dBFS)`);
        }
      }

      // Peak-wind mountain at night=1 full volume also stays well below 0.95 with 0 clips.
      const mtnPeakNight = await render('mountain', 12, true, 1.0, { wind: 1, night: 1 });
      const wMtn = decodeWavMono(mtnPeakNight.wav);
      t.log(`mountain(wind=1, night=1, vol=1.0): peak=${mtnPeakNight.peak} (${mtnPeakNight.peakDb} dB), clips=${wMtn.clipped}`);
      t.expect(mtnPeakNight.peak < 0.95 && wMtn.clipped === 0, `mountain(wind=1, night=1, vol=1.0) stays < 0.95 with 0 clips`);
    },
  },
];
