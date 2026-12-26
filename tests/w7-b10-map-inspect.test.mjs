// WF-7 Wave 7 Batch W7-B10 regression tests for W6-S2-03 (map_tap_inspect_and_help_doc):
// Clean tap/click on any landmark, special space, or locked Mountain Trail space/padlock during
// roll phase renders spaceLabel() on-canvas and auto-clears after TIP_HOLD_MS without triggering
// a turn action; tapping a non-destination space during choose identifies it alongside the
// nearest-destination nudge; and How to play documents hover/tap/hold inspection and Close-up
// drag-to-pan while keeping COACH unchanged (LEGACY-CD-WF2-07).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B10_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function boardTap(t, x, y) {
  if (t.viewport === 'mobile') {
    await t.page.evaluate(({ x, y }) => {
      const cv = document.getElementById('board');
      const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true };
      cv.dispatchEvent(new PointerEvent('pointerdown', init));
      cv.dispatchEvent(new PointerEvent('pointerup', init));
    }, { x, y });
  } else {
    // Move away first so hover does not pre-populate tip, then dispatch a clean pointer tap (or click).
    const box = await t.page.locator('#board').boundingBox();
    await t.page.mouse.move(box.x + 2, box.y + 2);
    await t.page.mouse.click(x, y);
  }
}

