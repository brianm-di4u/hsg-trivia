// WF-7 Wave 8 Batch W8-B03 regression tests for W6-S5-06 (LEGACY-CD-WF4-08):
// audiokit.js initializes params = { day: 1, night: 0 } so daytime offline audioRender() stays
// byte-compatible, syncSoundscape() forwards resolved night/dusk grade to kit.amb, and daytime
// bird ambient spots across valley/lakes/ballfields/hollow/park/mountain are attenuated in dusk
// and suppressed at grade >= 0.7 while continuous water/wind beds remain active with zero clipping.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCENES } from '../src/js/music.js';
import { H1, soloGame, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOT_DIR = process.env.W8_B03_SHOT_DIR || '';
const BIRD_SCENES = ['valley', 'lakes', 'ballfields', 'hollow', 'park', 'mountain'];
const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function untilAudio(t, pred, label, timeout = 4000) {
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
  let clipped = 0, sumSq = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const raw = buf.readInt16LE(44 + (i * channels + ch) * 2);
      if (Math.abs(raw) >= 32767) clipped++;
      sum += raw / 32768;
    }
    const m = sum / channels;
    mono[i] = m;
    sumSq += m * m;
  }
  return { rate, mono, clipped, rms: Math.sqrt(sumSq / Math.max(1, frames)) };
}

