// WF-7 Wave 12 Batch W12-B02 regression tests for W6-S2-06 (journal_locked_cards_do_not_stretch):
// In Trail Record's 2-column Passport Journal (.journal), locked district cards (.jpage.lock)
// size tightly to their natural copy height (< 60% of an unlocked banner sibling) via align-items: start
// instead of stretching vertically to match an unlocked sibling in the same grid row.
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W12_B02_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S2-06 journal_locked_cards_do_not_stretch: 2-column Passport Journal sizes locked cards tightly (<60% of unlocked sibling) on desktop and stays clean on mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      await page.setViewportSize(phone ? { width: 320, height: 568 } : { width: 1280, height: 800 });

      // Seed 2 unlocked districts paired beside locked siblings in both column orders
      // (row [0] unlocked beside bridge [1] locked; lakes [4] locked beside ballfields [5] unlocked).
      await page.evaluate(() => {
        const cur = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{"v":1}');
        cur.v = 1;
        cur.settings = { ...(cur.settings || {}), theme: 'light', motion: 'reduced', sound: false, seenCoach: true, timer: 0 };
        cur.journal = { row: '2026-12-12', ballfields: '2026-12-12' };
        localStorage.setItem('hs-trivia-v1', JSON.stringify(cur));
      });
      await t.reload();
      await waitFor(t, (s) => s.art.pending === 0, 8000, 'reloaded');

      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene open');
      await page.waitForFunction(
        () => [...document.querySelectorAll('#scene-record .jpage.got img')].length === 2
          && [...document.querySelectorAll('#scene-record .jpage.got img')].every((i) => i.complete && i.naturalWidth > 0),
        null,
        { timeout: 8000 },
      );

      for (const theme of phone ? ['light'] : ['light', 'dark']) {
        await t.game('setState', { settings: { theme } });
        await waitFor(t, (s) => s.ui.theme === theme, 4000, `${theme} theme`);
        await page.locator('#rec-journal').scrollIntoViewIfNeeded();
        await t.waitFrames(2);

        const m = await page.evaluate(() => {
          const ul = document.querySelector('#scene-record .journal');
          const cards = [...ul.querySelectorAll(':scope > li.jpage')].map((el, idx) => {
            const r = el.getBoundingClientRect();
            const span = el.querySelector(':scope > span');
            const sr = span ? span.getBoundingClientRect() : r;
            return {
              idx,
              name: el.querySelector('strong')?.textContent?.trim() || '',
              got: el.classList.contains('got'),
              lock: el.classList.contains('lock'),
              top: +r.top.toFixed(1),
              left: +r.left.toFixed(1),
              width: +r.width.toFixed(1),
              height: +r.height.toFixed(1),
              spanH: +sr.height.toFixed(1),
            };
          });
          return {
            alignItems: getComputedStyle(ul).alignItems,
            overflowX: document.documentElement.scrollWidth - innerWidth,
            cards,
          };
        });
        t.log(`${t.viewport} ${theme} journal: ` + JSON.stringify({ alignItems: m.alignItems, overflowX: m.overflowX, cards: m.cards }));
        t.equal(m.alignItems, 'start', `${t.viewport} ${theme}: .journal uses align-items: start`);
        t.expect(m.overflowX <= 1, `${t.viewport} ${theme}: zero horizontal overflow (${m.overflowX}px)`);
        t.equal(m.cards.length, 8, `${t.viewport} ${theme}: renders all 8 district pages`);

        if (!phone) {
          // Pair every adjacent 2-column row and verify mixed unlocked+locked rows do not stretch the locked card.
          let mixedRows = 0;
          for (let i = 0; i < m.cards.length; i += 2) {
            const a = m.cards[i], b = m.cards[i + 1];
            t.expect(Math.abs(a.top - b.top) <= 1.5, `${theme} row ${i / 2}: cards share row top (${a.top} vs ${b.top})`);
            t.expect(b.left > a.left + 40, `${theme} row ${i / 2}: cards sit in 2 columns (${a.left} vs ${b.left})`);
            if (a.got !== b.got) {
              mixedRows++;
              const got = a.got ? a : b;
              const lock = a.lock ? a : b;
              const ratio = lock.height / got.height;
              t.expect(
                ratio < 0.6,
                `${theme} row ${i / 2} (${lock.name} beside ${got.name}): locked height ${lock.height}px < 60% of unlocked ${got.height}px (ratio ${(ratio * 100).toFixed(1)}%)`,
              );
              t.expect(
                lock.height <= lock.spanH + 24,
                `${theme} row ${i / 2} (${lock.name}): locked box hugs natural text height (${lock.height}px vs span ${lock.spanH}px)`,
              );
            }
          }
          t.expect(mixedRows >= 2, `${theme}: verified >= 2 mixed unlocked/locked rows (got ${mixedRows})`);
          await saveShot(page, `w12b02-s206-journal-1280-${theme}`);
        } else {
          await saveShot(page, 'w12b02-s206-journal-320-light');
        }
      }

      if (!phone) {
        // Verify expanding facts (.jpage.open spans both columns) still keeps locked siblings compact.
        await page.locator('#scene-record .jpage.got .jfacts-btn').first().click();
        await page.locator('#scene-record .jfacts').first().waitFor({ timeout: 3000 });
        await t.waitFrames(2);
        const exp = await page.evaluate(() => {
          const open = document.querySelector('#scene-record .jpage.open')?.getBoundingClientRect();
          const locks = [...document.querySelectorAll('#scene-record .jpage.lock')].map((el) => +el.getBoundingClientRect().height.toFixed(1));
          return { openW: open ? +open.width.toFixed(1) : 0, maxLockH: Math.max(...locks) };
        });
        t.expect(exp.openW > 500, `desktop expanded .jpage.open spans 2 columns (${exp.openW}px)`);
        t.expect(exp.maxLockH < 120, `desktop locked cards remain compact when sibling expands (max ${exp.maxLockH}px)`);
      }
    },
  },
];
