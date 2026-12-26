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
    const panel = document.querySelector('#panel');
    const stage = document.querySelector('#stage');
    const topbar = document.querySelector('#topbar');
    const scenes = document.querySelector('#scenes');
    const tools = document.querySelector('#board-tools');
    const panelCs = getComputedStyle(panel);
    const modalCs = getComputedStyle(modal);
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
      panelRect: panel.getBoundingClientRect().toJSON(),
      topbarRect: topbar.getBoundingClientRect().toJSON(),
      modalBg: modalCs.backgroundColor,
      panelFilter: panelCs.filter,
      towerImgs,
    };
  });
}

function assertCenteredIsolated(t, info, audio, st, label, { expectAudioHeld = false } = {}) {
  t.equal(info.modalHidden, false, `${label}: #modal visible`);
  t.equal(info.dock, false, `${label}: #modal is centered (not docked)`);
  t.equal(info.blocking, false, `${label}: #modal is non-blocking`);
  t.equal(info.inert, { panel: true, stage: true, topbar: false, scenes: false, tools: true }, `${label}: #panel/#stage/#board-tools inert, #topbar reachable`);
  t.expect(info.modalRect.left <= 1 && info.modalRect.right >= info.vw - 1,
    `${label}: #modal scrim spans full viewport including #panel (left=${info.modalRect.left}, right=${info.modalRect.right}, vw=${info.vw})`);
  t.expect(info.modalRect.top >= info.topbarRect.bottom - 0.5,
    `${label}: #modal scrim sits below #topbar (modal.top=${info.modalRect.top}, topbar.bottom=${info.topbarRect.bottom})`);
  t.expect(info.panelFilter !== 'none' && /brightness/i.test(info.panelFilter),
    `${label}: #panel[inert] has dimming filter (${info.panelFilter})`);
  if (expectAudioHeld) {
    t.equal(audio.kitHeld, true, `${label}: pause/passport holds audio`);
  } else {
    t.equal(st.ui.held, false, `${label}: centered turn modal does not pause game`);
    t.equal(audio.kitHeld, false, `${label}: centered turn modal keeps audio unheld`);
    t.equal(audio.scheduling, true, `${label}: centered turn modal keeps music/ambience scheduling`);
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
      t.equal(warpInfo.inert, { panel: false, stage: false, topbar: false, scenes: false, tools: false }, 'docked Warp keeps stage, Close-up, and panel live');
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
      t.equal(trolInfo.inert, { panel: false, stage: false, topbar: false, scenes: false, tools: false }, 'docked Trolley keeps stage, Close-up, and panel live');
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
      t.expect(sumNight.panelFilter !== 'none' && /brightness/i.test(sumNight.panelFilter), `Summit intro (Night) #panel[inert] filter dimmed (${sumNight.panelFilter})`);
      t.equal(sumNight.towerImgs.length, 1, 'Summit intro (Night) shows single land-tower image');
      await saveShot(page, 'w7b03-s504-summit-dark-desktop');

      // Also verify catNode wasn't unused (keep linter happy)
      t.expect(catNode >= 0, 'catNode located');
    },
  },
];
