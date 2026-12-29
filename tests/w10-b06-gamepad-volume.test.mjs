// WF-7 Wave 10 Batch W10-B06 regression tests for W6-S5-04:
// Settings renders a live tabular-numeral <output class="slider-val"> readout beside the Volume
// slider while keeping DOM step="1" for keyboard precision (Home + 20x ArrowRight === 0.2 / 20%).
// Gamepad D-pad Left/Right steps input[type=range] by dir * 5 (70% -> 65% -> 60% -> 65%, clamping
// cleanly at 0% and 100%), updating runtime volume, saved settings, and readout live while emitting
// paper click cues (never coin).
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W10_B06_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function fakePad() {
  window.__pad = {};
  window.__padPolls = 0;
  navigator.getGamepads = () => {
    window.__padPolls++;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad[i] })) }];
  };
}

async function press(t, btn) {
  await t.page.evaluate((b) => { window.__pad[b] = true; }, btn);
  const p0 = await t.page.evaluate(() => window.__padPolls);
  await t.page.waitForFunction((n) => window.__padPolls >= n + 2, p0, { timeout: 4000 });
  await t.page.evaluate((b) => { window.__pad[b] = false; }, btn);
  const p1 = await t.page.evaluate(() => window.__padPolls);
  await t.page.waitForFunction((n) => window.__padPolls >= n + 2, p1, { timeout: 4000 });
}

async function stepUntil(t, targetKey, dir = 13, maxSteps = 12) {
  for (let i = 0; i < maxSteps; i++) {
    const k = await t.page.evaluate(() => document.activeElement?.dataset?.key || null);
    if (k === targetKey) return true;
    await press(t, dir);
  }
  return (await t.page.evaluate(() => document.activeElement?.dataset?.key || null)) === targetKey;
}

async function recentCues(t, played0) {
  const st = await t.state();
  const n = Math.max(0, st.audio.played - played0);
  return n ? st.audio.log.slice(-Math.min(n, st.audio.log.length)).map((c) => c.name) : [];
}

