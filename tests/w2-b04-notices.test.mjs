// WF-7 Wave 2 Batch W2-B04 — W2-S1-05 (+ WAVE-CONTEXT Back/Warp/Journal notice checks):
// Reserved top-rail --toast-h above map/Warp/sheets, Departure immediate retirement,
// protected-surface achievement deferral with single synchronized cue & live announcement,
// urgent Back notice priority, and Night non-cyan toast chrome.
import { soloGame, landOn, phase, waitFor, H1, H2 } from './helpers.mjs';

const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

const captureLive = () => {
  window.__live = [];
  window.addEventListener('DOMContentLoaded', () => {
    const el = document.querySelector('#live');
    if (!el) return;
    new MutationObserver(() => {
      const txt = el.textContent.trim();
      if (txt) window.__live.push(txt);
    }).observe(el, { childList: true, subtree: true, characterData: true });
  });
};

export const tests = [
  {
    name: 'W2-S1-05 Departure clears stage/panel, retires on Roll and rapid Passport/Record/Journal, and first named route starts in view',
    initScript: captureLive,
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      for (const motion of ['full', 'reduced']) {
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });
        await soloGame(t, { players: [H1, H2], target: 6, seed: 297, settings: { timer: 0, motion, seenCoach: false, passScreen: false, sound: false } });
        // Departure appears in reserved rail strictly above #stage and clear of #panel
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 3000 });
        const dep = await page.evaluate(() => {
          const toast = document.querySelector('#toast').getBoundingClientRect();
          const stage = document.querySelector('#stage').getBoundingClientRect();
          const zoom = document.querySelector('#btn-zoom').getBoundingClientRect();
          const panel = document.querySelector('#panel').getBoundingClientRect();
          const topbar = document.querySelector('#topbar').getBoundingClientRect();
          const roll = document.querySelector('[data-act="roll"]').getBoundingClientRect();
          const cs = getComputedStyle(document.body);
          return { toast: toast.toJSON(), stage: stage.toJSON(), zoom: zoom.toJSON(), panel: panel.toJSON(), topbar: topbar.toJSON(), roll: roll.toJSON(),
            pe: getComputedStyle(document.querySelector('#toast')).pointerEvents,
            toastLane: cs.getPropertyValue('--toast-lane').trim(),
            toastH: cs.getPropertyValue('--toast-h').trim() };
        });
        t.equal(dep.pe, 'none', `${motion}: departure toast is pointer-transparent`);
        t.expect(parseFloat(dep.toastLane) > 0, `${motion}: fixed --toast-lane reserved (${dep.toastLane})`);
        t.equal(dep.toastH, '0px', `${motion}: --toast-h stays 0px on Trail Game (no dynamic #stage resize)`);
        t.expect(!hitRect(dep.toast, dep.stage), `${motion}: departure sits above #stage (toast.bottom=${dep.toast.bottom.toFixed(1)} stage.top=${dep.stage.top.toFixed(1)})`);
        t.expect(!hitRect(dep.toast, dep.panel), `${motion}: departure clears #panel`);
        t.expect(!hitRect(dep.toast, dep.topbar), `${motion}: departure clears #topbar`);

        // Roll immediately -> Departure retires with 0 px #stage / #btn-zoom reflow, first full named route visible before scroll
        await page.locator('[data-act="roll"]').click();
        await phase(t, ['choose', 'stuck']);
        const afterRoll = await page.evaluate(() => {
          const el = document.querySelector('#toast');
          const dest = document.querySelector('#panel .dest');
          const dr = dest ? dest.getBoundingClientRect() : null;
          return { on: el.classList.contains('on'), text: el.textContent,
            stage: document.querySelector('#stage').getBoundingClientRect().toJSON(),
            zoom: document.querySelector('#btn-zoom').getBoundingClientRect().toJSON(),
            toastH: getComputedStyle(document.body).getPropertyValue('--toast-h').trim(),
            destInView: !!dr && dr.top >= 0 && dr.bottom <= innerHeight,
            destName: dest?.querySelector('.dname')?.textContent || '' };
        });
        t.equal(afterRoll.on, false, `${motion}: departure retired immediately on Roll`);
        t.equal(afterRoll.toastH, '0px', `${motion}: --toast-h remains 0px on Roll`);
        t.expect(Math.abs(afterRoll.stage.top - dep.stage.top) <= 0.5 && Math.abs(afterRoll.stage.height - dep.stage.height) <= 0.5,
          `${motion}: #stage stays pinned with 0 px reflow on Roll (${dep.stage.top} -> ${afterRoll.stage.top})`);
        t.expect(Math.abs(afterRoll.zoom.top - dep.zoom.top) <= 0.5,
          `${motion}: #btn-zoom stays pinned with 0 px vertical shift on Roll (${dep.zoom.top} -> ${afterRoll.zoom.top})`);
        if (afterRoll.destName) t.expect(afterRoll.destInView, `${motion}: first named route (${afterRoll.destName}) visible before scroll`);
      }

      // Rapid Passport, Record, and Journal before Departure expires
      if (phone) await page.setViewportSize({ width: 320, height: 568 });
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', textScale: 1.3, seenCoach: true, sound: false } });
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');
      // Start a brand-new trip so Departure is live, then immediately open Passport, then jump to Record -> Journal facts
      await t.game('newGame', { mode: 'trail', players: [H1], target: 4, seed: 297 });
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 3000 });
      await t.game('act', 'ui', 'passport');
      const ppToast = await page.evaluate(() => ({ on: document.querySelector('#toast').classList.contains('on'), text: document.querySelector('#toast').textContent }));
      t.equal(ppToast.on, false, 'rapid Passport retires Departure immediately');
      await t.game('act', 'ui', 'close-modal');
      await t.game('newGame', { mode: 'trail', players: [H1], target: 4, seed: 297 });
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 3000 });
      await t.game('scene', 'record');
      await page.locator('[data-act="journal-facts"][data-arg="row"]').click();
      const jrToast = await page.evaluate(() => ({ on: document.querySelector('#toast').classList.contains('on'), text: document.querySelector('#toast').textContent, facts: document.querySelectorAll('#jfacts-row li').length }));
      t.equal(jrToast.on, false, 'rapid Record/Journal retires Departure immediately');
      t.equal(jrToast.facts, 5, 'Journal earned facts remain uncovered and readable');
    },
  },
  {
    name: 'W2-S1-05 achievements defer on Passport/Warp/Record, announce & chime once, and urgent Back notice clears upper map & top of Warp',
    initScript: captureLive,
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      if (phone) await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1280, height: 800 });
      await page.mouse.click(5, 5);
      await waitFor(t, s => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'dark', sound: true, effects: true, seenCoach: true } });
      await page.evaluate(() => { window.__live.length = 0; });
      const played0 = (await t.state()).audio.played;
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 4000 });

      // Check Night toast border has no #4FC3FF cyan leak (LEGACY-CD-WF5-03) and clears #stage & .qcard
      const fbCheck = await page.evaluate(() => {
        const toast = document.querySelector('#toast').getBoundingClientRect();
        const stage = document.querySelector('#stage').getBoundingClientRect();
        const card = document.querySelector('.qcard').getBoundingClientRect();
        const border = getComputedStyle(document.querySelector('#toast .toast-i')).borderTopColor;
        return { toast: toast.toJSON(), stage: stage.toJSON(), card: card.toJSON(), border };
      });
      t.expect(!hitRect(fbCheck.toast, fbCheck.stage), 'achievement clears #stage during feedback');
      t.expect(!hitRect(fbCheck.toast, fbCheck.card), 'achievement clears .qcard during feedback');
      t.expect(fbCheck.border !== 'rgb(79, 195, 255)', 'Night toast border avoids cyan #4FC3FF: ' + fbCheck.border);
      await page.waitForTimeout(80);
      const st1 = await t.state();
      const achAudio1 = st1.audio.log.slice(-Math.min(st1.audio.played - played0, st1.audio.log.length)).filter(c => c.name === 'achieve').length;
      const achLive1 = await page.evaluate(() => window.__live.filter(m => /Achievement earned: Ink on the Passport/i.test(m)).length);
      t.equal(achAudio1, 1, 'exactly one achieve sound on display');
      t.equal(achLive1, 1, 'exactly one live announcement on display');

      // Continue & immediately open Passport -> achievement suspends cleanly (Passport heading clear)
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('act', 'ui', 'passport');
      const ppState = await page.evaluate(() => ({
        on: document.querySelector('#toast').classList.contains('on'),
        focus: document.activeElement?.dataset?.key || '',
      }));
      t.equal(ppState.on, false, 'achievement suspended while Passport is open');
      t.expect(ppState.focus.startsWith('close-modal'), 'Passport focus stays on Close: ' + ppState.focus);

      // Trigger urgent Android Back notice while Passport is closed (on Warp in Fit view!)
      await t.game('act', 'ui', 'close-modal');
      // Achievement resumes in free space on Roll WITHOUT repeating sound or live announcement
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 3000 });
      await page.waitForTimeout(80);
      const st2 = await t.state();
      const achAudio2 = st2.audio.log.slice(-Math.min(st2.audio.played - played0, st2.audio.log.length)).filter(c => c.name === 'achieve').length;
      const achLive2 = await page.evaluate(() => window.__live.filter(m => /Achievement earned: Ink on the Passport/i.test(m)).length);
      t.equal(achAudio2, 1, 'resumed achievement never replays achieve sound');
      t.equal(achLive2, 1, 'resumed achievement never repeats live announcement');

      // Enter Warp in Fit mode: achievement defers off top of Warp; Back notice clears upper map & top of Warp!
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [21, 46, 53] } } });
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(4000);
      const warpQuiet = await page.evaluate(() => document.querySelector('#toast').classList.contains('on'));
      t.equal(warpQuiet, false, 'achievement banner deferred during Warp (clears top of Warp)');

      // Trigger real Android Back guard notice while on 320px Fit Warp (wait past 700ms post-Passport Back debounce)
      await page.waitForTimeout(750);
      await t.game('backGuard', { android: true, arm: true });
      await page.evaluate(() => history.back());
      await page.waitForFunction(() => /again to leave the trail/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
      await t.waitForStable(4000);
      const warpBack = await page.evaluate(() => {
        const toast = document.querySelector('#toast').getBoundingClientRect();
        const stage = document.querySelector('#stage').getBoundingClientRect();
        const warp = document.querySelector('#modal .map-list').getBoundingClientRect();
        const topbar = document.querySelector('#topbar').getBoundingClientRect();
        return { toast: toast.toJSON(), stage: stage.toJSON(), warp: warp.toJSON(), topbar: topbar.toJSON(),
          text: document.querySelector('#toast').textContent,
          pe: getComputedStyle(document.querySelector('#toast')).pointerEvents };
      });
      t.equal(warpBack.pe, 'none', 'Back notice is pointer-transparent');
      t.expect(!hitRect(warpBack.toast, warpBack.stage), `Back notice clears upper map (toast.bottom=${warpBack.toast.bottom.toFixed(1)} stage.top=${warpBack.stage.top.toFixed(1)})`);
      t.expect(!hitRect(warpBack.toast, warpBack.warp), `Back notice clears top of Warp (toast.bottom=${warpBack.toast.bottom.toFixed(1)} warp.top=${warpBack.warp.top.toFixed(1)})`);
      t.expect(!hitRect(warpBack.toast, warpBack.topbar), 'Back notice clears topbar');
      await t.shot(phone ? 'w2s105-320-fit-warp-back-notice' : 'w2s105-desktop-fit-warp-back-notice', { wait: false });
      await t.game('backGuard', { android: false });
    },
  },
];
