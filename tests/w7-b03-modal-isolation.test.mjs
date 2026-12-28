// WF-7 Wave 7 Batch W7-B03 regression tests for W6-S5-04 (merged W6-S4-08):
// Checks: centered_turn_modals_isolate_desktop_panel, desktop-inert-panel-scrimmed.
// Centered non-docked turn modals isolate desktop #panel with inert + full-width non-blocking
// scrim below #topbar and dimmed #panel[inert] while keeping board/summit music running;
// docked pickers (trolley, warp, routes) and questions keep map/Close-up/audio live (CD-WF6-18);
// Summit intro suppresses duplicate #panel .here Mountain Tower banner.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, landOn, moveTo, phase, waitFor, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B03_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function inspectOverlay(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('#modal');
    const sheet = modal?.querySelector('.sheet') || null;
    const panel = document.querySelector('#panel');
    const stage = document.querySelector('#stage');
    const topbar = document.querySelector('#topbar');
    const scenes = document.querySelector('#scenes');
    const tools = document.querySelector('#board-tools');
    const zoom = document.querySelector('#btn-zoom');
    const toast = document.querySelector('#toast');
    const turn = panel?.querySelector('.turn') || null;
    const tname = panel?.querySelector('.turn .tname') || null;
    const panelCs = getComputedStyle(panel);
    const modalCs = getComputedStyle(modal);
    const beforeCs = getComputedStyle(document.body, '::before');
    const panelRect = panel.getBoundingClientRect();
    const topbarRect = topbar.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const turnRect = turn ? turn.getBoundingClientRect() : null;
    const tnameRect = tname ? tname.getBoundingClientRect() : null;
    const panelZ = Number(panelCs.zIndex) || 0;
    const modalZ = Number(modalCs.zIndex) || 0;
    const bTop = parseFloat(beforeCs.top) || 0;
    const bLeft = parseFloat(beforeCs.left) || 0;
    const bRightInset = parseFloat(beforeCs.right) || 0;
    const bHeight = parseFloat(beforeCs.height) || 0;
    const bBottom = bTop + bHeight;
    const bRight = innerWidth - bRightInset;
    const bZ = Number(beforeCs.zIndex) || 0;
    const hitsPanelX = bRight > panelRect.left + 0.5 && bLeft < panelRect.right - 0.5;
    const hitsPanelY = bBottom > panelRect.top + 0.5 && bTop < panelRect.bottom - 0.5;
    const overlapY = (r) => (r && hitsPanelX && bZ >= panelZ
      ? Number(Math.max(0, Math.min(bBottom, r.bottom) - Math.max(bTop, r.top)).toFixed(2))
      : 0);
    const panelBesideStage = panelRect.left >= stageRect.right - 1 && panelRect.top <= topbarRect.bottom + 1;
    const probeX = Math.min(innerWidth - 2, Math.max(2, panelRect.left + 20));
    const probeY = Math.min(innerHeight - 2, topbarRect.bottom + 8);
    const topRightEl = document.elementFromPoint(probeX, probeY);
    const towerImgs = [...document.querySelectorAll('img[data-art="land-tower"]')].map((im) => ({
      inHere: !!im.closest('.here'),
      inSummit: !!im.closest('.summit'),
    }));
    return {
      vw: innerWidth,
      vh: innerHeight,
      modalHidden: modal.hidden,
      dock: modal.classList.contains('dock'),
      blocking: modal.classList.contains('blocking'),
      inert: {
        panel: !!panel.inert,
        stage: !!stage.inert,
        topbar: !!topbar.inert,
        scenes: !!scenes.inert,
        tools: !!tools.inert,
      },
      modalRect: modal.getBoundingClientRect().toJSON(),
      sheetRect: sheet ? sheet.getBoundingClientRect().toJSON() : null,
      panelRect: panelRect.toJSON(),
      stageRect: stageRect.toJSON(),
      zoomRect: zoom ? zoom.getBoundingClientRect().toJSON() : null,
      topbarRect: topbarRect.toJSON(),
      toastRect: toast ? toast.getBoundingClientRect().toJSON() : null,
      toastOn: !!toast?.classList.contains('on'),
      turnRect: turnRect ? turnRect.toJSON() : null,
      tnameRect: tnameRect ? tnameRect.toJSON() : null,
      panelBesideStage,
      panelZ,
      modalZ,
      toastLanePx: parseFloat(getComputedStyle(document.body).getPropertyValue('--toast-lane')) || 0,
      beforeBar: {
        top: Number(bTop.toFixed(2)),
        bottom: Number(bBottom.toFixed(2)),
        left: Number(bLeft.toFixed(2)),
        right: Number(bRight.toFixed(2)),
        height: Number(bHeight.toFixed(2)),
        zIndex: bZ,
        overlapsPanel: hitsPanelX && hitsPanelY,
        occludesPanel: hitsPanelX && hitsPanelY && bZ >= panelZ,
        occludesTurnPx: overlapY(turnRect),
        occludesTnamePx: overlapY(tnameRect),
      },
      topRightHitModal: !!topRightEl && (topRightEl === modal || modal.contains(topRightEl)),
      topRightTag: topRightEl ? `${topRightEl.tagName.toLowerCase()}${topRightEl.id ? '#' + topRightEl.id : ''}${topRightEl.className ? '.' + String(topRightEl.className).trim().replace(/\s+/g, '.') : ''}` : 'none',
      modalBg: modalCs.backgroundColor,
      panelFilter: panelCs.filter,
      towerImgs,
    };
  });
}

