// WebAudio synth with named presets (ideas from ZzFX and jsfxr, SAMPLES.md #2–3; our own code).
// Every sound is oscillators and filtered noise with a short envelope; no audio files.
// Three layers share one master bus and a soft clip: cues (sfx), music and ambience. Music and ambience are scored in
// music.js and played by the engine in audiokit.js; they follow the master Sound switch as well as their own.
import { makeAudioKit, measureAudio } from './audiokit.js';
import { SCORES, SCENES } from './music.js';
import { makeRng, hash32 } from './util.js';

// Levels, in one place. MASTER_K turns the Volume slider (0..1) into gain; SFX_LEVEL, MUSIC_LEVEL and AMB_LEVEL set how
// the three layers sit against each other (cues loudest, music under them, ambience under the music).
const MASTER_K = 0.5, SFX_LEVEL = 2.2, MUSIC_LEVEL = 1.2, AMB_LEVEL = 1.4, DEFAULT_VOLUME = 0.7;
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic: a hop walks up it and a run of right answers climbs

let ac = null, master = null, sfxIn = null, noiseBuf = null, kit = null, cueBase = 0, trim = 1;
const opts = { on: true, volume: DEFAULT_VOLUME, effects: true, music: true, ambience: true, softSteam: false };
export const audioStats = { played: 0, log: [], noiseStarts: [], ctx: false, get noiseSeconds() { return noiseBuf ? noiseBuf.duration : 0; }, get state() { return ac ? ac.state : 'none'; } };

// S5-19: the noise every hop, gavel and steam cue is cut from. It is NOISE_SECONDS long (was 1 s) and each cue starts at a random place in the first
// NOISE_SECONDS - 1 of it (was 0 to 0.9 s), so the grain of two repeats differs more and a 0.9 s steam sweep does not use nearly the whole buffer.
// It stays white noise: a softer (pink) fill would change the colour and level of every noise cue, which needs listening, and is left to the owner's ears.
const NOISE_SECONDS = 3;
const makeNoise = (c, rng = Math.random) => {
  const b = c.createBuffer(1, Math.round(c.sampleRate * NOISE_SECONDS), c.sampleRate);
  const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rng() * 2 - 1;
  return b;
};
// A soft clip ends the chain: straight up to CLIP_FROM, then curving towards CLIP_TOP, so nothing passes 0.92 however loud the
// volume or the pile of cues (a landmark answer's right-answer cue and stamp thud struck together reached 1.05 at full volume).
// Everything under 0.75 is untouched, so normal default-volume playback stays linear with clean headroom.
const CLIP_FROM = 0.75, CLIP_TOP = 0.92;
const SOFT_CLIP = (() => {
  const n = 4097, curve = new Float32Array(n), span = CLIP_TOP - CLIP_FROM;
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, v = Math.abs(x); curve[i] = Math.sign(x) * (v <= CLIP_FROM ? v : CLIP_FROM + span * Math.tanh((v - CLIP_FROM) / span)); }
  return curve;
})();
// master gain, the soft clip, the destination; cues enter at sfxIn, which also feeds two quiet echo taps
// through a 200 Hz high-pass so dry low impacts (stamp, gavel, steam) keep their weight without muddy low reflections.
// Routing master directly into SOFT_CLIP avoids DynamicsCompressorNode cold-start attenuation at t = 0 (W6-S5-06).
const ROOM_HP_HZ = 200;
function chain(c, dest, volume, room = {}) {
  const m = c.createGain(); m.gain.value = volume * MASTER_K;
  const clip = c.createWaveShaper(); clip.curve = SOFT_CLIP; clip.oversample = '4x';
  m.connect(clip); clip.connect(dest);
  const s = c.createGain(); s.gain.value = SFX_LEVEL;
  if (room.dry !== false) s.connect(m);
  if (room.wet !== false) {
    const hpHz = room.hp === undefined ? ROOM_HP_HZ : room.hp;
    let wetSrc = s;
    if (hpHz > 0) {
      const hp1 = c.createBiquadFilter(), hp2 = c.createBiquadFilter();
      for (const hp of [hp1, hp2]) { hp.type = 'highpass'; hp.frequency.value = hpHz; hp.Q.value = 0; }
      s.connect(hp1); hp1.connect(hp2);
      wetSrc = hp2;
    }
    for (const ms of [90, 140]) { const d = c.createDelay(0.5); d.delayTime.value = ms / 1000; const g = c.createGain(); g.gain.value = 0.16; wetSrc.connect(d); d.connect(g); g.connect(m); }
  }
  return { master: m, sfxIn: s };
}

function ensure() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ac = new AC();
    ({ master, sfxIn } = chain(ac, ac.destination, opts.volume));
    applyGains(true);
    noiseBuf = makeNoise(ac);
    kit = makeAudioKit(ac, master, { seed: (Date.now() & 0xffffff) | 1, music: MUSIC_LEVEL, ambience: AMB_LEVEL });
    syncHold();
    ac.onstatechange = () => {
      if (hiddenNow()) return parkHidden();
      if (ac.state === 'running') return reconcileResume();
      const keep = resuming ? pending : null;
      cancelResultCadence({ notify: true });
      cancelCues({ immediate: true });
      if (keep) pending = keep;
      syncHold();
      if (ac.state !== 'closed' && !paused && !hostHold && opts.on) unlockAudio();
    };
    audioStats.ctx = true;
    applyLayers();
  } catch (e) { ac = null; kit = null; }
  return ac;
}

// The master and the cue bus follow the Sound switch, the Sound effects switch and the Volume slider. They glide (about 20 ms) rather than jump,
// so a slider drag does not zipper and a cue already sounding (a win chord, a steam sweep) goes quiet when sound is turned off.
const GAIN_GLIDE = 0.02, UNMUTE_GLIDE = 0.002, UNMUTE_WAIT = 0.008;
let gainReadyAt = 0;
function applyGains(now, fast = false) {
  if (!ac || !master) return;
  const m = opts.on && !hiddenNow() ? opts.volume * MASTER_K : 0, s = opts.on && opts.effects ? SFX_LEVEL : 0;
  if (now) { master.gain.value = m; sfxIn.gain.value = s; gainReadyAt = 0; return; }
  const t = ac.currentTime;
  if (!m) gainReadyAt = 0;
  else if (fast) gainReadyAt = t + UNMUTE_WAIT;
  const g = m && (fast || t < gainReadyAt) ? UNMUTE_GLIDE : GAIN_GLIDE;
  master.gain.setTargetAtTime(m, t, g); sfxIn.gain.setTargetAtTime(s, t, g);
}

