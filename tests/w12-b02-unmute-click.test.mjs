// WF-7 Wave 12 Batch W12-B02 regression tests for W6-S5-04 (unmute_click_matches_normal_click_level):
// Unmuting via #btn-sound, Settings Sound: On, or Settings Sound effects: On must deliver a crisp
// confirmation click within 3 dB of steady-state click level (master * sfxIn >= 0.7 of steady state
// at the 5 ms click attack peak, 0.097-0.122 linear at default volume) without hard-step zipper noise
// or clipping, while retaining GAIN_GLIDE = 0.02 s for smooth Volume slider drags and mute fades.
import { waitFor } from './helpers.mjs';

const STEADY_MASTER = 0.7 * 0.5; // DEFAULT_VOLUME * MASTER_K = 0.35
const STEADY_SFX = 2.2;          // SFX_LEVEL = 2.2
const STEADY_PROD = STEADY_MASTER * STEADY_SFX; // 0.77
const CLICK_ATTACK_S = 0.005;    // PRESETS.click tone attack peak

function installAudioGainProbe() {
  if (window.__w12b02AudioProbe) return;
  const P = {
    ctx: null,
    master: null,
    sfxIn: null,
    events: [],
    starts: [],
  };
  window.__w12b02AudioProbe = P;

  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  const origCreateGain = AC.prototype.createGain;
  let gainIdx = 0;
  AC.prototype.createGain = function () {
    const g = origCreateGain.apply(this, arguments);
    if (typeof this.startRendering !== 'function') {
      if (!P.ctx) P.ctx = this;
      if (this === P.ctx) {
        if (gainIdx === 0) { P.master = g; g.gain.__w12Role = 'master'; }
        else if (gainIdx === 1) { P.sfxIn = g; g.gain.__w12Role = 'sfxIn'; }
        gainIdx++;
      }
    }
    return g;
  };

  const origTarget = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (target, startTime, tc) {
    if (this.__w12Role) {
      P.events.push({
        op: 'target',
        role: this.__w12Role,
        target,
        startTime,
        tc,
        curVal: this.value,
      });
    }
    return origTarget.apply(this, arguments);
  };

  const origSetVal = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime = function (value, startTime) {
    if (this.__w12Role) {
      P.events.push({ op: 'value', role: this.__w12Role, target: value, startTime, tc: 0, curVal: this.value });
    }
    return origSetVal.apply(this, arguments);
  };

  const origOscStart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when = 0) {
    if (this.context === P.ctx) {
      P.starts.push({ kind: 'osc', when: when || this.context.currentTime, now: this.context.currentTime });
    }
    return origOscStart.apply(this, arguments);
  };

  const origBufStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0) {
    if (this.context === P.ctx) {
      P.starts.push({ kind: 'buf', when: when || this.context.currentTime, now: this.context.currentTime });
    }
    return origBufStart.apply(this, arguments);
  };
}

// Evaluate WebAudio setTargetAtTime curve for a role at time t given its initial value v0.
function evalRoleAt(events, role, v0, t) {
  let v = v0;
  let lastT = null;
  let lastTarget = v0;
  let lastTc = 0;
  const list = events.filter((e) => e.role === role);
  for (const ev of list) {
    if (ev.startTime > t) break;
    if (lastT !== null && lastTc > 0) {
      v = lastTarget + (v - lastTarget) * Math.exp(-(ev.startTime - lastT) / lastTc);
    } else if (lastT !== null && lastTc === 0) {
      v = lastTarget;
    } else {
      v = ev.curVal;
    }
    if (ev.op === 'value') {
      v = ev.target;
      lastT = ev.startTime;
      lastTarget = ev.target;
      lastTc = 0;
    } else {
      lastT = ev.startTime;
      lastTarget = ev.target;
      lastTc = ev.tc;
    }
  }
  if (lastT !== null && t >= lastT) {
    v = lastTc > 0 ? lastTarget + (v - lastTarget) * Math.exp(-(t - lastT) / lastTc) : lastTarget;
  }
  return v;
}

async function waitGains(t, pred, label) {
  await t.page.waitForFunction(
    (fnSrc) => {
      const fn = new Function('g', `return (${fnSrc})(g);`);
      return fn(window.__game.audioState().gains);
    },
    pred.toString(),
    { timeout: 3000 },
  ).catch(() => { throw new Error('timed out waiting for gains: ' + label); });
}

