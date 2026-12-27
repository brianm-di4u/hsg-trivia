// WF-7 Wave 8 Batch W8-B07 regression test for W6-S3-03:
// How to play explicitly states Final Lap's 3 free Express rides (including qualified trailhead
// jumps), Post Time's double payout on Hard questions, Summit miss consequences (return to
// Grand Promenade trailhead, lose up to 1 ticket, keep stamps) and 1-use vane redraw, and
// lists <kbd>S</kbd> in Keyboard controls with zero layout overflow on desktop and 320px mobile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B07_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B07_SHOT_PREFIX || 'after';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S3-03 help_documents_final_lap_summit_and_post_time_double: How to play from Title and Trail Game documents Final Lap, Post Time 2x Hard, Summit miss/vane redraw, and S key with zero overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const inspectHelp = async (originTag) => {
        const info = await page.evaluate(() => {
          const card = document.querySelector('#scene-help .help-card');
          const rulesText = [...document.querySelectorAll('#scene-help .help-card ol.rules li')]
            .map((li) => li.innerText.replace(/\s+/g, ' ').trim())
            .join(' ');
          const specialItems = [...document.querySelectorAll('#scene-help .help-card h3')]
            .find((h) => /Special spaces/i.test(h.textContent))
            ?.nextElementSibling?.innerText?.replace(/\s+/g, ' ').trim() || '';
          const kbdHeading = [...document.querySelectorAll('#scene-help .help-card h3')]
            .find((h) => /^Keyboard$/i.test(h.textContent.trim()));
          const kbdEl = kbdHeading?.nextElementSibling || null;
          const kbdKeys = kbdEl ? [...kbdEl.querySelectorAll('kbd')].map((k) => k.textContent.trim()) : [];
          const kbdText = kbdEl ? kbdEl.innerText.replace(/\s+/g, ' ').trim() : '';
          return {
            rulesText,
            specialItems,
            kbdKeys,
            kbdText,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            cardOverflowX: card ? card.scrollWidth > card.clientWidth + 1 : true,
          };
        });

        if (originTag === 'title') {
          await page.evaluate(() => { document.querySelector('#scene-help').scrollTop = 0; });
          await maybeShot(page, `s303-help-rules-${t.viewport}`);
          await page.evaluate(() => {
            const h = [...document.querySelectorAll('#scene-help .help-card h3')].find((el) => /^Keyboard$/i.test(el.textContent.trim()));
            if (h) h.scrollIntoView({ block: 'center' });
          });
          await maybeShot(page, `s303-help-keys-${t.viewport}`);
        }

        assert.equal(info.overflowX, false, `${originTag}: zero document horizontal overflow`);
        assert.equal(info.cardOverflowX, false, `${originTag}: zero .help-card horizontal overflow`);

        // 1. Final Lap 3 free Express rides including qualified trailhead jumps
        assert.match(info.rulesText, /Final Lap/i, `${originTag}: rules mention Final Lap`);
        assert.match(info.rulesText, /3 free Express/i, `${originTag}: rules state 3 free Express rides`);
        assert.match(info.rulesText, /Grand Promenade trailhead/i, `${originTag}: rules state qualified trailhead jump`);

        // 2. Post Time hard-question double payout
        assert.match(info.specialItems, /Post Time \(Oaklawn\):.*double.*Hard/i,
          `${originTag}: Special spaces Post Time states double payout on Hard questions (got: ${info.specialItems})`);

        // 3. Summit miss stakes & 1-use vane redraw
        assert.match(info.rulesText, /spin the vane again once|vane.*once/i, `${originTag}: rules state 1-use Summit vane redraw`);
        assert.match(info.rulesText, /return to the Grand Promenade trailhead/i, `${originTag}: rules state Summit miss returns to trailhead`);
        assert.match(info.rulesText, /lose up to 1 ticket/i, `${originTag}: rules state Summit miss loses up to 1 ticket`);
        assert.match(info.rulesText, /keep.*stamps/i, `${originTag}: rules state Summit miss keeps stamps`);

        // 4. Keyboard S shortcut for spinning the vane
        assert.ok(info.kbdKeys.includes('S'), `${originTag}: Keyboard controls list <kbd>S</kbd> (got ${JSON.stringify(info.kbdKeys)})`);
        assert.match(info.kbdText, /S\s+spin vane/i, `${originTag}: Keyboard controls describe S spin vane (got ${info.kbdText})`);
      };

      // Open Help from Title
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'help from title');
      await inspectHelp('title');
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'back to title');

      // Open Help during a Trail Game
      await soloGame(t, { settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'help from trail');
      await inspectHelp('trail');
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game', 4000, 'back to trail game');
    },
  },
];
