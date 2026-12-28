// WF-7 Wave 9 Batch W9-B02 regression tests for W6-S6-01 (CD-WF6-35):
// Docked map-list modals (trolley, routes, warp) isolate #panel (inert = true) and guard
// panelBlocked(), ACTIONS.trolley, and ACTIONS.warp while keeping #stage, #board-tools,
// #topbar, map click/zoom, and live audio active (CD-WF5-12, CD-WF6-18).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const SHOT_DIR = process.env.W9_B02_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function inertState(page) {
  return page.evaluate(() => ({
    panel: !!document.querySelector('#panel')?.inert,
    stage: !!document.querySelector('#stage')?.inert,
    tools: !!document.querySelector('#board-tools')?.inert,
    topbar: !!document.querySelector('#topbar')?.inert,
    scenes: !!document.querySelector('#scenes')?.inert,
    dock: !!document.querySelector('#modal')?.classList.contains('dock'),
    modalHidden: !!document.querySelector('#modal')?.hidden,
  }));
}

async function rawClick(page, sel) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    el.click();
    return true;
  }, sel);
}

async function snap(t) {
  const s = await t.state();
  const raw = await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
  return {
    phase: s.trail.phase,
    round: s.trail.round,
    roll: s.trail.roll,
    node: s.trail.players[0].node,
    tickets: s.trail.players[0].tickets,
    modal: s.ui.modal,
    menu: s.ui.menu,
    hasQuestion: !!s.question,
    raw,
  };
}

