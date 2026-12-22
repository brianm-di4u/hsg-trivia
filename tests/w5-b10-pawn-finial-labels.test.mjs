// WF-7 Wave 5 Batch W5-B10 regression tests for W6-S4-05 + W6-S1-04
// (piece_labels_match_painted_finials & sculpted_pawn_motif_and_shape_labels):
// With painted 3D finial pawns loaded, Setup, Pass the device, turn header, roster, and standings
// name both the Hot Springs figurine and its colorblind-safe base shape; with ?art=0 or a failed
// pawn image, labels cleanly fall back to pure geometric TOKEN_NAMES.
import fs from 'node:fs';
import path from 'node:path';
import { TOKEN_SHAPES, TOKEN_NAMES, TOKEN_ART_NAMES } from '../src/js/art.js';
import { waitFor, phase } from './helpers.mjs';

const SEATS = [
  { kind: 'human', name: 'Ada' },
  { kind: 'human', name: 'Bo' },
  { kind: 'human', name: 'Clara' },
  { kind: 'human', name: 'Dex' },
];

export const tests = [
  {
    name: 'W6-S4-05 piece_labels_match_painted_finials & sculpted_pawn_motif_and_shape_labels: painted mode names sculpted finial + base shape across Setup, Pass, and turn header; ?art=0 & failed pawn fall back to geometric names',
    viewports: ['desktop'],
    async run(t) {
      const shotDir = process.env.W5_B10_SHOT_DIR;
      const baseUrl = t.page.url().split('?')[0];

      for (const art of [true, false]) {
        const tag = art ? 'painted' : 'art=0';
        const expected = art ? TOKEN_ART_NAMES : TOKEN_NAMES;
        await t.page.goto(art ? baseUrl : `${baseUrl}?art=0`);
        await t.page.waitForFunction(() => !!window.__game && typeof window.__game.getState === 'function', null, { timeout: 10000 });
        await t.game('setState', { settings: { motion: 'reduced', theme: 'light', seenCoach: true, passScreen: true, timer: 0, sound: false } });

        // 1. Setup screen: add seats up to 6 and verify screen-reader seat labels
        await t.game('scene', 'setup');
        await t.page.waitForSelector('#scene-setup .seat', { timeout: 5000 });
        for (let n = 0; n < 4; n++) await t.page.click('#scene-setup [data-act="seat-add"]');
        await t.page.waitForFunction(() => document.querySelectorAll('#scene-setup .seat').length === 6, null, { timeout: 4000 });
        if (art) await waitFor(t, (s) => s.art.pending === 0, 8000, 'setup pawn art settled');

        const setupLabels = await t.page.evaluate(() =>
          [...document.querySelectorAll('#scene-setup .seat label[for^="seat-name-"]')].map((el) => el.textContent.trim()),
        );
        t.equal(setupLabels.length, 6, `${tag}: 6 setup seat labels`);
        for (let i = 0; i < 6; i++) {
          t.equal(setupLabels[i], `Seat ${i + 1} name (${expected[i]} token)`, `${tag}: setup seat ${i + 1} label`);
        }

        // 2. Start 4-human hot-seat Trail Game with pass-the-device enabled
        await t.game('newGame', { mode: 'trail', target: 4, seed: 75, players: SEATS });
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'pass', 8000, `${tag}: Seat 1 pass`);
        await t.waitFrames(2);

        const checkSeat = async (seatIdx, shotName) => {
          await t.game('setState', { trail: { turn: seatIdx, phase: 'pass' } });
          await phase(t, 'pass');
          await t.waitFrames(2);
          const passInfo = await t.page.evaluate(() => ({
            tokTag: document.querySelector('#modal .pass-tok .tok')?.tagName || null,
            shape: document.querySelector('#modal .pass-shape')?.textContent?.trim() || '',
          }));
          t.equal(passInfo.tokTag, art ? 'IMG' : 'CANVAS', `${tag}: Seat ${seatIdx + 1} pass token tag`);
          t.equal(passInfo.shape, expected[seatIdx], `${tag}: Seat ${seatIdx + 1} Pass-the-device label`);
          if (shotDir && shotName) {
            fs.mkdirSync(shotDir, { recursive: true });
            await t.page.screenshot({ path: path.join(shotDir, shotName) });
          }

          await t.game('act', 'pass');
          await phase(t, 'roll');
          await t.waitFrames(2);
          const turnInfo = await t.page.evaluate(() => ({
            turnSr: document.querySelector('#panel .turn .tname .sr-only')?.textContent?.trim() || '',
            rosterSr: [...document.querySelectorAll('#panel .players .pl .pname .sr-only')].map((el) => el.textContent.trim()),
          }));
          t.equal(turnInfo.turnSr, `(${expected[seatIdx]})`, `${tag}: Seat ${seatIdx + 1} turn-header accessible label`);
          t.equal(turnInfo.rosterSr[seatIdx], `(${expected[seatIdx]})`, `${tag}: Seat ${seatIdx + 1} roster accessible label`);
        };

        // Check Seat 1 (dome / circle), Seat 2 (parasol / square), and Seat 4 (horseshoe / diamond)
        await checkSeat(0, art ? 's405-pass-seat1-painted-desktop.png' : 's405-pass-seat1-vector-desktop.png');
        await checkSeat(1, art ? 's405-pass-seat2-painted-desktop.png' : null);
        await checkSeat(3, null);
      }
    },
  },
  {
    name: 'W6-S4-05 failed pawn-square.webp falls back in place to geometric Blue square label without losing focus',
    viewports: ['desktop'],
    allowConsoleErrors: true,
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      const abortSquare = async (route) => route.abort('failed');
      await t.page.route('**/assets/pawn-square.webp', abortSquare);
      try {
        await t.page.goto(baseUrl);
        await t.page.waitForFunction(() => !!window.__game && typeof window.__game.getState === 'function', null, { timeout: 10000 });
        await t.game('setState', { settings: { motion: 'reduced', theme: 'light', seenCoach: true, passScreen: true, timer: 0, sound: false } });
        await t.game('newGame', { mode: 'trail', target: 4, seed: 76, players: SEATS.slice(0, 2) });
        await t.game('setState', { trail: { turn: 1, phase: 'pass' } });
        await waitFor(t, (s) => s.art.states['pawn-square'] === 'failed', 8000, 'pawn-square failed');
        await t.waitFrames(2);
        const failInfo = await t.page.evaluate(() => ({
          tokTag: document.querySelector('#modal .pass-tok .tok')?.tagName || null,
          shape: document.querySelector('#modal .pass-shape')?.textContent?.trim() || '',
          focusKey: document.activeElement?.dataset?.key || null,
        }));
        t.equal(failInfo.tokTag, 'CANVAS', 'failed pawn-square swaps to vector canvas');
        t.equal(failInfo.shape, TOKEN_NAMES[TOKEN_SHAPES.indexOf('square')], 'failed pawn-square label falls back to Blue square');
        t.equal(failInfo.focusKey, 'pass:', 'pass button keeps focus across pawn fallback');
      } finally {
        await t.page.unroute('**/assets/pawn-square.webp', abortSquare);
      }
    },
  },
];
