// WF-7 Wave 7 Batch W7-B10 regression tests for W6-S2-02 (mobile_follow_offscreen_route_visibility):
// On portrait mobile (320x568 and 390x844) in default Close-up ('follow') zoom during choose phase:
// 1) Moving focus/selection onto an off-screen legal destination (via keyboard arrows or .dest focus)
//    smoothly pans view.focus (under Full motion) or snaps (under Reduced motion) so screenOf(node)
//    lands cleanly inside visible #board bounds.
// 2) Manual drag-to-pan remains intact and holds its panned position until the player picks a new
//    destination or rolls again.
// 3) Zero directional edge arrows or edge-pinned markers are added (honoring LEGACY-CD-WF2-04).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B10_SHOT_DIR || '';
const REPO_ROOT = path.resolve(import.meta.dirname, '..');

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function screenBounds(t, nodeId) {
  const [sx, sy] = await t.game('act', 'screenOf', nodeId);
  const rect = await t.page.evaluate(() => {
    const r = document.querySelector('#board').getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  });
  const pad = 12;
  const inside = sx >= rect.left + pad && sx <= rect.right - pad && sy >= rect.top + pad && sy <= rect.bottom - pad;
  return { sx, sy, rect, inside };
}

export const tests = [
  {
    name: 'W6-S2-02 LEGACY-CD-WF2-04 static guard: render.js contains zero on-canvas edge arrows or edge-pinned markers',
    async run(t) {
      const src = fs.readFileSync(path.join(REPO_ROOT, 'src/js/render.js'), 'utf8');
      t.expect(!/\b(edgeArrow|drawEdgeArrow|offscreenArrow|offscreenMarker|edgeChevron)\b/i.test(src),
        'LEGACY-CD-WF2-04: no edge-arrow or off-screen edge-marker drawing helpers in render.js');
      t.expect(src.includes('Do not pin faraway stops'),
        'LEGACY-CD-WF2-04: fitTicket preserves non-pinning edge policy');
    },
  },
  {
    name: 'W6-S2-02 mobile_follow_offscreen_route_visibility: Close-up pans off-screen focused destinations into view on 320x568 and 390x844 (Full + Reduced motion) while preserving manual drag-to-pan',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      for (const vp of [
        { label: '320x568', width: 320, height: 568 },
        { label: '390x844', width: 390, height: 844 },
      ]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        // Part A: Full motion smooth pan via keyboard arrows on Turn-1 roll 6 (node 40 = Baseball Trail starts strictly off-screen bottom).
        await soloGame(t, {
          seed: 718,
          target: 4,
          players: [H1],
          settings: { timer: 0, motion: 'full', seenCoach: true, sound: false, passScreen: false, theme: 'light' },
        });
        if ((await t.state()).ui.camera !== 'follow') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'follow cam');
        }
        await t.game('act', 'roll', 6);
        const stRoll6 = await phase(t, 'choose');
        await t.waitFrames(6);
        const idx40 = stRoll6.trail.dests.indexOf(40);
        t.expect(idx40 > 0, `${vp.label}: node 40 (Baseball Trail) is in roll-6 destinations [${stRoll6.trail.dests}]`);

        const before40 = await screenBounds(t, 40);
        t.equal(before40.inside, false,
          `${vp.label}: pre-selection node 40 starts off-screen/clipped (sy=${before40.sy.toFixed(1)}, bottom=${before40.rect.bottom.toFixed(1)})`);

        // Move selection onto node 40 using ArrowDown.
        const camBefore = (await t.state()).ui.motion.cam;
        for (let step = 0; step < idx40; step++) {
          await page.keyboard.press('ArrowDown');
          await t.waitFrames(2);
        }
        await waitFor(t, (s) => s.trail.sel === idx40, 2000, `${vp.label} sel=${idx40}`);
        // Wait for smooth camera pan to settle under Full motion.
        await page.waitForTimeout(900);
        await t.waitFrames(4);

        const after40 = await screenBounds(t, 40);
        const stAfter40 = await t.state();
        t.equal(stAfter40.ui.camera, 'follow', `${vp.label}: stayed in Close-up (follow) camera mode`);
        t.expect(Math.hypot(stAfter40.ui.motion.cam.x - camBefore.x, stAfter40.ui.motion.cam.y - camBefore.y) > 5,
          `${vp.label}: Close-up camera panned toward node 40 (cam ${camBefore.x.toFixed(1)},${camBefore.y.toFixed(1)} -> ${stAfter40.ui.motion.cam.x.toFixed(1)},${stAfter40.ui.motion.cam.y.toFixed(1)})`);
        t.equal(after40.inside, true,
          `${vp.label}: Full-motion focus pan brings node 40 cleanly inside visible #board bounds (pt=${after40.sx.toFixed(1)},${after40.sy.toFixed(1)} in [${after40.rect.left.toFixed(0)}..${after40.rect.right.toFixed(0)}]x[${after40.rect.top.toFixed(0)}..${after40.rect.bottom.toFixed(0)}])`);
        await maybeShot(page, `s2-02-closeup-pan-${vp.label}-full`);

        // Part B: Manual drag-to-pan remains intact (does not snap back), then focusing another .dest recovers focus pan.
        const br = after40.rect;
        const cx = br.left + br.width / 2, cy = br.top + br.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx - 60, cy + 40, { steps: 6 });
        await page.mouse.up();
        await t.waitFrames(6);
        const camDragged = (await t.state()).ui.motion.cam;
        t.expect(Math.hypot(camDragged.x - stAfter40.ui.motion.cam.x, camDragged.y - stAfter40.ui.motion.cam.y) > 15,
          `${vp.label}: manual drag-to-pan moved Close-up camera`);
        await page.waitForTimeout(350);
        await t.waitFrames(4);
        const camHeld = (await t.state()).ui.motion.cam;
        t.expect(Math.hypot(camHeld.x - camDragged.x, camHeld.y - camDragged.y) < 1.5,
          `${vp.label}: manual drag-to-pan held position without snapping back`);

        // Focus Grand Promenade (node 6) via .dest focusin -> recovers from manual pan and brings node 6 inside bounds.
        await page.locator('#panel .dest[data-arg="6"]').focus();
        await waitFor(t, (s) => s.trail.dests[s.trail.sel] === 6, 2000, `${vp.label} sel=node 6`);
        await page.waitForTimeout(900);
        await t.waitFrames(4);
        const after6 = await screenBounds(t, 6);
        t.equal(after6.inside, true,
          `${vp.label}: focusing node 6 after manual pan brings node 6 cleanly inside visible #board bounds (pt=${after6.sx.toFixed(1)},${after6.sy.toFixed(1)})`);

        // Part C: Reduced motion immediate snap on Turn-1 roll 5 (node 41 = Ballfields trolley stop) and from Quapaw Baths (node 5) roll 6 (node 57).
        await t.game('setState', { settings: { motion: 'reduced' }, trail: { phase: 'roll', players: [{ node: 0 }] } });
        await t.game('act', 'roll', 5);
        await phase(t, 'choose');
        await t.waitFrames(3);
        await page.locator('#panel .dest[data-arg="41"]').focus();
        await waitFor(t, (s) => s.trail.dests[s.trail.sel] === 41, 2000, `${vp.label} sel=node 41`);
        await t.waitFrames(3);
        const after41 = await screenBounds(t, 41);
        t.equal(after41.inside, true,
          `${vp.label}: Reduced-motion focus snaps node 41 cleanly inside visible #board bounds (pt=${after41.sx.toFixed(1)},${after41.sy.toFixed(1)})`);

        // Also test initially selected off-screen dest[0] from node 5 roll 6 -> node 57 (off-screen left on 390x844).
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 5 }] } });
        await t.game('act', 'roll', 6);
        const stN5 = await phase(t, 'choose');
        await t.waitFrames(3);
        const firstId = stN5.trail.dests[0];
        const afterFirst = await screenBounds(t, firstId);
        t.equal(afterFirst.inside, true,
          `${vp.label}: from node 5 roll 6, initial selected dest ${firstId} lands cleanly inside visible #board bounds (pt=${afterFirst.sx.toFixed(1)},${afterFirst.sy.toFixed(1)})`);
        await maybeShot(page, `s2-02-closeup-pan-${vp.label}-reduced`);
      }
    },
  },
];
