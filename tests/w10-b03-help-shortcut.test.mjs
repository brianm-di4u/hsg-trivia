// W10-B03 (W6-S1-04): How to play Special spaces Mountain trail entry explicitly states both
// Short Cut steep-grade check payouts (+1 uphill stride from lower Short Cut and +1 ticket
// from upper Short Cut) while preserving all existing Mountain trail rules and zero overflow
// across desktop (1280x800) and mobile (320x568, 390x844).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S1-04 help_shortcut_mentions_upper_ticket: Mountain trail legend in How to play states both +1 uphill stride from lower Short Cut and +1 ticket from upper Short Cut',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];

      const checkHelp = async (origin, tag) => {
        const info = await page.evaluate(() => {
          const card = document.querySelector('#scene-help .help-card');
          const spHead = [...document.querySelectorAll('#scene-help .help-card h3')]
            .find((h) => /^Special spaces$/i.test(h.textContent.trim()));
          const items = spHead?.nextElementSibling
            ? [...spHead.nextElementSibling.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim())
            : [];
          const trailItem = items.find((x) => /^Mountain trail:/i.test(x)) || '';
          return {
            trailItem,
            artCredit: document.querySelector('#art-credit')?.textContent?.trim() || '',
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            cardOverflowX: card ? card.scrollWidth > card.clientWidth + 1 : true,
          };
        });

        assert.ok(info.trailItem.length > 0, `${origin}/${tag}: Mountain trail entry found in Special spaces legend`);
        assert.match(info.trailItem, /\+1 uphill stride from lower Short Cut/i,
          `${origin}/${tag}: states lower Short Cut +1 uphill stride payout (got: ${info.trailItem})`);
        assert.match(info.trailItem, /\+1 ticket from upper Short Cut/i,
          `${origin}/${tag}: states upper Short Cut +1 ticket payout (got: ${info.trailItem})`);
        assert.match(info.trailItem, /Summit-prep check per climb for \+1 ticket/i, `${origin}/${tag}: preserves Summit-prep copy`);
        assert.match(info.trailItem, /Peak Trail costs 1/i, `${origin}/${tag}: preserves Peak Trail cost`);
        assert.match(info.trailItem, /Short Cut costs 2/i, `${origin}/${tag}: preserves Short Cut cost`);
        assert.match(info.trailItem, /both branches cost 5 from the Trail fork/i, `${origin}/${tag}: preserves fork parity copy`);
        assert.match(info.trailItem, /extra movement stops at the Mountain Tower/i, `${origin}/${tag}: preserves Tower overshoot copy`);
        assert.equal(info.artCredit, 'Art: painted with AI image tools for this game.', `${origin}/${tag}: AI art credit intact`);
        assert.equal(info.overflowX, false, `${origin}/${tag}: zero document horizontal overflow`);
        assert.equal(info.cardOverflowX, false, `${origin}/${tag}: zero .help-card horizontal overflow`);

        if (origin === 'title' && (tag === 'desktop' || tag === '390')) {
          await page.evaluate(() => {
            const spHead = [...document.querySelectorAll('#scene-help .help-card h3')]
              .find((h) => /^Special spaces$/i.test(h.textContent.trim()));
            const li = spHead?.nextElementSibling && [...spHead.nextElementSibling.querySelectorAll('li')]
              .find((el) => /^Mountain trail:/i.test(el.innerText.trim()));
            if (li) li.scrollIntoView({ block: 'center' });
          });
          await saveProof(t, `w10b03-s104-help-shortcut-${tag}`);
        }
      };

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });

        // From Title screen
        await page.locator('#btn-help').click();
        await waitFor(t, (s) => s.scene === 'help', 4000, `${tag} help from title`);
        await checkHelp('title', tag);
        await page.locator('#scene-help [data-act="back"]').click();
        await waitFor(t, (s) => s.scene === 'title', 4000, `${tag} back to title`);

        // From active Trail Game topbar
        await soloGame(t, { seed: 104, settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });
        await page.locator('#btn-help').click();
        await waitFor(t, (s) => s.scene === 'help', 4000, `${tag} help from trail`);
        await checkHelp('trail', tag);
        await page.locator('#scene-help [data-act="back"]').click();
        await waitFor(t, (s) => s.scene === 'game', 4000, `${tag} back to trail`);
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title', 4000, `${tag} reset to title`);
      }
    },
  },
];
