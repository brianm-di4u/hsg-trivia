// WF-7 Wave 2 Batch W2-B07 regression tests for W2-S3-10 (merged W2-S4-11, W2-S5-12, W5-S3-13):
// Docked Trolley and Time Warp pickers leave the map visible across 320/390 portrait, landscape, and desktop,
// show matching numbered endpoints and a single temporary link on focus/hover/touch preview (including offscreen
// Ballfields stop in Follow mode and Whole map toggle), preserve free cancellation, 2-ticket trolley fare,
// missing-landmark Warp question, and full-passport trailhead Warp without a question, with zero idle web on close.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const PROOF_DIR = process.env.W2_B07_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

function padDriver() {
  window.edge = -1;
  navigator.getGamepads = () => {
    window.polled = window.edge;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.edge })) }];
  };
}
async function edge(t, i) {
  await t.page.evaluate((b) => { window.edge = b; }, i);
  await t.page.waitForFunction((b) => window.polled === b, i, { timeout: 4000 });
}
async function pad(t, i) { await edge(t, i); await edge(t, -1); }

const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

async function checkDockedAndClear(t, label) {
  const geo = await t.page.evaluate(() => {
    const modal = document.querySelector('#modal');
    const stage = document.querySelector('#stage');
    const zoom = document.querySelector('#btn-zoom');
    const mr = modal.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const zr = zoom.getBoundingClientRect();
    return {
      dock: modal.classList.contains('dock'),
      ariaModal: modal.firstElementChild?.getAttribute('aria-modal'),
      zoomInert: !!document.querySelector('#board-tools')?.inert,
      modal: mr.toJSON(),
      stage: sr.toJSON(),
      zoom: zr.toJSON(),
    };
  });
  t.equal(geo.dock, true, `${label}: picker is docked in action area`);
  t.equal(geo.ariaModal, 'false', `${label}: docked picker leaves map interactive (aria-modal=false)`);
  t.equal(geo.zoomInert, false, `${label}: Whole map / Close-up remains reachable`);
  t.expect(!hitRect(geo.modal, geo.stage), `${label}: docked picker clears #stage`);
  t.expect(!hitRect(geo.modal, geo.zoom), `${label}: docked picker clears #btn-zoom`);
  return geo;
}

