import { soloGame, H1 } from './helpers.mjs';
import { controlledFrames, press, step, shot } from './w1-b03-frames.mjs';

const stamps = ['History', 'Sports', 'People', 'Food & Culture'];
const reduce = (t, on) => t.page.emulateMedia({ reducedMotion: on ? 'reduce' : 'no-preference' });
async function route(t, from, roll, to, marks = []) {
  await t.game('setState', { asked: [], trail: { players: [{ node: from, stamps: marks, tickets: 6 }] } });
  await t.game('act', 'roll', roll);
  await step(t);
  const target = to ?? (await t.state()).trail.dests[0];
  await press(t, 'choose', target);
  return target;
}
const pose = s => s.ui.motion.poses[s.trail.players[0].id];
async function trace(t, label) {
  const s = await t.state();
  const css = await t.page.evaluate(() => [document.getAnimations().map(a => a.animationName),
    window.pulses, document.querySelector('.ans.burst') && getComputedStyle(document.querySelector('.ans.burst'), '::before').content]);
  t.log(JSON.stringify([label, s.settings.motion, s.ui.reduced, s.trail.phase, s.trail.players[0].node, s.ui.motion, css, s.audio.log.slice(-5)]));
  return css;
}
async function painted(t, label) {
  t.expect(!await t.game('isIdle'), label + ' awaits paint');
  const before = await t.state();
  const s = await step(t);
  t.equal(s.ui.draws, before.ui.draws + 1, label + ' draws next frame');
  t.equal(s.ui.motion.dirty, false, 'draw acknowledged');
  t.log(JSON.stringify([label, s.trail.phase, s.ui.draws, s.ui.motion, await t.game('isIdle')]));
  return s;
}
export const tests = [
  {
    name: 'W1-B03 settled Tower and return paint before idle',
    initScript: controlledFrames,
    async run(t) {
      await soloGame(t, { target: 4, settings: { motion: 'reduced', seenCoach: true } });
      await t.page.waitForFunction(() => !__game.getState().art.pending);
      await step(t);
      await route(t, 68, 1, 69, stamps);
      const summit = await painted(t, 'summit');
      t.equal(summit.trail.phase, 'summit', 'Summit prompt');
      await shot(t, 'summit');
      await press(t, 'proceed');
      await t.game('act', 'answer', 'wrong');
      await press(t, 'proceed');
      const returned = await painted(t, 'return');
      t.equal([returned.trail.players[0].node, returned.trail.round], [6, 2], 'one return');
      await shot(t, 'returned');
      t.equal((await step(t)).ui.draws, returned.ui.draws, 'back to idle cadence');
      await route(t, 4, 1, 5);
      await painted(t, 'landmark');
      await t.game('act', 'answer', 'correct');
      t.equal((await painted(t, 'stamp')).trail.players[0].stamps.length, 1, 'one mark');
      await t.page.evaluate(() => {
        const canvas = document.querySelector('#board');
        for (const event of ['contextlost', 'contextrestored']) canvas.dispatchEvent(new Event(event));
      });
      await t.page.waitForFunction(() => __game.canvasLoss().recoveries > 0);
      await painted(t, 'context restore');
      await press(t, 'proceed');
      await t.game('act', 'ui', 'zoom');
      await painted(t, 'camera');
      await t.game('act', 'roll', 1);
      await painted(t, 'preview');
      await t.page.locator('#panel .dest').last().focus();
      await painted(t, 'new preview');
    },
  },
  {
    name: 'W1-B03 live motion during walk and stamp, both overrides',
    initScript: controlledFrames,
    async run(t) {
      await reduce(t, false);
      await soloGame(t, { settings: { motion: 'auto', seenCoach: true, timer: 10 } });
      const end = await route(t, 0, 6);
      await step(t, 50); await step(t, 50);
      t.expect(pose(await t.state()).lift > 0, 'in flight');
      await trace(t, 'flight');
      await reduce(t, true);
      await t.page.waitForFunction(() => __game.getState().ui.reduced, null, { timeout: 2500 });
      const landed = await step(t);
      await trace(t, 'settled');
      t.equal([landed.trail.players[0].node, landed.ui.motion.animations, landed.ui.motion.particles, pose(landed).lift], [end, 0, 0, 0], 'one static landing');
      t.equal(landed.audio.log.filter(x => x.name === 'hop').length, 1, 'only the endpoint sounds');
      for (const [motion, os, reduced] of [['full', true, false], ['auto', false, false], ['reduced', false, true], ['auto', true, true]]) {
        await reduce(t, os);
        await soloGame(t, { settings: { motion, seenCoach: true, timer: 10 } });
        await route(t, 4, 1, 5);
        await t.game('act', 'finishAnim');
        const start = await step(t);
        const style = selector => t.page.locator(selector).evaluate(el => getComputedStyle(el).animationName);
        t.equal(start.ui.reduced, reduced, 'effective motion');
        t.equal(await style('.qart'), reduced ? 'none' : 'qreveal', 'reveal policy');
        await press(t, 'lifeline');
        t.equal(await style('.qart'), 'none', 'advice does not replay');
        await press(t, 'answer', start.question.correctIndex);
        t.equal(await style('.slam .stampimg'), reduced ? 'none' : 'slam', 'press policy');
        await trace(t, 'press');
        if (motion === 'auto' && !os) {
          await reduce(t, true);
          await t.page.waitForFunction(() => __game.getState().ui.reduced);
          await step(t);
          const [, pulses, rays] = await trace(t, 'switch during stamp');
          t.equal([rays, pulses.at(-1), (await t.state()).ui.motion.particles], ['none', 0, 0], 'rays, haptic and burst retire');
          await shot(t, 'static-stamp');
        }
        t.equal((await t.state()).trail.players[0].stamps.length, 1, 'single stamp');
      }
    },
  },
  ...[1, 6].map(n => ({
    name: 'W1-B03 grounded return with ' + n + ' seats',
    initScript: controlledFrames, url: n === 1 ? 'index.html' : 'index.html?art=0',
    async run(t) {
      await soloGame(t, { target: 4, players: Array(n).fill(H1), settings: { motion: 'full', seenCoach: true } });
      await route(t, 68, 1, 69, stamps);
      await t.game('act', 'finishAnim');
      await press(t, 'proceed');
      await t.game('act', 'answer', 'wrong');
      const miss = await step(t, 50);
      t.expect(pose(miss).lift === 0 && Math.abs(pose(miss).lean) <= 0.22, 'planted miss');
      await t.game('act', 'continue');
      const samples = [];
      let s = await t.state();
      while (s.trail.phase === 'moving' && samples.length < 20) {
        s = await step(t, 50);
        const { lift, sq, lean } = pose(s);
        samples.push([lift, sq, lean, s.ui.motion.animations, s.ui.motion.rings]);
        t.expect(lift >= 0 && (lift === 0 || sq <= 0) && Math.abs(lean) <= 0.22 && s.ui.motion.animations <= 1, 'one grounded pose');
        if (samples.length === 7) await shot(t, 'air-' + n);
      }
      t.log(JSON.stringify(samples));
      t.expect(samples.some(v => v[0] > 40), 'airborne return');
      t.equal([s.trail.players[0].node, s.trail.players[0].tickets, s.ui.motion.animations], [6, 5, 0], 'one descent');
      await shot(t, 'rest-' + n);
    },
  })),
];
