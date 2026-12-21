// WF-7 Wave 3 Batch W3-B04 — W4-S4-05 (w4s4-duck-and-room):
// Separate music preference level from transient cue ducking so Trail saves never cancel
// active attenuation, honor cue onset offsets (o.at), preserve the deepest overlapping duck
// with a single release to the current setting (staying muted when music is disabled), and
// high-pass the wet room send at 200 Hz without altering dry impact weight.
import { soloGame, landOn, phase, waitFor } from './helpers.mjs';

const unlockAudio = async (t) => {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 8000, 'audio running');
};

// Goertzel band energy from a base64 stereo 16-bit WAV across a list of frequencies in [from, to] seconds.
function bandEnergy(b64, freqs, from, to) {
  const b = Buffer.from(b64, 'base64');
  const rate = b.readUInt32LE(24);
  const start = Math.max(0, Math.floor(from * rate));
  const end = Math.min((b.length - 44) / 4, Math.floor(to * rate));
  let total = 0;
  for (const f of freqs) {
    const w = (2 * Math.PI * f) / rate;
    let re = 0, im = 0;
    for (let i = start; i < end; i++) {
      const x = b.readInt16LE(44 + i * 4) / 32768;
      re += x * Math.cos(w * i);
      im += x * Math.sin(w * i);
    }
    total += (re * re + im * im) / Math.max(1, end - start);
  }
  return total;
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

async function installDuckProbe(page) {
  await page.evaluate(() => {
    if (window.__w3b04Duck) {
      window.__w3b04Duck.events.length = 0;
      return;
    }
    const probe = { events: [] };
    const origSetTarget = AudioParam.prototype.setTargetAtTime;
    const origCancel = AudioParam.prototype.cancelScheduledValues;
    const origCancelHold = AudioParam.prototype.cancelAndHoldAtTime;
    AudioParam.prototype.setTargetAtTime = function (target, startTime, tc) {
      if (this && (tc === 0.02 || tc === 0.25 || tc === 0.05)) {
        probe.events.push({ op: 'target', target: +target.toFixed(5), startTime: +startTime.toFixed(4), tc });
      }
      return origSetTarget.apply(this, arguments);
    };
    AudioParam.prototype.cancelScheduledValues = function (t) {
      probe.events.push({ op: 'cancel', t: +t.toFixed(4) });
      return origCancel.apply(this, arguments);
    };
    if (origCancelHold) {
      AudioParam.prototype.cancelAndHoldAtTime = function (t) {
        probe.events.push({ op: 'cancelHold', t: +t.toFixed(4) });
        return origCancelHold.apply(this, arguments);
      };
    }
    window.__w3b04Duck = probe;
  });
}

export const tests = [
  {
    name: 'W4-S4-05 w4s4-duck-and-room: Trail saves preserve active ducks, delayed onset and overlapping deepest duck release once, music-off stays muted',
    async run(t) {
      await installDuckProbe(t.page);
      await unlockAudio(t);

      // 1. Human correct + stamp + wrong with successful storage writes (save triggers applySettings -> music.level)
      await soloGame(t, {
        seed: 297,
        target: 4,
        settings: { timer: 0, motion: 'reduced', sound: true, effects: true, music: true, ambience: false, seenCoach: true },
      });
      await t.page.waitForFunction(() => window.__game.audioState().music === 'board', null, { timeout: 4000 });

      // Land on Quapaw landmark (node 5), answer right -> triggers correct (6 dB), stamp (5 dB), AND saveTrail() -> applyCommittedSettings() -> music.level(1.2)
      await landOn(t, 5);
      await phase(t, 'question');
      await t.page.evaluate(() => { window.__w3b04Duck.events.length = 0; });
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.page.waitForTimeout(120);

      const duringCorrect = await t.game('audioState');
      const duck6 = 10 ** (-6 / 20); // ~0.5012
      t.expect(duringCorrect.musicBus && duringCorrect.musicBus.duck < 0.62,
        `successful Trail save preserves 6 dB active duck (duck=${duringCorrect.musicBus?.duck?.toFixed(3)}, target=${duck6.toFixed(3)})`);
      t.expect(duringCorrect.musicBus.targetLevel > 1, `music preference level remains active (${duringCorrect.musicBus.targetLevel})`);
      t.expect(duringCorrect.musicBus.activeDucks.some((d) => d.db === 6), 'active 6 dB duck tracked across save');

      // Wait for release and verify music returns to unity (1.0)
      const waitDuckReleased = (label, timeout = 4000) =>
        t.page.waitForFunction(() => {
          const st = window.__game.audioState();
          return st.musicBus && st.musicBus.activeDucks.length === 0 && st.musicBus.duck > 0.96;
        }, null, { timeout }).catch(async () => {
          const st = await t.game('audioState');
          throw new Error('timed out waiting: ' + label + ' :: ' + JSON.stringify(st.musicBus));
        });

      await waitDuckReleased('duck releases to unity');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 2. Denied storage write on wrong answer also preserves 6 dB duck cleanly
      await t.page.evaluate(() => {
        window.__origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function () { throw new Error('quota denied'); };
      });
      try {
        const catNode = (await t.state()).board.types.indexOf('cat');
        await landOn(t, catNode);
        await phase(t, 'question');
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        await t.page.waitForTimeout(120);
        const deniedDuck = await t.game('audioState');
        t.expect(deniedDuck.musicBus.duck < 0.62, `denied storage write preserves 6 dB wrong-answer duck (${deniedDuck.musicBus.duck.toFixed(3)})`);
        t.equal((await t.state()).storage, false, 'storage marked unavailable during denied write');
      } finally {
        await t.page.evaluate(() => {
          if (window.__origSetItem) Storage.prototype.setItem = window.__origSetItem;
        });
      }
      await waitDuckReleased('wrong duck released');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 3. Deliberately offset stamp cue (at: 0.35 s): attenuation must follow onset, NOT start at t=0
      await t.page.evaluate(() => { window.__w3b04Duck.events.length = 0; });
      await t.game('cue', 'stamp', { at: 0.35 });
      await t.page.waitForTimeout(100);
      const beforeOnset = await t.game('audioState');
      t.expect(beforeOnset.musicBus.duck > 0.95, `before delayed 350ms onset, duck stays near unity (${beforeOnset.musicBus.duck.toFixed(3)})`);
      const scheduled = await t.page.evaluate(() => window.__w3b04Duck.events.filter((e) => e.op === 'target' && (e.tc === 0.02 || e.tc === 0.25)));
      const dipEv = scheduled.find((e) => Math.abs(e.target - 10 ** (-5 / 20)) < 0.01 && e.tc === 0.02);
      const relEv = scheduled.find((e) => e.target === 1 && e.tc === 0.25 && dipEv && e.startTime > dipEv.startTime);
      t.expect(!!dipEv && !!relEv, `delayed stamp scheduled dip & release: ${JSON.stringify(scheduled)}`);
      t.expect(Math.abs((relEv.startTime - dipEv.startTime) - 0.7) < 0.03,
        `delayed stamp duck holds 700ms from delayed onset (span=${(relEv.startTime - dipEv.startTime).toFixed(3)}s)`);

      await t.page.waitForTimeout(350); // now ~450 ms after call -> inside [350ms, 1050ms]
      const afterOnset = await t.game('audioState');
      t.expect(afterOnset.musicBus.duck < 0.65, `after delayed onset, music ducks to ~5 dB (${afterOnset.musicBus.duck.toFixed(3)})`);

      // Wait for release
      await waitDuckReleased('delayed stamp duck released');

      // 4. Overlapping ducks (win 8 dB + stamp 5 dB at +0.2 s): deepest 8 dB must hold without jumping up to 5 dB
      await t.page.evaluate(() => { window.__w3b04Duck.events.length = 0; });
      await t.game('cue', 'win', { tier: 0 }); // 8 dB for 1600 ms
      await t.game('cue', 'stamp', { at: 0.2 }); // 5 dB for 700 ms (ends at 900 ms < 1600 ms)
      await t.page.waitForTimeout(300);
      const overlap = await t.game('audioState');
      const duck8 = 10 ** (-8 / 20); // ~0.398
      const duck5 = 10 ** (-5 / 20); // ~0.562
      t.expect(overlap.musicBus.duck < (duck8 + duck5) / 2,
        `overlapping 5 dB stamp cannot lift active 8 dB win duck (duck=${overlap.musicBus.duck.toFixed(3)}, 8dB=${duck8.toFixed(3)}, 5dB=${duck5.toFixed(3)})`);

      // 5. Toggle music OFF during the duck tail -> music stays muted through and past the duck release!
      await t.game('setState', { settings: { music: false } });
      await t.page.waitForFunction(() => {
        const st = window.__game.audioState();
        return st.musicBus && st.musicBus.activeDucks.length === 0 && st.musicBus.level < 0.005;
      }, null, { timeout: 4500 });
      await t.page.waitForTimeout(300); // past release tail
      const afterMuteRelease = await t.game('audioState');
      t.equal(afterMuteRelease.levels.music, 0, 'music level setting stays 0');
      t.equal(afterMuteRelease.musicBus.targetLevel, 0, 'music preference bus targetLevel stays 0 after duck release');
      t.expect(afterMuteRelease.musicBus.level < 0.005, `music preference bus remains muted (${afterMuteRelease.musicBus.level.toFixed(4)})`);
      // Re-enabling music after release resumes cleanly at unity duck (not stuck attenuated)
      await t.game('setState', { settings: { music: true } });
      await waitDuckReleased('duck at unity after re-enabling music', 3000);
    },
  },
  {
    name: 'W4-S4-05 w4s4-duck-and-room: 200 Hz wet room high-pass cuts sub-200 Hz echo energy on gavel & stamp while keeping dry impact and <0.95 headroom',
    viewports: ['desktop'],
    async run(t) {
      const sub200 = [60, 80, 100, 120, 140, 160, 180];
      for (const cueName of ['gavel', 'stamp']) {
        const dryA = await t.game('audioRender', 'cue:' + cueName, 1.0, true, 0.7, { _room: { dry: true, wet: false } });
        const dryB = await t.game('audioRender', 'cue:' + cueName, 1.0, true, 0.7, { _room: { dry: true, wet: false, hp: 0 } });
        // Dry peaks match closely (small random detune/gain jitter of +-1.5 dB -> ratio within ~1.4)
        t.expect(dryA.peak > 0.15 && dryB.peak > 0.15 && Math.abs(dryA.peak - dryB.peak) < 0.18,
          `${cueName}: dry impact preserved (${dryA.peak} vs ${dryB.peak})`);

        // Compare shipped wet-only (default ROOM_HP_HZ) vs wet-only unfiltered control (hp: 0) over 9 renders (median)
        const filtE = [], unfiltE = [];
        for (let i = 0; i < 9; i++) {
          const wFilt = await t.game('audioRender', 'cue:' + cueName, 0.8, true, 0.7, { _room: { dry: false, wet: true } });
          const wUnfilt = await t.game('audioRender', 'cue:' + cueName, 0.8, true, 0.7, { _room: { dry: false, wet: true, hp: 0 } });
          filtE.push(bandEnergy(wFilt.wav, sub200, 0.08, 0.55));
          unfiltE.push(bandEnergy(wUnfilt.wav, sub200, 0.08, 0.55));
        }
        filtE.sort((a, b) => a - b);
        unfiltE.sort((a, b) => a - b);
        const ratio = filtE[4] / Math.max(1e-12, unfiltE[4]);
        const reductionDb = -10 * Math.log10(Math.max(ratio, 1e-12));
        t.log(`${cueName} wet sub-200Hz median (n=9): filtered=${filtE[4].toExponential(3)} unfiltered=${unfiltE[4].toExponential(3)} (-${reductionDb.toFixed(1)} dB)`);
        t.expect(ratio < 0.55, `${cueName}: 200 Hz wet high-pass cuts sub-200 Hz wet energy by >2.6 dB (got -${reductionDb.toFixed(1)} dB)`);

        // Default and full volume mixes stay < 0.95 with zero clipped samples
        for (const vol of [0.7, 1.0]) {
          const full = await t.game('audioRender', 'cue:' + cueName, 1.2, true, vol);
          t.expect(full.peak > 0.15 && full.peak < 0.95, `${cueName} vol=${vol}: peak ${full.peak} < 0.95`);
          t.equal(clippedCount(full.wav), 0, `${cueName} vol=${vol}: zero clipped samples`);
        }
      }
      // Busy mix at full volume stays < 0.95 with zero clipped samples
      const busy = await t.game('audioRender', 'busy', 9, true, 1.0);
      t.expect(busy.peak > 0.2 && busy.peak < 0.95, `busy mix at max volume peak=${busy.peak} < 0.95`);
      t.equal(clippedCount(busy.wav), 0, 'busy mix at max volume has zero clipped samples');
    },
  },
];