function assertCenteredIsolated(t, info, audio, st, label, { expectAudioHeld = false, checkAudio = true } = {}) {
  t.equal(info.modalHidden, false, `${label}: #modal visible`);
  t.equal(info.dock, false, `${label}: #modal is centered (not docked)`);
  t.equal(info.blocking, false, `${label}: #modal is non-blocking`);
  t.equal(info.inert, { panel: true, stage: true, topbar: false, scenes: false, tools: true }, `${label}: #panel/#stage/#board-tools inert, #topbar reachable`);
  t.expect(info.modalRect.left <= 1 && info.modalRect.right >= info.vw - 1,
    `${label}: #modal scrim spans full viewport including #panel (left=${info.modalRect.left}, right=${info.modalRect.right}, vw=${info.vw})`);
  t.expect(Math.abs(info.modalRect.top - info.topbarRect.bottom) <= 1,
    `${label}: #modal scrim starts flush at #topbar.bottom with no un-scrimmed gap (modal.top=${info.modalRect.top}, topbar.bottom=${info.topbarRect.bottom})`);
  t.expect(info.modalRect.bottom >= info.vh - 1,
    `${label}: #modal scrim reaches viewport bottom (modal.bottom=${info.modalRect.bottom}, vh=${info.vh})`);
  if (info.sheetRect) {
    t.expect(info.sheetRect.top >= info.topbarRect.bottom + info.toastLanePx - 0.5,
      `${label}: .sheet stays below --toast-lane (sheet.top=${info.sheetRect.top.toFixed(1)}, laneBottom=${(info.topbarRect.bottom + info.toastLanePx).toFixed(1)})`);
  }
  if (info.panelBesideStage) {
    t.expect(info.beforeBar.zIndex < info.panelZ && info.beforeBar.zIndex < info.modalZ,
      `${label}: body.scene-game::before stays below #panel and #modal scrim (beforeZ=${info.beforeBar.zIndex}, panelZ=${info.panelZ}, modalZ=${info.modalZ})`);
    t.expect(info.beforeBar.right <= info.panelRect.left + 0.5,
      `${label}: body.scene-game::before stops at #panel.left (before.right=${info.beforeBar.right}, panel.left=${info.panelRect.left})`);
    t.equal(info.beforeBar.overlapsPanel, false,
      `${label}: body.scene-game::before never overlaps #panel (${JSON.stringify(info.beforeBar)})`);
    t.equal(info.beforeBar.occludesTurnPx, 0,
      `${label}: body.scene-game::before slices 0 px of #panel .turn (got ${info.beforeBar.occludesTurnPx} px)`);
    t.equal(info.beforeBar.occludesTnamePx, 0,
      `${label}: body.scene-game::before slices 0 px of #panel .tname (got ${info.beforeBar.occludesTnamePx} px)`);
    t.equal(info.topRightHitModal, true,
      `${label}: #modal scrim covers top of #panel directly below #topbar (hit=${info.topRightTag})`);
  }
  t.expect(info.panelFilter !== 'none' && /brightness/i.test(info.panelFilter),
    `${label}: #panel[inert] has dimming filter (${info.panelFilter})`);
  if (expectAudioHeld) {
    if (checkAudio) t.equal(audio.kitHeld, true, `${label}: pause/passport holds audio`);
  } else {
    t.equal(st.ui.held, false, `${label}: centered turn modal does not pause game`);
    if (checkAudio) {
      t.equal(audio.kitHeld, false, `${label}: centered turn modal keeps audio unheld`);
      t.equal(audio.scheduling, true, `${label}: centered turn modal keeps music/ambience scheduling`);
    }
  }
}

