// WF-7 Wave 7 Batch W7-B04 regression tests for W6-S5-01 (merged W6-S1-04, W6-S4-07):
// Keeps .setup-card > .row at position: sticky (CD-WF6-23, w5-b06-setup-lifeline),
// zeroes #scene-setup bottom padding and .setup-card bottom margin so the sticky footer
// sits flush against the scrolling setup viewport bottom (0 px gap) with zero form fields
// or text bleeding below it at top and mid-scroll across desktop (1280x800) and portrait
// mobile (320x568, 390x844) with both default 2 seats and 6 seats, while showing
// "More below ↓" whenever setup fields overflow and clearing it at scroll bottom.
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B04_SHOT_DIR || '';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

async function inspectSetupFooter(page) {
  return page.evaluate(() => {
    const pg = document.querySelector('#scene-setup');
    const card = pg?.querySelector('.setup-card');
    const row = card?.querySelector(':scope > .row');
    const more = row?.querySelector('.scroll-more');
    const pgRect = pg.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const pgCS = getComputedStyle(pg);
    const cardCS = getComputedStyle(card);
    const rowCS = getComputedStyle(row);
    const moreCS = more ? getComputedStyle(more) : null;
    const clientBottom = pgRect.top + pg.clientTop + pg.clientHeight;
    const overflowY = pg.scrollHeight - pg.clientHeight;
    // Check whether any form field, heading, paragraph, button, or trait inside .setup-card
    // outside .row has visible painted pixels strictly below rowRect.bottom inside the scrollport.
    const leaked = [];
    for (const el of card.querySelectorAll('h2, h3, li, input, select, button, p, span.trait')) {
      if (row.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const visTop = Math.max(r.top, pgRect.top);
      const visBot = Math.min(r.bottom, clientBottom);
      if (visBot > rowRect.bottom + 0.5 && visBot > visTop + 0.5) {
        leaked.push({ tag: el.tagName, cls: el.className, text: (el.textContent || '').trim().slice(0, 32), top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), visBot: +visBot.toFixed(1), rowBot: +rowRect.bottom.toFixed(1) });
      }
    }
    return {
      vh: innerHeight,
      vw: innerWidth,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      scrollTop: Math.round(pg.scrollTop),
      maxScroll: Math.round(overflowY),
      overflowing: overflowY > 2,
      pagePadBottom: parseFloat(pgCS.paddingBottom) || 0,
      cardMarginBottom: parseFloat(cardCS.marginBottom) || 0,
      rowPos: rowCS.position,
      rowBottomRadius: rowCS.borderBottomLeftRadius,
      rowBottom: +rowRect.bottom.toFixed(2),
      clientBottom: +clientBottom.toFixed(2),
      gapToClientBottom: +(clientBottom - rowRect.bottom).toFixed(2),
      gapToViewportBottom: +(innerHeight - rowRect.bottom).toFixed(2),
      hasMore: !!card.classList.contains('has-more'),
      moreVisible: !!more && moreCS.display !== 'none' && moreCS.visibility !== 'hidden' && more.getBoundingClientRect().height > 0,
      moreText: more?.textContent?.trim() || '',
      leaked,
    };
  });
}