export const tests = [
  {
    name: 'W6-S2-03 map_tap_inspect_and_help_doc: roll-phase tap inspects landmarks & locked trail/padlock with TIP_HOLD_MS clear, choose miss-tap shows tip + nudge, and Help documents map gestures',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      if (mobile) await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 720 });

      await soloGame(t, {
        seed: 710,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, timer: 0, sound: false, theme: 'light' },
      });
      await phase(t, 'roll');
      await t.waitForStable(4000);

      // 1. Clean tap on Arlington Hotel landmark (node 21) during roll phase (in default camera on both desktop & mobile).
      const [ax, ay] = await t.game('act', 'screenOf', 21);
      await boardTap(t, ax, ay);
      const stArl = await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === 21, 1500, 'roll-phase tap tip on Arlington Hotel');
      t.expect(/Arlington Hotel/i.test(stArl.ui.tip.text) && /New stamp available/i.test(stArl.ui.tip.text),
        `roll tap renders spaceLabel for Arlington Hotel: ${stArl.ui.tip.text}`);
      t.equal(stArl.trail.phase, 'roll', 'roll tap does not trigger a turn action');
      t.equal(stArl.trail.players[0].node, 0, 'roll tap does not move traveler');
      await maybeShot(t.page, `s2-03-roll-landmark-tip-${t.viewport}`);

      // Tooltip auto-clears after TIP_HOLD_MS (~2200 ms) without moving mouse off board.
      await waitFor(t, (s) => s.ui.tip === null, 4500, 'roll-phase landmark tip auto-clears after TIP_HOLD_MS');

      // 2. Clean tap on locked Mountain Trail space (node 60) and locked padlock gate (between 6 and 60) during roll.
      if (mobile && (await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'whole map');
        await t.waitForStable(4000);
      }
      const [m60x, m60y] = await t.game('act', 'screenOf', 60);
      await boardTap(t, m60x, m60y);
      const stSpur = await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === 60, 1500, 'roll-phase tap tip on locked Mountain Trail N60');
      t.expect(/Grand Promenade/i.test(stSpur.ui.tip.text) && /trail locked/i.test(stSpur.ui.tip.text),
        `locked Mountain Trail space tip explains lock: ${stSpur.ui.tip.text}`);
      t.equal(stSpur.trail.phase, 'roll', 'locked trail tap leaves phase at roll');
      await maybeShot(t.page, `s2-03-roll-locked-trail-tip-${t.viewport}`);
      await waitFor(t, (s) => s.ui.tip === null, 4500, 'locked trail tip auto-clears');

      // Tap directly on the locked trailGate padlock midpoint -> resolves Grand Promenade trailhead lock message.
      const gatePt = await t.page.evaluate(() => {
        const g = window.__game.act('geo');
        if (!g.trailGate) return null;
        const n6 = window.__game.act('screenOf', 6);
        const n60 = window.__game.act('screenOf', 60);
        return [(n6[0] + n60[0]) / 2, (n6[1] + n60[1]) / 2];
      });
      t.expect(!!gatePt, 'trailGate padlock coordinates resolved');
      await boardTap(t, gatePt[0], gatePt[1]);
      const stGate = await waitFor(t, (s) => s.ui.tip && (s.ui.tip.id === 6 || s.ui.tip.id === 60), 1500, 'roll-phase tap tip on locked padlock');
      t.expect(/Trail locked/i.test(stGate.ui.tip.text), `padlock tap shows locked trail tooltip: ${stGate.ui.tip.text}`);
      t.equal(stGate.trail.phase, 'roll', 'padlock tap leaves phase at roll');

      // 3. During choose phase (roll 3 from Start: Oaklawn N25 is far from every legal destination), tapping N25 shows BOTH tip and nearest nudge.
      await t.game('act', 'roll', 3);
      const stChoose = await phase(t, 'choose');
      t.expect(!stChoose.trail.dests.includes(25), 'roll 3 from Start excludes Oaklawn (N25)');
      await t.waitForStable(4000);
      const [c25x, c25y] = await t.game('act', 'screenOf', 25);
      await boardTap(t, c25x, c25y);
      const stMiss = await waitFor(t, (s) => s.ui.nudge !== null && s.ui.tip !== null, 2000, 'choose miss-tap shows both tip and nudge');
      t.equal(stMiss.ui.tip.id, 25, 'choose miss-tap identifies tapped non-destination space (Oaklawn N25)');
      t.expect(/Oaklawn/i.test(stMiss.ui.tip.text), `choose miss-tap tip names Oaklawn: ${stMiss.ui.tip.text}`);
      t.expect(stChoose.trail.dests.includes(stMiss.ui.nudge), `choose miss-tap still nudges nearest legal destination (${stMiss.ui.nudge})`);
      t.equal(stMiss.trail.phase, 'choose', 'choose miss-tap stays in choose phase');
      await waitFor(t, (s) => s.ui.tip === null, 4500, 'choose miss-tap tip auto-clears');

      // 4. Open How to play -> documents hover/tap/hold space inspection and Close-up drag-to-pan; COACH unchanged (<= 12 words).
      await t.page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 3000, 'help scene');
      const helpInfo = await t.page.evaluate(() => {
        const card = document.querySelector('#scene-help .help-card');
        const text = card ? card.innerText.replace(/\s+/g, ' ').trim() : '';
        const h3s = [...document.querySelectorAll('#scene-help .help-card h3')].map((h) => h.textContent.trim());
        const overflowX = document.documentElement.scrollWidth > innerWidth + 1;
        return { text, h3s, overflowX };
      });
      t.expect(/hover/i.test(helpInfo.text) && /tap/i.test(helpInfo.text) && /hold/i.test(helpInfo.text),
        `Help documents hover/tap/hold space inspection: ${helpInfo.text.slice(0, 260)}`);
      t.expect(/drag/i.test(helpInfo.text) && /pan/i.test(helpInfo.text) && /close-up/i.test(helpInfo.text),
        `Help documents Close-up drag-to-pan`);
      t.equal(helpInfo.overflowX, false, 'Help page has zero horizontal overflow');
      await t.page.evaluate(() => {
        const h = [...document.querySelectorAll('#scene-help h3')].find((el) => /Map controls/i.test(el.textContent));
        if (h) h.scrollIntoView({ block: 'center' });
      });
      await maybeShot(t.page, `s2-03-help-map-controls-${t.viewport}`);

      // Confirm COACH tips stayed <= 12 words (LEGACY-CD-WF2-07 / S2-01).
      const coachAll = await t.page.evaluate(() => ['mouse', 'touch', 'keys'].flatMap((m) => window.__game.coachTexts(m)));
      t.expect(coachAll.every((line) => line.trim().split(/\s+/).length <= 12), 'COACH lines stay <= 12 words');
    },
  },
];