// ---- music and ambience: what the game asks for, and what the settings allow ----
// Result cadence durations (ms): hold title music until the earned ending contour finishes.
// Tier 2 win has a long pad running from 0.6 s + 0.45 s attack + 2.1 s decay = 3.15 s.
export const RESULT_CADENCE_MS = { consolation: 950, win0: 2050, win1: 2050, win2: 3250 };
export const RESULT_OUTGOING_FADE = 0.35;
const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
// W6-S5-06: Daytime bird spots attenuate smoothly through Dusk and silence at grade >= 0.7 (matching sky flock fade).
export const dayLevelFromNight = (night = 0) => {
  const g = clamp01(night);
  return g >= 0.7 ? 0 : +((0.7 - g) / 0.7).toFixed(4);
};
let want = { music: null, ambience: null, wind: 0, night: 0, tension: 0, clock: 0, clockRem: 0 };
let resultCadence = null, resultCadenceSeq = 0, resultCadenceCb = null;
export function onResultCadenceEnd(fn) { resultCadenceCb = typeof fn === 'function' ? fn : null; }
export function activeResultCadence() {
  if (!resultCadence) return null;
  const { scene, kind, tier, ambience, wind, ms, endsAt } = resultCadence;
  return { scene, kind, tier, ambience, wind, ms, remainingMs: Math.max(0, Math.round(endsAt - performance.now())) };
}
export function cancelResultCadence({ releaseDuck = true, notify = false } = {}) {
  const had = !!resultCadence;
  if (resultCadence) {
    clearTimeout(resultCadence.timer);
    resultCadence = null;
  }
  if (releaseDuck && kit?.music.cancelDuck) kit.music.cancelDuck('result', { futureOnly: false });
  if (had && notify) resultCadenceCb?.();
  return had;
}
const cadenceMs = (kind, tier) => RESULT_CADENCE_MS[kind === 'consolation' ? 'consolation' : tier >= 2 ? 'win2' : tier >= 1 ? 'win1' : 'win0'];
export function beginResultCadence({ scene, kind = 'win', tier = 0, ambience = null, wind = 0 } = {}) {
  cancelResultCadence({ releaseDuck: false });
  if (!scene || !opts.on || !opts.effects || hiddenNow() || paused || hostHold || !ac || (ac.state !== 'running' && !resuming)) return false;
  const ms = cadenceMs(kind, tier);
  const id = ++resultCadenceSeq;
  const startedAt = performance.now(), endsAt = startedAt + ms;
  const keepAmb = ambience || want.ambience || 'valley';
  if (kit && !kit.held && ac.state === 'running') {
    kit.music.stop(RESULT_OUTGOING_FADE);
    if (kit.retiring > 0 || (opts.on && opts.ambience && SCENES[keepAmb])) kit.start();
  }
  const timer = setTimeout(() => {
    if (!resultCadence || resultCadence.id !== id) return;
    resultCadence = null;
    resultCadenceCb?.();
  }, ms);
  resultCadence = { id, scene, kind, tier, ambience: keepAmb, wind, ms, startedAt, endsAt, timer };
  return true;
}
function syncLayerLevels() {
  if (!kit) return;
  kit.music.level(opts.on && opts.music ? MUSIC_LEVEL : 0);
  kit.amb.level(opts.on && opts.ambience ? AMB_LEVEL : 0);
}
function applyAmbParams() {
  if (!kit) return;
  const night = clamp01(want.night);
  kit.amb.set('wind', want.wind);
  kit.amb.set('night', night);
  kit.amb.set('day', dayLevelFromNight(night));
}
function applyLayers(stopFade = 0.6) {
  if (!kit || kit.held || !ac || ac.state !== 'running') return;
  syncLayerLevels();
  kit.music.setClock(!!want.clock, want.clock ? want.clockRem : 0);
  kit.music.intensity(want.tension); applyAmbParams();
  const ms = opts.on && opts.music && SCORES[want.music], as = opts.on && opts.ambience && SCENES[want.ambience];
  if (ms) kit.music.play(ms, { fade: 1.8 }); else kit.music.stop(stopFade);
  if (as) kit.amb.play(as, { fade: 3 }); else kit.amb.stop(1);
  if (ms || as || kit.retiring > 0) kit.start(); else kit.stop();
}
// The game says which piece and which place it is in; nothing sounds until the first gesture has made the context.
export function setSoundscape(next) {
  const { musicFade, ...rest } = next || {};
  const changed = ['music', 'ambience'].some((k) => rest[k] !== undefined && rest[k] !== want[k]);
  want = { ...want, ...rest };
  if (changed) applyLayers(typeof musicFade === 'number' ? musicFade : 0.6);
  else if (kit) { kit.music.setClock(!!want.clock, want.clock ? want.clockRem : 0); kit.music.intensity(want.tension); applyAmbParams(); }
}

export function setAudio({ on, volume, effects, music, ambience, softSteam }) {
  const prevOn = opts.on, prevFx = opts.effects;
  if (on !== undefined) opts.on = on;
  if (volume !== undefined) opts.volume = volume;
  for (const [k, v] of [['effects', effects], ['music', music], ['ambience', ambience]]) if (v !== undefined) opts[k] = v !== false;
  if (softSteam !== undefined) opts.softSteam = softSteam === true;
  let cadenceCleared = false;
  if (!opts.on || !opts.effects) {
    cadenceCleared = cancelResultCadence();
    cancelCues();
  }
  applyGains(false, (!prevOn && opts.on) || (!prevFx && opts.effects));
  syncHold();
  if (cadenceCleared) resultCadenceCb?.();
  if (opts.on && !hiddenNow() && ac && ac.state !== 'running') unlockAudio();
}

