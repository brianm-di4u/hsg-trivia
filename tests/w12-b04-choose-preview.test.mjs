// WF-7 Wave 12 Batch W12-B04 regression tests for W6-S2-01 (choose_desktop_hover_and_mobile_closeup_preview):
// 1. Desktop mouse hover over #panel .dest:enabled moves board route highlight (t.sel, .sel, aria-current)
//    without stealing focus or breaking single-click commit (CD-WF2-13).
// 2. Mobile Close-up (320x568 with COACH[1] active) provides a compact non-committing 'Next route' button
//    (and hold-to-preview on .dest) with ZERO per-row Map buttons (CD-WF6-44), panning Close-up to off-screen
//    destinations without committing while keeping COACH[1] <= 568px (CD-WF6-22) and preserving single-tap commit.
// 3. Tapping a valid non-destination board space during choose inspects it and announces '<Name> is not in range
//    for this roll', while empty-board taps continue announcing 'No space there'.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W12_PROOF_DIR || '';

async function saveProof(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function findEmptyBoardPoint(t) {
  return t.page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const g = window.__game.act('geo');
    const pts = g.nodes.map((_, i) => window.__game.act('screenOf', i));
    let best = null, bestD = -1;
    for (let gx = 16; gx < br.width - 16; gx += 14) {
      for (let gy = 16; gy < br.height - 16; gy += 14) {
        const cx = br.left + gx, cy = br.top + gy;
        if (document.elementFromPoint(cx, cy) !== cv) continue;
        const d = Math.min(...pts.map(([px, py]) => Math.hypot(px - cx, py - cy)));
        if (d > bestD) { bestD = d; best = [cx, cy, d]; }
      }
    }
    return best;
  });
}

async function screenInsideBoard(t, nodeId) {
  const [sx, sy] = await t.game('act', 'screenOf', nodeId);
  const br = await t.page.evaluate(() => document.querySelector('#board').getBoundingClientRect().toJSON());
  const pad = 12;
  return {
    sx, sy, br,
    inside: sx >= br.left + pad && sx <= br.right - pad && sy >= br.top + pad && sy <= br.bottom - pad,
  };
}