function highpass(samples, rate, fc) {
  const w0 = (2 * Math.PI * fc) / rate;
  const c = Math.cos(w0), alpha = Math.sin(w0) / Math.SQRT2;
  const b0 = (1 + c) / 2, b1 = -(1 + c), b2 = (1 + c) / 2;
  const a0 = 1 + alpha, a1 = -2 * c, a2 = 1 - alpha;
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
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
    name: 'W6-S5-06 [node]: audiokit initializes params = { day: 1, night: 0 }, all 6 bird scenes gate bird spots on day, and zero cricket clicks exist',
    node: true,
    async run(t) {
      const kitSrc = fs.readFileSync(REPO + 'src/js/audiokit.js', 'utf8');
      assert.match(kitSrc, /const\s+params\s*=\s*\{\s*day:\s*1\s*,\s*night:\s*0\s*\}/,
        'audiokit.js initializes params = { day: 1, night: 0 } (LEGACY-CD-WF4-08)');

      const gatedScenes = [];
      for (const [name, def] of Object.entries(SCENES)) {
        const spots = def.spots || [];
        for (const sp of spots) {
          assert.notEqual(sp.make, 'cricket', `${name}: zero un-ramped cricket clicks (LEGACY-CD-WF4-08)`);
          if (sp.make === 'bird') {
            assert.equal(sp.param, 'day', `${name}: bird spot gated on param: 'day'`);
            if (!gatedScenes.includes(name)) gatedScenes.push(name);
          } else {
            assert.notEqual(sp.param, 'day', `${name}: non-bird spot ${sp.make} remains active at night`);
          }
        }
      }
      assert.deepEqual(gatedScenes.sort(), BIRD_SCENES.slice().sort(), 'all 6 outdoor bird scenes are day-gated');
      t.log('Verified LEGACY-CD-WF4-08 params init and day-gating across 6 bird scenes: ' + gatedScenes.join(', '));
    },
  },
  {
    name: 'W6-S5-06 night_ambience_suppresses_daytime_birds: live syncSoundscape forwards Night (1.0) and Dusk (0.55 -> 0.85) grades to kit.amb across valley, lakes, and mountain',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await unlockAudio(t);

      // 1. Title (valley): Day -> night=0, day=1; Night -> night=1, day=0.
      await t.game('setState', { settings: { theme: 'light', sound: true, ambience: true, music: true, motion: 'reduced', seenCoach: true } });
      await t.game('scene', 'title');
      const dayTitle = await untilAudio(
        t,
        (a) => a.ambience === 'valley' && a.want.night === 0 && a.ambParams?.day === 1 && a.ambParams?.night === 0,
        'Day title valley ambience',
      );
      t.equal(dayTitle.ambParams.day, 1, 'Day valley ambParams.day === 1');

      await t.game('setState', { settings: { theme: 'dark' } });
      const nightTitle = await untilAudio(
        t,
        (a) => a.ambience === 'valley' && a.want.night === 1 && a.ambParams?.day === 0 && a.ambParams?.night === 1,
        'Night title valley ambience',
      );
      t.equal(nightTitle.ambParams.day, 0, 'Night valley ambParams.day === 0');

      // 2. Trail Game on Lakes district in Night theme -> lakes ambience active, day=0, night=1.
      await soloGame(t, {
        seed: 806,
        target: 4,
        players: [H1],
        settings: { theme: 'dark', sound: true, ambience: true, music: true, motion: 'reduced', timer: 0, seenCoach: true },
      });
      const s0 = await t.state();
      const lakesNode = s0.board.landmarks['Nature & Lakes'];
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: lakesNode }] } });
      const nightLakes = await untilAudio(
        t,
        (a) => a.ambience === 'lakes' && a.want.night === 1 && a.ambParams?.day === 0 && a.ambParams?.night === 1,
        'Night lakes ambience',
      );
      t.equal(nightLakes.ambParams.day, 0, 'Night lakes suppresses daytime birds (day === 0)');
      if (SHOT_DIR) {
        await t.waitForStable(4000);
        await t.page.screenshot({ path: `${SHOT_DIR}/w8b03-s506-night-lakes-${t.viewport}.png` });
      }

      // 3. Dusk theme on Mountain: golden hour (node 68, 4/4 stamps -> grade 0.55) attenuates birds;
      // Mountain Tower (node 69, 4/4 stamps -> grade 0.85 >= 0.7) suppresses birds completely (day === 0).
      await t.game('setState', {
        settings: { theme: 'dusk', motion: 'reduced' },
        trail: { phase: 'roll', players: [{ node: 68, stamps: FOUR_STAMPS.slice(), tickets: 6 }] },
      });
      const duskMid = await untilAudio(
        t,
        (a) => a.ambience === 'mountain' && a.want.night >= 0.5 && a.want.night < 0.7 && a.ambParams?.day > 0 && a.ambParams?.day < 0.5,
        'Dusk golden-hour mountain ambience',
      );
      t.log(`Dusk golden-hour (node 68): want.night=${duskMid.want.night}, ambParams=${JSON.stringify(duskMid.ambParams)}`);

      await t.game('setState', {
        trail: { phase: 'roll', players: [{ node: 69, stamps: FOUR_STAMPS.slice(), tickets: 6 }] },
      });
      const duskSummit = await untilAudio(
        t,
        (a) => a.ambience === 'mountain' && a.want.night >= 0.8 && a.ambParams?.day === 0 && a.ambParams?.night >= 0.8,
        'Dusk deep-twilight Tower mountain ambience',
      );
      t.log(`Dusk Mountain Tower (node 69): want.night=${duskSummit.want.night}, ambParams=${JSON.stringify(duskSummit.ambParams)}`);
      t.equal(duskSummit.ambParams.day, 0, 'Deep dusk at Tower (>= 0.7) suppresses daytime birds (day === 0)');
    },
  },
  {
    name: 'W6-S5-06 night_ambience_suppresses_daytime_birds: 30 s offline renders suppress birds at grade >= 0.7 across all 6 scenes while keeping daytime byte-compatible and beds active with 0 clips',
    viewports: ['desktop'],
    async run(t) {
      const render = (name, secs, wav, vol, opts) =>
        t.page.evaluate(([n, s, w, v, o]) => window.__game.audioRender(n, s, w, v, o), [name, secs, wav, vol, opts]);

      // Verify omitted daytime default matches explicit night: 0 identically on mountain(wind=1), lakes, and valley
      // (checking metrics, per-second RMS, spot counts, and PCM sample-by-sample diff <= 1 LSB for Chromium summing jitter).
      for (const [scene, extra] of [['mountain', { wind: 1 }], ['lakes', {}], ['valley', {}]]) {
        const defR = await render(scene, 12, true, 0.7, extra);
        const day0 = await render(scene, 12, true, 0.7, { ...extra, night: 0 });
        const bA = Buffer.from(defR.wav, 'base64');
        const bB = Buffer.from(day0.wav, 'base64');
        t.equal(bA.length, bB.length, `${scene}: default daytime WAV byte length matches explicit night=0`);
        let maxLsb = 0;
        for (let i = 44; i < bA.length; i += 2) {
          const d = Math.abs(bA.readInt16LE(i) - bB.readInt16LE(i));
          if (d > maxLsb) maxLsb = d;
        }
        t.equal(defR.rms, day0.rms, `${scene}: daytime RMS matches explicit night=0`);
        t.equal(defR.peak, day0.peak, `${scene}: daytime peak matches explicit night=0`);
        t.equal(JSON.stringify(defR.secs), JSON.stringify(day0.secs), `${scene}: daytime per-second RMS matches explicit night=0`);
        t.equal(JSON.stringify(defR.built?.spots), JSON.stringify(day0.built?.spots), `${scene}: daytime spot counts match explicit night=0`);
        t.expect(maxLsb <= 1, `${scene}: daytime PCM matches explicit night=0 within 1 LSB (maxLsb=${maxLsb})`);
      }

      // Compare 30 s renders at grade 0 vs grade 0.7 and grade 1.0 across all 6 bird scenes.
      for (const scene of BIRD_SCENES) {
        const extra = scene === 'mountain' ? { wind: 0.5 } : {};
        const dayR = await render(scene, 30, true, 0.7, { ...extra, night: 0 });
        const dusk7 = await render(scene, 30, false, 0.7, { ...extra, night: 0.7 });
        const nightR = await render(scene, 30, true, 0.7, { ...extra, night: 1 });
        const nightFull = await render(scene, 30, true, 1.0, { ...extra, night: 1 });

        const dayBirds = dayR.built?.spots?.bird || 0;
        const dusk7Birds = dusk7.built?.spots?.bird || 0;
        const nightBirds = nightR.built?.spots?.bird || 0;
        const dayWav = decodeWavMono(dayR.wav);
        const nightWav = decodeWavMono(nightR.wav);
        const fullWav = decodeWavMono(nightFull.wav);
        const win = Math.round(dayWav.rate * 0.06);
        const dayHpPeak = peakWindowRms(highpass(dayWav.mono, dayWav.rate, 2500), win);
        const nightHpPeak = peakWindowRms(highpass(nightWav.mono, nightWav.rate, 2500), win);
        const birdDropDb = 20 * Math.log10(Math.max(dayHpPeak, 1e-9) / Math.max(nightHpPeak, 1e-9));

        t.log(`${scene}: dayBirds=${dayBirds} dusk0.7Birds=${dusk7Birds} nightBirds=${nightBirds} | nightRms=${nightR.rms} fullPeak=${nightFull.peak} clips=${fullWav.clipped} | birdBurstDrop=${birdDropDb.toFixed(1)} dB | nightSpots=${JSON.stringify(nightR.built?.spots)}`);

        t.expect(dayBirds >= 1, `${scene}: daytime grade=0 schedules bird spots (got ${dayBirds})`);
        t.equal(dusk7Birds, 0, `${scene}: deep dusk grade=0.7 suppresses all bird spots (got ${dusk7Birds})`);
        t.equal(nightBirds, 0, `${scene}: night grade=1.0 suppresses all bird spots (got ${nightBirds})`);
        t.expect(nightR.rms > 0.0025, `${scene}: continuous night water/wind bed stays active (rms=${nightR.rms})`);
        t.expect(nightFull.peak < 0.95 && fullWav.clipped === 0, `${scene}: night full volume stays < 0.95 with 0 clips (peak=${nightFull.peak}, clips=${fullWav.clipped})`);
        t.expect(dayWav.clipped === 0 && nightWav.clipped === 0, `${scene}: zero clips at default volume`);

        // For scenes without competing high-band steam/drip transients (lakes, mountain, park),
        // confirm measurable acoustic attenuation of >2500 Hz 60 ms bird chirp bursts in Night mode.
        if (['lakes', 'mountain', 'park'].includes(scene)) {
          t.expect(birdDropDb > 2.5, `${scene}: night suppresses >2500 Hz 60 ms bird chirp burst > 2.5 dB (got ${birdDropDb.toFixed(1)} dB)`);
        }
        // Verify non-bird ambience spots still fire normally in Night mode on mixed scenes.
        if (scene === 'lakes') t.expect((nightR.built?.spots?.lap || 0) >= 2, 'lakes: night water lap spots remain active');
        if (scene === 'valley') t.expect((nightR.built?.spots?.burble || 0) >= 2, 'valley: night water burble spots remain active');
        if (scene === 'hollow') t.expect((nightR.built?.spots?.burble || 0) >= 2, 'hollow: night cold-spring burble spots remain active');
      }
    },
  },
];
