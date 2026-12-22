// WF-7 Wave 5 Batch W5-B05 regression test for W6-S2-04 (merged W6-S1-02, W6-S3-06):
// Summit weather-vane prompt, Summit miss feedback banner, and recent event log
// never leak raw internal graph node index '(6)', refer cleanly to 'Grand Promenade trailhead',
// and consistently report the true 8-movement-point climb distance to the Mountain Tower.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
const PROOF_DIR = process.env.W5_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S2-04 Summit prompt, miss feedback banner, and event log omit (6) and report 8 movement points from Grand Promenade trailhead on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 506, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL.slice(), tickets: 4 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      await phase(t, 'summit');

      // 1. Inspect Summit weather-vane prompt copy.
      const summitText = await t.page.locator('#modal .summit').innerText();
      t.expect(!/\(6\)/.test(summitText), 'Summit prompt omits internal node index (6): ' + summitText);
      t.expect(/Grand Promenade trailhead/i.test(summitText), 'Summit prompt names Grand Promenade trailhead: ' + summitText);
      t.expect(/8 movement points to the Tower/i.test(summitText), 'Summit prompt states true 8 movement points distance: ' + summitText);
      await maybeShot(t, 'w5b05-s204-summit-prompt');

      // 2. Start Summit question and submit wrong answer -> inspect miss feedback banner & event log.
      await t.game('act', 'continue');
      const qState = await phase(t, 'question');
      t.equal(qState.question.purpose, 'summit', 'Summit question opened');
      await t.game('act', 'answer', 'wrong');
      const fbState = await phase(t, 'feedback');

      const feedbackText = await t.page.locator('#modal .fb').innerText();
      const outcomeText = await t.page.locator('#modal .outcome').innerText();
      const logJoined = fbState.trail.log.join(' | ');
      t.expect(!/\(6\)/.test(feedbackText), 'Summit miss feedback card omits (6): ' + feedbackText);
      t.expect(!/\(6\)/.test(logJoined), 'Summit miss event log omits (6): ' + logJoined);
      t.expect(/Back to Grand Promenade trailhead/i.test(outcomeText), 'Summit miss outcome names Grand Promenade trailhead: ' + outcomeText);
      t.expect(/Back to Grand Promenade trailhead/i.test(fbState.trail.log[0]), 'Summit miss log names Grand Promenade trailhead: ' + fbState.trail.log[0]);
      await maybeShot(t, 'w5b05-s204-summit-miss');

      // 3. Continue back to trailhead -> verify post-return log, panel DOM log, and objective remain consistent with 8 movement points and zero (6).
      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      const retState = await waitFor(t, (s) => s.trail.phase === 'roll' && s.trail.players[0].node === 6, 4000, 'returned to trailhead');
      const panelText = await t.page.locator('#panel').innerText();
      const allLogs = retState.trail.log.join(' | ');
      t.expect(!/\(6\)/.test(panelText) && !/\(6\)/.test(allLogs), 'post-return panel & full log contain zero (6)');
      t.expect(/Grand Promenade trailhead/i.test(retState.trail.log[0]) && /8 movement points to the Mountain Tower/i.test(retState.trail.log[0]),
        'return log consistently states Grand Promenade trailhead and 8 movement points: ' + retState.trail.log[0]);
      t.expect(/8 movement points to the Mountain Tower/i.test(await t.page.locator('#panel .objective').innerText()),
        'objective consistently reports 8 movement points to the Mountain Tower');
    },
  },
];
