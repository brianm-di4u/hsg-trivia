// WF-7 Wave 2 Batch W2-B10 regression tests for W3-P-N02 (merged W4-S1-06, W6-S6-21):
// Board revision tracking before isIdle, reduced-motion Tower arrival & return pixel sync,
// route/preview invalidation, explicit Full over OS reduced-motion, and pooled <= 120 framerate-independent particles.
import { soloGame, H1 } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];
const reduce = (t, on) => t.page.emulateMedia({ reducedMotion: on ? 'reduce' : 'no-preference' });

async function patchDiff(t, nodeId, before) {
  const [sx, sy] = await t.game('act', 'screenOf', nodeId);
  const now = await t.page.evaluate(([px, py]) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / Math.max(1, r.width);
    const cx = Math.round((px - r.left) * dpr), cy = Math.round((py - r.top) * dpr);
    const rad = Math.max(10, Math.round(16 * dpr));
    const x0 = Math.max(0, Math.min(cv.width - rad * 2, cx - rad));
    const y0 = Math.max(0, Math.min(cv.height - rad * 2, cy - rad));
    const data = cv.getContext('2d').getImageData(x0, y0, rad * 2, rad * 2).data;
    return Array.from(data);
  }, [sx, sy]);
  if (!before) return { raw: now, changed: 0 };
  let changed = 0;
  for (let i = 0; i < Math.min(before.length, now.length); i += 4) {
    if (Math.abs(before[i] - now[i]) + Math.abs(before[i + 1] - now[i + 1]) + Math.abs(before[i + 2] - now[i + 2]) > 18) changed++;
  }
  return { raw: now, changed };
}

