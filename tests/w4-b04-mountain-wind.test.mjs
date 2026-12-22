// W4-S5-04 (w4s5-wind): Weighted mountain wind parity across Short Cut vs Peak Trail,
// smooth gain transitions at fork/landings/summit/return-to-6, and rendered bed level verification.
import { soloGame, waitFor, phase } from './helpers.mjs';
import { NODES, TRAILHEAD, SPUR_ENTRY, TRAIL_FORK, TOWER, hops, reachable } from '../src/js/board.js';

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
  let sumSq = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const s = buf.readInt16LE(44 + (i * channels + ch) * 2) / 32768;
      const a = Math.abs(s);
      if (a > maxAbs) maxAbs = a;
      if (a >= 0.999) clipped++;
      sum += s;
    }
    const m = sum / channels;
    mono[i] = m;
    sumSq += m * m;
  }
  return { rate, mono, maxAbs, clipped, rms: Math.sqrt(sumSq / (frames || 1)) };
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

const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

const AUDIO_PARAM_PROBE_INIT = () => {
  if (window.__w4b04Probe) return;
  const events = [];
  const origTarget = AudioParam.prototype.setTargetAtTime;
  const origLinear = AudioParam.prototype.linearRampToValueAtTime;
  AudioParam.prototype.setTargetAtTime = function (target, startTime, tc) {
    events.push({ op: 'target', target, startTime, tc });
    if (events.length > 400) events.shift();
    return origTarget.call(this, target, startTime, tc);
  };
  AudioParam.prototype.linearRampToValueAtTime = function (value, endTime) {
    events.push({ op: 'linear', value, endTime });
    if (events.length > 400) events.shift();
    return origLinear.call(this, value, endTime);
  };
  window.__w4b04Probe = { events, clear: () => { events.length = 0; } };
};

