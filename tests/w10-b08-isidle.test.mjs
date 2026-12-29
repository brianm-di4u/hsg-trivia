// WF-7 Wave 10 Batch W10-B08 regression tests for W6-S6-01 (absorbs W6-S4-06):
// window.__game.isIdle() waits for unheld full-motion human choose ring fade (ringAlpha >= 1)
// and unheld Dusk glide settle (!duskGliding) while preserving DEST_DELAY_S = 0.25 / DEST_FADE_S = 0.15
// (LEGACY-CD-WF4-03), reduced-motion instant rings, and pause/modal/travelOffer hold safety.
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

export const tests = [
  {
    name: 'W6-S6-01 is_idle_waits_for_choose_rings_and_scrim & is_idle_waits_for_full_motion_choose_rings: full-motion human choose waits for rings=1 and scrim=0.14 while keeping pause/travelOffer/reduced safe',
    async run(t) {
      await soloGame(t, { seed: 11, settings: { motion: 'full', theme: 'light', seenCoach: true, sound: false, timer: 0 } });
      await t.waitForStable(5000);
      // Verify S1-09 timing curve stays verbatim (LEGACY-CD-WF4-03)
      const curve = await t.page.evaluate(() => [0, 0.2, 0.25, 0.325, 0.4].map((a) => window.__game.destAlpha(a)));
      t.equal([curve[0], curve[1], curve[2], curve[4]], [0, 0, 0, 1], 'DEST_DELAY_S=0.25 and DEST_FADE_S=0.15 endpoints preserved');
      t.expect(Math.abs(curve[3] - 0.5) < 1e-9, `DEST_FADE_S midpoint is 0.5 (got ${curve[3]})`);

      // Ensure revealAt/modalAt timers are well past their 760/1000 ms windows before rolling
      await t.page.waitForTimeout(1050);
      t.equal(await t.game('isIdle'), true, 'roll phase is idle before rolling');

      // Roll 4 and inspect immediately after first painted frame (dirty=false, ringFirst=0, rings<1)
      const mid = await t.page.evaluate(() => new Promise((resolve) => {
        const g = window.__game;
        g.act('roll', 4);
        const startDraws = g.getState().ui.draws;
        const poll = () => {
          const s = g.getState();
          if (s.ui.draws > startDraws && s.ui.ringFirst !== null && !s.ui.motion.dirty) {
            resolve({ idle: g.isIdle(), s });
          } else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      }));
      t.equal(mid.s.trail.phase, 'choose', 'entered choose phase');
      t.equal(mid.s.ui.ringFirst, 0, 'first drawn choose frame keeps ringFirst === 0 (S1-09)');
      t.expect(mid.s.ui.rings < 1, `rings still fading on first clean frame (${mid.s.ui.rings})`);
      t.equal(mid.idle, false, 'isIdle() stays false while unheld full-motion human choose rings < 1');

      const settled = await t.waitForStable(5000);
      t.equal(settled, true, 'waitForStable() settles cleanly once rings finish fading in');
      const done = await t.state();
      t.equal(done.ui.rings, 1, 'ui.rings === 1 once isIdle() turns true');
      t.equal(done.ui.choiceScrim, 0.14, 'ui.choiceScrim === 0.14 on settled Day choose');
      const marks = await t.game('act', 'geo');
      t.equal(marks.travelMarks.tickets.length, done.trail.dests.length, 'all destination numbered badges rendered');

      // Pause-hold safety: opening Pause menu during the 400 ms fade must NOT hang waitForStable()
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null } });
      await phase(t, 'roll');
      await t.waitForStable(3000);
      await t.page.evaluate(() => {
        window.__game.act('roll', 3);
        window.__game.act('ui', 'menu');
      });
      const pausedSt = await waitFor(t, (s) => s.ui.menu && s.ui.held, 3000, 'pause menu held');
      t.expect(pausedSt.ui.rings < 1, `rings frozen under pause (${pausedSt.ui.rings})`);
      const pausedStable = await t.waitForStable(3000);
      t.equal(pausedStable, true, 'waitForStable() does not hang when Pause menu holds choose mid-fade');

      // Resuming from Pause resumes fade and settles to rings === 1
      await t.game('act', 'ui', 'close-modal');
      const resumed = await t.waitForStable(5000);
      t.equal(resumed, true, 'waitForStable() settles after closing Pause menu');
      t.equal((await t.state()).ui.rings, 1, 'rings reach 1 after resuming from Pause');

      // Passport modal during choose mid-fade must not hang waitForStable()
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null } });
      await phase(t, 'roll');
      await t.waitForStable(3000);
      await t.page.evaluate(() => {
        window.__game.act('roll', 2);
        window.__game.act('ui', 'passport');
      });
      await waitFor(t, (s) => s.ui.modal === 'passport' && s.ui.held, 3000, 'passport modal held');
      t.equal(await t.waitForStable(3000), true, 'waitForStable() does not hang when Passport holds choose mid-fade');
      await t.game('act', 'ui', 'close-modal');
      t.equal(await t.waitForStable(5000), true, 'waitForStable() settles after closing Passport');
      t.equal((await t.state()).ui.rings, 1, 'rings reach 1 after closing Passport');

      // Active travelOffer (Trolley docked sheet at Start node 0) settles cleanly
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null } });
      await phase(t, 'roll');
      await t.waitForStable(3000);
      await t.game('act', 'ui', 'trolley-open');
      await waitFor(t, (s) => s.ui.modal === 'trolley' && !!s.ui.travelPreview, 3000, 'trolley travelOffer active');
      t.equal(await t.waitForStable(3000), true, 'waitForStable() settles cleanly with active travelOffer');
      await t.game('act', 'ui', 'close-modal');

      // Reduced motion remains instant (ringFirst === 1, rings === 1)
      await t.game('setState', { settings: { motion: 'reduced' }, trail: { phase: 'roll', roll: null, dests: [], pending: null } });
      await phase(t, 'roll');
      await t.waitForStable(3000);
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      t.equal(await t.waitForStable(2000), true, 'reduced motion choose settles immediately');
      const red = await t.state();
      t.equal(red.ui.ringFirst, 1, 'reduced motion keeps ringFirst === 1');
      t.equal(red.ui.rings, 1, 'reduced motion keeps rings === 1');
    },
  },
  {
    name: 'W6-S6-01 is_idle_waits_for_unheld_dusk_glide: unheld Dusk glide holds isIdle() false until single ensureCache() rebake, and pause menu does not hang mid-glide',
    async run(t) {
      await soloGame(t, { seed: 23, target: 4, players: [H1], settings: { motion: 'full', theme: 'dusk', seenCoach: true, sound: false, timer: 0 } });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.ui.cacheWidth > 0, 8000, 'dusk board ready');
      await t.waitForStable(5000);
      await t.page.waitForTimeout(1050);

      const s0 = await t.state();
      const builds0 = s0.ui.cacheBuilds;
      const lands = Object.keys(s0.board.landmarks);
      t.equal(await t.game('isIdle'), true, 'Dusk board idle before stamp shift');

      // Award 2/4 stamps -> duskGoal shifts 0 -> 0.275 (~1.1 s glide at 0.25/s)
      await t.game('setState', { trail: { players: [{ stamps: lands.slice(0, 2) }] } });
      const gliding = await t.page.evaluate(() => new Promise((resolve) => {
        const g = window.__game;
        const poll = () => {
          const s = g.getState();
          if (s.ui.dusk > 0.01 && s.ui.dusk < 0.24 && !s.ui.motion.dirty) {
            resolve({ idle: g.isIdle(), s });
          } else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      }));
      t.equal(gliding.s.ui.duskGliding, true, 'duskGliding is true during active glide');
      t.equal(gliding.idle, false, 'isIdle() stays false while unheld board is Dusk-gliding');
      t.equal(gliding.s.ui.cacheBuilds, builds0, 'no mid-glide cache rebuild yet');

      // Open Pause menu mid-glide -> must NOT hang waitForStable()
      await t.game('act', 'ui', 'menu');
      const heldMid = await waitFor(t, (s) => s.ui.menu && s.ui.held, 3000, 'pause menu mid-glide');
      t.expect(heldMid.ui.dusk < 0.26, `Dusk paused mid-glide (${heldMid.ui.dusk.toFixed(3)})`);
      t.equal(await t.waitForStable(3000), true, 'waitForStable() does not hang when Pause holds board mid-glide');

      // Close Pause menu -> resumes glide, stays !isIdle until single settled ensureCache() rebake completes
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => !s.ui.menu && !s.ui.held, 3000, 'pause menu closed');
      const settled = await t.waitForStable(5000);
      t.equal(settled, true, 'waitForStable() returns true once Dusk glide & rebake settle');
      const end = await t.state();
      t.expect(Math.abs(end.ui.dusk - 0.275) <= 0.006, `ui.dusk settled at ~0.275 (got ${end.ui.dusk.toFixed(4)})`);
      t.equal(end.ui.duskGliding, false, 'duskGliding cleared after settle');
      t.equal(end.ui.cacheBuilds, builds0 + 1, `single settled ensureCache() rebake completed (${builds0} -> ${end.ui.cacheBuilds})`);
    },
  },
];
