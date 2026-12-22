// WF-7 Wave 5 Batch W5-B10 regression tests for W6-S4-04 (day_choose_transient_scrim_pops_targets):
// Subtle transient Day-only scrim (grade < 0.35, rgba(28,22,14,0.14*alpha)) during active choose,
// Trolley, and Time Warp offers; idle Day board stays full bright, clears immediately on selection,
// never rebuilds ensureCache() (LEGACY-CD-WF6-02), and never dims Night or deep-Dusk (LEGACY-CD-WF2-02).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, H1, waitFor, phase } from './helpers.mjs';

// Sample average luminance of 4 quiet painted-terrain/sky board regions (far from Turn-1 rings, tokens, plates, and moving clouds).
async function sampleBoardLum(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const w = cv.width, h = cv.height;
    const pts = [[0.66, 0.16], [0.84, 0.24], [0.58, 0.32], [0.88, 0.80]];
    let sum = 0, n = 0;
    for (const [fx, fy] of pts) {
      const cx = Math.round(w * fx), cy = Math.round(h * fy);
      const data = ctx.getImageData(cx - 4, cy - 4, 9, 9).data;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        n++;
      }
    }
    return +(sum / n).toFixed(2);
  });
}

export const tests = [
  {
    name: 'W6-S4-04 day_choose_transient_scrim_pops_targets: Day choose/trolley/warp draw transient scrim without touching cache; idle Day, Night, and deep-Dusk stay un-dimmed',
    viewports: ['desktop'],
    async run(t) {
      const shotDir = process.env.W5_B10_SHOT_DIR;
      await soloGame(t, {
        target: 4,
        seed: 74,
        players: [H1],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'Day trail idle');
      // Clear initial Departure toast via a roll + reset to roll so #stage height is identical between roll and choose frames
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], pending: null } });
      await phase(t, 'roll');
      await t.game('act', 'ui', 'fit');
      await t.waitFrames(4);

      // 1. Idle Day (phase='roll'): zero scrim, full bright palette
      const idleSt = await t.state();
      const idleLum = await sampleBoardLum(t.page);
      t.equal(idleSt.ui.choiceScrim, 0, 'Day roll: choiceScrim is 0');
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, 's404-day-roll-desktop.png') });
      }

      // 2. Day choose: transient scrim active (0.14), cache NOT rebuilt, board measurably stepped back
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await waitFor(t, (s) => s.ui.rings === 1, 4000, 'Day choose rings full');
      await t.waitFrames(3);
      const chooseSt = await t.state();
      const chooseLum = await sampleBoardLum(t.page);
      t.equal(chooseSt.ui.choiceScrim, 0.14, 'Day choose: choiceScrim is 0.14');
      t.equal(chooseSt.ui.cacheBuilds, idleSt.ui.cacheBuilds, 'Day choose scrim never rebuilds terrain cache (LEGACY-CD-WF6-02)');
      t.expect(idleLum - chooseLum >= 6 && idleLum - chooseLum <= 35, `Day choose dims background subtly (idle=${idleLum} -> choose=${chooseLum}, delta=${(idleLum - chooseLum).toFixed(2)})`);
      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, 's404-day-choose-desktop.png') });
      }

      // 3. Picking a destination immediately clears the scrim and restores full Day brightness
      await t.game('act', 'chooseIndex', 0);
      await t.game('act', 'finishAnim');
      await waitFor(t, (s) => s.trail.phase !== 'choose', 4000, 'left choose phase');
      await t.waitFrames(3);
      const afterSt = await t.state();
      const afterLum = await sampleBoardLum(t.page);
      t.equal(afterSt.ui.choiceScrim, 0, 'scrim clears immediately after choosing destination');
      t.expect(Math.abs(afterLum - idleLum) <= 2.5, `Day background returns to full brightness (after=${afterLum}, idle=${idleLum})`);

      // 4. Day Trolley and Time Warp offers also apply the transient scrim and clear when dismissed
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: 0, stamps: [], tickets: 4 }] } });
      await phase(t, 'roll');
      await t.waitFrames(2);
      await t.game('act', 'ui', 'trolley-open');
      await waitFor(t, (s) => s.ui.modal === 'trolley' && !!s.ui.travelPreview, 4000, 'Day trolley open');
      await t.waitFrames(3);
      const trolleySt = await t.state();
      const trolleyLum = await sampleBoardLum(t.page);
      t.equal(trolleySt.ui.choiceScrim, 0.14, 'Day Trolley: choiceScrim is 0.14');
      t.expect(idleLum - trolleyLum >= 6, `Day Trolley steps back background (idle=${idleLum} -> trolley=${trolleyLum})`);

      await t.page.click('#modal [data-act="close-modal"], #modal .btn:has-text("Cancel")');
      await waitFor(t, (s) => s.ui.modal === null && !s.ui.travelPreview, 4000, 'Day trolley closed');
      await t.waitFrames(3);
      t.equal((await t.state()).ui.choiceScrim, 0, 'Day Trolley cancel clears scrim immediately');

      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [5, 11, 21, 25] } } });
      await phase(t, 'warp');
      await t.waitFrames(3);
      const warpSt = await t.state();
      t.equal(warpSt.ui.choiceScrim, 0.14, 'Day Time Warp: choiceScrim is 0.14');

      // 5. Full-motion Day choose respects S1-09 ring delay (ringFirst===0 -> choiceScrim rises with ringAlpha)
      await t.game('setState', { settings: { motion: 'full', theme: 'light' }, trail: { phase: 'roll', pending: null, players: [{ node: 0, stamps: [], tickets: 4 }] } });
      await phase(t, 'roll');
      await t.game('act', 'roll', 2);
      const fullDone = await waitFor(t, (s) => s.trail.phase === 'choose' && s.ui.rings === 1, 4000, 'Full motion Day rings');
      t.equal(fullDone.ui.ringFirst, 0, 'Full motion preserves S1-09 ringFirst === 0');
      t.equal(fullDone.ui.choiceScrim, 0.14, 'Full motion Day scrim reaches 0.14 with rings');

      // 6. Night theme (grade === 1): ZERO scrim in choose
      await t.game('setState', { settings: { motion: 'reduced', theme: 'dark' }, trail: { phase: 'roll', pending: null, players: [{ node: 0, stamps: [], tickets: 4 }] } });
      await waitFor(t, (s) => s.ui.theme === 'dark' && s.art.pending === 0 && s.trail.phase === 'roll', 8000, 'Night roll ready');
      await t.waitFrames(4);
      const nightRollLum = await sampleBoardLum(t.page);
      t.equal((await t.state()).ui.choiceScrim, 0, 'Night roll: choiceScrim is 0');

      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.waitFrames(4);
      const nightChooseSt = await t.state();
      const nightChooseLum = await sampleBoardLum(t.page);
      t.equal(nightChooseSt.ui.choiceScrim, 0, 'Night choose: choiceScrim stays 0 (LEGACY-CD-WF2-02)');
      t.expect(Math.abs(nightChooseLum - nightRollLum) <= 1.5, `Night choose applies zero dimming (roll=${nightRollLum}, choose=${nightChooseLum})`);
      if (shotDir) {
        await t.page.screenshot({ path: path.join(shotDir, 's404-night-choose-desktop.png') });
      }

      // 7. Deep Dusk (grade >= 0.35, 4/4 stamps -> duskA = 0.55): ZERO scrim in choose
      await t.game('setState', {
        settings: { motion: 'reduced', theme: 'dusk' },
        trail: {
          phase: 'roll',
          pending: null,
          players: [{ node: 0, stamps: ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'], tickets: 4 }],
        },
      });
      await waitFor(t, (s) => s.ui.dusk >= 0.5 && s.art.pending === 0 && s.trail.phase === 'roll', 8000, 'Deep Dusk roll ready');
      await t.waitFrames(4);
      const duskRollLum = await sampleBoardLum(t.page);
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.waitFrames(4);
      const duskChooseSt = await t.state();
      const duskChooseLum = await sampleBoardLum(t.page);
      t.equal(duskChooseSt.ui.choiceScrim, 0, 'Deep Dusk (grade >= 0.35) choose: choiceScrim stays 0');
      t.expect(Math.abs(duskChooseLum - duskRollLum) <= 1.5, `Deep Dusk choose applies zero dimming (roll=${duskRollLum}, choose=${duskChooseLum})`);
    },
  },
];
