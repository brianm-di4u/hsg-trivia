// WF-7 Wave 5 Batch W5-B09 (+ Wave 7 W6-S5-03 lockstep) regression tests:
// Fixed non-reflowing notice lane (--toast-lane) keeps #toast strictly above #stage across
// the entire entry/display/300 ms exit-fade lifecycle with 0 px #stage and #btn-zoom reflow.
import { H1, soloGame, phase } from './helpers.mjs';

async function sampleToastExit(page, { maxWaitMs = 5500, sampleWindowMs = 500, stepMs = 40 } = {}) {
  // Wait for #toast.on to appear first, then watch until class 'on' is removed and sample across the fade window.
  await page.waitForFunction(() => document.querySelector('#toast')?.classList.contains('on'), null, { timeout: 3000 });
  const samples = await page.evaluate(({ maxWaitMs, sampleWindowMs, stepMs }) => new Promise((resolve) => {
    const toast = document.querySelector('#toast');
    const stage = document.querySelector('#stage');
    const zoom = document.querySelector('#btn-zoom');
    const out = [];
    const snap = () => {
      const tr = toast.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      const zr = zoom.getBoundingClientRect();
      const op = parseFloat(getComputedStyle(toast).opacity) || 0;
      const cs = getComputedStyle(document.body);
      out.push({
        t: Math.round(performance.now()),
        on: toast.classList.contains('on'),
        opacity: Number(op.toFixed(3)),
        toastBottom: Number(tr.bottom.toFixed(2)),
        stageTop: Number(sr.top.toFixed(2)),
        stageH: Number(sr.height.toFixed(2)),
        zoomTop: Number(zr.top.toFixed(2)),
        toastLane: cs.getPropertyValue('--toast-lane').trim(),
        toastH: cs.getPropertyValue('--toast-h').trim(),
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

function maxShift(samples, key) {
  const vals = samples.map((s) => s[key]);
  return Number((Math.max(...vals) - Math.min(...vals)).toFixed(2));
}

export const tests = [
  {
    name: 'W6-S4-06 + W6-S5-03 exiting_toast_never_overlaps_map_stage: fixed notice lane keeps #toast strictly above #stage during exit fade with 0 px #stage/#btn-zoom reflow',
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

      t.log(`Departure exit: total=${depSamples.length}, visibleFadeFrames=${visibleFade.length}, overlaps=${overlaps.length}, stageTopShift=${maxShift(depSamples, 'stageTop')}, zoomTopShift=${maxShift(depSamples, 'zoomTop')}, lane=${last.toastLane}`);
      t.expect(parseFloat(last.toastLane) > 0, `fixed --toast-lane active (${last.toastLane})`);
      t.expect(visibleFade.length >= 2, `observed live fade-out frames (${visibleFade.length} >= 2) while #toast opacity > 0.02`);
      t.equal(overlaps.length, 0, 'zero overlap between #toast and #stage while opacity > 0.02: ' + JSON.stringify(overlaps));
      t.equal(last.opacity, 0, 'Departure toast reaches opacity 0 after dismissal');
      t.equal(last.toastH, '0px', '--toast-h stays 0px on Trail Game');
      t.expect(maxShift(depSamples, 'stageTop') <= 0.5 && maxShift(depSamples, 'stageH') <= 0.5, '0 px #stage reflow across Departure lifecycle');
      t.expect(maxShift(depSamples, 'zoomTop') <= 0.5, '0 px #btn-zoom vertical shift across Departure lifecycle');
      await t.shot('w5-b09-toast-dismissed-closeup');

      // --- Part 2: Achievement toast exit fade in Full motion ---
      await t.game('act', 'toastAchievements', ['first-stamp'], { delayMs: 0 });
      const achSamples = await sampleToastExit(page, { maxWaitMs: 5500, sampleWindowMs: 520, stepMs: 40 });
      const achFade = achSamples.filter((s) => !s.on && s.opacity > 0.02);
      const achOverlaps = achSamples.filter((s) => s.opacity > 0.02 && s.toastBottom > s.stageTop + 0.5);
      const achLast = achSamples[achSamples.length - 1];

      t.log(`Achievement exit: total=${achSamples.length}, visibleFadeFrames=${achFade.length}, overlaps=${achOverlaps.length}, stageTopShift=${maxShift(achSamples, 'stageTop')}, zoomTopShift=${maxShift(achSamples, 'zoomTop')}`);
      t.expect(achFade.length >= 2, `observed live Achievement fade-out frames (${achFade.length} >= 2)`);
      t.equal(achOverlaps.length, 0, 'zero overlap during Achievement toast exit fade: ' + JSON.stringify(achOverlaps));
      t.equal(achLast.toastH, '0px', '--toast-h remains 0px across Achievement fade');
      t.expect(maxShift(achSamples, 'stageTop') <= 0.5 && maxShift(achSamples, 'zoomTop') <= 0.5, '0 px #stage/#btn-zoom shift across Achievement lifecycle');

      // --- Part 3: Reduced motion releases cleanly with zero overlap and zero reflow ---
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
      t.equal(redLast.toastH, '0px', 'Reduced motion keeps --toast-h at 0px');
      t.expect(maxShift(redSamples, 'stageTop') <= 0.5 && maxShift(redSamples, 'zoomTop') <= 0.5, 'Reduced motion has 0 px #stage/#btn-zoom shift');
    },
  },
];

