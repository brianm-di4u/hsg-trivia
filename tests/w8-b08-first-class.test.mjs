// WF-7 Wave 8 Batch W8-B08 tests for W6-S1-06 (merged W6-S3-04, CD-WF6-29):
// First Class achievement copy states 'Ride an Express ticket to a landmark or the trailhead.'
// so both landmark Express rides and Final Lap free Express rides to Grand Promenade trailhead
// match the live { ev: 'express' } trigger in game.js:791 (locked by w6-b01-final-lap).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ACH, ACHIEVEMENTS, applyIntent, freshRecord } from '../src/js/record.js';
import { soloGame, waitFor } from './helpers.mjs';

const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
const EXPECTED_TEXT = 'Ride an Express ticket to a landmark or the trailhead.';
const SHOT_DIR = process.env.W8_B08_SHOT_DIR || '';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S1-06 first_class_copy_aligned_with_final_lap_test [node]: ACH.express.text covers both landmark and trailhead Express rides and record.js awards it cleanly',
    node: true,
    run() {
      const entry = ACHIEVEMENTS.find((a) => a.id === 'express');
      assert.ok(entry && ACH.express === entry, 'ACH.express exists in ACHIEVEMENTS');
      assert.equal(ACH.express.name, 'First Class', 'achievement name stays First Class');
      assert.equal(ACH.express.text, EXPECTED_TEXT, 'First Class description covers landmark or trailhead');
      assert.ok(ACH.express.text.length < 80, 'description stays under 80-char council-w2-c cap');

      const rec = freshRecord();
      const res = applyIntent(rec, { kind: 'event', ev: 'express', today: '2026-12-27' });
      assert.deepEqual(res.earned, ['express'], 'express event earns First Class');
      assert.equal(rec.ach.express, '2026-12-27', 'earned date persisted');
    },
  },
  {
    name: 'W6-S1-06 first_class_copy_matches_trailhead_express: Final Lap free trailhead Express triggers First Class toast and Trail Record entry with updated wording',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await soloGame(t, {
        seed: 808,
        target: 4,
        players: [{ kind: 'human', name: 'Ada' }, { kind: 'human', name: 'Bo' }],
        settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true, passScreen: false },
      });

      // Set up qualified off-spur human Bo (node 32, 0 tickets, 2 free Final Lap Express rides) -> jumps to trailhead (node 6).
      await t.game('setState', {
        trail: {
          lapBell: true,
          turn: 1,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 61, stamps: FOUR_STAMPS.slice(), tickets: 3, lap: 0 },
            { node: 32, stamps: FOUR_STAMPS.slice(), tickets: 0, lap: 2 },
          ],
        },
      });
      await waitFor(t, (s) => s.trail?.phase === 'roll' && s.trail.turn === 1, 4000, 'Bo turn roll');

      // Execute Final Lap free trailhead Express ride.
      await t.game('act', 'express');
      await t.game('act', 'finishAnim');
      const afterRide = await waitFor(t, (s) => s.trail?.players?.[1]?.node === 6 && s.trail?.phase === 'roll', 4000, 'Bo arrived at Grand Promenade trailhead');
      t.equal(afterRide.trail.players[1].lap, 1, 'one free Final Lap Express consumed (2 -> 1)');
      t.equal(afterRide.trail.players[1].tickets, 0, 'zero tickets deducted for free Final Lap Express');

      // 1. Inspect the live First Class achievement toast.
      await t.page.waitForFunction(() => {
        const el = document.querySelector('#toast');
        return !!el && el.classList.contains('on') && el.dataset.kind === 'achievement' && /First Class/.test(el.textContent || '');
      }, null, { timeout: 5000 });
      const toastText = (await t.page.locator('#toast').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(toastText.includes('First Class') && toastText.includes(EXPECTED_TEXT),
        `First Class achievement toast displays updated trailhead wording: ${toastText}`);
      await maybeShot(t, 'w8b08-s106-toast');

      // 2. Open Trail Record and verify First Class is marked earned with exact wording.
      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');
      await t.waitForStable(4000);

      const fcRow = await t.page.evaluate(() => {
        const li = [...document.querySelectorAll('#scene-record .ach-list li')].find((el) => /First Class/.test(el.textContent || ''));
        if (li) li.scrollIntoView({ block: 'center' });
        return {
          cls: li?.className || '',
          text: (li?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
      t.equal(fcRow.cls, 'got', `First Class row has class 'got': ${fcRow.text}`);
      t.expect(fcRow.text.includes(EXPECTED_TEXT) && /earned\s+\d{4}-\d{2}-\d{2}/.test(fcRow.text),
        `Trail Record First Class row shows updated description and earned date: ${fcRow.text}`);
      await maybeShot(t, 'w8b08-s106-record');
    },
  },
];