// Call from a user gesture (browsers keep audio suspended until then). resume() settles later than the gesture's own
// cue, so sfx() holds one cue (the latest) while a resume is pending and plays it when the context is running.
let resuming = null, pending = null;
let pageAway = false, held = typeof document !== 'undefined' && document.visibilityState === 'hidden', paused = false, hostHold = false;
const CUE_FADE_S = 0.012;
const liveCues = new Set();
const retiringCues = new Set();
const liveGauge = new Set();
const liveAnswer = new Set();
let activeCue = null, activeGroup = null, activeGaugeSeq = null, activeCueSet = liveCues;
function track(source, g, startAt, onEnd, set = activeCueSet) {
  if (set === liveCues && (source.context !== ac || typeof ac.startRendering === 'function')) return;
  const rec = { source, g, startAt };
  set.add(rec);
  if (set === liveCues) {
    source.onended = () => {
      liveCues.delete(rec);
      retiringCues.delete(rec);
      onEnd?.();
    };
  }
}
function retireGroup(set, tNow = ac ? ac.currentTime : 0) {
  if (!set.size) return;
  const rel = CUE_FADE_S;
  for (const v of set) {
    try {
      v.g.gain.cancelScheduledValues(tNow);
      if (v.startAt > tNow) {
        v.g.gain.setValueAtTime(0, tNow);
        for (const o of v.oscs) {
          try { o.stop(tNow); } catch (e) { /* already stopped */ }
          try { o.disconnect(); } catch (e) { /* already disconnected */ }
        }
      } else {
        v.g.gain.setValueAtTime(Math.max(0.0001, v.g.gain.value), tNow);
        v.g.gain.exponentialRampToValueAtTime(0.0001, tNow + rel);
        for (const o of v.oscs) {
          try { o.stop(tNow + rel + 0.005); } catch (e) { /* already stopped */ }
        }
      }
    } catch (e) { /* already retired */ }
  }
  set.clear();
}
export function cancelGauge(tNow = ac ? ac.currentTime : 0, set = liveGauge) {
  if (set === liveGauge && pending?.name === 'gauge') pending = null;
  if (!set.size) return;
  const rel = CUE_FADE_S;
  for (const seq of set) {
    try {
      seq.out.gain.cancelScheduledValues(tNow);
      seq.out.gain.setValueAtTime(Math.max(0.0001, seq.out.gain.value), tNow);
      seq.out.gain.exponentialRampToValueAtTime(0.0001, tNow + rel);
    } catch (e) { /* already retired */ }
    retireGroup(seq.voices, tNow);
  }
  set.clear();
}
export function cancelAnswerCues() {
  if (pending?.options?.group === 'answer') pending = null;
  retireGroup(liveAnswer);
  if (kit?.music.cancelDuck) kit.music.cancelDuck('answer', { futureOnly: true });
}
// On a visible running AudioContext, ramp already-started cue voices down over 12 ms while
// cancelling future-scheduled voices at tNow; hidden/suspended contexts cut immediately at 0 ms.
export function cancelCues({ immediate = false, tNow, set = liveCues } = {}) {
  const isLive = set === liveCues;
  if (isLive) {
    pending = null;
    liveGauge.clear();
    liveAnswer.clear();
    if (kit?.music.cancelDuck) {
      kit.music.cancelDuck('answer', { futureOnly: true });
      kit.music.cancelDuck('result', { futureOnly: false });
    }
  }
  const ctx = isLive ? ac : (set.values().next().value?.source?.context || null);
  const offline = !!ctx && typeof ctx.startRendering === 'function';
  const now = typeof tNow === 'number' ? tNow : (ctx ? ctx.currentTime : 0);
  const soft = !immediate && !!ctx && (offline || (ctx.state === 'running' && !hiddenNow()));
  if (isLive && !soft && retiringCues.size) {
    for (const rec of retiringCues) {
      try { rec.source.stop(); rec.source.disconnect(); } catch (e) { /* already retired */ }
    }
    retiringCues.clear();
  }
  const ramped = new Set();
  for (const rec of set) {
    try {
      if (!soft) {
        if (offline && typeof tNow === 'number') {
          if (rec.startAt > now) {
            if (rec.g && !ramped.has(rec.g)) {
              ramped.add(rec.g);
              rec.g.gain.cancelScheduledValues(0);
              rec.g.gain.setValueAtTime(0, 0);
            }
            try { rec.source.stop(rec.startAt); } catch (e) { /* already stopped */ }
          } else {
            try { rec.source.stop(now); } catch (e) { /* already stopped */ }
          }
        } else {
          rec.source.stop();
          rec.source.disconnect();
        }
      } else if (rec.startAt > now) {
        if (rec.g && !ramped.has(rec.g)) {
          ramped.add(rec.g);
          rec.g.gain.cancelScheduledValues(now);
          rec.g.gain.setValueAtTime(0, now);
        }
        try { rec.source.stop(now); } catch (e) { /* already stopped */ }
        try { rec.source.disconnect(); } catch (e) { /* already disconnected */ }
      } else {
        const rampFrom = Math.max(now, rec.startAt);
        if (rec.g && !ramped.has(rec.g)) {
          ramped.add(rec.g);
          const gp = rec.g.gain;
          if (rampFrom > 0 && typeof gp.cancelAndHoldAtTime === 'function') {
            gp.cancelAndHoldAtTime(rampFrom);
          } else {
            gp.cancelScheduledValues(rampFrom);
            gp.setValueAtTime(Math.max(0.0001, gp.value), rampFrom);
          }
          gp.exponentialRampToValueAtTime(0.0001, rampFrom + CUE_FADE_S);
        }
        try { rec.source.stop(rampFrom + CUE_FADE_S + 0.005); } catch (e) { /* already stopped */ }
        if (isLive) retiringCues.add(rec);
      }
    } catch (e) { /* already retired */ }
  }
  set.clear();
}
// State change may precede the resume promise. Consume the current event once,
// whichever notification arrives first. Never replay an action to recover audio.
function hiddenNow() { return held || (typeof document !== 'undefined' && document.visibilityState === 'hidden'); }
function reconcileResume() {
  if (hiddenNow()) return parkHidden();
  if (ac.state !== 'running') return;
  syncHold();
  const cue = pending;
  pending = null;
  if (cue && (!cue.current || cue.current())) sfx(cue.name, cue.options);
}
function parkHidden() {
  cancelResultCadence({ notify: true });
  cancelCues({ immediate: true });
  if (!ac) return;
  kit.hold({ immediate: true });
  // A suspended clock cannot finish a fade. Silence the bus before a late start.
  master.gain.cancelScheduledValues(ac.currentTime);
  master.gain.setValueAtTime(0, ac.currentTime);
  master.gain.value = 0; gainReadyAt = 0;
  if (ac.state === 'running') return ac.suspend().catch(() => {});
}
export function unlockAudio() {
  if (hiddenNow()) return Promise.resolve();
  const c = ensure(); if (!c || c.state === 'running') return Promise.resolve();
  if (!resuming) {
    resuming = c.resume().catch(() => {}).then(() => {
      resuming = null;
      if (c.state !== 'running') pending = null;
      return reconcileResume();
    });
  }
  return resuming;
}
function syncHold() {
  if (!kit) return;
  if (held || paused || hostHold || !opts.on || !ac || ac.state !== 'running') {
    return kit.hold({ immediate: held || !ac || ac.state !== 'running' });
  }
  syncLayerLevels();
  kit.release();
  applyLayers();
}
function visibility() {
  held = pageAway || document.visibilityState === 'hidden';
  if (held) {
    parkHidden();
  } else {
    applyGains();
    syncHold();
    if (ac && ac.state !== 'running' && opts.on) unlockAudio();
  }
}
export function setAudioPaused(on) {
  const next = !!on;
  if (paused === next) return;
  paused = next;
  if (next) { cancelResultCadence({ notify: true }); cancelCues(); }
  syncHold();
}
export function setAudioHostHold(on) {
  const next = !!on;
  if (hostHold === next) return;
  hostHold = next;
  if (next) { cancelResultCadence({ notify: true }); cancelCues(); }
  syncHold();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', () => { pageAway = true; visibility(); });
  window.addEventListener('pageshow', () => { pageAway = false; visibility(); });
}

