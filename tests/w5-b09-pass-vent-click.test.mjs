// WF-7 Wave 5 Batch W5-B09 regression tests for W6-S5-05:
// Hot-seat Pass confirmation and solo Vent/Cold Spring 'Stay here' both return true on valid transitions
// so ACTIONS.pass and ACTIONS.vent append one 'click' cue to audio.log.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const H2 = { name: 'Sam', kind: 'human' };

export const tests = [
  {
    name: 'W6-S5-05 pass_and_solo_vent_stay_emit_click: Pass handoff and solo Vent Stay here transition cleanly and log one click cue each',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      // --- Part 1: Two-human hot-seat game with passScreen enabled at phase 'pass' ---
      await t.seed(509);
      await t.game('setState', {
        settings: { sound: true, effects: true, music: false, ambience: false, timer: 0, motion: 'reduced', seenCoach: true, passScreen: true },
      });
      await t.game('newGame', { mode: 'trail', players: [H1, H2], target: 4, seed: 509 });
      await phase(t, 'pass');
      await page.waitForSelector('[data-act="pass"]', { timeout: 3000 });
      await page.waitForTimeout(100); // clear DEFAULT_GAP (80 ms)

      const beforePass = (await t.state()).audio.log.length;
      await page.locator('[data-act="pass"]').click();
      await phase(t, 'roll');
      const afterPassLog = (await t.state()).audio.log.slice(beforePass);
      t.equal(
        afterPassLog.filter((c) => c.name === 'click').length,
        1,
        'clicking Pass confirmation logs exactly one click cue: ' + JSON.stringify(afterPassLog.map((c) => c.name)),
      );

      // --- Part 2: Solo Trail Game at thermal Steam Vent ('Stay here') ---
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 510,
        settings: { sound: true, effects: true, music: false, ambience: false, timer: 0, motion: 'reduced', seenCoach: true, passScreen: false },
      });
      await t.game('setState', {
        trail: {
          phase: 'vent',
          roll: null,
          dests: [],
          pending: { kind: 'vent', to: 44, cold: false },
          players: [{ node: 10, stamps: [], tickets: 4 }],
        },
      });
      await phase(t, 'vent');
      await page.waitForSelector('[data-act="vent"][data-arg="0"]', { timeout: 3000 });
      await page.waitForTimeout(100);

      const beforeVentStay = (await t.state()).audio.log.length;
      await page.locator('[data-act="vent"][data-arg="0"]').click();
      await phase(t, 'roll');
      const afterVentStay = (await t.state()).audio.log.slice(beforeVentStay);
      t.equal(
        afterVentStay.filter((c) => c.name === 'click').length,
        1,
        'clicking Stay here at a solo Steam Vent logs exactly one click cue: ' + JSON.stringify(afterVentStay.map((c) => c.name)),
      );

      // --- Part 3: Solo Trail Game at Cold Spring ('Stay here') ---
      await t.game('setState', {
        trail: {
          phase: 'vent',
          roll: null,
          dests: [],
          pending: { kind: 'vent', to: 47, cold: true },
          players: [{ node: 13, stamps: [], tickets: 4 }],
        },
      });
      await phase(t, 'vent');
      await page.waitForSelector('[data-act="vent"][data-arg="0"]', { timeout: 3000 });
      await page.waitForTimeout(100);

      const beforeColdStay = (await t.state()).audio.log.length;
      await page.locator('[data-act="vent"][data-arg="0"]').click();
      await phase(t, 'roll');
      const afterColdStay = (await t.state()).audio.log.slice(beforeColdStay);
      t.equal(
        afterColdStay.filter((c) => c.name === 'click').length,
        1,
        'clicking Stay here at a solo Cold Spring logs exactly one click cue: ' + JSON.stringify(afterColdStay.map((c) => c.name)),
      );

      // --- Part 4: Negative control — riding a solo Steam Vent plays steam (not click) ---
      await t.game('setState', {
        trail: {
          phase: 'vent',
          roll: null,
          dests: [],
          pending: { kind: 'vent', to: 44, cold: false },
          players: [{ node: 10, stamps: [], tickets: 4 }],
        },
      });
      await phase(t, 'vent');
      await page.waitForSelector('[data-act="vent"][data-arg="1"]', { timeout: 3000 });
      await page.waitForTimeout(100);

      const beforeRide = (await t.state()).audio.log.length;
      await page.locator('[data-act="vent"][data-arg="1"]').click();
      await phase(t, 'roll');
      const afterRide = (await t.state()).audio.log.slice(beforeRide);
      t.equal(afterRide.filter((c) => c.name === 'click').length, 0, 'riding a solo vent does not add a spurious click cue');
      t.equal(afterRide.filter((c) => c.name === 'steam').length, 1, 'riding a solo steam vent still plays steam cue');
    },
  },
];