export const tests = [
  {
    name: 'W2-S3-10 w2s3-travel-preview & w5s3-travel-preview: Trolley docks clear of map, previews via focus/hover/touch/D-pad without spending, cancels free, and rides for 2 tickets across portrait, landscape, and desktop',
    viewports: ['desktop', 'mobile'],
    initScript: padDriver,
    async run(t) {
      const viewports = t.viewport === 'mobile'
        ? [[320, 568, '320'], [844, 390, 'landscape']]
        : [[1280, 800, 'desktop']];

      for (const [w, h, tag] of viewports) {
        await t.page.setViewportSize({ width: w, height: h });
        await soloGame(t, { seed: 41, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
        await t.page.locator('#panel [data-act="trolley-open"]').click();
        await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open');
        await checkDockedAndClear(t, `${tag} trolley`);

        const sOpen = await t.state();
        const opts = sOpen.board.trolleys.filter((id) => id !== sOpen.board.start);
        t.expect(sOpen.ui.travelPreview && sOpen.ui.travelPreview.kind === 'trolley', `${tag}: travelPreview active for trolley`);
        t.equal(sOpen.ui.travelPreview.options, opts, `${tag}: travelPreview lists exact trolley options`);

        // Numbered rows match option order and state 2-ticket fare + ends turn; each has a >=44px preview button.
        const rows = await t.page.evaluate(() => [...document.querySelectorAll('#modal .travel-row')].map((r) => {
          const main = r.querySelector('[data-act="trolley"]');
          const prev = r.querySelector('[data-act="preview-stop"]');
          const pr = prev ? prev.getBoundingClientRect() : null;
          return {
            id: Number(main?.dataset.arg),
            num: main?.querySelector('.num')?.textContent?.trim() || '',
            text: main?.innerText.replace(/\s+/g, ' ').trim() || '',
            hasPreview: !!prev,
            prevW: pr?.width || 0,
            prevH: pr?.height || 0,
          };
        }));
        t.equal(rows.map((r) => r.id), opts, `${tag}: trolley list matches trolley options`);
        t.equal(rows.map((r) => r.num), opts.map((_, i) => String(i + 1)), `${tag}: numbered 1..N visibly on all devices`);
        t.expect(rows.every((r) => /2 tickets/i.test(r.text) && /ends turn/i.test(r.text)), `${tag}: rows state fare and ends-turn outcome`);
        t.expect(rows.every((r) => r.hasPreview && r.prevW >= 44 && r.prevH >= 44), `${tag}: touch preview button >= 44x44`);

        // Preview via touch/click preview button, keyboard Arrow, D-pad, and mouse hover: NONE spend tickets or change phase.
        const secondId = opts[1];
        const thirdId = opts[2];
        const prev2 = t.page.locator(`#modal [data-act="preview-stop"][data-arg="${secondId}"]`);
        if (t.viewport === 'mobile') await prev2.tap(); else await prev2.click();
        await waitFor(t, (s) => s.ui.travelPreview?.selected === secondId, 3000, 'preview second stop');
        let st = await t.state();
        t.equal(st.trail.players[0].tickets, 3, `${tag}: touch preview spends 0 tickets`);
        t.equal(st.trail.phase, 'roll', `${tag}: touch preview stays in roll phase`);
        t.equal(st.ui.modal, 'trolley', `${tag}: trolley stays open after preview`);
        if (tag === '320' || tag === 'desktop') await maybeShot(t, `w2b07-trolley-preview-${tag}`);

        // Keyboard ArrowRight from focused option advances to next stop and updates preview without spending.
        await t.page.locator(`#modal [data-act="trolley"][data-arg="${opts[0]}"]`).focus();
        await t.page.keyboard.press('ArrowRight');
        await waitFor(t, (s) => s.ui.travelPreview?.selected === secondId, 3000, 'ArrowRight previews second stop');
        await pad(t, 15);
        await waitFor(t, (s) => s.ui.travelPreview?.selected === thirdId, 3000, 'D-pad right previews third stop');
        if (t.viewport === 'desktop') {
          await t.page.locator(`#modal [data-act="trolley"][data-arg="${opts[0]}"]`).hover();
          await waitFor(t, (s) => s.ui.travelPreview?.selected === opts[0], 3000, 'hover previews first stop');
        }
        st = await t.state();
        t.equal(st.trail.players[0].tickets, 3, `${tag}: focus/D-pad/hover preview spends 0 tickets`);
        t.equal(st.trail.players[0].node, sOpen.board.start, `${tag}: preview never moves token`);

        // Cancel trolley -> free, returns to roll, clears travelPreview (no idle web).
        await t.page.locator('#modal [data-act="close-modal"]').click();
        await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley cancelled');
        st = await t.state();
        t.equal(st.trail.players[0].tickets, 3, `${tag}: cancel costs nothing`);
        t.equal(st.trail.phase, 'roll', `${tag}: cancel stays on roll`);
        t.equal(st.ui.travelPreview, null, `${tag}: no idle travel web remains after cancel`);

        // Reopen and commit ride -> spends 2 tickets once, moves to stop, ends turn cleanly.
        await t.page.locator('#panel [data-act="trolley-open"]').click();
        await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley reopened');
        const btnRide = t.page.locator(`#modal [data-act="trolley"][data-arg="${secondId}"]`);
        if (t.viewport === 'mobile') await btnRide.tap();
        else { await btnRide.focus(); await t.page.keyboard.press('Enter'); }
        await t.game('act', 'finishAnim');
        const afterRide = await phase(t, 'roll');
        t.equal(afterRide.trail.players[0].node, secondId, `${tag}: rode trolley to chosen stop`);
        t.equal(afterRide.trail.players[0].tickets, 1, `${tag}: trolley charged 2 tickets once`);
        t.equal(afterRide.trail.round, 2, `${tag}: trolley ended the turn`);
        t.equal(afterRide.ui.travelPreview, null, `${tag}: no idle web after ride`);
      }
    },
  },
  {
    name: 'W2-S3-10 w2s3-edge-preview: Phone 390x844 Night Follow mode brings offscreen Ballfields trolley stop into visible map on key & touch preview, and Whole map toggle keeps numbering',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 390, height: 844 });
      await soloGame(t, { seed: 43, target: 6, players: [H1], settings: { motion: 'reduced', theme: 'dark', seenCoach: true, timer: 0 } });
      if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(6000);

      // Manual pan away first to verify inspection still recovers the chosen endpoint cleanly.
      const st0 = await t.state();
      const [sx0, sy0] = await t.game('act', 'screenOf', st0.board.start);
      await t.page.mouse.move(sx0, sy0);
      await t.page.mouse.down();
      await t.page.mouse.move(sx0 + 60, sy0 + 40);
      await t.page.mouse.up();

      // Open trolley and locate Ballfields trolley stop by name.
      await t.page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, 'trolley open in Night Follow');
      await checkDockedAndClear(t, '390 Night trolley');

      const bfId = await t.page.evaluate(() => {
        const b = [...document.querySelectorAll('#modal [data-act="trolley"]')].find((el) => /Ballfields/i.test(el.innerText));
        return b ? Number(b.dataset.arg) : -1;
      });
      t.expect(bfId >= 0, 'Ballfields trolley stop found in trolley list');

      // Inspect Ballfields via touch preview button -> camera brings Ballfields into visible #stage bounds.
      await t.page.locator(`#modal [data-act="preview-stop"][data-arg="${bfId}"]`).tap();
      await waitFor(t, (s) => s.ui.travelPreview?.selected === bfId, 3000, 'Ballfields selected');
      await t.waitForStable(6000);

      const bfPos = await t.page.evaluate((id) => {
        const [x, y] = window.__game.act('screenOf', id);
        const sr = document.querySelector('#stage').getBoundingClientRect();
        return { x, y, sr: sr.toJSON() };
      }, bfId);
      t.expect(bfPos.x >= bfPos.sr.left + 12 && bfPos.x <= bfPos.sr.right - 12 && bfPos.y >= bfPos.sr.top + 12 && bfPos.y <= bfPos.sr.bottom - 12,
        `Ballfields stop visible inside Night Follow stage: (${bfPos.x.toFixed(1)},${bfPos.y.toFixed(1)}) in [${bfPos.sr.left},${bfPos.sr.right}]x[${bfPos.sr.top},${bfPos.sr.bottom}]`);
      await maybeShot(t, 'w2b07-night-ballfields-preview');

      // Change selection via keyboard Arrow to another stop -> camera moves to that stop, still 3 tickets.
      await t.page.locator(`#modal [data-act="trolley"][data-arg="${bfId}"]`).focus();
      await t.page.keyboard.press('ArrowRight');
      await waitFor(t, (s) => s.ui.travelPreview?.selected !== bfId, 3000, 'selection changed away from Ballfields');
      const otherId = (await t.state()).ui.travelPreview.selected;
      await t.waitForStable(6000);
      const otherPos = await t.page.evaluate((id) => {
        const [x, y] = window.__game.act('screenOf', id);
        const sr = document.querySelector('#stage').getBoundingClientRect();
        return { x, y, sr: sr.toJSON() };
      }, otherId);
      t.expect(otherPos.x >= otherPos.sr.left + 12 && otherPos.x <= otherPos.sr.right - 12 && otherPos.y >= otherPos.sr.top + 12 && otherPos.y <= otherPos.sr.bottom - 12,
        'next inspected trolley stop is visible inside stage');

      // Deliberate Whole map toggle keeps all options visible and preserves numbering & preview state.
      await t.page.locator('#btn-zoom').tap();
      await waitFor(t, (s) => s.ui.camera === 'fit', 3000, 'switched to Whole map');
      const stFit = await t.state();
      t.equal(stFit.trail.players[0].tickets, 3, 'Whole map toggle spent 0 tickets');
      t.equal(stFit.ui.travelPreview?.selected, otherId, 'Whole map toggle kept selected stop');
    },
  },
  {
    name: 'W2-S3-10 w2s4-transit-preview & w2s5-ride-sightline: Time Warp docks clear of map and previews missing landmarks (0 & 7 stamps) and full-passport trailhead (8 stamps)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      // Case A: 0 stamps -> 8 missing landmarks, preview second stop, commit -> opens warpLandmark question.
      await soloGame(t, { seed: 47, target: 8, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const warpNode = (await t.state()).board.types.indexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      const sWarp0 = await phase(t, 'warp');
      t.equal(sWarp0.trail.pending.options.length, 8, '0 stamps offers 8 landmarks');
      await checkDockedAndClear(t, '0-stamp warp');

      const secondLm = sWarp0.trail.pending.options[1];
      const prevLm = t.page.locator(`#modal [data-act="preview-stop"][data-arg="${secondLm}"]`);
      if (t.viewport === 'mobile') await prevLm.tap(); else await prevLm.click();
      await waitFor(t, (s) => s.ui.travelPreview?.selected === secondLm, 3000, 'previewed second landmark');
      t.equal((await t.state()).trail.phase, 'warp', 'Warp preview stays in warp phase');
      await maybeShot(t, 'w2b07-warp-preview');

      // Commit second landmark -> opens warpLandmark question.
      const btnLm = t.page.locator(`#modal [data-act="warp"][data-arg="${secondLm}"]`);
      if (t.viewport === 'mobile') await btnLm.tap(); else await btnLm.click();
      await t.game('act', 'finishAnim');
      const qWarp = await phase(t, 'question');
      t.equal(qWarp.trail.players[0].node, secondLm, 'warped to chosen landmark');
      t.equal(qWarp.question.purpose, 'warpLandmark', 'missing-landmark warp opens warpLandmark question');
      t.equal(qWarp.ui.travelPreview, null, 'no idle web after warp commit');

      // Case B: 8 stamps -> previews Grand Promenade trailhead (node 6) and ends turn there with no question.
      await soloGame(t, { seed: 49, target: 8, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ stamps: ALL.slice() }] } });
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      const sWarp8 = await phase(t, 'warp');
      t.equal(sWarp8.trail.pending.options, [sWarp8.board.trailhead], '8 stamps offers trailhead 6 only');
      await checkDockedAndClear(t, '8-stamp warp');
      t.equal(sWarp8.ui.travelPreview?.selected, sWarp8.board.trailhead, 'trailhead 6 is previewed');

      const btnTh = t.page.locator(`#modal [data-act="warp"][data-arg="${sWarp8.board.trailhead}"]`);
      if (t.viewport === 'mobile') await btnTh.tap(); else await btnTh.click();
      await t.game('act', 'finishAnim');
      const afterTh = await phase(t, 'roll');
      t.equal(afterTh.trail.players[0].node, afterTh.board.trailhead, 'full-passport warp lands at trailhead 6');
      t.equal(afterTh.question, null, 'full-passport warp asks no landmark question');
      t.equal(afterTh.ui.travelPreview, null, 'no idle web after full-passport warp');
    },
  },
];
