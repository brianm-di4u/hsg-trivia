import { soloGame, moveTo, phase } from './helpers.mjs';

// Use real Web Audio nodes and control only the timing of resume.
function traceContext() {
  const base = window.AudioContext;
  window.AudioContext = class extends base {
    constructor() {
      super();
      window.live = this;
      this.addEventListener('statechange', () => trace.states.push(this.state));
    }
    resume() {
      if (!window.delayResume) return super.resume();
      return new Promise(resolve => {
        window.releaseAudio = async () => {
          window.delayResume = false;
          await super.resume();
          resolve();
        };
      });
    }
  };
  window.trace = { states: [], starts: [] };
  const pitch = new WeakMap(), set = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime = function(f, when) {
    pitch.set(this, f);
    return set.call(this, f, when);
  };
  for (const proto of [OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
    const start = proto.start;
    proto.start = function(when, ...args) {
      if (this.context === window.live) trace.starts.push({ when, f: pitch.get(this.frequency), state: live.state });
      return start.call(this, when, ...args);
    };
  }
}
async function visibility(t, value) {
  await t.page.evaluate(hidden => {
    Object.defineProperties(document, {
      hidden: { configurable: true, value: hidden },
      visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
}

const trials = [1, 6, 'win'].flatMap(n => ['running', 'late', 'mute', 'hide'].map(mode => [n, mode]));
trials.push([1, 'expired'], [6, 'menu'], [6, 'effects']);
export const tests = trials.map(([n, mode]) => ({
  name: 'W1-B06 resume ' + n + ' ' + mode,
  initScript: traceContext,
  async run(t) {
    const victory = n === 'win', cue = victory ? 'win' : 'gauge';
    const gesture = async () => {
      if (t.viewport !== 'mobile') return t.page.keyboard.press('Shift');
      // A neutral touch target dispatches the document unlock without hitting Menu.
      await t.page.evaluate(() => {
        const pad = document.body.appendChild(document.createElement('div'));
        pad.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:auto';
        pad.addEventListener('click', () => pad.remove());
      });
      await t.page.touchscreen.tap(120, 180);
    };
    await gesture();
    await soloGame(t, { settings: { music: false, ambience: false, motion: 'reduced' } });
    await t.page.waitForFunction(() => window.live?.state === 'running');
    if (victory) {
      const tower = (await t.state()).board.tower;
      await t.game('setState', { trail: { players: [{ stamps: ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports'] }] } });
      await moveTo(t, tower - 1, 1, tower);
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
    }
    if (mode !== 'running') {
      await t.page.evaluate(async () => { window.delayResume = true; await live.suspend(); });
      await gesture();
      await t.page.waitForFunction(() => !!window.releaseAudio);
    }
    await t.page.evaluate(() => { trace.starts = []; });
    const first = (await t.state()).audio.log.length;
    if (victory) await t.game('act', 'continue');
    else await t.game('act', 'roll', n);
    const committed = await t.state();
    t.equal(victory ? committed.trail.winner : committed.trail.roll, victory ? 0 : n, 'action commits before settlement');
    if (mode !== 'running') t.equal((await t.game('audioState')).pending, cue, 'one cue awaits unlock');
    if (mode === 'expired') await t.game('setState', { trail: { phase: 'moving' } });
    if (mode === 'menu') await t.game('act', 'ui', 'menu');
    if (mode === 'mute' || mode === 'effects') {
      const key = mode === 'mute' ? 'sound' : 'effects';
      await t.game('setState', { settings: { [key]: false } });
      await t.game('setState', { settings: { [key]: true } });
    }
    const hidden = mode === 'hide' || mode === 'menu';
    if (hidden) await visibility(t, true);
    if (mode !== 'running') await t.page.evaluate(() => releaseAudio());
    if (hidden) await t.page.waitForFunction(() => live.state === 'suspended');
    const trace = await t.page.evaluate(() => ({ ...window.trace, info: __game.audioState() }));
    const after = await t.state(), log = after.audio.log.slice(first);
    t.log(JSON.stringify({ n, mode, log, trace, phase: after.trail.phase, roll: after.trail.roll, winner: after.trail.winner }));
    t.equal(trace.info.pending, null, 'pending cleared');
    if (mode !== 'expired') t.equal(after.trail, committed.trail, 'resume never replays the action');
    if (mode === 'running' || mode === 'late') {
      t.equal(log.filter(x => x.name === cue), [victory ? { name: cue, tier: 2 } : { name: cue, n }], 'exact options once');
      const oscillators = trace.starts.filter(x => x.f);
      // The live control can earn a separate six-oscillator achievement before victory.
      const notes = victory && log[0]?.name === 'achieve' ? oscillators.slice(6) : oscillators;
      t.equal(notes.length, victory ? 21 : n + 5, 'exact oscillator count');
      t.expect(trace.starts.every(x => x.state === 'running'), 'only running starts');
      const note = (i, time, hz) => {
        const x = notes[i];
        t.expect(x && Math.abs(x.when - notes[0].when - time) < 0.000001 && Math.abs(x.f / hz - 1) < 0.013, 'onset and pitch ' + i);
      };
      if (victory) {
        [1, 2.76, 5.4].forEach((k, i) => note(15 + i, 0.62, 1046.5 * k));
        [261.63, 329.63, 392].forEach((hz, i) => note(18 + i, 0.6, hz));
      } else {
        for (let i = 0; i < n + 2; i++) note(i, i * 0.08, 500 + i * 60);
        note(n + 2, (n + 2) * 0.08, 440 * 2 ** ((n - 1) / 6));
      }
    } else {
      t.equal(trace.starts, [], 'no obsolete attacks');
      if (hidden) {
        t.equal(trace.info.gains.master, 0, 'hidden bus silent');
        await visibility(t, false);
        await t.page.waitForFunction(() => live.state === 'running');
        if (mode === 'menu') {
          t.expect((await t.game('audioState')).held, 'menu still held');
          await t.game('cue', 'page', { at: 0.02 });
          t.equal((await t.state()).audio.log.slice(first), [{ name: 'page', at: 0.02 }], 'fresh menu cue once');
        }
        t.expect(!(await t.state()).audio.log.slice(first).some(x => x.name === cue), 'no replay on return');
      }
    }
  },
}));
