// WF-7 Wave 10 Batch W10-B06 regression tests for W6-P-N01 (CD-WF6-41):
// Pressing keyboard 'z' / 'Z' (or invoking ACTIONS.zoom) during all 7 centered aria-modal="true"
// turn ceremonies (wager, order, orderResult, vent, postcard, jury, summit) where #board-tools.inert
// is true leaves ui.camera unchanged and emits 0 click cues, while docked modals (trolley, routes,
// warp, question, feedback) where #board-tools.inert is false continue toggling Follow <-> Fit cleanly.
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function newClicksSince(t, played0) {
  const st = await t.state();
  const n = Math.max(0, st.audio.played - played0);
  if (!n) return 0;
  return st.audio.log.slice(-Math.min(n, st.audio.log.length)).filter((c) => c.name === 'click').length;
}

async function assertZoomBlocked(t, label) {
  const page = t.page;
  const inert = await page.evaluate(() => ({
    tools: !!document.querySelector('#board-tools')?.inert,
    ariaModal: document.querySelector('#modal .sheet')?.getAttribute('aria-modal'),
  }));
  t.equal(inert.tools, true, `${label}: #board-tools.inert is true`);
  t.equal(inert.ariaModal, 'true', `${label}: centered modal has aria-modal="true"`);
  const before = await t.state();
  t.equal(before.ui.camera, 'follow', `${label}: starts in follow camera`);
  const p0 = before.audio.played;

  await page.keyboard.press('z');
  await page.keyboard.press('Z');
  await t.game('act', 'ui', 'zoom');
  await t.waitFrames(2);

  const after = await t.state();
  t.equal(after.ui.camera, 'follow', `${label}: 'z', 'Z', and ACTIONS.zoom leave ui.camera unchanged`);
  t.equal(await newClicksSince(t, p0), 0, `${label}: blocked zoom emits 0 click cues`);
}

async function assertZoomAllowed(t, label) {
  const page = t.page;
  const toolsInert = await page.evaluate(() => !!document.querySelector('#board-tools')?.inert);
  t.equal(toolsInert, false, `${label}: #board-tools.inert is false`);
  await page.waitForTimeout(95);
  const s0 = await t.state();
  const c0 = s0.ui.camera, c1 = c0 === 'follow' ? 'fit' : 'follow';
  const p0 = s0.audio.played;

  await page.keyboard.press('z');
  await waitFor(t, (s) => s.ui.camera === c1, 2000, `${label}: 'z' toggles ${c0} -> ${c1}`);
  await page.keyboard.press('Z');
  await waitFor(t, (s) => s.ui.camera === c0, 2000, `${label}: 'Z' toggles ${c1} -> ${c0}`);
  t.expect((await newClicksSince(t, p0)) >= 1, `${label}: docked 'z'/'Z' emits click cue`);
}

export const tests = [
  {
    name: 'W6-P-N01 zoom_key_blocked_on_centered_turn_modals: all 7 centered turn ceremonies block z/Z and ACTIONS.zoom with 0 clicks while all 5 docked modals keep Z zoom live',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      await soloGame(t, {
        seed: 745,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: true, effects: true, music: false, ambience: false, timer: 0 },
      });
      await t.game('setState', { trail: { players: [{ node: 0, tickets: 8 }] } });
      if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
      await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'initial follow camera');

      const s0 = await t.state();
      const types = s0.board.types;
      const wagerNode = types.indexOf('wager');
      const warpNode = types.indexOf('warp');
      const ventNode = types.indexOf('vent');
      const postcardNode = types.indexOf('postcard');
      const juryNode = types.indexOf('jury');
      const catNode = types.indexOf('cat');

      // --- Centered 1: wager ---
      await landOn(t, wagerNode);
      await phase(t, 'wager');
      await assertZoomBlocked(t, 'wager');

      // --- Centered 2 & 3: order & orderResult ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: warpNode, tickets: 8 }] } });
      await landOn(t, warpNode);
      await phase(t, 'order');
      await assertZoomBlocked(t, 'order');

      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await assertZoomBlocked(t, 'orderResult');

      // --- Docked 1: warp ---
      await t.game('act', 'continue');
      await phase(t, 'warp');
      await assertZoomAllowed(t, 'docked warp');

      // --- Centered 4: vent ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: ventNode, tickets: 8 }] } });
      await landOn(t, ventNode);
      await phase(t, 'vent');
      await assertZoomBlocked(t, 'vent');

      // --- Centered 5: postcard ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: postcardNode, tickets: 8 }] } });
      await landOn(t, postcardNode);
      await phase(t, 'postcard');
      await assertZoomBlocked(t, 'postcard');

      // --- Centered 6: jury ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: juryNode, tickets: 8 }] } });
      await landOn(t, juryNode);
      await phase(t, 'jury');
      await assertZoomBlocked(t, 'jury');

      // --- Centered 7: summit ---
      await t.game('setState', {
        trail: {
          phase: 'summit',
          pending: { kind: 'summit', cat: ALL4[0], redrawn: false },
          players: [{ node: s0.board.tower, stamps: ALL4, tickets: 8 }],
        },
      });
      await phase(t, 'summit');
      await assertZoomBlocked(t, 'summit');

      // --- Docked 2 & 3: question & feedback ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: catNode, stamps: [], tickets: 8 }] } });
      await landOn(t, catNode);
      await phase(t, 'question');
      await assertZoomAllowed(t, 'docked question');

      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await assertZoomAllowed(t, 'docked feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // --- Docked 4: trolley ---
      await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: 0, tickets: 8 }] } });
      await page.keyboard.press('t');
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open');
      await assertZoomAllowed(t, 'docked trolley');
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');

      // --- Docked 5: routes ---
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.waitForStable(4000);
      const pt = await page.evaluate(() => {
        const a = window.__game.act('screenOf', 21);
        const b = window.__game.act('screenOf', 49);
        return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
      });
      if (t.viewport === 'mobile') await page.touchscreen.tap(pt.x, pt.y);
      else await page.mouse.click(pt.x, pt.y);
      await waitFor(t, (s) => s.ui.modal === 'routes', 3000, 'routes open');
      await assertZoomAllowed(t, 'docked routes');
      await page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'routes closed');
    },
  },
];
