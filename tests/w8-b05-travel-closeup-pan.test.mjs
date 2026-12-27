// WF-7 Wave 8 Batch W8-B05 regression tests for W6-S2-04:
// 1. mobile_trolley_selected_stop_framed:
//    On 390x844 mobile in default Close-up ('follow') zoom at Arlington Lawn (node 0), opening
//    'Ride the trolley' (Full & Reduced motion) without tapping Whole map pans view.focus so
//    the initially selected stop (Oaklawn trolley stop) lies inside #board with >= 16px edge
//    margin, and Time Warp similarly frames its initially selected off-screen target.
// 2. mobile_travel_pin_state_matches_camera:
//    With 'Ride the trolley' open on 390x844 mobile in follow zoom, tapping Stop 2 (Ballfields
//    trolley stop) via its map-pin button frames Stop 2 inside #board (>= 16px margin), sets
//    aria-pressed="true" strictly on Stop 2's pin, keeps tickets unchanged, and keeps phase 'roll'.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B05_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B05_SHOT_PREFIX || 'after';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

async function waitCamSettled(t, maxMs = 2500) {
  const t0 = Date.now();
  let last = null;
  let stable = 0;
  while (Date.now() - t0 < maxMs) {
    await t.waitFrames(3);
    const cam = (await t.state()).ui.motion.cam;
    if (last && Math.hypot(cam.x - last.x, cam.y - last.y) < 0.4) {
      stable++;
      if (stable >= 2) return cam;
    } else {
      stable = 0;
    }
    last = cam;
  }
  return (await t.state()).ui.motion.cam;
}

async function inspectStopOnBoard(t, nodeId) {
  const [sx, sy] = await t.game('act', 'screenOf', nodeId);
  const info = await t.page.evaluate((id) => {
    const r = document.querySelector('#board').getBoundingClientRect();
    const pins = [...document.querySelectorAll('#modal [data-act="preview-stop"]')].map((b) => ({
      id: Number(b.dataset.arg),
      pressed: b.getAttribute('aria-pressed'),
    }));
    const rows = [...document.querySelectorAll('#modal .travel-row')].map((row) => ({
      id: Number(row.querySelector('[data-act="trolley"], [data-act="warp"]')?.dataset.arg),
      sel: row.classList.contains('sel'),
      current: row.querySelector('[data-act="trolley"], [data-act="warp"]')?.getAttribute('aria-current'),
      name: row.querySelector('.dname')?.textContent?.trim() || '',
    }));
    return {
      rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
      pins,
      rows,
      selectedPin: pins.find((p) => p.id === id)?.pressed || null,
    };
  }, nodeId);
  const margin = Math.min(
    sx - info.rect.left,
    info.rect.right - sx,
    sy - info.rect.top,
    info.rect.bottom - sy,
  );
  return {
    sx: +sx.toFixed(1),
    sy: +sy.toFixed(1),
    margin: +margin.toFixed(1),
    inside16: margin >= 16,
    ...info,
  };
}

