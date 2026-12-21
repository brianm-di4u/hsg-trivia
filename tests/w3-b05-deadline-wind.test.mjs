// W4-S5-03 (absorbs W6-S5-07): End the deadline with the answer, weighted mountain wind, and end-to-end duck/wet-HPF verification.
import { soloGame, landOn, waitFor, phase } from './helpers.mjs';

const audio = (t) => t.page.evaluate(() => window.__game.audioState());
const unlock = async (t) => {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 3000, 'audio running');
};

async function untilAudio(t, pred, label, timeout = 5000) {
  const end = Date.now() + timeout;
  let a = await audio(t);
  while (Date.now() < end && !pred(a)) {
    await t.page.waitForTimeout(50);
    a = await audio(t);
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
  let maxAbs = 0;
  let clipped = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const s = buf.readInt16LE(44 + (i * channels + ch) * 2) / 32768;
      const a = Math.abs(s);
      if (a > maxAbs) maxAbs = a;
      if (a >= 0.999) clipped++;
      sum += s;
    }
    mono[i] = sum / channels;
  }
  return { rate, mono, maxAbs, clipped };
}

function goertzelPower(samples, rate, targetHz) {
  const w = (2 * Math.PI * targetHz) / rate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const s0 = samples[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const p = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return p / (samples.length * samples.length || 1);
}

function bandEnergy(samples, rate, freqs) {
  return freqs.reduce((acc, f) => acc + goertzelPower(samples, rate, f), 0);
}

export const tests = [
  {
    name: 'W4-S5-03 w4s5-clock: two successive timed solo cards reset warnings/ticks, accelerate in last 5 s, and stop deadline percussion on answer while review continues',
    async run(t) {
      await unlock(t);
      await t.game('setState', { settings: { timer: 10, sound: true, effects: true, music: true, ambience: true } });
      await t.game('newGame', { mode: 'quick', seed: 3051 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, 'quiz card 1');

      // Card 1 normal phase (> 5 s): clock on, tension off, normal percussion scheduled, zero tension hits.
      let a = await untilAudio(t, (x) => x.music === 'question' && x.want.clock === 1 && x.deadline?.clockScheduled > 0, 'card 1 normal clock');
      t.equal(a.want.tension, 0, 'card 1 starts with tension 0');
      t.equal(a.deadline.tensionScheduled, 0, 'card 1 has zero tension percussion above 5 s');

      // Observe #live announcements cleanly
      await t.page.evaluate(() => {
        window.__sayLog = [];
        const live = document.querySelector('#live');
        if (live) {
          const obs = new MutationObserver(() => {
            const txt = live.textContent.trim();
            if (txt) window.__sayLog.push(txt);
          });
          obs.observe(live, { childList: true, characterData: true, subtree: true });
        }
      });

      // Enter 5-second window on Card 1
      const baseLog1 = (await t.state()).audio.log.length;
      await t.game('setState', { question: { timeMax: 10, timeLeft: 5.05 } });
      a = await untilAudio(t, (x) => x.want.tension === 1 && x.deadline?.tensionScheduled > 0, 'card 1 accelerated tension');
      await t.page.waitForFunction(() => (window.__sayLog || []).some((m) => m.includes('5 seconds left')), null, { timeout: 2500 });
      await waitFor(t, (s) => s.audio.log.filter((e) => e.name === 'tick').length >= 2, 2500, 'card 1 ticks 5 and 4');

      // Visible timer digit agrees with remaining time
      const vis1 = await t.page.evaluate(() => {
        const el = document.querySelector('#scene-quiz .timer, .timer-txt, .q-timer, [data-timer]');
        const st = window.__game.getState();
        return { text: el ? el.textContent.trim() : '', ceil: Math.ceil(st.question.timeLeft) };
      });
      if (vis1.text) {
        t.expect(vis1.text.includes(String(vis1.ceil)) || vis1.text.includes(String(Math.max(1, vis1.ceil - 1))), `visible timer "${vis1.text}" matches ${vis1.ceil}s`);
      }

      const c1Ticks = (await t.state()).audio.log.slice(baseLog1).filter((e) => e.name === 'tick').map((e) => e.sec);
      t.equal(c1Ticks[0], 5, 'card 1 starts ticks at 5');
      t.equal(new Set(c1Ticks).size, c1Ticks.length, `card 1 ticks unique: ${JSON.stringify(c1Ticks)}`);

      // Answer Card 1: deadline percussion stops synchronously, quiet question music keeps playing during review
      await t.game('act', 'answer', 'correct');
      a = await audio(t);
      t.equal(a.want.clock, 0, 'card 1 answer clears want.clock immediately');
      t.equal(a.want.tension, 0, 'card 1 answer clears want.tension immediately');
      t.equal(a.deadline.clockOn, false, 'card 1 answer turns off audiokit clockOn');
      t.equal(a.deadline.clockActiveVoices, 0, 'card 1 answer leaves zero active clock voices');
      t.equal(a.deadline.tensionActiveVoices, 0, 'card 1 answer leaves zero active tension voices');

      const reviewStartClock = a.deadline.clockScheduled;
      const reviewStartTension = a.deadline.tensionScheduled;
      const reviewStartBars = a.bars;
      await t.page.waitForTimeout(1300);
      const afterReview = await audio(t);
      t.equal(afterReview.music, 'question', 'question music remains on quietly during feedback review');
      t.expect(afterReview.bars >= reviewStartBars, 'question music continues during review');
      t.equal(afterReview.deadline.clockScheduled, reviewStartClock, 'no clock percussion scheduled during feedback review');
      t.equal(afterReview.deadline.tensionScheduled, reviewStartTension, 'no tension percussion scheduled during feedback review');

      // Card 2: fresh warning and fresh ticks from 5 down
      await t.page.evaluate(() => { window.__sayLog = []; });
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.question && s.question.chosen === null, 3000, 'quiz card 2');
      await untilAudio(t, (x) => x.want.clock === 1 && x.want.tension === 0, 'card 2 fresh clock');
      const ticksBefore2 = (await t.state()).audio.log.filter((e) => e.name === 'tick').length;
      await t.game('setState', { question: { timeMax: 10, timeLeft: 5.05 } });
      await t.page.waitForFunction(() => (window.__sayLog || []).some((m) => m.includes('5 seconds left')), null, { timeout: 2500 });
      await waitFor(t, (s) => s.audio.log.filter((e) => e.name === 'tick').length >= ticksBefore2 + 2, 2600, 'card 2 ticks');
      const st2 = await t.state();
      const c2Say = await t.page.evaluate(() => window.__sayLog || []);
      t.expect(c2Say.some((m) => m.includes('5 seconds left')), `card 2 gets its own 5 seconds left announcement: ${JSON.stringify(c2Say)}`);
      const c2Ticks = st2.audio.log.filter((e) => e.name === 'tick').slice(ticksBefore2).map((e) => e.sec);
      t.equal(c2Ticks[0], 5, 'card 2 starts ticks at 5');
      t.equal(c2Ticks[1], 4, 'card 2 steps once per second to 4');

      await t.game('act', 'answer', 'correct');
      const a2 = await audio(t);
      t.equal(a2.want.clock, 0, 'card 2 answer clears clock');
      t.equal(a2.want.tension, 0, 'card 2 answer clears tension');
      t.equal(a2.deadline.clockActiveVoices, 0, 'card 2 answer leaves zero clock voices');
      t.equal(a2.deadline.tensionActiveVoices, 0, 'card 2 answer leaves zero tension voices');
    },
  },
  {
    name: 'W4-S5-03 w4s5-clock: Trail card hold/resume in same second causes no duplicate tick or warning, timeout ends once, and untimed control has zero clock percussion',
    async run(t) {
      await unlock(t);
      await soloGame(t, { seed: 3052 });
      await t.game('setState', { settings: { timer: 10, sound: true, effects: true, music: true, ambience: true } });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await untilAudio(t, (x) => x.music === 'question' && x.want.clock === 1, 'trail timed question');

      // Track live announcements
      await t.page.evaluate(() => {
        window.__sayLog = [];
        const live = document.querySelector('#live');
        if (live) {
          const obs = new MutationObserver(() => {
            const txt = live.textContent.trim();
            if (txt) window.__sayLog.push(txt);
          });
          obs.observe(live, { childList: true, characterData: true, subtree: true });
        }
      });

      const ticksBefore = (await t.state()).audio.log.filter((e) => e.name === 'tick').length;
      await t.game('setState', { question: { timeMax: 10, timeLeft: 4.95 } });
      await waitFor(t, (s) => s.audio.log.filter((e) => e.name === 'tick').length >= ticksBefore + 1, 1500, 'sec 5 tick');

      // Pause via menu inside the same second
      await t.game('act', 'ui', 'menu');
      let a = await untilAudio(t, (x) => x.held && x.want.clock === 0 && x.want.tension === 0, 'held on menu');
      const heldClockCount = a.deadline?.clockScheduled || 0;
      const heldTensionCount = a.deadline?.tensionScheduled || 0;
      const heldTicks = (await t.state()).audio.log.filter((e) => e.name === 'tick').length;
      await t.page.waitForTimeout(700);
      const afterHold = await audio(t);
      t.equal(afterHold.deadline?.clockScheduled || 0, heldClockCount, 'no clock percussion scheduled while paused');
      t.equal(afterHold.deadline?.tensionScheduled || 0, heldTensionCount, 'no tension percussion scheduled while paused');
      t.equal((await t.state()).audio.log.filter((e) => e.name === 'tick').length, heldTicks, 'no tick cue while paused');

      // Resume in same second and let it count down to timeout
      await t.game('setState', { question: { timeLeft: 2.3 } });
      await t.game('act', 'ui', 'close-modal');
      // Wait for timeout to settle (Game.answer('timeout') records q.chosen = -1)
      await waitFor(t, (s) => s.trail?.phase === 'feedback' && s.question?.chosen === -1, 4500, 'trail timeout');

      const stEnd = await t.state();
      const runTicks = stEnd.audio.log.filter((e) => e.name === 'tick').slice(ticksBefore).map((e) => e.sec);
      t.equal(new Set(runTicks).size, runTicks.length, `no duplicate ticks across resume: ${JSON.stringify(runTicks)}`);
      const timeouts = stEnd.audio.log.filter((e) => e.name === 'timeout');
      t.equal(timeouts.length, 1, 'timeout cue fires once');
      await t.page.waitForTimeout(80);
      const sayLog = await t.page.evaluate(() => window.__sayLog || []);
      t.expect(sayLog.filter((m) => m.includes('5 seconds left')).length <= 1, `no duplicate 5s warning: ${JSON.stringify(sayLog)}`);
      t.equal(sayLog.filter((m) => m.includes('Time is up')).length, 1, `Time is up announced once: ${JSON.stringify(sayLog)}`);

      const aTimeout = await audio(t);
      t.equal(aTimeout.want.clock, 0, 'timeout stops want.clock');
      t.equal(aTimeout.want.tension, 0, 'timeout stops want.tension');
      t.equal(aTimeout.deadline.clockActiveVoices, 0, 'timeout leaves zero active clock voices');
      t.equal(aTimeout.deadline.tensionActiveVoices, 0, 'timeout leaves zero active tension voices');

      // Untimed control: enter fresh from title with timer = 0 (Off) -> zero clock or tension percussion
      await t.game('scene', 'title');
      await untilAudio(t, (x) => x.music === 'title', 'title between runs');
      await t.game('setState', { settings: { timer: 0 } });
      await t.game('newGame', { mode: 'quick', seed: 3053 });
      await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.timeMax === 0, 3000, 'untimed quiz');
      const ticksUntimedStart = (await t.state()).audio.log.filter((e) => e.name === 'tick').length;
      await untilAudio(t, (x) => x.music === 'question' && x.bars >= 1, 'untimed question playing');
      await t.page.waitForTimeout(1200);
      const aOff = await audio(t);
      t.equal(aOff.want.clock, 0, 'untimed want.clock is 0');
      t.equal(aOff.want.tension, 0, 'untimed want.tension is 0');
      t.equal(aOff.deadline.clockOn, false, 'untimed clockOn is false');
      t.equal(aOff.deadline.clockScheduled, 0, 'untimed schedules zero clock percussion');
      t.equal(aOff.deadline.tensionScheduled, 0, 'untimed schedules zero tension percussion');
      t.equal((await t.state()).audio.log.filter((e) => e.name === 'tick').length, ticksUntimedStart, 'untimed emits zero tick cues');
    },
  },
  {
    name: 'W4-S5-03 w4s5-clock & w6s5-pressure-bed: offline question renders separate untimed, normal timed, and accelerated 5-second bars acoustically and stay under 0.95 at full volume',
    viewports: ['desktop'],
    async run(t) {
      const [offR, normR, accR, fullNorm, fullAcc] = await t.page.evaluate(async () => [
        await window.__game.audioRender('question', 6, true, 0.7, { clock: false, tension: 0 }),
        await window.__game.audioRender('question', 6, true, 0.7, { clock: true, tension: 0 }),
        await window.__game.audioRender('question', 6, true, 0.7, { clock: true, tension: 1 }),
        await window.__game.audioRender('question', 6, true, 1.0, { clock: true, tension: 0 }),
        await window.__game.audioRender('question', 6, true, 1.0, { clock: true, tension: 1 }),
      ]);

      t.equal(offR.built.deadline.clockScheduled, 0, 'offline untimed schedules 0 clock hits');
      t.equal(offR.built.deadline.tensionScheduled, 0, 'offline untimed schedules 0 tension hits');
      t.expect(normR.built.deadline.clockScheduled > 0, `offline normal timed schedules clock hits (${normR.built.deadline.clockScheduled})`);
      t.equal(normR.built.deadline.tensionScheduled, 0, 'offline normal timed schedules 0 tension hits');
      t.expect(accR.built.deadline.clockScheduled > 0, `offline accelerated schedules clock hits (${accR.built.deadline.clockScheduled})`);
      t.expect(accR.built.deadline.tensionScheduled > 0, `offline accelerated schedules tension hits (${accR.built.deadline.tensionScheduled})`);

      const wOff = decodeWavMono(offR.wav);
      const wNorm = decodeWavMono(normR.wav);
      const wAcc = decodeWavMono(accR.wav);

      // DRUM.t wood-block tick sits at 1750 Hz: normal timed must exceed untimed strongly
      const tickOff = goertzelPower(wOff.mono, wOff.rate, 1750);
      const tickNorm = goertzelPower(wNorm.mono, wNorm.rate, 1750);
      const tickRatio = tickNorm / Math.max(tickOff, 1e-12);
      t.log(`1750 Hz wood-block energy: untimed=${tickOff.toExponential(2)}, timed=${tickNorm.toExponential(2)}, ratio=${tickRatio.toFixed(1)}x`);
      t.expect(tickRatio > 3, `timed 1750 Hz wood-block energy (${tickRatio.toFixed(1)}x) clearly exceeds untimed`);

      // Accelerated bars add high-frequency hi-hat/brush perc2 (>5.5 kHz) and 6% faster tempo
      const hiNorm = bandEnergy(wNorm.mono, wNorm.rate, [6000, 7000, 8000, 9000]);
      const hiAcc = bandEnergy(wAcc.mono, wAcc.rate, [6000, 7000, 8000, 9000]);
      const hiRatio = hiAcc / Math.max(hiNorm, 1e-12);
      t.log(`HF perc2 energy: normal=${hiNorm.toExponential(2)}, accelerated=${hiAcc.toExponential(2)}, ratio=${hiRatio.toFixed(2)}x`);
      t.expect(hiRatio > 1.3, `accelerated HF percussion energy (${hiRatio.toFixed(2)}x) clearly exceeds normal`);

      for (const [label, r] of [['fullNorm', fullNorm], ['fullAcc', fullAcc]]) {
        const w = decodeWavMono(r.wav);
        t.log(`${label}: peak=${r.peak}, clipped=${w.clipped}`);
        t.expect(r.peak < 0.95, `${label} peak ${r.peak} < 0.95`);
        t.equal(w.clipped, 0, `${label} has zero clipped samples`);
      }
    },
  },
  {
    name: 'W4-S5-03 w6s5-pressure-bed: mountain wind matches weighted remaining distance on Short Cut vs Peak Trail and peaks at Tower 69',
    async run(t) {
      await unlock(t);
      await soloGame(t, { seed: 3054 });
      const windAt = async (nodeId) => {
        await t.game('setState', { trail: { players: [{ node: nodeId }] } });
        const a = await audio(t);
        return { ambience: a.want.ambience, wind: a.want.wind, music: a.want.music };
      };

      const n60 = await windAt(60); // SPUR_ENTRY, rem=7
      const n63 = await windAt(63); // Short Cut, rem=3
      const n66 = await windAt(66); // Peak Trail, rem=3
      const n64 = await windAt(64); // Short Cut, rem=1
      const n68 = await windAt(68); // Peak Trail, rem=1
      const n69 = await windAt(69); // TOWER, rem=0
      const n6 = await windAt(6);   // TRAILHEAD, Bathhouse Row

      t.log(`wind: 60=${n60.wind.toFixed(3)}, 63=${n63.wind.toFixed(3)}, 66=${n66.wind.toFixed(3)}, 64=${n64.wind.toFixed(3)}, 68=${n68.wind.toFixed(3)}, 69=${n69.wind.toFixed(3)}, 6=${n6.wind.toFixed(3)}`);
      t.equal(n60.ambience, 'mountain', 'node 60 is mountain');
      t.equal(n60.wind, 0, 'spur entry wind starts at 0');
      t.equal(n63.ambience, 'mountain', 'node 63 is mountain');
      t.equal(n66.ambience, 'mountain', 'node 66 is mountain');
      t.expect(Math.abs(n63.wind - n66.wind) < 0.001, `equal remaining cost (rem=3): node 63 (${n63.wind}) === node 66 (${n66.wind})`);
      t.expect(Math.abs(n64.wind - n68.wind) < 0.001, `equal remaining cost (rem=1): node 64 (${n64.wind}) === node 68 (${n68.wind})`);
      t.expect(n64.wind > n63.wind && n63.wind > n60.wind, 'wind rises monotonically as remaining hops drop');
      t.equal(n69.wind, 1, 'wind peaks at 1.0 on Tower node 69');
      t.equal(n6.ambience, 'row', 'leaving mountain returns to row ambience');
      t.equal(n6.wind, 0, 'leaving mountain resets wind to 0');
    },
  },
  {
    name: 'W4-S5-03 w6s5-duck: deepest active duck survives settings save and layer changes, wet send cuts sub-200 Hz, and repeated full-volume mixes stay below 0.95 with zero clipping',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      await soloGame(t, { seed: 3055 });
      await untilAudio(t, (x) => x.music === 'board', 'board music running');

      // Strike overlapping verdict + stamp ducks, then trigger save/settings change
      await t.page.evaluate(() => {
        window.__game.cue('correct', { streak: 3, tier: 2, group: 'answer' });
        window.__game.cue('stamp', { at: 0.25, group: 'answer' });
      });
      await t.page.waitForTimeout(80);
      await t.game('setState', { settings: { volume: 0.85 } });
      const mid = await audio(t);
      t.expect(mid.musicBus.activeDucks.length >= 1, `active ducks survive settings save: ${JSON.stringify(mid.musicBus.activeDucks)}`);
      t.expect(mid.musicBus.duck < 0.7, `musicBus ducked during verdict (${mid.musicBus.duck.toFixed(3)})`);

      // Wait for release and confirm musicBus returns cleanly once to 1.0 and level tracks preference
      await untilAudio(t, (x) => x.musicBus.activeDucks.length === 0 && x.musicBus.duck > 0.95, 'duck release', 3000);
      const after = await audio(t);
      t.equal(after.musicBus.targetLevel, 1.2, 'music preference level intact after release');

      // Wet send 200 Hz high-pass check vs unfiltered control
      const [wetFilt, wetRaw] = await t.page.evaluate(async () => [
        await window.__game.audioRender('cue:stamp', 1.2, true, 1.0, { _room: { dry: false, wet: true, hp: 200 } }),
        await window.__game.audioRender('cue:stamp', 1.2, true, 1.0, { _room: { dry: false, wet: true, hp: 0 } }),
      ]);
      const wf = decodeWavMono(wetFilt.wav), wr = decodeWavMono(wetRaw.wav);
      const subFilt = bandEnergy(wf.mono, wf.rate, [60, 80, 100, 120, 150]);
      const subRaw = bandEnergy(wr.mono, wr.rate, [60, 80, 100, 120, 150]);
      const cutDb = 10 * Math.log10(Math.max(subRaw, 1e-12) / Math.max(subFilt, 1e-12));
      t.log(`wet sub-200 Hz cut: ${cutDb.toFixed(1)} dB`);
      t.expect(cutDb > 6, `wet sub-200 Hz cut ${cutDb.toFixed(1)} dB > 6 dB`);

      // Repeated maximum-volume renders stay < 0.95 with zero clipped samples
      for (const piece of ['busy', 'final-lap', 'live-stamp', 'win-transition', 'mix']) {
        const r = await t.page.evaluate((p) => window.__game.audioRender(p, 8, true, 1.0), piece);
        const w = decodeWavMono(r.wav);
        t.log(`full-vol ${piece}: peak=${r.peak}, clipped=${w.clipped}`);
        t.expect(r.peak < 0.95, `${piece} full-vol peak ${r.peak} < 0.95`);
        t.equal(w.clipped, 0, `${piece} full-vol clipped samples === 0`);
      }
    },
  },
];