export const tests = [
  {
    name: 'W3-P-N02 w3p-reduced-arrival-frame & w3p-reduced-return-frame: Tower arrival, return, cache preservation, and idle throttle',
    initScript: controlledFrames,
    async run(t) {
      for (const cfg of [
        { theme: 'light', art: true },
        { theme: 'dusk', art: true },
      ]) {
        await soloGame(t, { target: 4, seed: 71, settings: { motion: 'reduced', seenCoach: true, theme: cfg.theme, timer: 0 } });
        await t.page.waitForFunction(() => !__game.getState().art.pending);
        await t.game('setState', { trail: { players: [{ node: 68, stamps: STAMPS_4, tickets: 6 }] } });
        await step(t);
        // Roll 1 from node 68 to settle highlighted Tower route (69) and flush any departure-toast resize settle.
        await t.game('resizeSettle', 0);
        await t.game('act', 'roll', 1);
        await step(t);
        await step(t);
        const cacheBefore = (await t.state()).ui.cacheBuilds;
        const beforeTower = await patchDiff(t, 69, null);

        // Choose Tower using real input (keyboard on desktop, touch/click on mobile).
        const destBtn = t.page.locator('#panel .dest').first();
        const box = await destBtn.boundingBox();
        t.expect(box.height >= 44 && box.width >= 44, `${cfg.theme} destination control >= 44px (${box.width}x${box.height})`);
        if (t.viewport === 'mobile') await destBtn.tap();
        else { await t.page.waitForFunction(() => performance.now() - window.__game.getState().ui.listAt >= window.__game.getState().ui.keyGuardMs, null, { timeout: 3000 }); await t.page.keyboard.press('1'); }

        // Immediately after commit: board has pending revision and is NOT idle until the next drawable frame paints.
        const prePaint = await t.state();
        t.equal(prePaint.trail.phase, 'summit', `${cfg.theme} Summit opens once`);
        t.equal(prePaint.trail.players[0].node, 69, `${cfg.theme} traveler committed at 69`);
        t.expect(prePaint.ui.motion.rev > prePaint.ui.motion.paintedRev, `${cfg.theme} rev ahead of paintedRev before next draw`);
        t.expect(!(await t.game('isIdle')), `${cfg.theme} isIdle waits for latest revision paint`);

        // First available drawable frame advances paintedRev >= rev and paints traveler at 69.
        const painted = await step(t);
        t.equal(painted.ui.motion.paintedRev, painted.ui.motion.rev, `${cfg.theme} paintedRev catches up on first drawable frame`);
        t.equal(painted.ui.motion.dirty, false, `${cfg.theme} dirty cleared after paint`);
        t.expect(await t.game('isIdle'), `${cfg.theme} isIdle true once painted`);
        const afterTower = await patchDiff(t, 69, beforeTower.raw);
        t.expect(afterTower.changed > 10, `${cfg.theme} canvas pixels at node 69 updated on first draw (${afterTower.changed} px)`);
        if (cfg.theme === 'light') {
          t.equal(painted.ui.cacheBuilds, cacheBefore, 'Day static terrain cache preserved across movement');
        }

        // Miss at Summit, Continue -> first drawable Roll frame at node 6 with 4 stamps and 5 tickets.
        await press(t, 'proceed');
        await t.game('act', 'answer', 'wrong');
        await press(t, 'proceed');
        t.expect(!(await t.game('isIdle')), `${cfg.theme} return awaits paint before idle`);
        const ret = await step(t);
        t.equal(ret.trail.players[0].node, 6, `${cfg.theme} returned to trailhead 6`);
        t.equal(ret.trail.players[0].stamps.length, 4, `${cfg.theme} kept 4 stamps`);
        t.equal(ret.trail.players[0].tickets, 5, `${cfg.theme} 5 tickets remain`);
        t.equal(ret.trail.phase, 'roll', `${cfg.theme} next Roll ready`);
        t.equal(ret.ui.motion.paintedRev, ret.ui.motion.rev, `${cfg.theme} return frame painted`);

        // Fit/Follow switch invalidates and repaints once, then settled board resumes low-frequency idle throttle.
        await t.game('act', 'ui', 'zoom');
        t.expect(!(await t.game('isIdle')), `${cfg.theme} camera mode switch awaits paint`);
        const camPainted = await step(t);
        t.equal(camPainted.ui.motion.paintedRev, camPainted.ui.motion.rev, `${cfg.theme} camera switch painted`);
        // Flush any async ResizeObserver(measureZoom) triggered by the zoom button label resize, then verify throttle.
        await step(t, 16);
        const drawsAtRest = (await t.state()).ui.draws;
        // Step 6 frames (96 ms < 500 ms IDLE_REDRAW_S) -> zero extra draws!
        for (let k = 0; k < 6; k++) await step(t, 16);
        t.equal((await t.state()).ui.draws, drawsAtRest, `${cfg.theme} settled reduced board stays throttled`);
      }
    },
  },
  {
    name: 'W3-P-N02 w4s1-reduced-paint & w6s6-paint-before-idle: History arrival pixel sync, preview focus invalidation, and explicit Full under OS reduce',
    initScript: controlledFrames,
    url: 'index.html?art=0',
    async run(t) {
      await reduce(t, true);
      await t.page.evaluate(() => document.fonts?.ready);
      await soloGame(t, { target: 4, seed: 73, settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('resizeSettle', 0);
      await step(t);
      const s0 = await t.state();
      const arl = s0.board.landmarks['History'];
      const adj = (await t.game('act', 'adj', arl))[0];
      await t.game('setState', { trail: { players: [{ node: adj, tickets: 5 }] } });
      await step(t);

      await t.game('act', 'roll', 1);
      await step(t);
      await step(t);
      const preDest = await patchDiff(t, arl, null);
      const preOrig = await patchDiff(t, adj, null);

      // Focus preview invalidates board revision even when camera is stationary.
      const destRows = t.page.locator('#panel .dest');
      if (await destRows.count() > 1) {
        const revBeforeFocus = (await t.state()).ui.motion.rev;
        await destRows.last().focus();
        const revAfterFocus = (await t.state()).ui.motion.rev;
        t.expect(revAfterFocus > revBeforeFocus, 'route focus preview bumps board revision');
        await step(t);
      }

      await press(t, 'choose', arl);
      t.expect(!(await t.game('isIdle')), 'fallback History arrival waits for paint before idle');
      const arrived = await step(t);
      t.equal(arrived.trail.players[0].node, arl, 'committed at Arlington Hotel');
      t.equal(arrived.ui.motion.paintedRev, arrived.ui.motion.rev, 'paintedRev synced before idle');
      const idleNow = await t.page.evaluate(() => ({ idle: __game.isIdle(), m: __game.getState().ui.motion }));
      t.expect(idleNow.idle, `idle after first drawable frame (${JSON.stringify(idleNow.m)})`);
      const postDest = await patchDiff(t, arl, preDest.raw);
      const postOrig = await patchDiff(t, adj, preOrig.raw);
      t.expect(postDest.changed > 8 && postOrig.changed > 8, `canvas pixels moved from ${adj} (${postOrig.changed} px) to ${arl} (${postDest.changed} px) before safety refresh`);

      // Explicit Full remains active under OS prefers-reduced-motion: reduce.
      await t.game('setState', { settings: { motion: 'full' } });
      await step(t);
      const fullSt = await t.state();
      t.equal(fullSt.ui.reduced, false, 'explicit Full overrides OS reduced-motion');
      const hasFullClass = await t.page.evaluate(() => document.body.classList.contains('motion-full') && !document.body.classList.contains('reduced'));
      t.expect(hasFullClass, 'body.motion-full active and body.reduced absent under OS reduce');
    },
  },
  {
    name: 'W3-P-N02 w6s6-effect-budget: particle pool caps at 120 live slots and equal-time motion agrees within 1 CSS px across 30/60/120 Hz',
    initScript: controlledFrames,
    async run(t) {
      await reduce(t, false);
      await soloGame(t, { target: 4, seed: 81, players: [H1, H1, H1, H1, H1, H1], settings: { motion: 'full', seenCoach: true, timer: 0 } });
      await step(t);

      // Flood with stacked bursts totaling > 240 requests -> pool strictly caps at 120.
      const c1 = await t.game('act', 'burst', 420, 320, ['#D7263D', '#1D5BD6', '#F2A90C'], 90, 'confetti');
      const c2 = await t.game('act', 'burst', 420, 320, ['#14904A', '#FFFFFF'], 90, 'spark');
      const c3 = await t.game('act', 'burst', 420, 320, ['#8A43C4', '#F2A90C'], 90, 'confetti');
      t.expect(c1 <= 120 && c2 <= 120 && c3 <= 120, `particle pool capped <= 120 (${c1}, ${c2}, ${c3})`);
      const stCap = await t.state();
      t.equal(stCap.ui.motion.particleCap, 120, 'exposed particleCap is 120');
      t.equal(stCap.ui.motion.particles, 120, 'exactly 120 live slots under burst flood');

      // Replay identical seeded burst at 30 Hz (12 steps * 33.333 ms = 400 ms) vs 60 Hz (24 * 16.667 ms) vs 120 Hz (48 * 8.333 ms).
      const runAtRate = async (steps, dtMs) => {
        await soloGame(t, { target: 4, seed: 81, settings: { motion: 'full', seenCoach: true, timer: 0 } });
        await t.game('act', 'ambientTime', 10);
        await t.game('act', 'burst', 420, 320, ['#D7263D', '#1D5BD6', '#F2A90C'], 20, 'confetti');
        for (let i = 0; i < steps; i++) await step(t, dtMs);
        return t.game('act', 'particles');
      };
      const p30 = await runAtRate(12, 400 / 12);
      const p60 = await runAtRate(24, 400 / 24);
      const p120 = await runAtRate(48, 400 / 48);
      t.equal(p30.length, p60.length, 'same surviving count at 30 Hz and 60 Hz');
      t.equal(p60.length, p120.length, 'same surviving count at 60 Hz and 120 Hz');
      let maxDrift = 0;
      for (let i = 0; i < p60.length; i++) {
        maxDrift = Math.max(
          maxDrift,
          Math.hypot(p30[i].x - p60[i].x, p30[i].y - p60[i].y),
          Math.hypot(p120[i].x - p60[i].x, p120[i].y - p60[i].y),
        );
      }
      t.log(`equal-time particle drift across 30/60/120 Hz over 400 ms: ${maxDrift.toFixed(6)} world u`);
      t.expect(maxDrift < 0.05, `equal-time particle motion identical within 1 CSS px (drift=${maxDrift.toFixed(6)})`);
    },
  },
];
