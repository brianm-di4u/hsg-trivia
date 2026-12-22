// WF-7 Wave 5 Batch W5-B05 regression test for W6-S2-01:
// On a fresh 320x568 portrait phone profile, Roll stays first, Trolley stays visible,
// Route 1 stays fully inside 568px after rolling, COACH[0] (roll) and COACH[1] (choose)
// are both visible inside 568px without scrolling, and an offscreen tip never silently expires.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

const overlap = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export const tests = [
  {
    name: 'W6-S2-01 mobile_coach_visible_turn1: 320x568 fresh start keeps Roll first, Route 1 in view, and COACH[0]/COACH[1] inside 568px without scrolling',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await t.page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'fresh title');
      await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 0 } });
      await t.game('scene', 'title');
      await t.waitForStable(4000);

      // Fresh profile default Trail Game flow without scrolling.
      await t.page.locator('#scene-title [data-act="goto"][data-arg="setup"]').click();
      await waitFor(t, (s) => s.scene === 'setup', 3000, 'setup');
      await t.page.locator('#scene-setup [data-act="start-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 3000, 'turn 1 roll');
      await t.waitForStable(4000);

      const mRoll = await t.page.evaluate(() => {
        const rect = (sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() || null;
        const panel = document.querySelector('#panel');
        const firstBtn = document.querySelector('#panel .action button');
        const coach = document.querySelector('#panel .coach');
        const exp = document.querySelector('#panel [data-act="express"]');
        return {
          vh: innerHeight,
          scrollTop: panel.scrollTop,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1 || panel.scrollWidth > panel.clientWidth + 1,
          firstAct: firstBtn?.dataset?.act || '',
          panel: rect('#panel'),
          turn: rect('#panel .turn'),
          roll: rect('#panel [data-act="roll"]'),
          trolley: rect('#panel [data-act="trolley-open"]'),
          coach: coach ? coach.getBoundingClientRect().toJSON() : null,
          coachId: coach?.dataset?.tip || '',
          coachSkip: rect('#panel .coach [data-act="coach-skip"]'),
          express: exp ? { disabled: exp.disabled, compact: exp.classList.contains('compact-offer'), rect: exp.getBoundingClientRect().toJSON() } : null,
        };
      });

      t.equal(mRoll.scrollTop, 0, 'roll starts at scrollTop 0');
      t.equal(mRoll.overflowX, false, 'zero horizontal overflow on 320x568 roll');
      t.equal(mRoll.firstAct, 'roll', 'Roll remains the first action in #panel (CD-WF2-09)');
      t.expect(mRoll.roll && mRoll.roll.top >= mRoll.panel.top && mRoll.roll.bottom <= 568, 'Roll fully inside 568px');
      t.expect(mRoll.trolley && mRoll.trolley.top >= mRoll.roll.bottom - 1 && mRoll.trolley.bottom <= 568, 'Turn-1 Trolley intact inside 568px (LEGACY-CD-WF6-06)');
      t.equal(mRoll.coachId, 'goal', 'COACH[0] (goal) active on Turn 1 roll');
      t.expect(mRoll.coach && mRoll.coach.top >= mRoll.trolley.bottom - 1 && mRoll.coach.bottom <= 568, `COACH[0] visible inside 568px without scrolling (got top=${mRoll.coach?.top?.toFixed(1)}, bottom=${mRoll.coach?.bottom?.toFixed(1)})`);
      t.expect(!overlap(mRoll.coach, mRoll.roll) && !overlap(mRoll.coach, mRoll.turn), 'COACH[0] does not overlap turn header or Roll');
      t.expect(mRoll.coachSkip && mRoll.coachSkip.height >= 44 && mRoll.coachSkip.bottom <= 568, 'COACH[0] Skip tips button >= 44px and inside 568px');
      t.expect(mRoll.express && mRoll.express.disabled && mRoll.express.compact, 'unaffordable Turn-1 Express is compact & disabled');
      await maybeShot(t, 'w5b05-s201-roll-320');

      // Tap Roll directly without scrolling -> choose phase keeps Route 1 AND COACH[1] inside 568px.
      await t.page.locator('#panel [data-act="roll"]').tap();
      await phase(t, 'choose');
      await t.waitForStable(4000);

      const mChoose = await t.page.evaluate(() => {
        const rect = (sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() || null;
        const panel = document.querySelector('#panel');
        const coach = document.querySelector('#panel .coach');
        return {
          scrollTop: panel.scrollTop,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1 || panel.scrollWidth > panel.clientWidth + 1,
          panel: rect('#panel'),
          dests: rect('#panel .dests'),
          firstDest: rect('#panel .dest'),
          coach: coach ? coach.getBoundingClientRect().toJSON() : null,
          coachId: coach?.dataset?.tip || '',
          coachSkip: rect('#panel .coach [data-act="coach-skip"]'),
        };
      });

      t.equal(mChoose.scrollTop, 0, 'choose starts at scrollTop 0');
      t.equal(mChoose.overflowX, false, 'zero horizontal overflow on 320x568 choose');
      t.expect(mChoose.firstDest && mChoose.firstDest.top >= mChoose.panel.top && mChoose.firstDest.bottom <= Math.min(mChoose.dests.bottom + 1, 568), `Route 1 fully visible inside 568px (got bottom=${mChoose.firstDest?.bottom?.toFixed(1)}, destsBottom=${mChoose.dests?.bottom?.toFixed(1)})`);
      t.equal(mChoose.coachId, 'move', 'COACH[1] (move) active on Turn 1 choose');
      t.expect(mChoose.coach && mChoose.coach.top >= mChoose.dests.bottom - 1 && mChoose.coach.bottom <= 568, `COACH[1] visible inside 568px without scrolling (got top=${mChoose.coach?.top?.toFixed(1)}, bottom=${mChoose.coach?.bottom?.toFixed(1)})`);
      t.expect(!overlap(mChoose.coach, mChoose.dests), 'COACH[1] does not overlap .dests');
      t.expect(mChoose.coachSkip && mChoose.coachSkip.height >= 44 && mChoose.coachSkip.bottom <= 568, 'COACH[1] Skip tips button >= 44px and inside 568px');
      await maybeShot(t, 'w5b05-s201-choose-320');
    },
  },
  {
    name: 'W6-S2-01 visibility gate: an offscreen coach tip never silently expires or marks seenCoach true',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 320, height: 568 });
      // Force .coach offscreen before launching a fresh seenCoach:false trip so it never enters view.
      await t.page.addStyleTag({ content: '#panel .coach { margin-top: 600px !important; }' });
      await soloGame(t, { seed: 503, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0 } });
      await phase(t, 'roll');
      // Advance Date.now well past COACH_WAIT_MS (20s) while COACH[0] is below the fold.
      await t.page.evaluate(() => { const real = Date.now; Date.now = () => real() + 30000; });
      await t.page.waitForTimeout(250);
      const stAfterWait = await t.state();
      t.equal(stAfterWait.coach.step, 0, 'offscreen COACH[0] does not time out unseen');
      t.equal(stAfterWait.settings.seenCoach, false, 'seenCoach remains false while tip is unseen');

      // Rolling while COACH[0] was never seen must not silently skip it and finish tips.
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const stAfterRoll = await t.state();
      t.equal(stAfterRoll.coach.step, 0, 'unseen COACH[0] does not advance silently on phase change');
      t.equal(stAfterRoll.settings.seenCoach, false, 'seenCoach remains false after unseen phase transition');
    },
  },
];