export const tests = [
  {
    name: 'W6-S5-01 setup_footer_no_bleed_desktop_mobile & setup-6-seats-sticky-footer-no-leak & setup-sticky-footer-no-bleed: sticky footer sits flush with 0 px bottom gap and zero content bleed across 1280x800, 390x844, and 320x568',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const sizes = t.viewport === 'desktop'
        ? [[1280, 800, '1280x800']]
        : [[390, 844, '390x844'], [320, 568, '320x568']];

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, sound: false, theme: 'light', textScale: 1 } });
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title', 3000, `${tag} title`);
        await page.locator('#scene-title [data-act="goto"][data-arg="setup"]').click();
        await waitFor(t, (s) => s.scene === 'setup', 3000, `${tag} setup`);
        await t.waitForStable(2000);

        // Ensure 2 seats initially (in case a prior viewport added seats).
        while (await page.locator('#scene-setup .seat').count() > 2) {
          await page.locator('#scene-setup [data-act="seat-remove"]').last().click();
        }
        await page.evaluate(() => { document.querySelector('#scene-setup').scrollTop = 0; });
        await t.waitForStable(1000);

        // --- A. Default 2-seat check (mobile overflows at 390x844 & 320x568) ---
        const twoTop = await inspectSetupFooter(page);
        t.log(`${tag} 2-seat top: ${JSON.stringify({ ...twoTop, leaked: twoTop.leaked.length })}`);
        t.equal(twoTop.overflowX, false, `${tag} 2-seat: zero horizontal overflow`);
        t.equal(twoTop.rowPos, 'sticky', `${tag} 2-seat: .setup-card > .row keeps position: sticky (CD-WF6-23)`);
        t.equal(twoTop.pagePadBottom, 0, `${tag} 2-seat: #scene-setup padding-bottom === 0`);
        t.equal(twoTop.cardMarginBottom, 0, `${tag} 2-seat: .setup-card margin-bottom === 0`);
        t.equal(twoTop.leaked.length, 0, `${tag} 2-seat top: zero form content below sticky footer: ${JSON.stringify(twoTop.leaked)}`);
        if (twoTop.overflowing) {
          t.expect(Math.abs(twoTop.gapToClientBottom) <= 1, `${tag} 2-seat top: sticky bar flush to #scene-setup client bottom (gap=${twoTop.gapToClientBottom}px)`);
          t.expect(Math.abs(twoTop.gapToViewportBottom) <= 1, `${tag} 2-seat top: sticky bar flush to viewport bottom (gap=${twoTop.gapToViewportBottom}px)`);
          t.equal(twoTop.hasMore, true, `${tag} 2-seat top: overflowing setup has .has-more`);
          t.equal(twoTop.moreVisible, true, `${tag} 2-seat top: visible "More below ↓" cue`);
          if (tag === '390x844') await maybeShot(t, `w7b04-s501-2seat-top-${tag}`);

          await page.evaluate(() => { const p = document.querySelector('#scene-setup'); p.scrollTop = Math.round((p.scrollHeight - p.clientHeight) / 2); });
          await page.waitForTimeout(50);
          const twoMid = await inspectSetupFooter(page);
          t.equal(twoMid.leaked.length, 0, `${tag} 2-seat mid: zero form content below sticky footer: ${JSON.stringify(twoMid.leaked)}`);
          t.expect(Math.abs(twoMid.gapToClientBottom) <= 1, `${tag} 2-seat mid: sticky bar flush to client bottom (gap=${twoMid.gapToClientBottom}px)`);
        }

        // --- B. Add travelers up to 6 seats (overflows on desktop 1280x800, 390x844, AND 320x568) ---
        await page.evaluate(() => { document.querySelector('#scene-setup').scrollTop = 0; });
        while (await page.locator('#scene-setup .seat').count() < 6) {
          await page.locator('#scene-setup [data-act="seat-add"]').click();
        }
        await page.evaluate(() => { document.querySelector('#scene-setup').scrollTop = 0; });
        await page.waitForTimeout(60);

        const sixTop = await inspectSetupFooter(page);
        t.log(`${tag} 6-seat top: ${JSON.stringify({ ...sixTop, leaked: sixTop.leaked.length })}`);
        t.equal(sixTop.overflowX, false, `${tag} 6-seat: zero horizontal overflow`);
        t.equal(sixTop.rowPos, 'sticky', `${tag} 6-seat: .setup-card > .row remains sticky (CD-WF6-23)`);
        t.equal(sixTop.overflowing, true, `${tag} 6-seat: setup overflows vertically (${sixTop.maxScroll}px)`);
        t.equal(sixTop.hasMore, true, `${tag} 6-seat top: carries .has-more`);
        t.equal(sixTop.moreVisible, true, `${tag} 6-seat top: shows "More below ↓" cue`);
        t.equal(sixTop.moreText, 'More below ↓', `${tag} 6-seat top: cue text is "More below ↓"`);
        t.expect(Math.abs(sixTop.gapToClientBottom) <= 1, `${tag} 6-seat top: flush to #scene-setup client bottom (gap=${sixTop.gapToClientBottom}px)`);
        t.expect(Math.abs(sixTop.gapToViewportBottom) <= 1, `${tag} 6-seat top: flush to viewport bottom (gap=${sixTop.gapToViewportBottom}px)`);
        t.equal(sixTop.leaked.length, 0, `${tag} 6-seat top: zero form content below sticky footer: ${JSON.stringify(sixTop.leaked)}`);
        await maybeShot(t, `w7b04-s501-6seat-top-${tag}`);

        // Scroll halfway through 6-seat setup card
        await page.evaluate(() => { const p = document.querySelector('#scene-setup'); p.scrollTop = Math.round((p.scrollHeight - p.clientHeight) / 2); });
        await page.waitForTimeout(60);
        const sixMid = await inspectSetupFooter(page);
        t.log(`${tag} 6-seat mid: ${JSON.stringify({ ...sixMid, leaked: sixMid.leaked.length })}`);
        t.equal(sixMid.rowPos, 'sticky', `${tag} 6-seat mid: remains sticky`);
        t.expect(Math.abs(sixMid.gapToClientBottom) <= 1, `${tag} 6-seat mid: flush to #scene-setup client bottom (gap=${sixMid.gapToClientBottom}px)`);
        t.expect(Math.abs(sixMid.gapToViewportBottom) <= 1, `${tag} 6-seat mid: flush to viewport bottom (gap=${sixMid.gapToViewportBottom}px)`);
        t.equal(sixMid.leaked.length, 0, `${tag} 6-seat mid: zero form content below sticky footer: ${JSON.stringify(sixMid.leaked)}`);
        t.equal(sixMid.hasMore, true, `${tag} 6-seat mid: .has-more remains active mid-scroll`);
        await maybeShot(t, `w7b04-s501-6seat-mid-${tag}`);

        // Scroll to bottom -> .has-more clears and zero leaked content
        await page.evaluate(() => { const p = document.querySelector('#scene-setup'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#scene-setup .setup-card')?.classList.contains('has-more'), null, { timeout: 2000 });
        const sixBot = await inspectSetupFooter(page);
        t.log(`${tag} 6-seat bot: ${JSON.stringify({ ...sixBot, leaked: sixBot.leaked.length })}`);
        t.equal(sixBot.hasMore, false, `${tag} 6-seat bot: .has-more clears at scroll bottom`);
        t.equal(sixBot.moreVisible, false, `${tag} 6-seat bot: "More below ↓" clears at scroll bottom`);
        t.equal(sixBot.leaked.length, 0, `${tag} 6-seat bot: zero form content below sticky footer`);
        if (tag === '1280x800' || tag === '390x844') await maybeShot(t, `w7b04-s501-6seat-bot-${tag}`);
      }
    },
  },
];