// ---- cues ----
let cueRng = Math.random;
const rand = (a, b) => a + cueRng() * (b - a);
const dB = (x) => 10 ** (x / 20);
const panned = (pan, to) => { if (!pan || !ac.createStereoPanner) return to; const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.7, Math.min(0.7, pan)); p.connect(to); return p; };

// Every cue is varied a little each time it plays (10 to 30 cents of detune, up to 1.5 dB of gain, a random start in the
// noise buffer) so two repeats are never sample-identical. j: scales that variation (0 turns it off). pair: detune the body into two voices
// of that many cents. pan: -0.7..0.7, left to right.
function tone({ type = 'sine', f = 440, f2 = null, t = 0, a = 0.005, d = 0.15, v = 0.3, q = null, pan = 0, pair = 0, j = 1 }) {
  const now = cueBase + t;
  const k = 2 ** (rand(-20, 20) * j / 1200); f *= k; if (f2) f2 *= k; v *= trim * dB(rand(-1.5, 0) * j);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(v, now + a); g.gain.exponentialRampToValueAtTime(0.0001, now + a + d);
  let node = g;
  if (q) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = q; fl.connect(g); node = fl; }
  const dest = activeGaugeSeq ? activeGaugeSeq.out : sfxIn;
  g.connect(panned(pan, dest));
  const liveSet = activeGaugeSeq
    ? activeGaugeSeq.voices
    : (ac && typeof ac.startRendering !== 'function' && activeGroup === 'answer' ? liveAnswer : null);
  const oscs = [];
  const handle = liveSet ? { g, oscs, startAt: now } : null;
  if (handle) liveSet.add(handle);
  let remaining = pair ? 2 : 1;
  const done = handle ? () => { if (--remaining <= 0) liveSet.delete(handle); } : null;
  for (const c of pair ? [pair, -pair] : [0]) {
    const o = ac.createOscillator(); o.type = type; o.detune.value = c; o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + a + d);
    if (handle) oscs.push(o);
    o.connect(node); track(o, g, now, done); o.start(now); o.stop(now + a + d + 0.05);
  }
}

function noise({ t = 0, d = 0.3, v = 0.25, type = 'bandpass', f = 1200, f2 = null, qv = 1, pan = 0, j = 1 }) {
  const now = cueBase + t; v *= trim * dB(rand(-1.5 * j, 0));
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, now); fl.Q.value = qv;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, now + d);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(v, now + d * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, now + d);
  s.connect(fl); fl.connect(g); g.connect(panned(pan, sfxIn)); const at = rand(0, NOISE_SECONDS - 1);
  if (ac && typeof ac.startRendering !== 'function') { audioStats.noiseStarts.push(at); if (audioStats.noiseStarts.length > 40) audioStats.noiseStarts.shift(); }
  const liveSet = ac && typeof ac.startRendering !== 'function' && activeGroup === 'answer' ? liveAnswer : null;
  const handle = liveSet ? { g, oscs: [s], startAt: now } : null;
  if (handle) liveSet.add(handle);
  track(s, g, now, handle ? () => liveSet.delete(handle) : null); s.start(now, at); s.stop(now + d + 0.05);
}

