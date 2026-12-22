// WF-7 Wave 5 Batch W5-B03 — W6-S5-02 (CD-WF6-18):
// Docked active-turn map pickers ('trolley' and 'routes') do not trigger pause holds:
// audioState().kitHeld stays false, board music and district ambience keep scheduling,
// board animation clock advances live, opening 'routes' logs one 'page' cue, and
// audiokit.js hold() uses a 15 ms linear de-click ramp on a running visible AudioContext
// while keeping a 0 ms cut when hidden or suspended.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

function instrumentGainRamp() {
  if (window.__w5b03RampInst) return;
  const R = (window.__w5b03RampInst = { ramps: [], hardZeros: [] });
  const origRamp = AudioParam.prototype.linearRampToValueAtTime;
  const origSet = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.linearRampToValueAtTime = function (value, endTime) {
    if (value === 0) R.ramps.push({ dt: +(endTime - this.__lastCtxTime || 0).toFixed(4), endTime });
    return origRamp.apply(this, arguments);
  };
  AudioParam.prototype.setValueAtTime = function (value, startTime) {
    this.__lastCtxTime = startTime;
    if (value === 0) R.hardZeros.push({ startTime });
    return origSet.apply(this, arguments);
  };
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

export const tests = [
  {
    name: 'W6-S5-02 trolley_and_routes_keep_soundscape_and_board_alive: docked Trolley and Which stop? keep audio scheduling, advance board time, log page on routes open, and de-click Menu hold',
    viewports: ['desktop', 'mobile'],
    initScript: instrumentGainRamp,
    async run(t) {
      await unlockAudio(t);
      await soloGame(t, {
        seed: 61,
        target: 6,
        players: [H1],
        settings: { motion: 'full', seenCoach: true, timer: 0, sound: true, music: true, ambience: true, effects: true },
      });
      await t.page.waitForFunction(
        () => {
          const a = __game.audioState();
          return a.scheduling && !a.kitHeld && a.music === 'board' && a.ambience !== null;
        },
        null,
        { timeout: 4000 },
      );
      const aBeforeTrolley = await t.game('audioState');

      // 1. Open Trolley picker (T / button): kitHeld stays false, music & ambience stay scheduled, board animation advances.
      await t.page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open');

      const aTrolley = await t.game('audioState');
      const sTrolley0 = await t.state();
      const sc0 = (await t.game('act', 'streetcar')).phase;
      t.equal(sTrolley0.ui.held, false, 'trolley picker does not pause game');
      t.equal(aTrolley.kitHeld, false, 'trolley picker keeps kitHeld === false');
      t.equal(aTrolley.scheduling, true, 'trolley picker keeps audio scheduler running');
      t.equal(aTrolley.music, 'board', 'trolley picker keeps board music live');
      t.equal(aTrolley.ambience, aBeforeTrolley.ambience, 'trolley picker keeps district ambience live');

      await waitFor(t, (s) => s.ui.draws > sTrolley0.ui.draws + 3, 3000, 'board redraws while trolley open');
      const sc1 = (await t.game('act', 'streetcar')).phase;
      t.expect(sc1 !== sc0, `board animation clock advances while trolley open (${sc0} -> ${sc1})`);

      // Close Trolley picker cleanly.
      await t.page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');

      // 2. Roll 1 from Start (node 0): nodes 21 and 49 share an overlapping hit zone at their midpoint.
      await t.game('setState', { trail: { players: [{ node: 0 }] } });
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.waitForStable(6000);

      const pt = await t.page.evaluate(() => {
        const a = __game.act('screenOf', 21);
        const b = __game.act('screenOf', 49);
        const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        const hit = __game.act('mapHit', x, y);
        return { x, y, hit };
      });
      t.expect(pt.hit && (pt.hit.ids.length > 1 || pt.hit.conflict), `located overlapping board cluster for routes picker: ${JSON.stringify(pt.hit)}`);

      // Wait out MIN_GAP (80 ms) before opening routes so 'page' cue is not debounced.
      await t.page.waitForTimeout(100);
      const aBeforeRoutes = await t.game('audioState');
      const playedBefore = (await t.state()).audio.played;

      if (t.viewport === 'mobile') await t.page.touchscreen.tap(pt.x, pt.y);
      else await t.page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'routes modal open');

      const aRoutes = await t.game('audioState');
      const sRoutes0 = await t.state();
      const rsc0 = (await t.game('act', 'streetcar')).phase;
      const delta = sRoutes0.audio.played - playedBefore;
      const newCues = delta > 0 ? sRoutes0.audio.log.slice(-delta).map((c) => c.name) : [];
      t.equal(newCues.filter((n) => n === 'page').length, 1, `opening routes logs one page cue (${newCues.join(', ')})`);
      t.equal(sRoutes0.ui.held, false, 'routes picker does not pause game');
      t.equal(aRoutes.kitHeld, false, 'routes picker keeps kitHeld === false');
      t.equal(aRoutes.scheduling, true, 'routes picker keeps audio scheduler running');
      t.equal(aRoutes.music, 'board', 'routes picker keeps board music live');
      t.equal(aRoutes.ambience, aBeforeRoutes.ambience, 'routes picker keeps district ambience live');

      await waitFor(t, (s) => s.ui.draws > sRoutes0.ui.draws + 3, 3000, 'board redraws while routes open');
      const rsc1 = (await t.game('act', 'streetcar')).phase;
      t.expect(rsc1 !== rsc0, `board animation clock advances while routes open (${rsc0} -> ${rsc1})`);

      // Close routes cleanly.
      await t.page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'routes closed');

      // 3. Opening Pause menu on a running visible AudioContext schedules a 15 ms linear de-click ramp (not a 0 ms cut).
      await t.page.evaluate(() => { window.__w5b03RampInst.ramps.length = 0; window.__w5b03RampInst.hardZeros.length = 0; });
      await t.game('act', 'ui', 'menu');
      const aMenu = await t.game('audioState');
      const rampCheck = await t.page.evaluate(() => ({
        ramps: window.__w5b03RampInst.ramps.slice(),
        hardZeros: window.__w5b03RampInst.hardZeros.slice(),
      }));
      t.equal(aMenu.kitHeld, true, 'Menu pause still holds kit');
      t.equal(aMenu.scheduling, false, 'Menu pause still stops scheduler');
      t.equal(aMenu.retiring, 0, 'Menu pause still drains retiring list');
      t.expect(rampCheck.ramps.filter((r) => Math.abs(r.dt - 0.015) <= 0.002).length >= 2,
        `running visible hold() schedules 15 ms linear ramps on musicLevelBus & ambBus: ${JSON.stringify(rampCheck.ramps)}`);
      await t.game('act', 'ui', 'close-modal');
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });

      // 4. Hiding the tab retains the immediate 0 ms cut (no 15 ms ramp while suspended/hidden).
      await t.page.evaluate(() => {
        window.__w5b03RampInst.ramps.length = 0;
        window.__w5b03RampInst.hardZeros.length = 0;
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: 'hidden' },
          hidden: { configurable: true, value: true },
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const hidCheck = await t.page.evaluate(() => ({
        ramps: window.__w5b03RampInst.ramps.slice(),
        hardZeros: window.__w5b03RampInst.hardZeros.slice(),
        audio: __game.audioState(),
      }));
      t.equal(hidCheck.audio.kitHeld, true, 'hidden hold parks kit');
      t.equal(hidCheck.ramps.length, 0, 'hidden hold uses 0 ms cut without 15 ms ramp');
      t.expect(hidCheck.hardZeros.length >= 2, 'hidden hold zeroes buses immediately');
      await t.page.evaluate(() => {
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: 'visible' },
          hidden: { configurable: true, value: false },
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    },
  },
];