// Render an exact PCM comparison of PRESETS.click through OfflineAudioContext with
// the recorded master/sfxIn setTargetAtTime automation vs steady state.
async function renderUnmuteClickPcm(page, { mTc, sTc, clickOffsetS, mStart = 0, sStart = 0, volume = 0.7 }) {
  return page.evaluate(async ({ mTc, sTc, clickOffsetS, mStart, sStart, volume }) => {
    const rate = 44100;
    const dur = 0.2;
    const MASTER_K = 0.5, SFX_LEVEL = 2.2, CLIP_FROM = 0.75, CLIP_TOP = 0.92;
    const curve = new Float32Array(4097);
    const span = CLIP_TOP - CLIP_FROM;
    for (let i = 0; i < 4097; i++) {
      const x = (i / 4096) * 2 - 1, v = Math.abs(x);
      curve[i] = Math.sign(x) * (v <= CLIP_FROM ? v : CLIP_FROM + span * Math.tanh((v - CLIP_FROM) / span));
    }
    const buildPeak = async (ramped) => {
      const oc = new OfflineAudioContext(2, Math.round(rate * dur), rate);
      const m = oc.createGain();
      const s = oc.createGain();
      const clip = oc.createWaveShaper();
      clip.curve = curve;
      clip.oversample = '4x';
      m.connect(clip);
      clip.connect(oc.destination);
      s.connect(m);
      // Room taps (200 Hz HP -> 90/140 ms @ 0.16) matching src/js/audio.js:chain()
      const hp1 = oc.createBiquadFilter(), hp2 = oc.createBiquadFilter();
      for (const hp of [hp1, hp2]) { hp.type = 'highpass'; hp.frequency.value = 200; hp.Q.value = 0; }
      s.connect(hp1); hp1.connect(hp2);
      for (const ms of [90, 140]) {
        const d = oc.createDelay(0.5); d.delayTime.value = ms / 1000;
        const dg = oc.createGain(); dg.gain.value = 0.16;
        hp2.connect(d); d.connect(dg); dg.connect(m);
      }
      const mTarget = volume * MASTER_K;
      if (ramped) {
        m.gain.setValueAtTime(mStart, 0);
        s.gain.setValueAtTime(sStart, 0);
        m.gain.setTargetAtTime(mTarget, 0, mTc);
        s.gain.setTargetAtTime(SFX_LEVEL, 0, sTc);
      } else {
        m.gain.setValueAtTime(mTarget, 0);
        s.gain.setValueAtTime(SFX_LEVEL, 0);
      }
      // Deterministic PRESETS.click (sine 760->560 Hz a=0.005 d=0.03 v=0.12*1.22 + bp noise d=0.028 v=0.1*1.22)
      const t0 = ramped ? clickOffsetS : 0;
      const trim = 1.22;
      const osc = oc.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, t0);
      osc.frequency.exponentialRampToValueAtTime(560, t0 + 0.035);
      const og = oc.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.12 * trim, t0 + 0.005);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.035);
      osc.connect(og); og.connect(s);
      osc.start(t0); osc.stop(t0 + 0.085);

      const nBuf = oc.createBuffer(1, rate, rate);
      const nd = nBuf.getChannelData(0);
      let st = 0x12345678;
      for (let i = 0; i < nd.length; i++) {
        st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
        nd[i] = (st / 0x100000000) * 2 - 1;
      }
      const ns = oc.createBufferSource();
      ns.buffer = nBuf; ns.loop = true;
      const fl = oc.createBiquadFilter();
      fl.type = 'bandpass'; fl.frequency.setValueAtTime(2200, t0); fl.Q.value = 1.5;
      const ng = oc.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.exponentialRampToValueAtTime(0.1 * trim, t0 + 0.028 * 0.2);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);
      ns.connect(fl); fl.connect(ng); ng.connect(s);
      ns.start(t0, 0.25); ns.stop(t0 + 0.078);

      const buf = await oc.startRendering();
      let peak = 0;
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
      }
      return +peak.toFixed(5);
    };
    const steady = await buildPeak(false);
    const unmute = await buildPeak(true);
    return { steady, unmute, ratio: +(unmute / steady).toFixed(4), dbDiff: +(20 * Math.log10(unmute / steady)).toFixed(2) };
  }, { mTc, sTc, clickOffsetS, mStart, sStart, volume });
}