// o: { i: step along a walk, pan: screen position -1..1, streak: right answers in a row, tier: 0 easy, 1 medium, 2 hard, n: the roll or the run,
//      k: pitch multiplier, at: seconds to wait before it sounds }
const PRESETS = {
  click: () => { tone({ type: 'sine', f: 760, f2: 560, a: 0.005, d: 0.03, v: 0.12 }); noise({ d: 0.028, v: 0.1, f: rand(2050, 2350), qv: 1.5 }); },
  // The steam gauge counts the roll: n + 2 ticks climb, then a held note settles at a pitch set by n (a 1 lands low, a 6 high) with a bell partial.
  gauge: (o) => {
    const n = Math.min(6, Math.max(1, o.n | 0 || 4)), w = rand(-0.3, 0.3), end = (n + 2) * 0.08, f = 440 * 2 ** ((n - 1) / 6);
    for (let i = 0; i < n + 2; i++) tone({ type: 'triangle', f: 500 + i * 60, t: i * 0.08, d: 0.04, v: 0.12, pan: w * (i / (n + 1)), j: 0.4 });
    tone({ type: 'triangle', f, t: end, d: 0.35, v: 0.08, pan: w, pair: 5 }); tone({ type: 'sine', f: f * 2.76, t: end, d: 0.22, v: 0.02, pan: w });
  },
  hop: (o) => {
    const i = o.i | 0, f = 261.63 * 2 ** ((PENTA[i % 5] + 12 * (Math.floor(i / 5) % 2)) / 12), pan = o.pan || 0;
    tone({ type: 'triangle', f, f2: f * 0.7, d: 0.09, v: 0.34, pan, pair: 6 }); tone({ type: 'sine', f: f * 2, f2: f * 1.4, d: 0.05, v: 0.06, pan });
    noise({ d: 0.05, v: 0.13, f: 2000, pan });
  },
  correct: (o) => {
    const k = 2 ** ((Math.min(7, Math.max(0, (o.streak || 1) - 1)) + 2 * Math.min(2, Math.max(0, o.tier | 0))) / 12), pan = rand(-0.2, 0.2); // a hard question rings up to four semitones above an easy one
    [523.25, 659.25, 783.99].forEach((f, i) => { tone({ type: 'triangle', f: f * k, t: i * 0.09, d: 0.32, v: 0.3, pan, pair: 6 }); tone({ type: 'sine', f: f * k * 2, t: i * 0.09, d: 0.5, v: 0.05, pan }); });
    tone({ type: 'sine', f: 1046.5 * k, t: 0.27, d: 0.5, v: 0.16, pan });
    for (const m of [1, 2, 3]) tone({ type: 'sine', f: 523.25 * k * m, d: 0.6, v: 0.16 / m, pan, j: 0.4 });
    noise({ d: 0.03, v: 0.12, type: 'highpass', f: 5000, pan });
  },
  wrong: () => {
    const pan = rand(-0.2, 0.2);
    tone({ type: 'sine', f: 311, t: 0, d: 0.22, v: 0.4, q: 900, pan, pair: 8 }); tone({ type: 'sine', f: 233, t: 0.16, d: 0.35, v: 0.4, q: 700, pan, pair: 8 });
    noise({ d: 0.1, v: 0.1, type: 'lowpass', f: 500, pan });
  },
  stamp: () => { tone({ type: 'sine', f: 140, f2: 60, d: 0.18, v: 0.6 }); noise({ d: 0.12, v: 0.3, type: 'lowpass', f: 900 }); noise({ t: 0.08, d: 0.25, v: 0.1, f: 3500, qv: 0.6 }); },
  // K-02: the Steam sound setting. 'Classic' (the default) is the band-passed sweep it always was. 'Softer' (o.soft) is a low-passed noise fill: no resonant peak, a slower
  // sweep that stays under 2.4 kHz, a longer swell; its trim is set so that its peak matches the classic one at the default volume and at full volume (measured in tests/council-w4b-a.test.mjs).
  steam: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.3, 0.3);
    if (o.soft) { trim *= STEAM_SOFT_TRIM; noise({ d: 1.1, v: 0.26, type: 'lowpass', f: 500, f2: 2200, qv: 0.3, pan }); return; }
    noise({ d: 0.9, v: 0.26, f: 600, f2: 4000, qv: 0.7, pan });
  },
  // Happy Hollow cold spring ride: cool water droplet + gentle splash ripple, distinct from thermal steam.
  ripple: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.25, 0.25);
    tone({ type: 'sine', f: 620, f2: 960, t: 0, a: 0.004, d: 0.14, v: 0.24, pan });
    tone({ type: 'sine', f: 840, f2: 1220, t: 0.09, a: 0.005, d: 0.18, v: 0.2, pan });
    noise({ t: 0.02, d: 0.26, v: 0.12, type: 'bandpass', f: 1500, f2: 850, qv: 1.8, pan });
  },
  coin: (o) => { const pan = rand(-0.2, 0.2), k = o.k || 1; tone({ type: 'square', f: 988 * k, d: 0.06, v: 0.12, q: 4000, pan }); tone({ type: 'square', f: 1319 * k, t: 0.06, d: 0.22, v: 0.12, q: 4000, pan }); },
  // Ticket debit: dry descending two-step punch + paper tear, distinct from rising coin earnings.
  debit: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.18, 0.18);
    tone({ type: 'triangle', f: 520, f2: 360, t: 0, a: 0.004, d: 0.06, v: 0.24, q: 1800, pan });
    tone({ type: 'triangle', f: 390, f2: 250, t: 0.055, a: 0.004, d: 0.095, v: 0.24, q: 1500, pan });
    noise({ t: 0.01, d: 0.055, v: 0.16, type: 'bandpass', f: 2400, f2: 1400, qv: 1.6, pan });
  },
  // Free Final Lap Express credit: airy paper pass + soft neutral chime (neither coin nor debit).
  pass: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.18, 0.18);
    noise({ t: 0, d: 0.09, v: 0.14, type: 'bandpass', f: 3000, f2: 4200, qv: 1.2, pan });
    tone({ type: 'sine', f: 659.25, t: 0.02, a: 0.006, d: 0.18, v: 0.22, pan, pair: 4 });
    tone({ type: 'triangle', f: 987.77, t: 0.02, a: 0.008, d: 0.14, v: 0.12, pan });
  },
  // Express arrival: brisk directed punch of air + crisp settle (distinct from trolley and thermal steam).
  express: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.25, 0.25);
    noise({ t: 0, d: 0.22, v: 0.18, type: 'bandpass', f: 1100, f2: 2600, qv: 1.1, pan });
    tone({ type: 'triangle', f: 440, f2: 330, t: 0.14, a: 0.005, d: 0.12, v: 0.24, q: 1400, pan });
  },
  // Summit miss return to Grand Promenade trailhead: descending wooden contact (no thermal steam).
  descent: (o) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.2, 0.2);
    tone({ type: 'triangle', f: 340, f2: 170, t: 0, a: 0.005, d: 0.15, v: 0.3, q: 1000, pan });
    tone({ type: 'sine', f: 196, f2: 140, t: 0.08, a: 0.004, d: 0.16, v: 0.26, pan });
    noise({ t: 0.08, d: 0.06, v: 0.14, type: 'lowpass', f: 900, pan });
  },
  // A run of right answers reaches 3 or 5: a quick rising chime (a fourth note for the 5) on top of the answer's own cue.
  streak: (o) => { const pan = rand(-0.2, 0.2); (o.n >= 5 ? [1046.5, 1318.5, 1568, 2093] : [1046.5, 1318.5, 1568]).forEach((f, i) => { tone({ type: 'sine', f, t: i * 0.07, d: 0.3, v: 0.22, pan }); tone({ type: 'triangle', f: f * 2.01, t: i * 0.07, d: 0.18, v: 0.05, pan, pair: 6 }); }); },
  // The turn passes to someone: one soft tick, a little higher when it is a person's turn.
  turn: (o) => { const f = o.me ? 880 : 660; tone({ type: 'sine', f, f2: f * 0.9, d: 0.05, v: 0.2 }); noise({ d: 0.02, v: 0.05, f: 2600, qv: 1.5 }); },
  // A question opens: two soft notes, a fourth apart and rising, brighter than the interface ticks (a person's turn only).
  ask: () => { const pan = rand(-0.15, 0.15); [[587.33, 0], [783.99, 0.1]].forEach(([f, t]) => { tone({ type: 'sine', f, t, d: 0.28, v: 0.24, pan }); tone({ type: 'triangle', f: f * 2, t, d: 0.12, v: 0.05, pan, pair: 6 }); }); },
  // A ticket chip set down on the Post Time wager: a short woody clack with a ceramic ring.
  chip: () => { const pan = rand(-0.2, 0.2); tone({ type: 'triangle', f: 330, f2: 200, d: 0.05, v: 0.4, pan }); tone({ type: 'sine', f: 1850, d: 0.12, v: 0.1, pan }); noise({ d: 0.03, v: 0.18, f: 1800, qv: 2, pan }); },
  bell: () => { [1, 2.76, 5.4].forEach((m, i) => tone({ type: 'sine', f: 660 * m, d: 0.9 - i * 0.25, v: 0.3 / (i + 1) })); tone({ type: 'sine', f: 660, t: 0.25, d: 0.7, v: 0.2 }); },
  trolley: (o = {}) => {
    const pan = o.pan !== undefined ? o.pan : rand(-0.4, 0.4);
    for (const at of [0, 0.22]) [1, 2.4, 4.1].forEach((m, i) => tone({ type: 'sine', f: 880 * m, t: at, d: 0.7 - i * 0.2, v: 0.28 / (i + 1), pan }));
    noise({ t: 0.3, d: 0.12, v: 0.12, type: 'lowpass', f: 1100, pan });
    tone({ type: 'triangle', f: 220, f2: 150, t: 0.32, a: 0.004, d: 0.08, v: 0.18, pan });
  },
  // Post Time: three short notes and a long one.
  bugle: () => { [[392, 0, 0.12], [523.25, 0.16, 0.12], [659.25, 0.32, 0.12], [783.99, 0.48, 0.55]].forEach(([f, t, d]) => { tone({ type: 'sawtooth', f, t, d, a: 0.02, v: 0.16, q: 2200, pair: 5 }); tone({ type: 'square', f: f * 0.5, t, d, a: 0.02, v: 0.06, q: 900 }); }); },
  warp: (o = {}) => { const pan = o.pan !== undefined ? o.pan : 0; tone({ type: 'sawtooth', f: 200, f2: 1200, d: 0.5, v: 0.14, q: 1800, pan }); tone({ type: 'sine', f: 1200, f2: 300, t: 0.45, d: 0.4, v: 0.2, pan }); },
  gavel: () => { noise({ d: 0.08, v: 0.5, type: 'lowpass', f: 700 }); tone({ type: 'sine', f: 180, f2: 90, d: 0.12, v: 0.6 }); },
  // The answer timer's tick, once a second under 5 s: it climbs a whole tone each second (o.sec is the seconds left, 5 down to 1).
  tick: (o) => { const f = 1500 * 2 ** ((5 - Math.min(5, Math.max(1, o.sec | 0 || 5))) * 2 / 12); tone({ type: 'sine', f, d: 0.06, v: 0.45 }); noise({ d: 0.02, v: 0.2, type: 'highpass', f: 4000 }); },
  // Time ran out: a buzzy two-step fall (sawtooth under a low-pass with a breath of noise), unlike the soft sine fall of a wrong answer.
  timeout: () => {
    const pan = rand(-0.2, 0.2);
    tone({ type: 'sawtooth', f: 330, f2: 220, d: 0.26, v: 0.3, q: 1300, pan, pair: 9 }); tone({ type: 'sawtooth', f: 247, f2: 123, t: 0.22, d: 0.42, v: 0.3, q: 1000, pan, pair: 9 });
    noise({ d: 0.5, v: 0.1, type: 'lowpass', f: 700, pan });
  },
  // The win fanfare in three tiers (S5-20): tier 0 (good) is the five rising notes and the chord, as it always was; tier 1 (great) adds a bass note under them;
  // tier 2 (perfect, and the Summit win) adds a bell tail and a pad of long soft notes that outlasts the chord.
  win: (o) => {
    const pan = rand(-0.15, 0.15), tier = Math.min(2, Math.max(0, o.tier | 0));
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ type: 'triangle', f, t: i * 0.12, d: 0.45, v: 0.3, pan, pair: 6 }));
    [523.25, 659.25, 783.99].forEach((f) => tone({ type: 'sine', f, t: 0.7, d: 1.2, v: 0.16, pan }));
    if (tier >= 1) { tone({ type: 'sine', f: 130.81, t: 0, d: 0.9, v: 0.26, pan, j: 0.4 }); tone({ type: 'sine', f: 196, t: 0.48, d: 1.1, v: 0.2, pan, j: 0.4 }); }
    if (tier >= 2) {
      [1, 2.76, 5.4].forEach((m, i) => tone({ type: 'sine', f: 1046.5 * m, t: 0.62, d: 1.5 - i * 0.4, v: 0.14 / (i + 1), pan }));
      [261.63, 329.63, 392].forEach((f) => tone({ type: 'sine', f, t: 0.6, a: 0.45, d: 2.1, v: 0.08, pan, j: 0.4 }));
    }
  },
  // A quiz result under 70 %: three soft notes falling, kinder than the paper rustle it replaces (S5-20).
  consolation: () => { const pan = rand(-0.15, 0.15); [[587.33, 0], [493.88, 0.16], [392, 0.32]].forEach(([f, t], i) => { tone({ type: 'sine', f, t, d: 0.5 - i * 0.06, v: 0.22, pan, pair: 5 }); tone({ type: 'triangle', f: f * 2, t, d: 0.18, v: 0.03, pan, pair: 6 }); }); },
  page: () => noise({ d: 0.18, v: 0.14, f: 3000, f2: 1500, qv: 0.5, pan: rand(-0.3, 0.3), j: 0.4 }),
  // Summit weather-vane spin: crisp brass pivot tick followed by a light metallic settle chime.
  vane: () => {
    const pan = rand(-0.15, 0.15);
    noise({ t: 0, d: 0.035, v: 0.16, type: 'bandpass', f: 3200, f2: 4600, qv: 2.2, pan });
    tone({ type: 'triangle', f: 1174.66, f2: 1046.5, t: 0, a: 0.003, d: 0.06, v: 0.2, pan });
    [1, 2.76, 5.4].forEach((m, i) => tone({ type: 'sine', f: 987.77 * m, t: 0.045, a: 0.004, d: 0.34 - i * 0.1, v: 0.22 / (i + 1), pan }));
  },
  // An achievement: a small two-note bell (a fifth apart) with a soft shimmer, short enough to sit on top of play.
  achieve: () => { const pan = rand(-0.15, 0.15); [[783.99, 0], [1174.66, 0.13]].forEach(([f, t]) => { tone({ type: 'sine', f, t, d: 0.7, v: 0.3, pan }); tone({ type: 'triangle', f: f * 2.01, t, d: 0.35, v: 0.07, pan, pair: 6 }); }); noise({ t: 0.13, d: 0.3, v: 0.05, type: 'highpass', f: 6000, pan }); },
};
// How loud each cue sits at the default volume: the preset's own shape is kept, this trims the whole cue so that the ones
// the player must notice peak near 0.3 (measured by audioRender) with clean headroom below the 0.75 soft-clip knee (W6-S5-06).
const STEAM_SOFT_TRIM = 1.29; // the softer steam's level against the classic one (the classic is 1); retuned for tighter median parity at default and full volume
const TRIM = { click: 1.22, hop: 0.65, correct: 0.7, wrong: 0.62, stamp: 0.76, steam: 3.4, ripple: 1.5, coin: 3.6, debit: 1.6, pass: 0.82, express: 1.6, descent: 1.4, bell: 0.85, trolley: 0.9, bugle: 1.2, warp: 1.95, gavel: 0.81, win: 0.85, consolation: 0.85, page: 2.65, vane: 1.55, gauge: 3.2, tick: 0.33, timeout: 0.8, streak: 1.5, turn: 0.95, ask: 1.65, chip: 1.28, achieve: 1.2 };
// Sample the clock once so a render quantum cannot stretch a delayed roll.
const play = (name, o, group = null, gaugeSet = liveGauge, cueSet = liveCues, wait = 0) => {
  trim = TRIM[name] || 1;
  const base = cueBase, prevCue = activeCue, prevGroup = activeGroup, prevGauge = activeGaugeSeq, prevCueSet = activeCueSet;
  activeCue = name; activeGroup = group; activeCueSet = cueSet;
  if (name === 'gauge') {
    const out = ac.createGain(); out.gain.value = 1; out.connect(sfxIn);
    activeGaugeSeq = { out, voices: new Set() };
    gaugeSet.add(activeGaugeSeq);
  } else {
    activeGaugeSeq = null;
  }
  cueBase += ac.currentTime + Math.max(o.at || 0, wait);
  try { PRESETS[name](o); } finally { trim = 1; cueBase = base; activeCue = prevCue; activeGroup = prevGroup; activeGaugeSeq = prevGauge; activeCueSet = prevCueSet; }
};
// The big cues the music steps back for.
const DUCKS = { correct: 6, wrong: 6, timeout: 6, win: 8, consolation: 6, stamp: 5 };

