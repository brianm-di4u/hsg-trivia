// WF-7 Wave 5 Batch W5-B06 regression test for W6-S2-08:
// Turn header shared-space indicator reads as a traveler count ('1 other here' / 'N others here')
// without '+N' gain syntax beside the ticket counter, while preserving accessible companion details.
import fs from 'node:fs';
import path from 'node:path';
import { phase } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B06_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S2-08 shared_space_header_unambiguous: Turn 1 Arlington Lawn shows "1 other here" (and plural "2 others here") with zero "+N" syntax beside tickets on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      // 2-player Trail Game on Turn 1 at Arlington Lawn (node 0).
      await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      await t.game('newGame', {
        mode: 'trail',
        seed: 608,
        target: 6,
        players: [
          { kind: 'human', name: 'Ada' },
          { kind: 'ai', name: 'Miss Promenade', level: 'medium' },
        ],
      });
      await phase(t, 'roll');

      const readSub = () => t.page.evaluate(() => {
        const sub = document.querySelector('#panel .turn .tsub');
        const clone = sub ? sub.cloneNode(true) : null;
        if (clone) clone.querySelectorAll('.sr-only').forEach((n) => n.remove());
        const visible = clone ? clone.textContent.replace(/\s+/g, ' ').trim() : '';
        const full = sub ? sub.textContent.replace(/\s+/g, ' ').trim() : '';
        const badge = document.querySelector('#panel .turn .shared-count');
        const badgeClone = badge ? badge.cloneNode(true) : null;
        if (badgeClone) badgeClone.querySelectorAll('.sr-only').forEach((n) => n.remove());
        return {
          visible,
          full,
          badgeVisible: badgeClone ? badgeClone.textContent.trim() : '',
          srText: badge?.querySelector('.sr-only')?.textContent?.trim() || '',
        };
      });

      const two = await readSub();
      t.log('2-player tsub: ' + JSON.stringify(two));
      t.equal(two.badgeVisible, '1 other here', '2-player shared badge reads "1 other here"');
      t.expect(two.visible.includes('3 tickets · 1 other here'), `visible .tsub separates tickets from traveler count: ${two.visible}`);
      t.expect(!/\+\d+\s*here/i.test(two.visible) && !/\+\d+/.test(two.visible), `visible .tsub contains zero +N gain syntax: ${two.visible}`);
      t.expect(two.srText.includes('sharing Arlington Lawn') && two.srText.includes('Miss Promenade'), `sr-only detail preserved: ${two.srText}`);
      await maybeShot(t, 'w5b06-s208-shared-header');

      // 3-player Trail Game on Turn 1 at Arlington Lawn -> plural "2 others here".
      await t.game('newGame', {
        mode: 'trail',
        seed: 609,
        target: 6,
        players: [
          { kind: 'human', name: 'Ada' },
          { kind: 'ai', name: 'Miss Promenade', level: 'medium' },
          { kind: 'ai', name: 'Doc Fordyce', level: 'hard' },
        ],
      });
      await phase(t, 'roll');
      const three = await readSub();
      t.equal(three.badgeVisible, '2 others here', '3-player shared badge reads "2 others here"');
      t.expect(!/\+\d+/.test(three.visible), `3-player visible .tsub contains zero +N gain syntax: ${three.visible}`);
      t.expect(three.srText.includes('Miss Promenade') && three.srText.includes('Doc Fordyce'), `3-player sr-only names both companions: ${three.srText}`);
    },
  },
];