export const tests = [
  {
    name: 'W6-S5-04 unmute_click_matches_normal_click_level: #btn-sound, Settings Sound: On, and Effects: On deliver crisp unmute click within 3 dB of steady state while Volume slider keeps 20 ms glide',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.addInitScript(installAudioGainProbe);
      await t.reload();

      // Unlock AudioContext on first gesture.
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
      await t.game('setState', { settings: { sound: true, effects: true, music: false, ambience: false, volume: 0.7, motion: 'reduced', seenCoach: true } });
      await waitGains(t, (g) => Math.abs(g.master - 0.35) < 0.01 && Math.abs(g.sfx - 2.2) < 0.02, 'steady default gains');

      const resetProbe = () => page.evaluate(() => {
        window.__w12b02AudioProbe.events.length = 0;
        window.__w12b02AudioProbe.starts.length = 0;
      });
      const readProbe = () => page.evaluate(() => ({
        events: window.__w12b02AudioProbe.events.slice(),
        starts: window.__w12b02AudioProbe.starts.slice(),
        gains: window.__game.audioState().gains,
      }));

      // ---- Flow A: Mute via #btn-sound, wait for full silence, then unmute via #btn-sound ----
      await page.locator('#btn-sound').click();
      await waitGains(t, (g) => g.master < 0.001 && g.sfx < 0.001, 'muted via #btn-sound');

      await page.waitForTimeout(100); // clear DEFAULT_GAP (80 ms)
      await resetProbe();
      const playedBeforeA = (await t.state()).audio.played;
      await page.locator('#btn-sound').click();
      await waitFor(t, (s) => s.audio.played > playedBeforeA, 2000, 'unmute click logged');
      const snapA = await readProbe();
      const mEvA = snapA.events.find((e) => e.role === 'master' && e.target > 0.3);
      const sEvA = snapA.events.find((e) => e.role === 'sfxIn' && e.target > 2);
      const clickStartA = snapA.starts.find((s) => s.kind === 'osc');
      t.expect(!!mEvA && !!sEvA && !!clickStartA, `Flow A (#btn-sound): captured ramp + click start: ${JSON.stringify(snapA)}`);
      t.expect(mEvA.op === 'target' && mEvA.tc >= 0.002, `Flow A: master uses smooth setTargetAtTime (tc=${mEvA.tc}s, zero hard jump)`);
      t.expect(sEvA.op === 'target' && sEvA.tc >= 0.002, `Flow A: sfxIn uses smooth setTargetAtTime (tc=${sEvA.tc}s, zero hard jump)`);

      const attackAtA = clickStartA.when + CLICK_ATTACK_S;
      const mAtPeakA = evalRoleAt(snapA.events, 'master', 0, attackAtA);
      const sAtPeakA = evalRoleAt(snapA.events, 'sfxIn', 0, attackAtA);
      const prodRatioA = (mAtPeakA * sAtPeakA) / STEADY_PROD;
      const clickOffsetA = Math.max(0, clickStartA.when - mEvA.startTime);
      const pcmA = await renderUnmuteClickPcm(page, { mTc: mEvA.tc, sTc: sEvA.tc, clickOffsetS: clickOffsetA, volume: 0.7 });
      const pcmFullA = await renderUnmuteClickPcm(page, { mTc: mEvA.tc, sTc: sEvA.tc, clickOffsetS: clickOffsetA, volume: 1.0 });
      t.log('Flow A (#btn-sound): ' + JSON.stringify({ mTc: mEvA.tc, sTc: sEvA.tc, clickOffsetMs: +(clickOffsetA * 1000).toFixed(2), mAtPeakA: +mAtPeakA.toFixed(4), sAtPeakA: +sAtPeakA.toFixed(4), prodRatioA: +prodRatioA.toFixed(4), pcmA, pcmFullA }));

      t.expect(prodRatioA >= 0.7, `Flow A (#btn-sound): master*sfxIn ratio at click attack peak >= 0.70 (got ${prodRatioA.toFixed(4)}, ${(20 * Math.log10(Math.max(1e-6, prodRatioA))).toFixed(2)} dB)`);
      t.expect(pcmA.ratio >= 0.707, `Flow A (#btn-sound): PCM click peak within 3 dB of steady state (${pcmA.unmute} vs ${pcmA.steady}, ${pcmA.dbDiff} dB)`);
      t.expect(pcmA.unmute >= 0.097 && pcmA.unmute <= 0.135, `Flow A (#btn-sound): unmute click peak in steady default band (${pcmA.unmute})`);
      t.expect(pcmFullA.unmute < 0.92, `Flow A (#btn-sound): full-volume unmute click stays below clipping (${pcmFullA.unmute} < 0.92)`);

      // Verify audio.log does NOT leak internal timing options on the unmute click.
      const lastCueA = (await t.state()).audio.log.at(-1);
      t.equal(lastCueA, { name: 'click' }, 'Flow A: audio.log keeps clean { name: "click" } entry');

      // ---- Flow B: Settings -> Sound: Off -> wait -> Sound: On ----
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open');
      await page.locator('#scene-settings [data-act="set"][data-arg="sound=false"]').click();
      await waitGains(t, (g) => g.master < 0.001 && g.sfx < 0.001, 'muted in Settings');

      await page.waitForTimeout(100);
      await resetProbe();
      const playedBeforeB = (await t.state()).audio.played;
      await page.locator('#scene-settings [data-act="set"][data-arg="sound=true"]').click();
      await waitFor(t, (s) => s.audio.played > playedBeforeB, 2000, 'Settings Sound: On click logged');
      const snapB = await readProbe();
      const mEvB = snapB.events.find((e) => e.role === 'master' && e.target > 0.3);
      const sEvB = snapB.events.find((e) => e.role === 'sfxIn' && e.target > 2);
      const clickStartB = snapB.starts.find((s) => s.kind === 'osc');
      t.expect(!!mEvB && !!sEvB && !!clickStartB, `Flow B (Settings Sound: On): captured ramp + click start`);
      const prodRatioB = (evalRoleAt(snapB.events, 'master', 0, clickStartB.when + CLICK_ATTACK_S) * evalRoleAt(snapB.events, 'sfxIn', 0, clickStartB.when + CLICK_ATTACK_S)) / STEADY_PROD;
      t.log('Flow B (Settings Sound: On): ' + JSON.stringify({ mTc: mEvB.tc, sTc: sEvB.tc, prodRatioB: +prodRatioB.toFixed(4) }));
      t.expect(prodRatioB >= 0.7, `Flow B (Settings Sound: On): master*sfxIn ratio at click attack peak >= 0.70 (got ${prodRatioB.toFixed(4)})`);

      // ---- Flow C: Settings -> Sound effects: Off -> wait -> Sound effects: On ----
      await page.locator('#scene-settings [data-act="set"][data-arg="effects=false"]').click();
      await waitGains(t, (g) => g.sfx < 0.001 && g.master > 0.3, 'effects off in Settings');

      await page.waitForTimeout(100);
      await resetProbe();
      const playedBeforeC = (await t.state()).audio.played;
      await page.locator('#scene-settings [data-act="set"][data-arg="effects=true"]').click();
      await waitFor(t, (s) => s.audio.played > playedBeforeC, 2000, 'Settings Effects: On click logged');
      const snapC = await readProbe();
      const sEvC = snapC.events.find((e) => e.role === 'sfxIn' && e.target > 2);
      const clickStartC = snapC.starts.find((s) => s.kind === 'osc');
      t.expect(!!sEvC && !!clickStartC, `Flow C (Settings Effects: On): captured ramp + click start`);
      const prodRatioC = (STEADY_MASTER * evalRoleAt(snapC.events, 'sfxIn', 0, clickStartC.when + CLICK_ATTACK_S)) / STEADY_PROD;
      t.log('Flow C (Settings Effects: On): ' + JSON.stringify({ sTc: sEvC.tc, prodRatioC: +prodRatioC.toFixed(4) }));
      t.expect(prodRatioC >= 0.7, `Flow C (Settings Effects: On): master*sfxIn ratio at click attack peak >= 0.70 (got ${prodRatioC.toFixed(4)})`);

      // ---- Flow D: Volume slider drag & mute fade preserve GAIN_GLIDE = 0.02 s ----
      await waitGains(t, (g) => Math.abs(g.master - 0.35) < 0.01 && Math.abs(g.sfx - 2.2) < 0.02, 'steady before volume drag');
      await page.waitForTimeout(30); // past any unmute wait window
      await resetProbe();
      await page.locator('#scene-settings [data-setting="volume"]').evaluate((el) => {
        el.value = '40';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const snapVol = await readProbe();
      const volEv = snapVol.events.find((e) => e.role === 'master');
      t.expect(!!volEv && volEv.op === 'target' && Math.abs(volEv.tc - 0.02) < 0.0005,
        `Flow D (Volume slider drag): retains GAIN_GLIDE = 0.02 s (got ${JSON.stringify(volEv)})`);

      await resetProbe();
      await page.locator('#btn-sound').click(); // mute
      const snapMute = await readProbe();
      const muteEv = snapMute.events.find((e) => e.role === 'master' && e.target === 0);
      t.expect(!!muteEv && muteEv.op === 'target' && Math.abs(muteEv.tc - 0.02) < 0.0005,
        `Flow D (Mute fade): retains GAIN_GLIDE = 0.02 s (got ${JSON.stringify(muteEv)})`);
    },
  },
];