async function runBranch(t, { label, steps }) {
  await soloGame(t, {
    seed: 4041,
    target: 4,
    settings: { sound: true, effects: true, music: true, ambience: true, timer: 0 },
  });
  await t.game('setState', {
    trail: {
      players: [{ node: 62, stamps: FOUR_STAMPS.slice(), tickets: 6 }],
      phase: 'roll',
      dests: [],
      roll: null,
      rerolled: false,
    },
  });
  await phase(t, 'roll');
  const atFork = await untilAudio(
    t,
    (a) => a.ambience === 'mountain' && a.music === 'summit' && Math.abs(a.want.wind - 2 / 7) < 0.002,
    `${label}: mountain ambience at fork 62`,
  );

  // Confirm Short Cut movement cost (2) is unchanged from fork 62 on first branch check.
  if (label === 'shortcut') {
    await t.game('act', 'roll', 1);
    const s1 = await phase(t, 'choose');
    t.expect(!s1.trail.dests.includes(63), `roll 1 from fork 62 cannot reach steep Short Cut 63 (got ${s1.trail.dests.join(',')})`);
    t.expect(s1.trail.dests.includes(65), `roll 1 from fork 62 reaches Peak Trail 65 (got ${s1.trail.dests.join(',')})`);
    await t.game('setState', { trail: { phase: 'roll', dests: [], roll: null, rerolled: false } });
    await phase(t, 'roll');
  }

  const landings = [{ node: 62, ambience: atFork.want.ambience, liveAmb: atFork.ambience, music: atFork.want.music, wind: atFork.want.wind }];

  for (const { roll, dest, expectedWind } of steps) {
    await t.page.evaluate(() => window.__w4b04Probe.clear());
    await t.game('act', 'roll', roll);
    const ch = await phase(t, 'choose');
    t.expect(ch.trail.dests.includes(dest), `${label}: roll ${roll} reaches node ${dest} (got ${ch.trail.dests.join(',')})`);
    await t.game('act', 'choose', dest);
    await t.game('act', 'finishAnim');
    const arrived = await waitFor(
      t,
      (s) => s.trail.players[0].node === dest && (dest === 69 ? s.trail.phase === 'summit' : (s.trail.phase === 'roll' || s.trail.phase === 'question')),
      5000,
      `${label}: land on ${dest}`,
    );
    const a = await untilAudio(
      t,
      (x) => x.ambience === 'mountain' && Math.abs(x.want.wind - expectedWind) < 0.002,
      `${label}: wind ${expectedWind.toFixed(3)} at node ${dest}`,
    );
    const ramps = await t.page.evaluate(() =>
      window.__w4b04Probe.events.filter((e) => e.op === 'target' && Math.abs(e.tc - 0.5) < 0.01),
    );
    // Mountain bed has 2 wind-modulated filters (lowpass 380 Hz + bandpass 1100 Hz); both receive tc=0.5s smooth ramps.
    const lowTarget = 0.06 * (0.5 + 1.1 * expectedWind);
    const midTarget = 0.01 * (0.2 + 1.6 * expectedWind);
    const hasLow = ramps.some((e) => Math.abs(e.target - lowTarget) < 0.0015);
    const hasMid = ramps.some((e) => Math.abs(e.target - midTarget) < 0.0005);
    t.expect(hasLow && hasMid, `${label} node ${dest}: smooth tc=0.5s wind ramps on both mountain beds (want ${lowTarget.toFixed(4)} & ${midTarget.toFixed(4)}, saw ${JSON.stringify(ramps.map((r) => +r.target.toFixed(4)))})`);
    landings.push({ node: dest, ambience: a.want.ambience, liveAmb: a.ambience, music: a.want.music, wind: a.want.wind, smoothRamps: ramps.length });
    // W5-B01 (W6-S3-02): capped once-per-ascent steepClimb / spurPrep questions open on spur landings (63 / 66);
    // settle with a wrong answer so the traveler holds position at dest before the next roll.
    if (arrived.trail.phase === 'question') {
      const wrongIdx = arrived.question.choices.findIndex((_, i) => i !== arrived.question.correctIndex);
      t.expect(wrongIdx >= 0, `${label} node ${dest}: found wrong answer for spur question`);
      await t.game('act', 'answer', wrongIdx);
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail.players[0].node === dest && s.trail.phase === 'roll', 5000, `${label}: hold position on ${dest} (roll)`);
    }
  }

  // Visit Tower 69 -> miss Summit question -> return smoothly to Bathhouse Row trailhead (node 6).
  await phase(t, 'summit');
  await t.game('act', 'continue');
  const qState = await phase(t, 'question');
  t.equal(qState.question.purpose, 'summit', `${label}: Summit question active at Tower 69`);
  const wrongIdx = qState.question.choices.findIndex((_, i) => i !== qState.question.correctIndex);
  t.expect(wrongIdx >= 0, `${label}: found wrong answer index`);
  await t.game('act', 'answer', wrongIdx);
  await phase(t, 'feedback');

  await t.page.evaluate(() => window.__w4b04Probe.clear());
  await t.game('act', 'continue');
  await t.game('act', 'finishAnim');
  await waitFor(t, (s) => s.trail.players[0].node === 6 && s.trail.phase === 'roll', 5000, `${label}: summit miss return to node 6`);
  const atRow = await untilAudio(
    t,
    (x) => x.ambience === 'row' && x.want.ambience === 'row' && x.want.wind === 0 && x.music === 'board',
    `${label}: return to row bed at node 6`,
  );
  const retEvents = await t.page.evaluate(() => window.__w4b04Probe.events.slice());
  const hasWindRelease = retEvents.some((e) => e.op === 'target' && Math.abs(e.tc - 0.5) < 0.01 && Math.abs(e.target - 0.03) < 0.002);
  const hasBedOut = retEvents.some((e) => e.op === 'linear' && e.value <= 0.001);
  const hasBedIn = retEvents.some((e) => e.op === 'linear' && Math.abs(e.value - 1) < 0.001);
  t.expect(hasWindRelease && hasBedOut && hasBedIn, `${label} return to 6: smooth wind release + mountain->row crossfade (release=${hasWindRelease}, out=${hasBedOut}, in=${hasBedIn})`);

  landings.push({ node: 6, ambience: atRow.want.ambience, liveAmb: atRow.ambience, music: atRow.want.music, wind: atRow.want.wind });
  return landings;
}