export const tests = [
  {
    name: 'W6-S5-04 gamepad_volume_5pct_step_and_live_readout [desktop]: D-pad Left/Right steps Volume by 5% with live tabular <output class="slider-val"> readout and paper click while keyboard Home + 20x ArrowRight keeps 1% precision',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await t.game('setState', { settings: { sound: true, effects: true, music: false, ambience: false, volume: 0.7, motion: 'reduced', theme: 'light' } });
      await t.game('scene', 'settings');
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings scene');

      const init = await page.evaluate(() => {
        const inp = document.querySelector('input[data-setting="volume"]');
        const out = inp?.closest('.slider')?.querySelector('output.slider-val');
        const cs = out ? getComputedStyle(out) : null;
        return {
          stepAttr: inp?.getAttribute('step'),
          stepProp: inp?.step,
          val: inp?.value,
          hasOut: !!out,
          outTag: out?.tagName,
          outText: out?.textContent?.trim(),
          fvn: cs?.fontVariantNumeric,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      t.log('Desktop settings init: ' + JSON.stringify(init));
      t.equal(init.overflowX, false, 'desktop settings zero horizontal overflow');
      t.equal(init.stepAttr, '1', 'DOM step attribute stays "1"');
      t.equal(init.hasOut, true, '<output class="slider-val"> mounted beside Volume slider');
      t.equal(init.outText, '70%', 'initial Volume readout displays "70%"');
      t.expect(/tabular-nums/.test(init.fvn || ''), `readout uses tabular-nums (got "${init.fvn}")`);
      await maybeShot(page, 'w10b06-s504-settings-desktop');

      // Focus Volume via Gamepad D-pad
      t.equal(await stepUntil(t, 'volume', 13), true, 'Gamepad D-pad reaches input[data-setting="volume"]');

      // Tap 1: D-pad Left (14) -> 70% -> 65%
      const p0 = (await t.state()).audio.played;
      await press(t, 14);
      const s1 = await t.state();
      const cues1 = await recentCues(t, p0);
      t.equal(s1.settings.volume, 0.65, 'first D-pad Left steps runtime volume 0.70 -> 0.65');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '65%', 'readout updates live to "65%"');
      t.expect(cues1.includes('click') && !cues1.includes('coin'), `tap 1 emits paper click, never coin (${JSON.stringify(cues1)})`);

      // Tap 2: D-pad Left (14) -> 65% -> 60%
      const p1 = (await t.state()).audio.played;
      await press(t, 14);
      const s2 = await t.state();
      const cues2 = await recentCues(t, p1);
      t.equal(s2.settings.volume, 0.6, 'second D-pad Left steps runtime volume 0.65 -> 0.60');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '60%', 'readout updates live to "60%"');
      t.expect(!cues2.includes('coin'), `tap 2 never emits coin (${JSON.stringify(cues2)})`);
      const saved60 = await page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}').settings?.volume);
      t.equal(saved60, 0.6, 'saved settings persisted 0.60 after two D-pad Left taps');

      // Tap 3: D-pad Right (15) -> 60% -> 65%
      await press(t, 15);
      t.equal((await t.state()).settings.volume, 0.65, 'D-pad Right steps 0.60 -> 0.65');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '65%', 'readout updates live to "65%"');

      // Edge clamping: 3% -> D-pad Left -> 0%; 98% -> D-pad Right -> 100%
      await t.game('setState', { settings: { volume: 0.03 } });
      await t.game('scene', 'settings');
      t.equal(await stepUntil(t, 'volume', 13), true, 'refocus volume at 3%');
      await press(t, 14);
      t.equal((await t.state()).settings.volume, 0, '3% + D-pad Left clamps cleanly to 0');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '0%', 'readout clamps to "0%"');

      await t.game('setState', { settings: { volume: 0.98 } });
      await t.game('scene', 'settings');
      t.equal(await stepUntil(t, 'volume', 13), true, 'refocus volume at 98%');
      await press(t, 15);
      t.equal((await t.state()).settings.volume, 1, '98% + D-pad Right clamps cleanly to 1');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '100%', 'readout clamps to "100%"');

      // Fresh Settings visit: keyboard Home + 20x ArrowRight still lands exactly on 0.2 (20%)
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title', 3000, 'back to title');
      await t.game('setState', { settings: { volume: 0.7 } });
      await page.click('[data-act="goto"][data-arg="settings"]');
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'fresh settings');
      await page.locator('input[data-setting="volume"]').click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
      const saved20 = await page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}').settings?.volume);
      t.equal((await t.state()).settings.volume, 0.2, 'keyboard Home + 20x ArrowRight lands on runtime 0.2');
      t.equal(saved20, 0.2, 'keyboard Home + 20x ArrowRight persists 0.2');
      t.equal((await page.locator('output.slider-val').innerText()).trim(), '20%', 'keyboard path updates readout to "20%"');
    },
  },
  {
    name: 'W6-S5-04 mobile_volume_readout_layout [mobile]: 320x568 (100% & 130%) and 390x844 Settings keep tabular Volume readout legible with zero overflow',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      for (const [vw, vh, ts, theme, shot] of [
        [390, 844, 1, 'dark', 'w10b06-s504-settings-mobile'],
        [320, 568, 1.3, 'light', ''],
      ]) {
        await page.setViewportSize({ width: vw, height: vh });
        await t.game('setState', { settings: { volume: 0.7, textScale: ts, theme, sound: false, motion: 'reduced' } });
        await t.game('scene', 'settings');
        await waitFor(t, (s) => s.scene === 'settings', 3000, `${vw} settings`);
        const m = await page.evaluate(() => {
          const out = document.querySelector('output.slider-val');
          const r = out?.getBoundingClientRect();
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            text: out?.textContent?.trim(),
            visible: !!r && r.width > 0 && r.height > 0 && r.right <= innerWidth + 0.5,
          };
        });
        t.equal(m.overflowX, false, `${vw}x${vh} ts=${ts}: zero horizontal overflow`);
        t.equal(m.text, '70%', `${vw}x${vh} ts=${ts}: readout shows "70%"`);
        t.equal(m.visible, true, `${vw}x${vh} ts=${ts}: readout visible within viewport`);
        if (shot) await maybeShot(page, shot);
      }
    },
  },
];