export const tests = [
  {
    name: 'W6-S2-04 mobile_trolley_selected_stop_framed & mobile_travel_pin_state_matches_camera: 390x844 Close-up auto-frames initial Trolley and Time Warp stops (>=16px margin) and syncs pin preview transitions',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 390, height: 844 });

      // Part A: Trolley initial open (Full & Reduced motion) + Stop 2 (Ballfields) preview pin switch.
      for (const motion of ['full', 'reduced']) {
        await soloGame(t, {
          seed: 824,
          target: 6,
          players: [H1],
          settings: { motion, sound: false, timer: 0, seenCoach: true, theme: 'light' },
        });
        if ((await t.state()).ui.camera !== 'follow') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'follow', 2000, `${motion}: follow zoom`);
        }
        await waitCamSettled(t);

        const stBefore = await t.state();
        t.equal(stBefore.trail.players[0].node, 0, `${motion}: starts at Arlington Lawn (node 0)`);
        const ticketsBefore = stBefore.trail.players[0].tickets;

        // Open 'Ride the trolley' without tapping Whole map.
        await page.locator('#panel [data-act="trolley-open"]').tap();
        await waitFor(t, (s) => s.ui.modal === 'trolley' && s.ui.travelPreview?.kind === 'trolley', 3000, `${motion}: trolley open`);
        await waitCamSettled(t);

        const stOpen = await t.state();
        t.equal(stOpen.ui.camera, 'follow', `${motion}: remains in Close-up (follow) zoom`);
        const selId = stOpen.ui.travelPreview.selected;
        const openCheck = await inspectStopOnBoard(t, selId);
        t.log(`${motion} trolley initial open (stop ${selId}): ` + JSON.stringify({
          sx: openCheck.sx, sy: openCheck.sy, margin: openCheck.margin, inside16: openCheck.inside16,
          rect: openCheck.rect, pins: openCheck.pins,
        }));
        if (motion === 'reduced') await saveShot(page, 's204-trolley-open-390x844');

        t.equal(openCheck.inside16, true,
          `${motion}: initial selected trolley stop ${selId} framed inside #board with >= 16px margin (pt=${openCheck.sx},${openCheck.sy}, margin=${openCheck.margin}px)`);
        t.equal(openCheck.pins.filter((p) => p.pressed === 'true').map((p) => p.id), [selId],
          `${motion}: only initial selected stop ${selId} pin has aria-pressed="true"`);

        // Switch preview to Stop 2 (Ballfields trolley stop, node 41) via its map-pin button.
        const stop2 = openCheck.rows[1];
        t.expect(stop2 && /Ballfields/i.test(stop2.name), `${motion}: Stop 2 is Ballfields trolley stop (${stop2?.name})`);
        await page.locator(`#modal [data-act="preview-stop"][data-arg="${stop2.id}"]`).tap();
        await waitFor(t, (s) => s.ui.travelPreview?.selected === stop2.id, 3000, `${motion}: Stop 2 previewed`);
        await waitCamSettled(t);

        const stPin2 = await t.state();
        const pin2Check = await inspectStopOnBoard(t, stop2.id);
        t.log(`${motion} trolley Stop 2 pin (stop ${stop2.id}): ` + JSON.stringify({
          sx: pin2Check.sx, sy: pin2Check.sy, margin: pin2Check.margin, inside16: pin2Check.inside16,
          pins: pin2Check.pins, tickets: stPin2.trail.players[0].tickets, phase: stPin2.trail.phase,
        }));
        if (motion === 'reduced') await saveShot(page, 's204-trolley-stop2-390x844');

        t.equal(pin2Check.inside16, true,
          `${motion}: Stop 2 (Ballfields) framed inside #board with >= 16px margin (pt=${pin2Check.sx},${pin2Check.sy}, margin=${pin2Check.margin}px)`);
        t.equal(pin2Check.pins.filter((p) => p.pressed === 'true').map((p) => p.id), [stop2.id],
          `${motion}: only Stop 2 pin has aria-pressed="true"`);
        t.equal(stPin2.trail.players[0].tickets, ticketsBefore, `${motion}: preview spends 0 tickets`);
        t.equal(stPin2.trail.phase, 'roll', `${motion}: preview keeps phase === 'roll'`);
        t.equal(stPin2.ui.camera, 'follow', `${motion}: stays in Close-up zoom`);

        // Cancel returns cleanly with zero cost.
        await page.locator('#modal [data-act="close-modal"]').tap();
        await waitFor(t, (s) => s.ui.modal === null && s.ui.travelPreview === null, 3000, `${motion}: trolley closed`);
      }

      // Part B: Time Warp picker in Close-up zoom also auto-frames its initially selected off-screen landmark
      // and pans cleanly when switching pins without committing or spending tickets.
      await soloGame(t, {
        seed: 825,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true, theme: 'light' },
      });
      if ((await t.state()).ui.camera !== 'follow') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'follow', 2000, 'warp follow zoom');
      }
      // Stand at the far-east / south warp node so Quapaw Baths / Oaklawn starts well off-screen.
      const types = (await t.state()).board.types;
      const warpNodes = types.map((tp, i) => (tp === 'warp' ? i : -1)).filter((i) => i >= 0);
      const farWarp = warpNodes[warpNodes.length - 1];
      await landOn(t, farWarp);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      const sWarp = await phase(t, 'warp');
      await waitCamSettled(t);

      const warpSel0 = sWarp.ui.travelPreview.selected;
      const warpCheck0 = await inspectStopOnBoard(t, warpSel0);
      t.log(`warp initial open (from ${farWarp}, target ${warpSel0}): ` + JSON.stringify({
        sx: warpCheck0.sx, sy: warpCheck0.sy, margin: warpCheck0.margin, inside16: warpCheck0.inside16,
      }));
      t.equal(warpCheck0.inside16, true,
        `warp: initially selected target ${warpSel0} framed inside #board with >= 16px margin (margin=${warpCheck0.margin}px)`);
      t.equal(warpCheck0.pins.filter((p) => p.pressed === 'true').map((p) => p.id), [warpSel0],
        `warp: only initial target ${warpSel0} pin has aria-pressed="true"`);

      // Preview a distant second warp stop via its pin button.
      const warpOther = sWarp.trail.pending.options.find((id) => id !== warpSel0 && id !== 5) || sWarp.trail.pending.options[1];
      await page.locator(`#modal [data-act="preview-stop"][data-arg="${warpOther}"]`).tap();
      await waitFor(t, (s) => s.ui.travelPreview?.selected === warpOther, 3000, 'warp pin switched');
      await waitCamSettled(t);
      const warpCheck1 = await inspectStopOnBoard(t, warpOther);
      t.equal(warpCheck1.inside16, true,
        `warp: switched pin target ${warpOther} framed inside #board with >= 16px margin (margin=${warpCheck1.margin}px)`);
      t.equal(warpCheck1.pins.filter((p) => p.pressed === 'true').map((p) => p.id), [warpOther],
        `warp: only switched target ${warpOther} pin has aria-pressed="true"`);
      t.equal((await t.state()).trail.phase, 'warp', 'warp: pin preview stays in warp phase');
    },
  },
];
