import { soloGame, H1, H2 } from './helpers.mjs';
import { controlledFrames, press, step, shot } from './w1-b03-frames.mjs';

async function hide(t, hidden) {
  await t.page.evaluate(value => {
    Object.defineProperties(document, {
      visibilityState: { configurable: true, value: value ? 'hidden' : 'visible' },
      hidden: { configurable: true, value },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
const menu = (t, name, arg) => t.game('act', 'ui', name, arg);
const record = async (t, label) => {
  const s = await t.state();
  t.log(JSON.stringify([label, s.ui.held, s.ui.frames, s.ui.waits, s.ui.rng, s.trail?.phase,
    s.trail?.players[0].tickets, s.question?.timeLeft, s.ui.motion, s.audio.log.slice(-4), await t.game('audioState')]));
  return s;
};
const start = async t => {
  await soloGame(t, { settings: { seenCoach: true, timer: 10, motion: 'full' } });
  await step(t);
  await t.game('act', 'roll', 6);
  const target = (await t.state()).trail.dests[0];
  await press(t, 'choose', target);
  await step(t, 50); await step(t, 50);
  return target;
};
export const tests = [
  {
    name: 'W1-B03 crossing holds retain one endpoint or retire it',
    initScript: controlledFrames,
    async run(t) {
      const target = await start(t);
      const before = await record(t, 'moving');
      await menu(t, 'menu');
      const a = await step(t, 500);
      t.equal(a.ui.motion?.poses, before.ui.motion?.poses, 'pose freezes at entry');
      await hide(t, true); await step(t, 9000); await hide(t, false);
      await step(t, 9000);
      await menu(t, 'goto', 'settings');
      await t.game('setState', { settings: { motion: 'reduced' } });
      const still = await step(t, 500);
      t.equal(still.trail.phase, 'moving', 'detour owns move');
      await record(t, 'held');
      t.expect(still.ui.held && !still.ui.motion.animations && !still.ui.motion.particles, 'no active decoration');
      await menu(t, 'back');
      const done = await step(t, 500);
      t.equal(done.trail.players[0].node, target, 'final release');
      await record(t, 'released');
      t.equal(done.audio.log.filter(x => x.name === 'hop').length, 1, 'only final contact');
      await shot(t, 'held-release');
      await start(t);
      await menu(t, 'restart');
      await step(t, 500);
      t.expect((await t.state()).ui.held, 'confirmation blocks');
      await menu(t, 'confirm-no');
      await t.page.evaluate(() => window.dispatchEvent(new Event('error')));
      const crash = await step(t, 500);
      t.expect(crash.ui.held && crash.trail.phase === 'moving', 'crash blocks');
      await menu(t, 'crash-quit');
      await step(t, 500);
      await soloGame(t);
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, 0, 'no orphan arrival');
    },
  },
  {
    name: 'W1-B03 low allowance across ten nested holds and pagehide',
    initScript: controlledFrames,
    async run(t) {
      await soloGame(t, { settings: { seenCoach: true, timer: 10, motion: 'reduced' } });
      await t.game('setState', { trail: { players: [{ node: 4 }] } });
      await t.game('act', 'roll', 1);
      await press(t, 'choose', 5);
      await step(t);
      await t.game('setState', { question: { timeLeft: 0.8 } });
      for (let i = 0; i < 10; i++) {
        await menu(t, i % 2 ? 'passport' : 'menu');
        await hide(t, true);
        const snap = () => t.page.evaluate(() => localStorage.getItem('hs-trivia-v1'));
        const atHide = await snap();
        await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        t.equal(await snap(), atHide, 'one checkpoint');
        await step(t, 7000);
        if (i % 2) await menu(t, 'close-modal');
        await t.page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
        await hide(t, false);
        if (!(i % 2)) { await step(t, 3000); await menu(t, 'close-modal'); }
        const s = await step(t, 6000);
        t.equal(s.question.timeLeft, 0.8, 'no return debit ' + i);
      }
      await t.game('act', 'hostHold', true);
      await step(t, 500);
      await t.game('act', 'hostHold', false);
      await step(t, 500);
      t.equal((await record(t, 'released')).question.timeLeft, 0.8, 'host release');
      await step(t, 500);
      const end = await step(t, 500);
      t.equal([end.question.chosen, end.trail.players[0].answered], [-1, 1], 'only active time charged');
    },
  },
  {
    name: 'W1-B03 same AI plan after repeated Passport, confirmation and Help',
    initScript: controlledFrames,
    async run(t) {
      await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 100; });
      const play = async held => {
        await t.game('scene', 'title');
        await t.game('newGame', { seed: 1, players: [{ kind: 'ai', level: 'medium' }, H1] });
        await step(t);
        const initial = await record(t, 'AI');
        if (held) {
          await menu(t, 'restart');
          const frozen = await record(t, 'confirm');
          await hide(t, true); await step(t, 5000); await hide(t, false);
          await step(t, 5000);
          t.equal((await t.state()).ui.waits, frozen.ui.waits, 'residual wait frozen');
          await menu(t, 'confirm-no');
          for (let i = 0; i < 10; i++) {
            await menu(t, 'passport');
            await step(t, 500);
            await menu(t, 'close-modal');
            await menu(t, 'goto', 'help');
            await step(t, 500);
            await menu(t, 'back');
          }
          const end = await record(t, 'AI release');
          t.equal(end.ui.rng, initial.ui.rng, 'same decision draw');
          t.equal(end.ui.waits.length, 1, 'single reserved action');
          t.expect(end.ui.waits[0] <= frozen.ui.waits[0], 'no reset of residual wait');
        }
        await t.page.keyboard.press('x');
        const s = await record(t, 'AI beat');
        t.expect(s.trail.phase !== 'roll', 'beat consumed');
        return [s.trail.phase, s.trail.roll, s.trail.players[0].tickets, s.ui.rng];
      };
      t.equal(await play(true), await play(false), 'same plan and cost as control');
    },
  },
  {
    name: 'W1-B03 delayed unlock retains options and parks obsolete loops',
    initScript: controlledFrames,
    async run(t) {
      await t.page.evaluate(() => {
        window.sources = { started: 0, suspended: 0, stopped: 0, unplugged: 0, intervals: new Set() };
        const original = AudioContext.prototype.resume;
        window.deferAudio = () => {
          AudioContext.prototype.resume = function() {
            return new Promise(resolve => { window.releaseAudio = () => {
              AudioContext.prototype.resume = original;
              return original.call(this).then(resolve);
            }; });
          };
        };
        const base = window.AudioContext;
        window.AudioContext = class extends base {
          constructor() { super(); window.live = this; this.suspend(); }
        };
        for (const proto of [AudioBufferSourceNode.prototype, OscillatorNode.prototype]) {
          for (const [key, label] of [['start', 'started'], ['stop', 'stopped'], ['disconnect', 'unplugged']]) {
            const method = proto[key];
            proto[key] = function(...args) {
              if (this.context === window.live) {
                sources[label]++;
                if (key === 'start' && this.context.state !== 'running') sources.suspended++;
              }
              return method.apply(this, args);
            };
          }
        }
        const start = window.setInterval, clear = window.clearInterval;
        window.setInterval = (f, ms, ...args) => {
          const id = start(f, ms, ...args); if (ms === 25) sources.intervals.add(id); return id;
        };
        window.clearInterval = id => { sources.intervals.delete(id); clear(id); };
        deferAudio();
      });
      await t.page.mouse.click(2, 2);
      await t.page.waitForFunction(() => live.state === 'suspended');
      await t.page.keyboard.press('Shift');
      await t.game('cue', 'gauge', { n: 1, at: 0.12 });
      await t.page.evaluate(() => releaseAudio());
      await t.page.waitForFunction(() => __game.getState().audio.log.some(x => x.name === 'gauge'), null, { timeout: 2500 });
      t.equal((await t.state()).audio.log.find(x => x.name === 'gauge'), { name: 'gauge', n: 1, at: 0.12 }, 'deferred roll preserves options');
      await step(t);
      await soloGame(t);
      await step(t);
      await menu(t, 'menu');
      const stats = () => t.page.evaluate(() => ({ ...sources, intervals: sources.intervals.size, ...__game.audioState() }));
      const parked = await stats();
      t.log(JSON.stringify(parked));
      t.expect(!parked.intervals && !parked.retiring && parked.unplugged > 0, 'retire and park');
      await menu(t, 'close-modal');
      await t.page.evaluate(async () => { deferAudio(); await live.suspend(); });
      await t.page.keyboard.press('Shift');
      await t.game('cue', 'win', { tier: 3, at: 0.2 });
      await hide(t, true);
      await t.page.evaluate(() => releaseAudio());
      await t.page.waitForFunction(() => live.state === 'suspended', null, { timeout: 2500 });
      await hide(t, false);
      await t.page.waitForFunction(() => live.state === 'running');
      const end = await stats();
      t.log(JSON.stringify(end));
      t.equal([end.intervals, end.suspended, (await t.state()).audio.log.some(x => x.name === 'win')], [1, 0, false], 'one scheduler, no hidden or stale source');
    },
  },
  {
    name: 'W1-B03 Final Lap bell with busy stamp at full volume',
    initScript: controlledFrames,
    async run(t) {
      await soloGame(t, { players: [H1, H2], target: 4, settings: { motion: 'reduced', volume: 1 } });
      await t.game('setState', { trail: { players: [{ node: 4, stamps: ['History', 'Sports', 'People'] }] } });
      await t.game('act', 'roll', 1);
      await press(t, 'choose', 5);
      await press(t, 'answer', (await t.state()).question.correctIndex);
      const final = await record(t, 'Final Lap');
      t.expect(final.trail.lapBell && final.audio.log.some(x => x.name === 'bell'), 'real Final Lap reached');
      for (const key of ['busy', 'final-lap']) {
        const stats = await t.game('audioRender', key, 8, false, 1);
        t.log(key, JSON.stringify(stats));
        t.expect(stats.peak > 0 && stats.peak < 0.95, 'bounded peak and zero clipping ' + key);
      }
    },
  },
];