export const tests = [
  {
    name: 'W6-S5-04 centered_turn_modals_isolate_desktop_panel & desktop-inert-panel-scrimmed: centered modals scrim/inert #panel with live music, docked pickers stay live, Summit suppresses duplicate Tower banner',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });

      // Unlock Web Audio before entering Trail Game so board/summit music runs live.
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 504,
        settings: { timer: 0, motion: 'reduced', theme: 'light', sound: true, music: true, ambience: true, effects: true, seenCoach: true },
      });
      await page.waitForFunction(() => {
        const a = __game.audioState();
        return a.scheduling && !a.kitHeld && a.music === 'board';
      }, null, { timeout: 4000 });

      const s0 = await t.state();
      const types = s0.board.types;
      const wagerNode = types.indexOf('wager');
      const warpNode = types.indexOf('warp');
      const ventNode = types.indexOf('vent');
      const postcardNode = types.indexOf('postcard');
      const juryNode = types.indexOf('jury');
      const catNode = types.indexOf('cat');
      const tower = s0.board.tower;
      const all4 = Object.keys(s0.board.landmarks).slice(0, 4);

      // 1. Passport modal: inert + full scrim + dimmed #panel[inert]
      await page.locator('#panel [data-act="passport"]').click();
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open');
      await t.waitFrames(2);
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Passport', { expectAudioHeld: true });
      await saveShot(page, 'w7b03-s504-passport-desktop');
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');
      await page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });

      // 1b. Pause menu modal: inert + full scrim flush to #topbar + dimmed #panel[inert]
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'pause menu open');
      await t.waitFrames(2);
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Pause menu', { expectAudioHeld: true });
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.menu === false, 3000, 'pause menu closed');
      await page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });

      // 2. Post Time wager modal (centered turn modal, live music)
      await landOn(t, wagerNode);
      await phase(t, 'wager');
      await t.waitFrames(2);
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Post Time wager');
      await saveShot(page, 'w7b03-s504-posttime-desktop');
      await page.locator('#modal [data-act="wager"][data-arg="0"]').click();
      await phase(t, 'question');
      // Docked question keeps map/Close-up/audio live while #panel behind dock is inert
      const qInfo = await inspectOverlay(page);
      const qAudio = await t.game('audioState');
      const qSt = await t.state();
      t.equal(qInfo.dock, true, 'question is docked');
      t.equal(qInfo.inert, { panel: true, stage: false, topbar: false, scenes: false, tools: false }, 'docked question keeps stage & Close-up live while #panel behind dock is inert');
      t.equal(qSt.ui.held, false, 'docked question keeps game unheld');
      t.equal(qAudio.kitHeld, false, 'docked question keeps audio unheld');
      t.equal(qAudio.scheduling, true, 'docked question keeps music scheduling');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 3. Time Warp order & orderResult (centered) -> Warp picker (docked, live!)
      await landOn(t, warpNode);
      await phase(t, 'order');
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Time Warp order');
      for (let i = 0; i < 3; i++) await page.locator('#modal [data-act="order-pick"]').nth(i).click();
      await phase(t, 'orderResult');
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Time Warp orderResult');

      // Enter docked Warp picker directly to verify docked live behavior (CD-WF6-18)
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [21, 46, 53] } } });
      await phase(t, 'warp');
      const warpInfo = await inspectOverlay(page);
      const warpAudio = await t.game('audioState');
      t.equal(warpInfo.dock, true, 'Warp picker is docked');
      t.equal(warpInfo.inert, { panel: true, stage: false, topbar: false, scenes: false, tools: false }, 'docked Warp isolates #panel while keeping stage and Close-up live');
      t.equal(warpAudio.kitHeld, false, 'docked Warp keeps audio unheld');
      t.equal(warpAudio.scheduling, true, 'docked Warp keeps audio scheduling');

      // 4. Docked Ride the trolley & Which stop? routes picker (CD-WF6-18)
      await t.game('setState', { trail: { phase: 'roll', pending: null, roll: null, dests: [], players: [{ node: 0, tickets: 6 }] } });
      await phase(t, 'roll');
      await page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open');
      const trolInfo = await inspectOverlay(page);
      const trolAudio = await t.game('audioState');
      t.equal(trolInfo.dock, true, 'Trolley picker is docked');
      t.equal(trolInfo.inert, { panel: true, stage: false, topbar: false, scenes: false, tools: false }, 'docked Trolley isolates #panel while keeping stage and Close-up live');
      t.equal(trolAudio.kitHeld, false, 'docked Trolley keeps audio unheld');
      t.equal(trolAudio.scheduling, true, 'docked Trolley keeps audio scheduling');
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');

      // 5. Steam vent, Postcard, and Grand Jury centered turn modals
      await landOn(t, ventNode);
      await phase(t, 'vent');
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Steam vent');
      await page.locator('#modal [data-act="vent"][data-arg="0"]').click();
      await phase(t, 'roll');

      await landOn(t, postcardNode);
      await phase(t, 'postcard');
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Postcard');
      await page.locator('#modal [data-act="proceed"]').click();
      await phase(t, 'roll');

      await landOn(t, juryNode);
      await phase(t, 'jury');
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), 'Grand Jury');
      await page.locator('#modal [data-act="proceed"]').click();
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 6. Mountain node 68 in roll phase still shows .here land-tower (no regression)
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: all4, tickets: 6 }] } });
      await waitFor(t, (s) => s.trail.players[0].node === 68, 3000, 'on mountain node 68');
      const mtnRoll = await inspectOverlay(page);
      t.equal(mtnRoll.towerImgs.length, 1, 'mountain roll shows single .here land-tower');
      t.equal(mtnRoll.towerImgs[0]?.inHere, true, 'mountain roll Tower art is in #panel .here');

      // 7. Summit intro modal: centered isolation + live summit music + ONLY ONE Mountain Tower banner!
      const nb = (await t.game('act', 'adj', tower)).find((n) => types[n] === 'trail');
      await moveTo(t, nb, 1, tower);
      await phase(t, 'summit');
      await page.waitForSelector('.summit .mbanner img[data-art="land-tower"]', { timeout: 4000 });
      await t.waitFrames(2);
      const sumInfo = await inspectOverlay(page);
      const sumAudio = await t.game('audioState');
      const sumSt = await t.state();
      assertCenteredIsolated(t, sumInfo, sumAudio, sumSt, 'Summit intro (Day)');
      t.equal(sumInfo.towerImgs.length, 1, `Summit intro shows ONLY 1 land-tower image (got ${JSON.stringify(sumInfo.towerImgs)})`);
      t.equal(sumInfo.towerImgs[0]?.inSummit, true, 'sole land-tower image is inside .summit .mbanner');
      t.equal(sumInfo.towerImgs[0]?.inHere, false, 'duplicate #panel .here land-tower banner is suppressed during Summit intro');
      await saveShot(page, 'w7b03-s504-summit-desktop');

      // Night theme verification on Summit intro
      await t.game('setState', { settings: { theme: 'dark' } });
      await t.waitFrames(2);
      const sumNight = await inspectOverlay(page);
      assertCenteredIsolated(t, sumNight, await t.game('audioState'), await t.state(), 'Summit intro (Night)');
      t.equal(sumNight.towerImgs.length, 1, 'Summit intro (Night) shows single land-tower image');
      await saveShot(page, 'w7b03-s504-summit-dark-desktop');

      // Urgent Android Back notice while Summit centered modal is open: #toast stays strictly above
      // .sheet and below #topbar, #stage/#btn-zoom shift 0 px, and #modal scrim stays flush at #topbar.bottom.
      await t.game('setState', { settings: { theme: 'light' } });
      await t.waitFrames(1);
      const beforeBack = await inspectOverlay(page);
      // Wait past main.js's 700 ms post-overlay Back debounce (closing Trolley at line 256 sets overlayClosedAt).
      await page.waitForTimeout(750);
      await t.game('backGuard', { android: true, arm: true });
      await page.evaluate(() => history.back());
      await page.waitForFunction(() => /again to leave/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
      await t.waitFrames(2);
      const withBack = await inspectOverlay(page);
      t.equal(withBack.toastOn, true, 'Desktop Summit Back notice visible');
      t.expect(withBack.toastRect.top >= withBack.topbarRect.bottom - 0.5,
        `Desktop Summit Back notice clears #topbar (toast.top=${withBack.toastRect.top.toFixed(1)}, topbar.bottom=${withBack.topbarRect.bottom.toFixed(1)})`);
      t.expect(withBack.toastRect.bottom <= withBack.sheetRect.top + 0.5,
        `Desktop Summit Back notice clears .sheet (toast.bottom=${withBack.toastRect.bottom.toFixed(1)}, sheet.top=${withBack.sheetRect.top.toFixed(1)})`);
      t.expect(Math.abs(withBack.stageRect.top - beforeBack.stageRect.top) <= 0.5 && Math.abs(withBack.stageRect.height - beforeBack.stageRect.height) <= 0.5,
        'Desktop Summit Back notice causes 0 px #stage shift');
      t.expect(Math.abs(withBack.zoomRect.top - beforeBack.zoomRect.top) <= 0.5,
        'Desktop Summit Back notice causes 0 px #btn-zoom shift');
      t.expect(Math.abs(withBack.modalRect.top - withBack.topbarRect.bottom) <= 1 && withBack.beforeBar.occludesTurnPx === 0,
        'Desktop Summit Back notice keeps #modal flush at #topbar.bottom and #panel .turn unoccluded');
      await t.game('backGuard', { android: false });

      // Also verify catNode wasn't unused (keep linter happy)
      t.expect(catNode >= 0, 'catNode located');
    },
  },
  {
    name: 'W6-S5-04 compact landscape 568x320 & portrait 320x568 centered modals scrim #panel cleanly from #topbar.bottom without slicing #panel .turn',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 568, height: 320 });
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 505,
        settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true },
      });
      await phase(t, 'roll');
      const s0 = await t.state();
      const types = s0.board.types;
      const tower = s0.board.tower;
      const all4 = Object.keys(s0.board.landmarks).slice(0, 4);

      // 1. Summit intro on 568x320 landscape + urgent Back notice clearance (run before closing any
      // overlay so the 700 ms post-overlay Back debounce is never active and no fixed sleep is needed).
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: all4, tickets: 6 }] } });
      const nb = (await t.game('act', 'adj', tower)).find((n) => types[n] === 'trail');
      await moveTo(t, nb, 1, tower);
      await phase(t, 'summit');
      await page.evaluate(() => { document.querySelector('#panel').scrollTop = 0; });
      await t.waitFrames(2);
      const lsSum = await inspectOverlay(page);
      t.equal(lsSum.panelBesideStage, true, '568x320 landscape places #panel beside #stage');
      t.expect(!!lsSum.turnRect && lsSum.turnRect.top >= lsSum.topbarRect.bottom - 1 && lsSum.turnRect.top < lsSum.topbarRect.bottom + lsSum.toastLanePx,
        `568x320 unscrolled #panel .turn sits directly below #topbar (turn.top=${lsSum.turnRect?.top}, topbar.bottom=${lsSum.topbarRect.bottom})`);
      assertCenteredIsolated(t, lsSum, await t.game('audioState'), await t.state(), '568x320 Summit intro', { checkAudio: false });
      await saveShot(page, 'w7b03-s504-landscape-568x320-summit');

      await t.game('backGuard', { android: true, arm: true });
      await page.evaluate(() => history.back());
      await page.waitForFunction(() => /again to leave/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
      await t.waitFrames(2);
      const lsBack = await inspectOverlay(page);
      t.expect(lsBack.toastRect.top >= lsBack.topbarRect.bottom - 0.5 && lsBack.toastRect.bottom <= lsBack.sheetRect.top + 0.5,
        `568x320 Summit Back notice sits between #topbar and .sheet (toast=${lsBack.toastRect.top.toFixed(1)}..${lsBack.toastRect.bottom.toFixed(1)}, topbar.bottom=${lsBack.topbarRect.bottom.toFixed(1)}, sheet.top=${lsBack.sheetRect.top.toFixed(1)})`);
      t.expect(Math.abs(lsBack.stageRect.top - lsSum.stageRect.top) <= 0.5 && Math.abs(lsBack.stageRect.height - lsSum.stageRect.height) <= 0.5,
        '568x320 Summit Back notice causes 0 px #stage shift');
      await t.game('backGuard', { android: false });

      // 2. Portrait 320x568 centered modal scrim starts flush at #topbar.bottom while .sheet stays below --toast-lane.
      await page.setViewportSize({ width: 320, height: 568 });
      await t.waitFrames(2);
      const portSum = await inspectOverlay(page);
      t.equal(portSum.panelBesideStage, false, '320x568 portrait stacks #panel below #stage');
      assertCenteredIsolated(t, portSum, await t.game('audioState'), await t.state(), '320x568 Summit intro', { checkAudio: false });
      await saveShot(page, 'w7b03-s504-portrait-320x568-summit');

      // 3. Return to 568x320 landscape roll phase: Passport (Day & Night) and Pause menu
      await page.setViewportSize({ width: 568, height: 320 });
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 0, stamps: [], tickets: 3 }] } });
      await phase(t, 'roll');
      await page.evaluate(() => { document.querySelector('#panel').scrollTop = 0; });
      await page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, '568x320 passport open');
      await t.waitFrames(2);
      const lsPass = await inspectOverlay(page);
      assertCenteredIsolated(t, lsPass, await t.game('audioState'), await t.state(), '568x320 Passport (Day)', { expectAudioHeld: true, checkAudio: false });
      await saveShot(page, 'w7b03-s504-landscape-568x320-passport');

      await t.game('setState', { settings: { theme: 'dark' } });
      await t.waitFrames(2);
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), '568x320 Passport (Night)', { expectAudioHeld: true, checkAudio: false });
      await t.game('setState', { settings: { theme: 'light' } });
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, '568x320 passport closed');

      await page.evaluate(() => { document.querySelector('#panel').scrollTop = 0; });
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, '568x320 pause menu open');
      await t.waitFrames(2);
      assertCenteredIsolated(t, await inspectOverlay(page), await t.game('audioState'), await t.state(), '568x320 Pause menu', { expectAudioHeld: true, checkAudio: false });
      await page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.menu === false, 3000, '568x320 pause menu closed');
    },
  },
];