export const tests = [
  {
    name: 'W6-S2-01 desktop hover previews #panel .dest without stealing focus, out-of-range space tap announces space name, empty board tap announces No space there, and single click still commits',
    viewports: ['desktop'],
    async run(t) {
      const { page } = t;
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, {
        seed: 1201,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' },
      });
      await t.game('act', 'roll', 5);
      const st0 = await phase(t, 'choose');
      await settle(page);
      t.expect(st0.trail.dests.length >= 4, `roll 5 offers >= 4 destinations (${st0.trail.dests.length})`);
      t.equal(st0.trail.sel, 0, 'initial selection starts at index 0');

      // Focus row 0 explicitly so we verify mouse hover never steals keyboard focus.
      const dest0 = page.locator('#panel .dest').nth(0);
      await dest0.focus();
      const focusKey0 = await page.evaluate(() => document.activeElement?.dataset?.key || '');
      t.equal(focusKey0, `dest${st0.trail.dests[0]}`, 'initial focus is on dest 0');

      // Hover destination index 2 and then index 4 (Quapaw Baths) with a mouse.
      const drawsBefore = (await t.state()).ui.draws;
      for (const idx of [2, 4]) {
        const box = await page.locator('#panel .dest').nth(idx).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await settle(page);
        const st = await t.state();
        const dom = await page.evaluate(() => ({
          activeKey: document.activeElement?.dataset?.key || '',
          selIdx: [...document.querySelectorAll('#panel .dest')].findIndex((b) => b.classList.contains('sel')),
          curIdx: [...document.querySelectorAll('#panel .dest')].findIndex((b) => b.getAttribute('aria-current') === 'true'),
        }));
        t.equal(st.trail.phase, 'choose', `hover idx ${idx}: does not commit move`);
        t.equal(st.trail.sel, idx, `hover idx ${idx}: updates trail.sel to ${idx}`);
        t.equal(dom.selIdx, idx, `hover idx ${idx}: moves .dest.sel highlight`);
        t.equal(dom.curIdx, idx, `hover idx ${idx}: moves aria-current="true"`);
        t.equal(dom.activeKey, focusKey0, `hover idx ${idx}: preserves focus without stealing`);
      }
      t.expect((await t.state()).ui.draws > drawsBefore, 'desktop hover triggers canvas redraw for dashed route');
      await saveProof(page, 'w12b04-s201-desktop-hover');

      // Click a valid non-destination board space (Oaklawn, node 25) -> tooltip + space-aware announcement.
      const [ox, oy] = await t.game('act', 'screenOf', 25);
      await page.mouse.click(ox, oy);
      const stSpace = await waitFor(t, (s) => s.ui.tip?.id === 25 && s.ui.nudge !== null, 3000, 'out-of-range Oaklawn tap');
      t.equal(stSpace.trail.phase, 'choose', 'tapping out-of-range space stays in choose');
      await page.waitForFunction(() => /Oaklawn is not in range for this roll/i.test(document.querySelector('#live')?.textContent || ''), null, { timeout: 3000 });
      const liveSpace = await page.locator('#live').textContent();
      t.expect(/Oaklawn is not in range for this roll/i.test(liveSpace), `out-of-range space announces name: ${liveSpace}`);
      t.expect(!/No space there/i.test(liveSpace), `out-of-range real space does not say No space there: ${liveSpace}`);

      // Click empty board terrain far from all spaces -> still announces 'No space there'.
      const emptyPt = await findEmptyBoardPoint(t);
      t.expect(!!emptyPt && emptyPt[2] > 35, `found empty board terrain (${JSON.stringify(emptyPt)})`);
      await page.mouse.click(emptyPt[0], emptyPt[1]);
      await page.waitForFunction(() => /No space there/i.test(document.querySelector('#live')?.textContent || ''), null, { timeout: 3000 });

      // Single click on destination row 2 still commits cleanly (CD-WF2-13).
      const targetNode = st0.trail.dests[2];
      await page.locator('#panel .dest').nth(2).click();
      await waitFor(t, (s) => s.trail.phase !== 'choose', 3000, 'single-click commits destination');
      t.equal((await t.state()).trail.players[0].node, targetNode, 'single-click moved traveler to hovered/clicked destination');
    },
  },
  {
    name: 'W6-S2-01 mobile 320x568 Close-up preview control & hold-to-preview pan to off-screen routes without committing while keeping COACH[1] <= 568px and 0 per-row Map buttons',
    viewports: ['mobile'],
    async run(t) {
      const { page } = t;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('act', 'ui', 'coach-replay');
      await soloGame(t, {
        seed: 1202,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, theme: 'light' },
      });
      await settle(page);
      // Roll 6 from node 0 includes off-screen node 40 (Baseball Trail) in Close-up mode.
      await t.game('act', 'roll', 6);
      const st0 = await phase(t, 'choose');
      await settle(page);
      await t.waitForStable(3000);

      t.equal(st0.ui.camera, 'follow', '320x568 starts in Close-up (follow) mode');
      const idx40 = st0.trail.dests.indexOf(40);
      t.expect(idx40 > 0, `roll 6 includes off-screen node 40 at idx=${idx40} in [${st0.trail.dests}]`);
      const before40 = await screenInsideBoard(t, 40);
      t.equal(before40.inside, false, `node 40 starts off-screen before preview (${before40.sx.toFixed(1)},${before40.sy.toFixed(1)})`);

      // Verify CD-WF6-44 / CD-WF6-22 layout: 0 per-row Map buttons, Next route >= 44x44 visible, COACH[1] <= 568px, 0 overflow.
      const layout = await page.evaluate(() => {
        const panel = document.querySelector('#panel');
        const nextBtn = panel?.querySelector('[data-act="preview-dest"]');
        const coach = panel?.querySelector('.coach[data-tip="move"]');
        const d0 = panel?.querySelector('.dest');
        return {
          perRowMaps: panel?.querySelectorAll('.dests .preview-btn, .dests [data-act="preview-stop"]').length || 0,
          nextRect: nextBtn?.getBoundingClientRect().toJSON() || null,
          coachRect: coach?.getBoundingClientRect().toJSON() || null,
          dest0Rect: d0?.getBoundingClientRect().toJSON() || null,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
        };
      });
      t.equal(layout.perRowMaps, 0, 'CD-WF6-44: zero per-row Map buttons injected inside #panel .dests');
      t.equal(layout.overflowX, false, '320x568 choose: zero horizontal overflow');
      t.expect(layout.nextRect && layout.nextRect.width >= 44 && layout.nextRect.height >= 44 && layout.nextRect.bottom <= 568,
        `compact Next route button >= 44x44 above fold (${JSON.stringify(layout.nextRect)})`);
      t.expect(layout.coachRect && layout.coachRect.bottom <= 568,
        `CD-WF6-22: COACH[1] remains wholly inside 568px (bottom=${layout.coachRect?.bottom?.toFixed(1)})`);
      t.expect(layout.dest0Rect && layout.dest0Rect.bottom <= 568, 'Route 1 remains wholly visible above fold');

      // Tap 'Next route' repeatedly until idx40 is highlighted without committing -> Close-up pans node 40 into view!
      const camBefore = (await t.state()).ui.motion.cam;
      for (let step = 0; step < idx40; step++) {
        await page.locator('#panel [data-act="preview-dest"]').tap();
        await settle(page);
      }
      const stAfter = await waitFor(t, (s) => s.trail.sel === idx40, 2000, `Next route reached idx ${idx40}`);
      await settle(page);
      t.equal(stAfter.trail.phase, 'choose', 'Next route preview does not commit movement');
      t.equal(stAfter.ui.camera, 'follow', 'Next route preview keeps Close-up camera mode');
      const after40 = await screenInsideBoard(t, 40);
      t.expect(Math.hypot(stAfter.ui.motion.cam.x - camBefore.x, stAfter.ui.motion.cam.y - camBefore.y) > 5,
        'Close-up camera panned to preview off-screen node 40');
      t.equal(after40.inside, true, `Close-up preview brought node 40 inside visible #board (${after40.sx.toFixed(1)},${after40.sy.toFixed(1)})`);
      const coachAfter = await page.evaluate(() => document.querySelector('#panel .coach[data-tip="move"]')?.getBoundingClientRect().toJSON() || null);
      t.expect(coachAfter && coachAfter.bottom <= 568, `COACH[1] still <= 568px after preview (bottom=${coachAfter?.bottom?.toFixed(1)})`);
      await saveProof(page, 'w12b04-s201-mobile-320-closeup');

      // Hold-to-preview gesture on destination row 0 (~420ms touch hold) switches preview back to idx 0 without committing.
      await page.evaluate(() => {
        const b = document.querySelector('#panel .dest');
        b.scrollIntoView({ block: 'nearest' });
        const r = b.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerType: 'touch', pointerId: 7, isPrimary: true };
        b.dispatchEvent(new PointerEvent('pointerdown', init));
      });
      await waitFor(t, (s) => s.trail.sel === 0, 2000, 'hold-to-preview selects dest 0');
      await page.evaluate(() => {
        const b = document.querySelector('#panel .dest');
        const r = b.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerType: 'touch', pointerId: 7, isPrimary: true };
        b.dispatchEvent(new PointerEvent('pointerup', init));
        b.click();
      });
      await settle(page);
      t.equal((await t.state()).trail.phase, 'choose', 'releasing hold-to-preview does not commit movement');

      // Tap a valid non-destination board space (switch to Whole map so far spaces are visible) -> tooltip + space-aware #live; empty terrain -> No space there.
      await t.game('act', 'ui', 'zoom');
      await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'whole map for out-of-range check');
      await t.waitForStable(3000);
      await settle(page);
      const far = await page.evaluate((dests) => {
        const cv = document.querySelector('#board');
        const br = cv.getBoundingClientRect();
        const g = window.__game.act('geo');
        const dPts = dests.map((id) => window.__game.act('screenOf', id));
        let best = null, bestD = -1;
        for (let id = 0; id < g.nodes.length; id++) {
          if (dests.includes(id)) continue;
          const [x, y] = window.__game.act('screenOf', id);
          if (x < br.left + 16 || x > br.right - 16 || y < br.top + 16 || y > br.bottom - 16) continue;
          if (document.elementFromPoint(x, y) !== cv) continue;
          const d = Math.min(...dPts.map(([dx, dy]) => Math.hypot(dx - x, dy - y)));
          if (d > bestD) { bestD = d; best = { id, x, y, d }; }
        }
        return best;
      }, st0.trail.dests);
      t.expect(far && far.d > 40, `found uncovered out-of-range space on 320x568 (${JSON.stringify(far)})`);
      await page.mouse.click(far.x, far.y);
      const stFar = await waitFor(t, (s) => s.ui.tip !== null && s.ui.nudge !== null, 3000, 'mobile out-of-range space tip');
      t.expect(!st0.trail.dests.includes(stFar.ui.tip.id), `tapped out-of-range space ${stFar.ui.tip.id} (${stFar.ui.tip.text})`);
      const tipName = stFar.ui.tip.text.split(' · ')[0];
      await page.waitForFunction((name) => new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is not in range for this roll`, 'i').test(document.querySelector('#live')?.textContent || ''), tipName, { timeout: 3000 });

      const emptyPt = await findEmptyBoardPoint(t);
      t.expect(emptyPt && emptyPt[2] > 20, `found empty board terrain on 320x568 (${JSON.stringify(emptyPt)})`);
      await page.mouse.click(emptyPt[0], emptyPt[1]);
      await page.waitForFunction(() => /No space there/i.test(document.querySelector('#live')?.textContent || ''), null, { timeout: 3000 });

      // Short single tap on #panel .dest still commits immediately (CD-WF2-13).
      const targetNode = st0.trail.dests[0];
      await page.locator('#panel .dest').nth(0).tap();
      await waitFor(t, (s) => s.trail.phase !== 'choose', 3000, 'single tap commits destination');
      t.equal((await t.state()).trail.players[0].node, targetNode, 'single tap moved traveler cleanly');
    },
  },
];
