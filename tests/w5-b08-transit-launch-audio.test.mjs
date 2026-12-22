// WF-7 Wave 5 Batch W5-B08 regression tests for W6-S5-03:
// Special transit audio cues (summitReturn/descent, thermal/steam, coldSpring/ripple,
// trolley, express, warp) fire once at visual departure (t <= 50 ms, phase < 0.25) in
// Full motion with zero duplicate on landing/skip, emit once in Reduced motion, while
// multi-step walk footsteps stay anchored to grounded contact (onHop).
import { soloGame, H1, H2, waitFor } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];

async function cuesSince(t, playedBefore) {
  const s = await t.state();
  const delta = Math.min(s.audio.played - playedBefore, s.audio.log.length);
  return delta > 0 ? s.audio.log.slice(-delta).map((c) => c.name) : [];
}

async function finishFlight(t) {
  let s = await t.state();
  for (let i = 0; i < 80 && s.trail.phase === 'moving'; i++) s = await step(t, 20);
  return s;
}

export const tests = [
  {
    name: 'W6-S5-03 special_transit_cue_fires_at_departure: all 6 TRANSIT_CUE kinds fire once at departure (<=50ms) in Full and once in Reduced, while walk hops stay grounded',
    viewports: ['desktop'],
    initScript: controlledFrames,
    async run(t) {
      await t.page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      for (const motion of ['full', 'reduced']) {
        await soloGame(t, {
          target: 4,
          seed: 515,
          players: [H1, H2],
          settings: { motion, seenCoach: true, passScreen: false, sound: true, effects: true, music: false, ambience: false, timer: 0 },
        });
        await step(t);

        const checkTransit = async (label, expectedCue, triggerFn) => {
          const before = (await t.state()).audio.played;
          await triggerFn();
          if (motion === 'full') {
            const earlySt = await step(t, 32); // t <= 50 ms, well before phase >= 0.25
            t.equal(earlySt.trail.phase, 'moving', `${motion} ${label}: still in flight at 32ms`);
            const earlyCues = await cuesSince(t, before);
            t.equal(
              earlyCues.filter((n) => n === expectedCue).length,
              1,
              `${motion} ${label}: '${expectedCue}' fires once at departure (<=32ms), got ${JSON.stringify(earlyCues)}`,
            );
            await finishFlight(t);
            const finalCues = await cuesSince(t, before);
            t.equal(
              finalCues.filter((n) => n === expectedCue).length,
              1,
              `${motion} ${label}: no duplicate '${expectedCue}' on arrival, got ${JSON.stringify(finalCues)}`,
            );
          } else {
            await step(t);
            const finalCues = await cuesSince(t, before);
            t.equal(
              finalCues.filter((n) => n === expectedCue).length,
              1,
              `${motion} ${label}: emits exactly one '${expectedCue}' in Reduced motion, got ${JSON.stringify(finalCues)}`,
            );
          }
        };

        // 1. summitReturn (69 -> 6): 'descent'
        await t.game('setState', {
          question: null,
          trail: { phase: 'roll', turn: 0, players: [{ node: 68, stamps: STAMPS_4, tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await t.game('act', 'roll', 1);
        await step(t);
        await press(t, 'choose', 69);
        await t.game('act', 'finishAnim');
        await step(t);
        await press(t, 'proceed');
        await t.game('act', 'answer', 'wrong');
        await step(t);
        await checkTransit('summitReturn', 'descent', () => t.game('act', 'continue'));

        // 2. thermal (3 -> 30): 'steam'
        await t.game('setState', {
          question: null,
          trail: { phase: 'vent', turn: 0, pending: { to: 30 }, players: [{ node: 3, stamps: [], tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await checkTransit('thermal', 'steam', () => t.game('act', 'vent', true));

        // 3. coldSpring (13 -> 47): 'ripple'
        await t.game('setState', {
          question: null,
          trail: { phase: 'vent', turn: 0, pending: { to: 47 }, players: [{ node: 13, stamps: [], tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await checkTransit('coldSpring', 'ripple', () => t.game('act', 'vent', true));

        // 4. trolley (0 -> next trolley stop): 'trolley'
        const trolleyTo = (await t.state()).board.trolleys.find((id) => id !== 0);
        await t.game('setState', {
          question: null,
          trail: { phase: 'roll', turn: 0, players: [{ node: 0, stamps: [], tickets: 10 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await checkTransit('trolley', 'trolley', () => t.game('act', 'trolley', trolleyTo));

        // 5. express (0 -> nearest unstamped landmark): 'express'
        await t.game('setState', {
          question: null,
          trail: { phase: 'roll', turn: 0, players: [{ node: 0, stamps: [], tickets: 8, lap: 0 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await checkTransit('express', 'express', () => t.game('act', 'express'));

        // 6. warp (0 -> History landmark): 'warp'
        const histNode = (await t.state()).board.landmarks['History'];
        await t.game('setState', {
          question: null,
          trail: { phase: 'warp', turn: 0, pending: { kind: 'warp', options: [histNode] }, players: [{ node: 0, stamps: [], tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] },
        });
        await step(t);
        await checkTransit('warp', 'warp', () => t.game('act', 'warp', histNode));

        // 7. Walk footsteps remain anchored to grounded contact (onHop), NOT departure (Full motion only).
        if (motion === 'full') {
          await t.game('setState', {
            question: null,
            trail: { phase: 'roll', turn: 0, players: [{ node: 0, stamps: [], tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] },
          });
          await step(t);
          await t.game('act', 'roll', 2);
          await step(t);
          const dest2 = (await t.state()).trail.dests[0];
          const walkBefore = (await t.state()).audio.played;
          await press(t, 'choose', dest2);
          await step(t, 32);
          const walkEarly = await cuesSince(t, walkBefore);
          t.equal(walkEarly.filter((n) => n === 'hop').length, 0, `walk hop waits for grounded contact (not departure): ${JSON.stringify(walkEarly)}`);
          await finishFlight(t);
          const walkFinal = await cuesSince(t, walkBefore);
          t.expect(walkFinal.filter((n) => n === 'hop').length >= 1, `walk emits grounded hop cues on arrival: ${JSON.stringify(walkFinal)}`);
        }
      }
    },
  },
];