// A cue is not struck again within a short gap of its own last start: at the Fast AI speed the same long cue (a 0.9 s steam sweep, the
// arpeggio) would otherwise be laid on top of itself. A walk's hops come quicker than that, so they have a shorter gap.
// It is judged on the page's own clock, not the audio clock, which stands still while the context is slow to start.
const MIN_GAP = { hop: 40 }, DEFAULT_GAP = 80, lastAt = {};
export function sfx(name, o = {}, current) {
  if (hiddenNow() || hostHold || !opts.on || !opts.effects || !PRESETS[name]) return;
  if (paused && !['click', 'page', 'steam'].includes(name)) return;
  const c = ensure(); if (!c) return;
  pending = null; // a newer valid request supersedes the delayed event, even if already running
  if (c.state !== 'running') { if (name === 'gauge') cancelGauge(); if (resuming) pending = { name, options: { ...o }, current }; return; }
  const { gate, replace, group, ...rest } = o;
  const key = gate ? `${name}:${gate}` : name;
  const at = performance.now();
  if (!replace && at - (lastAt[key] === undefined ? -1 : lastAt[key]) < (MIN_GAP[name] || DEFAULT_GAP)) return;
  lastAt[key] = at;
  if (name === 'gauge') cancelGauge();
  const out = name === 'steam' && opts.softSteam ? { ...rest, soft: true } : rest;
  const wait = Math.max(0, gainReadyAt - c.currentTime);
  try { play(name, out, group || null, liveGauge, liveCues, wait); audioStats.played++; audioStats.log.push({ name, ...out }); if (audioStats.log.length > 40) audioStats.log.shift(); if (DUCKS[name] && kit) kit.music.duck(DUCKS[name], name === 'win' ? (out.tier >= 2 ? 2600 : 1600) : name === 'consolation' ? RESULT_CADENCE_MS.consolation : 700, Math.max(out.at || 0, wait), group || (name === 'win' || name === 'consolation' ? 'result' : null)); } catch (e) { /* audio must never break the game */ }
}
export const SOUND_NAMES = Object.keys(PRESETS);

