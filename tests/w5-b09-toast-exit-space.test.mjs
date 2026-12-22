// WF-7 Wave 5 Batch W5-B09 regression tests for W6-S4-06:
// Exiting Departure and Achievement toasts hold --toast-h until their 300 ms opacity fade
// completes so #stage never slides upward underneath a still-visible fading toast.
import { H1, soloGame, phase } from './helpers.mjs';

async function sampleToastExit(page, { maxWaitMs = 5500, sampleWindowMs = 500, stepMs = 40 } = {}) {
  // Wait for #toast.on to appear first, then watch until class 'on' is removed and sample across the fade window.
  await page.waitForFunction(() => document.querySelector('#toast')?.classList.contains('on'), null, { timeout: 3000 });
  const samples = await page.evaluate(({ maxWaitMs, sampleWindowMs, stepMs }) => new Promise((resolve) => {
    const toast = document.querySelector('#toast');
    const stage = document.querySelector('#stage');
    const out = [];
    const snap = () => {
      const tr = toast.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      const op = parseFloat(getComputedStyle(toast).opacity) || 0;
      const th = getComputedStyle(document.body).getPropertyValue('--toast-h').trim();
      out.push({
        t: Math.round(performance.now()),
        on: toast.classList.contains('on'),
        opacity: Number(op.toFixed(3)),
        toastBottom: Number(tr.bottom.toFixed(2)),
        stageTop: Number(sr.top.toFixed(2)),
        toastH: th,
        overlapPx: Number((tr.bottom - sr.top).toFixed(2)),
      });
    };
    const t0 = performance.now();
    let exitAt = null;
    const poll = () => {
      const now = performance.now();
      if (!toast.classList.contains('on') && exitAt === null) {
        exitAt = now;
        snap();
        const id = setInterval(() => {
          snap();
          if (performance.now() - exitAt >= sampleWindowMs) {
            clearInterval(id);
            resolve(out);
          }
        }, stepMs);
        return;
      }
      if (now - t0 > maxWaitMs) {
        snap();
        resolve(out);
        return;
      }
      requestAnimationFrame(poll);
    };
    snap();
    requestAnimationFrame(poll);
  }), { maxWaitMs, sampleWindowMs, stepMs });
  return samples;
}

export const tests = [
  {
    name: 'W6-S4-06 exiting_toast_never_overlaps_map_stage: Departure and Achievement exit fades hold --toast-h until opacity <= 0.02 so #toast stays strictly above #stage',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });

      // --- Part 1: Departure toast in Full motion + Close-up camera mode ---
      await soloGame(t, {
        players: [H1],
        target: 6,
        seed: 406,
        settings: { sound: false, timer: 0, motion: 'full', seenCoach: true, zoom: 'follow' },
      });
      await phase(t, 'roll');

      // Ensure Close-up camera mode is active (click #btn-zoom if currently in Whole map).
      const zoomLabel = await page.locator('#btn-zoom').innerText();
      if (/Close-up/i.test(zoomLabel)) {
        await page.locator('#btn-zoom').click();
      }

      const depSamples = await sampleToastExit(page, { maxWaitMs: 4000, sampleWindowMs: 520, stepMs: 40 });
      const visibleFade = depSamples.filter((s) => !s.on && s.opacity > 0.02);
      const overlaps = depSamples.filter((s) => s.opacity > 0.02 && s.toastBottom > s.stageTop + 0.5);
      const last = depSamples[depSamples.length - 1];

      t.log(`Departure exit: total=${depSamples.length}, visibleFadeFrames=${visibleFade.length}, overlaps=${overlaps.length}, finalToastH=${last.toastH}`);
      t.expect(visibleFade.length >= 2, `observed live fade-out frames (${visibleFade.length} >= 2) while #toast opacity > 0.02`);
      t.equal(overlaps.length, 0, 'zero overlap between #toast and #stage while opacity > 0.02: ' + JSON.stringify(overlaps));
      t.equal(last.opacity, 0, 'Departure toast reaches opacity 0 after dismissal');
      t.equal(last.toastH, '0px', '--toast-h releases cleanly to 0px after fade completes');
      await t.shot('w5-b09-toast-dismissed-closeup');

      // --- Part 2: Achievement toast exit fade in Full motion (with forced syncToastHeight mid-fade) ---
      await t.game('act', 'toastAchievements', ['first-stamp'], { delayMs: 0 });
      const achSamples = await sampleToastExit(page, { maxWaitMs: 5500, sampleWindowMs: 520, stepMs: 40 });
      const achFade = achSamples.filter((s) => !s.on && s.opacity > 0.02);
      const achOverlaps = achSamples.filter((s) => s.opacity > 0.02 && s.toastBottom > s.stageTop + 0.5);
      const achLast = achSamples[achSamples.length - 1];

      t.log(`Achievement exit: total=${achSamples.length}, visibleFadeFrames=${achFade.length}, overlaps=${achOverlaps.length}, finalToastH=${achLast.toastH}`);
      t.expect(achFade.length >= 2, `observed live Achievement fade-out frames (${achFade.length} >= 2)`);
      t.equal(achOverlaps.length, 0, 'zero overlap during Achievement toast exit fade: ' + JSON.stringify(achOverlaps));
      t.equal(achLast.toastH, '0px', '--toast-h releases cleanly after Achievement fade completes');

      // --- Part 3: Reduced motion releases --toast-h immediately with zero overlap ---
      await soloGame(t, {
        players: [H1],
        target: 6,
        seed: 407,
        settings: { sound: false, timer: 0, motion: 'reduced', seenCoach: true, zoom: 'follow' },
      });
      await phase(t, 'roll');
      const redSamples = await sampleToastExit(page, { maxWaitMs: 4000, sampleWindowMs: 200, stepMs: 40 });
      const redOverlaps = redSamples.filter((s) => s.opacity > 0.02 && s.toastBottom > s.stageTop + 0.5);
      const redLast = redSamples[redSamples.length - 1];
      t.equal(redOverlaps.length, 0, 'Reduced motion Departure exit has zero overlap');
      t.equal(redLast.toastH, '0px', 'Reduced motion releases --toast-h immediately on dismissal');
    },
  },
];
