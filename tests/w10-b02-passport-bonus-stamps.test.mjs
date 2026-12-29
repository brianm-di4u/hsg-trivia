// W10-B02 (W6-S3-05): Passport .pp-stats keeps `${n} of ${target} stamps needed` when n <= target
// and displays `${n} stamps (${target} needed · +${n - target} bonus)` when n > target, with zero
// horizontal overflow across desktop and mobile viewports.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const ALL_STAMPS = [
  'Places & Landmarks',
  'Food & Culture',
  'History',
  'Entertainment',
  'Nature & Lakes',
  'Sports',
  'Legends & Oddities',
  'People',
];

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export const tests = [
  {
    name: 'W6-S3-05 passport_bonus_stamp_counter_copy: 4/4 keeps "4 of 4 stamps needed" while 5 on 4-stamp Day Trip displays "5 stamps (4 needed · +1 bonus)" with zero overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });

        // Case A: 4-stamp Day Trip holding exactly 4 stamps -> preserves "4 of 4 stamps needed".
        await soloGame(t, {
          seed: 305,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' },
        });
        await t.game('setState', { trail: { players: [{ stamps: ALL_STAMPS.slice(0, 4), tickets: 5 }] } });
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${tag} passport 4/4`);
        await settle(page);

        const caseA = await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          return {
            stats: document.querySelector('#modal .passport .pp-stats')?.textContent?.trim() || '',
            overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
          };
        });
        t.expect(caseA.stats.includes('4 of 4 stamps needed'), `${tag} Case A keeps "4 of 4 stamps needed": "${caseA.stats}"`);
        t.expect(!/bonus/i.test(caseA.stats), `${tag} Case A omits bonus wording at 4/4: "${caseA.stats}"`);
        t.equal(caseA.overflowX, false, `${tag} Case A zero horizontal overflow`);
        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.modal === null, 3000, `${tag} passport 4/4 closed`);

        // Case B: 4-stamp Day Trip holding 5 stamps -> "5 stamps (4 needed · +1 bonus)".
        await t.game('setState', { trail: { players: [{ stamps: ALL_STAMPS.slice(0, 5), tickets: 7 }] } });
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${tag} passport 5/4`);
        await settle(page);

        const caseB = await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          return {
            stats: document.querySelector('#modal .passport .pp-stats')?.textContent?.trim() || '',
            overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
          };
        });
        t.expect(caseB.stats.includes('5 stamps (4 needed · +1 bonus)'), `${tag} Case B displays "5 stamps (4 needed · +1 bonus)": "${caseB.stats}"`);
        t.expect(!caseB.stats.includes('5 of 4 stamps needed'), `${tag} Case B never prints "5 of 4 stamps needed": "${caseB.stats}"`);
        t.equal(caseB.overflowX, false, `${tag} Case B zero horizontal overflow`);
        if (tag === 'desktop' || tag === '390') await saveProof(t, `w10b02-s305-passport-bonus-${tag}`);
        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.modal === null, 3000, `${tag} passport 5/4 closed`);

        // Case C: 6-stamp Weekend holding 8 stamps -> "8 stamps (6 needed · +2 bonus)".
        await soloGame(t, {
          seed: 306,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' },
        });
        await t.game('setState', { trail: { players: [{ stamps: ALL_STAMPS.slice(), tickets: 9 }] } });
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${tag} passport 8/6`);
        await settle(page);
        const caseC = await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          return {
            stats: document.querySelector('#modal .passport .pp-stats')?.textContent?.trim() || '',
            overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
          };
        });
        t.expect(caseC.stats.includes('8 stamps (6 needed · +2 bonus)'), `${tag} Case C displays "8 stamps (6 needed · +2 bonus)": "${caseC.stats}"`);
        t.equal(caseC.overflowX, false, `${tag} Case C zero horizontal overflow`);
        await t.game('act', 'ui', 'close-modal');
      }
    },
  },
];
