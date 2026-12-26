// WF-7 Wave 7 Batch W7-B03 regression tests for W6-S5-03 (merged W6-S4-05):
// Checks: toast_does_not_shift_stage_or_zoom_toggle, toast-zero-board-reflow.
// Replaces dynamic --toast-h #stage resizing with a fixed non-reflowing compact single-line
// notice lane clear of #stage (0 px #stage/#btn-zoom shift, 0 px #toast/#stage overlap).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B03_SHOT_DIR || '';
const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function measureBoard(page) {
  return page.evaluate(() => {
    const toastEl = document.querySelector('#toast');
    const stageEl = document.querySelector('#stage');
    const zoomEl = document.querySelector('#btn-zoom');
    const toolsEl = document.querySelector('#board-tools');
    const panelEl = document.querySelector('#panel');
    const topEl = document.querySelector('#topbar');
    const cs = getComputedStyle(toastEl);
    return {
      toastOn: toastEl.classList.contains('on'),
      toastOpacity: Number((parseFloat(cs.opacity) || 0).toFixed(3)),
      toastText: toastEl.textContent.trim(),
      toast: toastEl.getBoundingClientRect().toJSON(),
      stage: stageEl.getBoundingClientRect().toJSON(),
      zoom: zoomEl.getBoundingClientRect().toJSON(),
      tools: toolsEl.getBoundingClientRect().toJSON(),
      panel: panelEl.getBoundingClientRect().toJSON(),
      topbar: topEl.getBoundingClientRect().toJSON(),
      toastLane: getComputedStyle(document.body).getPropertyValue('--toast-lane').trim(),
      toastH: getComputedStyle(document.body).getPropertyValue('--toast-h').trim(),
    };
  });
}

function assertClearOfStage(t, m, label) {
  t.expect(!hitRect(m.toast, m.stage), `${label}: #toast clears #stage (toast.bottom=${m.toast.bottom.toFixed(1)}, stage.top=${m.stage.top.toFixed(1)})`);
  t.expect(!hitRect(m.toast, m.tools), `${label}: #toast clears #board-tools (toast.bottom=${m.toast.bottom.toFixed(1)}, tools.top=${m.tools.top.toFixed(1)})`);
  t.expect(!hitRect(m.toast, m.panel), `${label}: #toast clears #panel`);
  t.expect(!hitRect(m.toast, m.topbar), `${label}: #toast clears #topbar (toast.top=${m.toast.top.toFixed(1)}, topbar.bottom=${m.topbar.bottom.toFixed(1)})`);
}

function assertZeroShift(t, a, b, label) {
  const dStageTop = Math.abs(a.stage.top - b.stage.top);
  const dStageH = Math.abs(a.stage.height - b.stage.height);
  const dZoomY = Math.abs(a.zoom.top - b.zoom.top);
  t.expect(dStageTop <= 0.5, `${label}: #stage.top shift 0 px (got ${dStageTop.toFixed(2)} px: ${a.stage.top.toFixed(1)} -> ${b.stage.top.toFixed(1)})`);
  t.expect(dStageH <= 0.5, `${label}: #stage.height shift 0 px (got ${dStageH.toFixed(2)} px: ${a.stage.height.toFixed(1)} -> ${b.stage.height.toFixed(1)})`);
  t.expect(dZoomY <= 0.5, `${label}: #btn-zoom y shift 0 px (got ${dZoomY.toFixed(2)} px: ${a.zoom.top.toFixed(1)} -> ${b.zoom.top.toFixed(1)})`);
}

export const tests = [
  {
    name: 'W6-S5-03 toast_does_not_shift_stage_or_zoom_toggle & toast-zero-board-reflow: fixed notice lane gives 0 px stage/zoom shift and 0 px overlap across Departure, Achievement, and Back notice',
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const baseUrl = page.url().split('?')[0];
      const sizes = phone
        ? [
          { tag: '320x568-light-100', w: 320, h: 568, theme: 'light', textScale: 1, shot: true },
          { tag: '390x844-light-100', w: 390, h: 844, theme: 'light', textScale: 1, shot: true },
          { tag: '320x568-dark-130', w: 320, h: 568, theme: 'dark', textScale: 1.3, shot: false },
          { tag: '568x320-landscape', w: 568, h: 320, theme: 'light', textScale: 1, shot: false },
        ]
        : [
          { tag: '1280x800-light-100', w: 1280, h: 800, theme: 'light', textScale: 1, shot: true },
          { tag: '1280x800-dark-130', w: 1280, h: 800, theme: 'dark', textScale: 1.3, shot: true },
        ];

      for (let i = 0; i < sizes.length; i++) {
        const cfg = sizes[i];
        if (i > 0) {
          await page.goto(baseUrl);
          await page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
        }
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await soloGame(t, {
          players: [H1],
          target: 6,
          seed: 503,
          settings: { timer: 0, motion: 'reduced', theme: cfg.theme, textScale: cfg.textScale, seenCoach: true, sound: false },
        });
        await phase(t, 'roll');

        // 1. Departure toast visible
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 3000 });
        const depOn = await measureBoard(page);
        t.log(`${cfg.tag} departure-on`, JSON.stringify({
          toastLane: depOn.toastLane, toastH: depOn.toastH,
          toastTop: depOn.toast.top, toastBottom: depOn.toast.bottom, toastHpx: depOn.toast.height,
          stageTop: depOn.stage.top, stageH: depOn.stage.height, zoomY: depOn.zoom.top,
        }));
        t.equal(depOn.toastOpacity, 1, `${cfg.tag} departure-on: reduced motion reaches opacity 1 immediately`);
        assertClearOfStage(t, depOn, `${cfg.tag} departure-on`);
        if (cfg.shot) await saveShot(page, `w7b03-s503-${cfg.tag}-departure-on`);

        // 2. Dismiss Departure by rolling -> measure hidden state
        await page.locator('[data-act="roll"]').click();
        await phase(t, ['choose', 'stuck']);
        await page.waitForFunction(() => !document.querySelector('#toast')?.classList.contains('on'), null, { timeout: 2000 });
        const depOff = await measureBoard(page);
        assertZeroShift(t, depOn, depOff, `${cfg.tag} departure on->off`);
        if (cfg.shot && cfg.tag === '1280x800-light-100') await saveShot(page, `w7b03-s503-${cfg.tag}-toast-off`);

        // 3. Return to roll phase and trigger Achievement toast -> measure before, during, and after
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false } });
        await phase(t, 'roll');
        const beforeAch = await measureBoard(page);
        await t.game('act', 'toastAchievements', ['first-stamp'], { delayMs: 0 });
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 3000 });
        const achOn = await measureBoard(page);
        assertClearOfStage(t, achOn, `${cfg.tag} achievement-on`);
        assertZeroShift(t, beforeAch, achOn, `${cfg.tag} achievement off->on`);
        if (cfg.shot && cfg.tag === '390x844-light-100') await saveShot(page, `w7b03-s503-${cfg.tag}-achievement-on`);

        // 4. Trigger urgent Android Back notice -> clears stage & zero shift
        await t.game('backGuard', { android: true, arm: true });
        await page.evaluate(() => history.back());
        await page.waitForFunction(() => /again to leave/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
        const backOn = await measureBoard(page);
        assertClearOfStage(t, backOn, `${cfg.tag} back-notice-on`);
        assertZeroShift(t, beforeAch, backOn, `${cfg.tag} back-notice off->on`);
        await t.game('backGuard', { android: false });
      }
    },
  },
];
