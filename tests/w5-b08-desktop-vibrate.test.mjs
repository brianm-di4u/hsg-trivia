// WF-7 Wave 5 Batch W5-B08 regression tests for W6-S6-03:
// Shared canVibrate() gates both Settings Vibration visibility and haptic() calls:
// desktop (fine pointer only) hides Settings Vibration and emits 0 navigator.vibrate() calls
// across wrong answer, landmark stamp, and Summit win; touch mobile shows Settings Vibration,
// emits pulses when enabled, and emits 0 pulses when switched Off.
import { H1, soloGame, landOn, phase } from './helpers.mjs';

const ALL = ['Sports', 'Entertainment', 'Nature & Lakes', 'People', 'History', 'Places & Landmarks', 'Food & Culture', 'Legends & Oddities'];
const recordVibration = () => {
  window.__vib = [];
  navigator.vibrate = (p) => { window.__vib.push(p); return true; };
};

export const tests = [
  {
    name: 'W6-S6-03 desktop_vibrate_matches_settings_visibility: desktop hides Vibration and emits 0 vibrate calls while mobile shows Vibration and gates pulses on toggle',
    viewports: ['desktop', 'mobile'],
    initScript: recordVibration,
    async run(t) {
      const page = t.page;
      const isCoarse = await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);
      await t.game('scene', 'settings');
      const vibGroupCount = await page.locator('#scene-settings [role="radiogroup"][aria-label="Vibration"]').count();
      if (t.viewport === 'desktop') {
        t.equal(isCoarse, false, 'desktop viewport has fine pointer only (any-pointer: coarse === false)');
        t.equal(vibGroupCount, 0, 'desktop Settings hides Vibration switch');
      } else {
        t.equal(isCoarse, true, 'mobile touch viewport reports coarse pointer');
        t.equal(vibGroupCount, 1, 'mobile Settings shows Vibration switch');
      }

      // Trigger wrong answer, landmark stamp, and Summit win in Full motion with haptics: true.
      await soloGame(t, { players: [H1], target: 6, seed: 511, settings: { motion: 'full', haptics: true, seenCoach: true, sound: false, timer: 0 } });
      const s0 = await t.state();
      const vib = () => page.evaluate(() => window.__vib.slice());

      // 1. Wrong answer
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 2. Landmark stamp (wait past thump animation contact)
      await landOn(t, s0.board.types.indexOf('landmark'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      if (isCoarse) {
        await page.waitForFunction(() => window.__vib.length >= 2, null, { timeout: 1500 });
      } else {
        await page.waitForTimeout(450);
      }
      await t.game('act', 'continue');
      await phase(t, ['roll', 'landed']);

      // 3. Summit win
      await t.game('setState', { trail: { phase: 'roll', players: [{ tickets: 9, node: 0, stamps: ALL.slice(0, 6) }] } });
      await landOn(t, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      await phase(t, 'over');

      const callsOn = await vib();
      if (!isCoarse) {
        t.equal(callsOn.length, 0, `desktop emits 0 navigator.vibrate() calls (got ${JSON.stringify(callsOn)})`);
      } else {
        t.equal(callsOn.length, 3, `mobile emits 3 pulses (wrong, stamp, win): ${JSON.stringify(callsOn)}`);
        // Switch Vibration Off via Settings toggle and verify 0 further pulses.
        await t.game('scene', 'settings');
        await page.locator('[data-key="set-haptics-false"]').click();
        t.equal((await t.state()).settings.haptics, false, 'mobile Vibration switched Off');
        await soloGame(t, { players: [H1], target: 6, seed: 512, settings: { motion: 'full', haptics: false, seenCoach: true, sound: false, timer: 0 } });
        await landOn(t, s0.board.types.indexOf('cat'));
        await phase(t, 'question');
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        t.equal((await vib()).length, 3, 'mobile emits 0 additional vibrate calls when switched Off');
      }
    },
  },
];