// ---- test hooks: what pieces exist, and a render of one on its own ----
export const audioList = () => ({ music: Object.keys(SCORES), ambience: Object.keys(SCENES), cues: SOUND_NAMES });
export const audioInfo = () => ({
  scheduling: !!kit?.running, retiring: kit?.retiring || 0, pending: pending?.name || null,
  held: held || paused || hostHold, kitHeld: !!kit?.held,
  holds: { hidden: held, paused, host: hostHold, muted: !opts.on, interrupted: !!ac && ac.state !== 'running' },
  music: kit && kit.music.score ? Object.keys(SCORES).find((k) => SCORES[k] === kit.music.score) : null,
  ambience: kit && kit.amb.scene ? Object.keys(SCENES).find((k) => SCENES[k] === kit.amb.scene) : null,
  ambParams: kit?.amb.info ? kit.amb.info().params : { day: dayLevelFromNight(want.night), night: clamp01(want.night) },
  ambSpots: kit?.amb.info ? kit.amb.info().spots : {},
  gains: { master: master ? master.gain.value : null, sfx: sfxIn ? sfxIn.gain.value : null },
  musicBus: kit?.music.levels ? kit.music.levels() : null,
  cadence: activeResultCadence(),
  deadline: kit?.music.deadlineInfo ? kit.music.deadlineInfo() : null,
  levels: { on: opts.on, effects: opts.effects, music: opts.on && opts.music ? MUSIC_LEVEL : 0, ambience: opts.on && opts.ambience ? AMB_LEVEL : 0 },
  bars: kit && kit.music.info() ? kit.music.info().bars : 0, want: { ...want },
});
// Renders a piece ('board', ...), a scene ('row', ...), a cue ('cue:correct'), or all three at once ('mix') on an
// offline context at the shipped level (default volume), and measures it. Never touches the live audio or settings.
// volume: the Volume slider to render at (0..1; the default is the shipped one, 1 is the slider at its maximum). 'busy' is the
// loudest moment a landmark answer makes: the board piece, the Row bed, and a stamp struck with a right answer, a coin just after (the winning stamp's own win cue comes later, in 'mix').
// 'live-stamp' / 'live-stamp-reduced' render the real live question arrangement, Row bed, onset-aligned ducks, and staged verdict -> stamp -> coin -> Final Lap bell -> streak timeline.
// 'reroll-6-1' / 'reroll-1-1' render a committed paid reroll replacing an active gauge sequence through the live cancelGauge path.
// 'win-transition' renders the Summit win cadence: outgoing summit fades in 0.35 s under tier-2 win while mountain bed holds, then title enters after 3.25 s.
// o: the options the cue is played with ('cue:' pieces only; the default is a first right answer in the middle).
const offlineDrawSeq = new Map();
export function audioRender(name, seconds = 30, wantWav = false, volume = DEFAULT_VOLUME, o = { streak: 1, i: 2, pan: 0 }) {
  let renderSeed;
  if (o && typeof o.seed === 'number') {
    renderSeed = (o.seed >>> 0) || 1;
  } else {
    const rm = o && o._room ? `${o._room.dry}:${o._room.wet}:${o._room.hp}` : '';
    const vKey = `${name}|${o?.soft ? 's' : ''}|${o?.tier ?? ''}|${o?.n ?? ''}|${o?.sec ?? ''}|${rm}|${volume}`;
    const seq = (offlineDrawSeq.get(vKey) || 0) + 1;
    offlineDrawSeq.set(vKey, seq);
    renderSeed = ((hash32(name) ^ Math.imul(seq, 0x9e3779b1)) >>> 0) || 1;
  }
  const build = (oc, dest) => {
    const { master: m, sfxIn: s } = chain(oc, dest, volume, o && o._room ? o._room : {});
    const k = makeAudioKit(oc, m, { seed: 11, music: MUSIC_LEVEL, ambience: AMB_LEVEL });
    const offlineGauge = new Set();
    const offlineRng = makeRng(renderSeed).next;
    // A cue is built by the same preset code as in play: point it at the offline context and seeded PRNG, then restore live state.
    const cue = (n, at, co = {}, cueSet = liveCues) => {
      const live = { ac, sfxIn, noiseBuf, cueRng };
      ac = oc; sfxIn = s; cueRng = offlineRng; noiseBuf = makeNoise(oc, offlineRng); cueBase = at;
      try { play(n, co, null, offlineGauge, cueSet); }
      finally { ({ ac, sfxIn, noiseBuf, cueRng } = live); cueBase = 0; }
    };
    if (SCORES[name]) {
      if (o && typeof o.clock === 'boolean') k.music.setClock(o.clock, typeof o.clockRem === 'number' ? o.clockRem : null);
      if (o && typeof o.tension === 'number') k.music.intensity(o.tension);
      k.music.play(SCORES[name], { fade: 0.02, at: 0 });
      k.scheduleUntil(seconds);
      return () => ({ ...k.music.info(), deadline: k.music.deadlineInfo() });
    }
    if (SCENES[name]) {
      if (typeof o?.wind === 'number') k.amb.set('wind', o.wind, 0.01);
      if (typeof o?.night === 'number') {
        const n = clamp01(o.night);
        k.amb.set('night', n, 0.01);
        k.amb.set('day', dayLevelFromNight(n), 0.01);
      }
      k.amb.play(SCENES[name], { fade: 0.02, at: 0 });
      k.scheduleUntil(seconds);
      return () => ({
        scene: name,
        ...(typeof o?.wind === 'number' ? { wind: o.wind } : {}),
        ...(typeof o?.night === 'number' ? { night: clamp01(o.night), day: dayLevelFromNight(o.night) } : {}),
        spots: k.amb.info().spots,
      });
    }
    if (name === 'mix') { k.music.play(SCORES.board, { fade: 0.02, at: 0 }); k.amb.play(SCENES.row, { fade: 0.02, at: 0 }); k.scheduleUntil(seconds); cue('win', 5, { tier: 2 }); return () => k.music.info(); }
    if (name === 'busy' || name === 'final-lap') { k.music.play(SCORES.board, { fade: 0.02, at: 0 }); k.amb.play(SCENES.row, { fade: 0.02, at: 0 }); k.scheduleUntil(seconds); for (const n of ['stamp', 'correct']) cue(n, 5, { streak: 3, i: 2 }); if (name === 'final-lap') cue('bell', 5); cue('coin', 5.34); return () => k.music.info(); }
    if (name === 'live-stamp' || name === 'live-stamp-reduced') {
      const red = name === 'live-stamp-reduced';
      const stampAt = red ? 0.24 : 0.3025, coinAt = red ? 0.44 : 0.52, bellAt = red ? 0.62 : 0.72, streakAt = red ? 0.86 : 0.96;
      k.music.play(SCORES.question, { fade: 0.02, at: 0 }); k.amb.play(SCENES.row, { fade: 0.02, at: 0 }); k.scheduleUntil(seconds);
      cue('correct', 5, { streak: 5, tier: 2 }); k.music.duck(DUCKS.correct, 700, 5);
      cue('stamp', 5 + stampAt); k.music.duck(DUCKS.stamp, 700, 5 + stampAt);
      cue('coin', 5 + coinAt, { k: 2 ** (2 / 12) });
      cue('bell', 5 + bellAt);
      cue('streak', 5 + streakAt, { n: 5 });
      return () => ({ ...k.music.info(), timeline: { correct: 5, stamp: 5 + stampAt, coin: 5 + coinAt, bell: 5 + bellAt, streak: 5 + streakAt } });
    }
    if (name === 'win-transition') {
      const winAt = typeof o?.winAt === 'number' ? o.winAt : 2;
      const tier = typeof o?.tier === 'number' ? o.tier : 2;
      const kind = o?.kind === 'consolation' ? 'consolation' : 'win';
      const holdS = cadenceMs(kind, tier) / 1000;
      const titleAt = winAt + holdS;
      const fromScore = o?.from && SCORES[o.from] ? o.from : 'summit';
      const fromAmb = o?.amb && SCENES[o.amb] ? o.amb : 'mountain';
      if (typeof o?.wind === 'number') k.amb.set('wind', o.wind, 0.01);
      k.music.play(SCORES[fromScore], { fade: 0.02, at: 0 });
      k.amb.play(SCENES[fromAmb], { fade: 0.02, at: 0 });
      k.scheduleUntil(winAt);
      k.music.play(null, { at: winAt, fade: RESULT_OUTGOING_FADE });
      if (kind === 'consolation') { cue('consolation', winAt); k.music.duck(DUCKS.consolation, RESULT_CADENCE_MS.consolation, winAt, 'result'); }
      else { cue('win', winAt, { tier }); k.music.duck(DUCKS.win, tier >= 2 ? 2600 : 1600, winAt, 'result'); }
      if (titleAt < seconds) {
        k.music.play(SCORES.title, { at: titleAt, fade: 1.8 });
        k.amb.play(SCENES.valley, { at: titleAt, fade: 3 });
        k.scheduleUntil(seconds);
      }
      return () => ({ ...k.music.info(), winAt, titleAt: +titleAt.toFixed(3), outgoingFade: RESULT_OUTGOING_FADE, kind, tier });
    }
    if (name === 'reroll-6-1' || name === 'reroll-1-1') {
      const first = name === 'reroll-6-1' ? 6 : 1, cut = typeof o?.rerollAt === 'number' ? o.rerollAt : 0.3;
      cue('gauge', 0, { n: first });
      cancelGauge(cut, offlineGauge);
      cue('debit', cut, { cost: 1 });
      cue('gauge', cut, { n: 1 });
      return () => ({ first, replacement: 1, cut, settleAt: +(cut + 0.24).toFixed(3) });
    }
    if (name.startsWith('cue:') && PRESETS[name.slice(4)]) {
      const cueName = name.slice(4);
      if (typeof o?.cancelAt === 'number') {
        const offlineSet = new Set();
        cue(cueName, 0, o, offlineSet);
        cancelCues({ immediate: !!o.immediate, tNow: o.cancelAt, set: offlineSet });
        return () => ({ cue: cueName, cancelAt: o.cancelAt, immediate: !!o.immediate });
      }
      cue(cueName, 0, o);
      return () => ({ cue: cueName });
    }
    throw new Error('unknown audio piece: ' + name);
  };
  return measureAudio(build, seconds, { wav: wantWav });
}