export const tests = [
  {
    name: 'W4-S5-04 w4s5-wind [node]: mountain movement costs unchanged and weighted remaining hops match on both branches',
    node: true,
    async run(t) {
      t.equal(TRAILHEAD, 6, 'TRAILHEAD is node 6');
      t.equal(SPUR_ENTRY, 60, 'SPUR_ENTRY is node 60');
      t.equal(TRAIL_FORK, 62, 'TRAIL_FORK is node 62');
      t.equal(TOWER, 69, 'TOWER is node 69');

      // Movement costs unchanged: Short Cut 63/64 cost 2 (steep); Peak Trail 65..68 & Grand Promenade 60..62 & Tower 69 cost 1.
      for (const id of [60, 61, 62, 65, 66, 67, 68, 69]) {
        t.equal(NODES[id].cost, 1, `node ${id} cost === 1`);
      }
      for (const id of [63, 64]) {
        t.equal(NODES[id].cost, 2, `Short Cut node ${id} cost === 2`);
        t.equal(NODES[id].steep, true, `Short Cut node ${id} marked steep`);
      }

      const d62r1 = reachable(62, 1, true).map((r) => r.node).sort((a, b) => a - b);
      const d62r2 = reachable(62, 2, true).map((r) => r.node).sort((a, b) => a - b);
      const d63r1 = reachable(63, 1, true).map((r) => r.node).sort((a, b) => a - b);
      const d63r2 = reachable(63, 2, true).map((r) => r.node).sort((a, b) => a - b);
      t.equal(d62r1.join(','), '61,65', 'roll 1 from 62 reaches only 61 and 65 (not steep 63)');
      t.equal(d62r2.join(','), '60,63,66', 'roll 2 from 62 reaches 60, 63, and 66');
      t.equal(d63r1.join(','), '62', 'roll 1 from 63 can only retreat to 62');
      t.equal(d63r2.join(','), '61,64,65', 'roll 2 from 63 reaches 61, 64, and 65');

      const maxHops = hops(SPUR_ENTRY, TOWER, true);
      t.equal(maxHops, 7, 'SPUR_MAX_HOPS from 60 to 69 is 7');
      const expectedRem = { 6: 8, 60: 7, 61: 6, 62: 5, 65: 4, 63: 3, 66: 3, 67: 2, 64: 1, 68: 1, 69: 0 };
      for (const [idStr, rem] of Object.entries(expectedRem)) {
        const id = Number(idStr);
        t.equal(hops(id, TOWER, true), rem, `weighted hops(${id}, TOWER) === ${rem}`);
      }
      t.log('Weighted spur hops verified: 60=7, 61=6, 62=5, 65=4, 63=66=3, 67=2, 64=68=1, 69=0');
    },
  },
  {
    name: 'W4-S5-04 w4s5-wind: dual-route climb from fork 62 (63->64 vs 66->68 -> 69 -> 6) matches wind at equal remaining cost with smooth transitions',
    initScript: AUDIO_PARAM_PROBE_INIT,
    async run(t) {
      await unlock(t);

      const shortcut = await runBranch(t, {
        label: 'shortcut',
        steps: [
          { roll: 2, dest: 63, expectedWind: 4 / 7 },
          { roll: 2, dest: 64, expectedWind: 6 / 7 },
          { roll: 1, dest: 69, expectedWind: 1 },
        ],
      });

      const peak = await runBranch(t, {
        label: 'peak',
        steps: [
          { roll: 2, dest: 66, expectedWind: 4 / 7 },
          { roll: 2, dest: 68, expectedWind: 6 / 7 },
          { roll: 1, dest: 69, expectedWind: 1 },
        ],
      });

      const byNode = (arr, id) => arr.find((x) => x.node === id);
      const s62 = byNode(shortcut, 62), s63 = byNode(shortcut, 63), s64 = byNode(shortcut, 64), s69 = byNode(shortcut, 69), s6 = byNode(shortcut, 6);
      const p62 = byNode(peak, 62), p66 = byNode(peak, 66), p68 = byNode(peak, 68), p69 = byNode(peak, 69), p6 = byNode(peak, 6);

      t.log(`shortcut: ${shortcut.map((x) => `${x.node}:${x.ambience}(${x.wind.toFixed(4)})`).join(' -> ')}`);
      t.log(`peak:     ${peak.map((x) => `${x.node}:${x.ambience}(${x.wind.toFixed(4)})`).join(' -> ')}`);

      // Parity at equal remaining movement costs across branches.
      t.expect(Math.abs(s62.wind - p62.wind) < 1e-6, `fork 62 identical across runs (${s62.wind} vs ${p62.wind})`);
      t.expect(Math.abs(s63.wind - p66.wind) < 1e-6, `rem=3 parity: Short Cut 63 (${s63.wind.toFixed(4)}) === Peak Trail 66 (${p66.wind.toFixed(4)})`);
      t.expect(Math.abs(s64.wind - p68.wind) < 1e-6, `rem=1 parity: Short Cut 64 (${s64.wind.toFixed(4)}) === Peak Trail 68 (${p68.wind.toFixed(4)})`);
      t.equal(s69.wind, 1, 'Short Cut route peaks at 1.0 on Tower 69');
      t.equal(p69.wind, 1, 'Peak Trail route peaks at 1.0 on Tower 69');

      // Monotonic increase toward Tower on both routes.
      t.expect(s62.wind < s63.wind && s63.wind < s64.wind && s64.wind < s69.wind, 'Short Cut wind strictly increases 62 < 63 < 64 < 69');
      t.expect(p62.wind < p66.wind && p66.wind < p68.wind && p68.wind < p69.wind, 'Peak Trail wind strictly increases 62 < 66 < 68 < 69');

      // Clean release to Bathhouse Row bed at node 6 on both routes.
      t.equal(s6.ambience, 'row', 'Short Cut return to 6 enters row ambience');
      t.equal(s6.wind, 0, 'Short Cut return to 6 resets wind to 0');
      t.equal(p6.ambience, 'row', 'Peak Trail return to 6 enters row ambience');
      t.equal(p6.wind, 0, 'Peak Trail return to 6 resets wind to 0');
    },
  },
  {
    name: 'W4-S5-04 w4s5-wind: rendered mountain bed levels match across branches, climb monotonically to Tower 69, reuse existing bed, and stay < 0.95 at full volume',
    viewports: ['desktop'],
    async run(t) {
      // Confirm existing SCORES and SCENES keys are untouched (reuses existing mountain bed, zero extra keys).
      const list = await t.page.evaluate(() => window.__game.audioList());
      t.equal(list.music.join(','), 'board,question,summit,title', 'SCORES retains exact 4 keys');
      t.expect(list.ambience.includes('mountain') && list.ambience.includes('row'), 'existing mountain and row beds present');

      const points = [
        { node: 60, wind: 0 },
        { node: 62, wind: 2 / 7 },
        { node: 63, wind: 4 / 7 },
        { node: 66, wind: 4 / 7 },
        { node: 64, wind: 6 / 7 },
        { node: 68, wind: 6 / 7 },
        { node: 69, wind: 1 },
      ];
      const rendered = {};
      for (const pt of points) {
        const r = await t.page.evaluate((w) => window.__game.audioRender('mountain', 12, true, 0.7, { wind: w }), pt.wind);
        const wav = decodeWavMono(r.wav);
        // Lowpass bed (380 Hz +/- 120 Hz) + bandpass bed (1100 Hz), cleanly below 2600-4200 Hz bird spots.
        const lowBand = bandEnergy(wav.mono, wav.rate, [150, 220, 300, 380, 460]);
        const midBand = bandEnergy(wav.mono, wav.rate, [900, 1100, 1300]);
        const bedDb = 10 * Math.log10(Math.max(lowBand + midBand, 1e-15));
        rendered[pt.node] = { wind: pt.wind, rms: r.rms, rmsDb: r.rmsDb, peak: r.peak, wavRms: wav.rms, bedDb, clipped: wav.clipped };
        t.log(`node ${pt.node} (wind=${pt.wind.toFixed(4)}): rms=${r.rms.toFixed(4)} (${r.rmsDb} dBFS), peak=${r.peak}, bed=${bedDb.toFixed(2)} dB, clipped=${wav.clipped}`);
        t.equal(wav.clipped, 0, `node ${pt.node} default render has 0 clips`);
      }

      const rowR = await t.page.evaluate(() => window.__game.audioRender('row', 12, true, 0.7));
      const rowWav = decodeWavMono(rowR.wav);
      t.log(`node 6 (row bed): rms=${rowR.rms.toFixed(4)} (${rowR.rmsDb} dBFS), peak=${rowR.peak}, clipped=${rowWav.clipped}`);
      t.expect(rowR.rms > 0.005 && rowWav.clipped === 0, 'Row bed renders cleanly with 0 clips');

      // Exact acoustic parity between equal-cost branches.
      t.expect(Math.abs(rendered[63].wavRms - rendered[66].wavRms) < 1e-6, `rendered bed parity at rem=3: node 63 (${rendered[63].wavRms.toFixed(6)}) === node 66 (${rendered[66].wavRms.toFixed(6)})`);
      t.expect(Math.abs(rendered[64].wavRms - rendered[68].wavRms) < 1e-6, `rendered bed parity at rem=1: node 64 (${rendered[64].wavRms.toFixed(6)}) === node 68 (${rendered[68].wavRms.toFixed(6)})`);
      t.expect(Math.abs(rendered[63].bedDb - rendered[66].bedDb) < 0.01, 'band-level dB parity at rem=3 (63 vs 66)');
      t.expect(Math.abs(rendered[64].bedDb - rendered[68].bedDb) < 0.01, 'band-level dB parity at rem=1 (64 vs 68)');

      // Strictly increasing rendered bed levels along both routes toward Tower 69.
      t.expect(rendered[60].wavRms < rendered[62].wavRms, 'rendered RMS rises 60 -> 62');
      t.expect(rendered[62].wavRms < rendered[63].wavRms, 'rendered RMS rises 62 -> 63/66');
      t.expect(rendered[63].wavRms < rendered[64].wavRms, 'rendered RMS rises 63/66 -> 64/68');
      t.expect(rendered[64].wavRms < rendered[69].wavRms, 'rendered RMS rises 64/68 -> 69');
      t.expect(rendered[69].bedDb - rendered[60].bedDb > 5, `wind bed lift 60->69 is ${(rendered[69].bedDb - rendered[60].bedDb).toFixed(2)} dB (> 5 dB)`);
      t.expect(rendered[69].bedDb - rendered[62].bedDb > 3, `wind bed lift fork 62->69 is ${(rendered[69].bedDb - rendered[62].bedDb).toFixed(2)} dB (> 3 dB)`);

      // Full-volume (1.0) peak-wind mountain bed & Summit tier-2 win transition stay < 0.95 with 0 clips.
      const fullWind = await t.page.evaluate(() => window.__game.audioRender('mountain', 12, true, 1.0, { wind: 1 }));
      const fullWindWav = decodeWavMono(fullWind.wav);
      const fullSummitWin = await t.page.evaluate(() => window.__game.audioRender('win-transition', 8, true, 1.0, { from: 'summit', amb: 'mountain', wind: 1, tier: 2 }));
      const fullSummitWav = decodeWavMono(fullSummitWin.wav);
      t.log(`full-vol mountain(wind=1): peak=${fullWind.peak}, rms=${fullWind.rms}, clipped=${fullWindWav.clipped}`);
      t.log(`full-vol summit+mountain(wind=1)+win(tier=2): peak=${fullSummitWin.peak}, rms=${fullSummitWin.rms}, clipped=${fullSummitWav.clipped}`);
      t.expect(fullWind.peak < 0.95 && fullWindWav.clipped === 0, `full-vol peak wind < 0.95 (got ${fullWind.peak}, clips=${fullWindWav.clipped})`);
      t.expect(fullSummitWin.peak < 0.95 && fullSummitWav.clipped === 0, `full-vol summit win at peak wind < 0.95 (got ${fullSummitWin.peak}, clips=${fullSummitWav.clipped})`);
    },
  },
];
