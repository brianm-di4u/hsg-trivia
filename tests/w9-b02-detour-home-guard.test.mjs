// WF-7 Wave 9 Batch W9-B02 regression tests for W6-P-N03 (CD-WF6-35):
// Clicking #btn-home from mid-Trail Settings or Help when the trip cannot be saved
// (blocked localStorage / SecurityError, v2 newer save, or pending unsaved trail) opens
// a blocking confirmation sheet instead of silently discarding G.state.trail, while
// preserving lossless #btn-home -> Title saving when storage is healthy.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B02_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function tapOrClick(t, loc) {
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

export const tests = [
  {
    name: 'W6-P-N03 detour_home_guards_unsaved_trail: blocked storage Settings/Help -> #btn-home opens blocking confirmation preserving live landmark question, Cancel resumes intact, Confirm exits cleanly',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      const page = await t.page.context().newPage();
      try {
        if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        // Block localStorage with SecurityError before page load.
        await page.addInitScript(() => {
          Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('Storage blocked', 'SecurityError'); },
          });
        });
        await page.goto(baseUrl, { waitUntil: 'load' });
        await page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });

        const subT = {
          ...t,
          page,
          state: () => page.evaluate(() => window.__game.getState()),
          game: (fn, ...args) => page.evaluate(([f, a]) => window.__game[f](...a), [fn, args]),
        };

        await soloGame(subT, {
          seed: 903,
          target: 4,
          players: [H1],
          settings: { timer: 30, motion: 'reduced', theme: 'light', sound: false, seenCoach: true },
        });
        await landOn(subT, 5);
        const q0 = await phase(subT, 'question');
        t.equal(q0.storage, false, 'storageOk is false under blocked localStorage');
        t.equal(q0.question?.purpose, 'landmark', 'active landmark question open');
        const qId = q0.question.id;

        // --- 1. Settings -> #btn-home ---
        await tapOrClick(t, page.locator('#btn-settings'));
        await waitFor(subT, (s) => s.scene === 'settings', 3000, 'opened Settings from landmark question');
        await tapOrClick(t, page.locator('#btn-home'));
        await page.waitForFunction(() => {
          const m = document.querySelector('#modal');
          return m && !m.hidden && m.classList.contains('blocking') && !!m.querySelector('[data-act="confirm-no"]');
        }, null, { timeout: 3000 });

        const stSettings = await subT.state();
        t.expect(stSettings.trail !== null && stSettings.question?.id === qId, 'Settings -> #btn-home keeps live Trail Game and landmark question intact');
        t.equal(stSettings.scene, 'settings', 'remains on Settings behind blocking confirmation');
        const modalCheck = await page.evaluate(() => ({
          blocking: document.querySelector('#modal')?.classList.contains('blocking'),
          topbarInert: !!document.querySelector('#topbar')?.inert,
          scenesInert: !!document.querySelector('#scenes')?.inert,
          focusAct: document.activeElement?.dataset?.act || null,
          text: document.querySelector('#modal')?.innerText || '',
        }));
        t.equal(modalCheck.blocking, true, 'confirmation modal is blocking');
        t.equal(modalCheck.topbarInert, true, '#topbar inert during confirmation');
        t.equal(modalCheck.scenesInert, true, '#scenes inert during confirmation');
        t.equal(modalCheck.focusAct, 'confirm-no', 'Cancel is focused by default');
        t.expect(/not being saved|without saving/i.test(modalCheck.text), `confirmation warns progress is not saved (${modalCheck.text})`);

        await maybeShot(page, `w9b02-pn03-unsaved-confirm-${t.viewport}`);

        // Cancel returns cleanly to Settings with focus on #btn-home, and Back returns to intact landmark question.
        await tapOrClick(t, page.locator('#modal [data-act="confirm-no"]'));
        await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
        t.equal((await subT.state()).scene, 'settings', 'Cancel keeps Settings open');
        t.equal(await page.evaluate(() => document.activeElement?.id), 'btn-home', 'Cancel restores focus to #btn-home');
        await tapOrClick(t, page.locator('#scene-settings [data-act="back"]'));
        const backFromSettings = await waitFor(subT, (s) => s.scene === 'game', 3000, 'returned to game from Settings');
        t.equal(backFromSettings.trail.phase, 'question', 'landmark question phase preserved');
        t.equal(backFromSettings.question?.id, qId, 'exact landmark question preserved');

        // --- 2. Help -> #btn-home -> Escape cancels ---
        await tapOrClick(t, page.locator('#btn-help'));
        await waitFor(subT, (s) => s.scene === 'help', 3000, 'opened Help from landmark question');
        await tapOrClick(t, page.locator('#btn-home'));
        await page.waitForFunction(() => {
          const m = document.querySelector('#modal');
          return m && !m.hidden && m.classList.contains('blocking') && !!m.querySelector('[data-act="confirm-yes"]');
        }, null, { timeout: 3000 });
        t.expect((await subT.state()).trail !== null, 'Help -> #btn-home keeps live Trail Game intact');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
        t.equal((await subT.state()).scene, 'help', 'Escape cancels confirmation on Help');

        // --- 3. Confirming exit discards trip cleanly to Title ---
        await tapOrClick(t, page.locator('#btn-home'));
        await page.waitForFunction(() => !document.querySelector('#modal')?.hidden && !!document.querySelector('#modal [data-act="confirm-yes"]'), null, { timeout: 3000 });
        await tapOrClick(t, page.locator('#modal [data-act="confirm-yes"]'));
        const atTitle = await waitFor(subT, (s) => s.scene === 'title', 3000, 'confirmed exit reaches Title');
        t.equal(atTitle.trail, null, 'confirmed exit clears G.state.trail');
        t.equal(atTitle.question, null, 'confirmed exit clears G.state.question');
        t.equal(atTitle.mode, null, 'confirmed exit clears G.state.mode');
      } finally {
        await page.close();
      }

      // --- 4. Newer-version v2 save (memory-only mode) also prompts without touching v2 bytes ---
      const v2Page = await t.page.context().newPage();
      const NEWER = '{"v":2,"future":{"keep":true}}';
      try {
        if (t.viewport === 'mobile') await v2Page.setViewportSize({ width: 390, height: 844 });
        else await v2Page.setViewportSize({ width: 1280, height: 800 });
        await v2Page.addInitScript((raw) => { localStorage.setItem('hs-trivia-v1', raw); }, NEWER);
        await v2Page.goto(baseUrl, { waitUntil: 'load' });
        await v2Page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
        const v2T = {
          ...t,
          page: v2Page,
          state: () => v2Page.evaluate(() => window.__game.getState()),
          game: (fn, ...args) => v2Page.evaluate(([f, a]) => window.__game[f](...a), [fn, args]),
        };
        await soloGame(v2T, { seed: 904, target: 4, players: [H1], settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });
        await tapOrClick(t, v2Page.locator('#btn-settings'));
        await waitFor(v2T, (s) => s.scene === 'settings', 3000, 'v2 Settings');
        await tapOrClick(t, v2Page.locator('#btn-home'));
        await v2Page.waitForFunction(() => !document.querySelector('#modal')?.hidden && document.querySelector('#modal')?.classList.contains('blocking'), null, { timeout: 3000 });
        t.expect((await v2T.state()).trail !== null, 'v2 memory-only detour preserves trail behind confirmation');
        t.equal(await v2Page.evaluate(() => localStorage.getItem('hs-trivia-v1')), NEWER, 'v2 save stays byte-identical');
        await tapOrClick(t, v2Page.locator('#modal [data-act="confirm-no"]'));
        await v2Page.waitForFunction(() => document.querySelector('#modal')?.hidden, null, { timeout: 3000 });
      } finally {
        await v2Page.close();
      }
    },
  },
];