export const tests = [
  {
    name: 'W6-S6-01 docked_map_list_panel_inert_and_actions_guarded: trolley, routes, and warp isolate #panel, block background Roll/Express/Trolley/Warp mutations, and keep map/zoom/audio live',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, {
        seed: 902,
        target: 4,
        players: [H1],
        settings: { timer: 0, motion: 'reduced', theme: 'light', sound: true, music: true, ambience: true, effects: true, seenCoach: true },
      });
      await t.game('setState', { trail: { players: [{ node: 0, tickets: 8 }] } });
      await phase(t, 'roll');
      await page.waitForFunction(() => {
        const a = __game.audioState();
        return a.scheduling && !a.kitHeld && a.music === 'board';
      }, null, { timeout: 4000 });

      // --- 1. Docked Ride the trolley (ui.modal === 'trolley') ---
      // Verify guarded ACTIONS.trolley is a no-op before opening Trolley modal.
      const beforePreTrolley = await snap(t);
      await t.game('act', 'ui', 'trolley', '14');
      t.equal(await snap(t), beforePreTrolley, 'ACTIONS.trolley ignored when trolley modal is closed');

      await page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley modal open');
      await t.waitFrames(2);

      const trInert = await inertState(page);
      const trAudio = await t.game('audioState');
      t.equal(trInert, { panel: true, stage: false, tools: false, topbar: false, scenes: false, dock: true, modalHidden: false },
        'trolley: #panel inert while #stage, #board-tools, #topbar stay live');
      t.equal(trAudio.kitHeld, false, 'trolley: audio unheld');
      t.equal(trAudio.scheduling, true, 'trolley: audio scheduling');

      await maybeShot(page, `w9b02-s601-trolley-${t.viewport}`);

      const beforeTrolleyAttack = await snap(t);
      // Attempt background #panel Roll & Express via DOM clicks + direct UI actions.
      await rawClick(page, '#panel [data-act="roll"]');
      await rawClick(page, '#panel [data-act="express"]');
      await rawClick(page, '#panel [data-act="trolley-open"]');
      await t.game('act', 'ui', 'roll');
      await t.game('act', 'ui', 'express');
      await t.game('act', 'ui', 'trolley-open');
      await t.game('act', 'ui', 'proceed');
      t.equal(await snap(t), beforeTrolleyAttack, 'trolley: background Roll/Express/proceed leave phase, roll, tickets, question, and storage untouched');

      // Map zoom (#btn-zoom) remains interactive while Trolley is open.
      const camBefore = (await t.state()).ui.camera;
      await page.locator('#btn-zoom').click();
      await waitFor(t, (s) => s.ui.camera !== camBefore, 3000, 'trolley: #btn-zoom toggles camera live');
      await page.locator('#btn-zoom').click();
      await waitFor(t, (s) => s.ui.camera === camBefore, 3000, 'trolley: #btn-zoom restores camera');

      // Selecting a valid trolley stop closes modal, debits 2 tickets, and moves cleanly.
      const firstStop = await page.locator('#modal [data-act="trolley"]').first().getAttribute('data-arg');
      await page.locator(`#modal [data-act="trolley"][data-arg="${firstStop}"]`).click();
      await t.game('act', 'finishAnim');
      const afterTrolley = await phase(t, 'roll');
      t.equal(afterTrolley.ui.modal, null, 'trolley: selecting stop closes modal');
      t.equal(afterTrolley.trail.players[0].node, Number(firstStop), `trolley: moved to stop ${firstStop}`);
      t.equal(afterTrolley.trail.players[0].tickets, 6, 'trolley: debited exactly 2 tickets (8 -> 6)');
      t.equal((await inertState(page)).panel, false, 'trolley: #panel un-inerts after ride');

      // --- 2. Docked Which stop? (ui.modal === 'routes') ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, roll: null, dests: [], players: [{ node: 0, tickets: 8 }] } });
      await phase(t, 'roll');
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.waitForStable(4000);

      const pt = await page.evaluate(() => {
        const a = __game.act('screenOf', 21);
        const b = __game.act('screenOf', 49);
        return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
      });
      if (t.viewport === 'mobile') await page.touchscreen.tap(pt.x, pt.y);
      else await page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'routes modal open');
      await t.waitFrames(2);

      const rtInert = await inertState(page);
      const rtAudio = await t.game('audioState');
      t.equal(rtInert, { panel: true, stage: false, tools: false, topbar: false, scenes: false, dock: true, modalHidden: false },
        'routes: #panel inert while #stage, #board-tools, #topbar stay live');
      t.equal(rtAudio.kitHeld, false, 'routes: audio unheld');
      t.equal(rtAudio.scheduling, true, 'routes: audio scheduling');

      const beforeRoutesAttack = await snap(t);
      const firstDest = (await t.state()).trail.dests[0];
      await rawClick(page, '#panel [data-act="reroll"]');
      await rawClick(page, `#panel [data-act="choose"][data-arg="${firstDest}"]`);
      await t.game('act', 'ui', 'reroll');
      await t.game('act', 'ui', 'choose', String(firstDest));
      await t.game('act', 'ui', 'trolley', '14');
      await t.game('act', 'ui', 'warp', String(firstDest));
      t.equal(await snap(t), beforeRoutesAttack, 'routes: background reroll/choose/trolley/warp blocked');

      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'routes closed');
      t.equal((await inertState(page)).panel, false, 'routes: #panel un-inerts on cancel');

      // --- 3. Docked Time Warp destination selection (phase === 'warp') ---
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [5, 21, 46] }, players: [{ node: 0, tickets: 8 }] } });
      await phase(t, 'warp');
      await t.waitFrames(2);

      const wpInert = await inertState(page);
      const wpAudio = await t.game('audioState');
      t.equal(wpInert, { panel: true, stage: false, tools: false, topbar: false, scenes: false, dock: true, modalHidden: false },
        'warp: #panel inert while #stage, #board-tools, #topbar stay live');
      t.equal(wpAudio.kitHeld, false, 'warp: audio unheld');
      t.equal(wpAudio.scheduling, true, 'warp: audio scheduling');

      const beforeWarpAttack = await snap(t);
      await t.game('act', 'ui', 'roll');
      await t.game('act', 'ui', 'express');
      await t.game('act', 'ui', 'reroll');
      await t.game('act', 'ui', 'trolley-open');
      await t.game('act', 'ui', 'trolley', '14');
      t.equal(await snap(t), beforeWarpAttack, 'warp: panelBlocked blocks roll/express/reroll/trolley actions');

      // Pause Menu over Warp blocks ACTIONS.warp.
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'menu over warp');
      await t.game('act', 'ui', 'warp', '5');
      t.equal((await t.state()).trail.phase, 'warp', 'ACTIONS.warp blocked while Pause Menu is open');
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.menu === false, 3000, 'menu closed back to warp');

      // Selecting a valid warp stop from the modal works cleanly (map click & zoom stay active too).
      await page.locator('#modal [data-act="warp"][data-arg="5"]').click();
      await t.game('act', 'finishAnim');
      const afterWarp = await phase(t, 'question');
      t.equal(afterWarp.trail.players[0].node, 5, 'warp: moved cleanly to Quapaw Baths (node 5)');
      t.equal(afterWarp.question?.purpose, 'warpLandmark', 'warp: opened warpLandmark question');
    },
  },
];
