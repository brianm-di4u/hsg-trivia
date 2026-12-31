// WF-7 Wave 12 Batch W12-B02 regression tests for W6-S5-05 (passport_sticky_footer_full_bleed_flush):
// On Desktop (1280x800), Tall Mobile (390x844), and Compact Mobile (320x568) in Day and Night,
// .mcard.passport .mfoot spans full card width (0 px horizontal inset from .mcard.passport inner
// border edges), aligns flush with the bottom of the scrollport at scrollTop=0 and mid-scroll
// (and flush with .mcard.passport inner bottom at max scroll), keeps Close >= 44x44 px and visible,
// preserves "More below ↓" overflow cue, and introduces 0 px horizontal overflow.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W12_B02_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function measureFooter(page) {
  return page.evaluate(() => {
    const sheet = document.querySelector('#modal .sheet');
    const card = sheet?.querySelector('.mcard.passport');
    const foot = card?.querySelector('.mfoot');
    const close = foot?.querySelector('[data-act="close-modal"]');
    if (!sheet || !card || !foot || !close) return null;
    const sr = sheet.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const fr = foot.getBoundingClientRect();
    const br = close.getBoundingClientRect();
    const ccs = getComputedStyle(card);
    const fcs = getComputedStyle(foot);
    const bl = parseFloat(ccs.borderLeftWidth) || 0;
    const brw = parseFloat(ccs.borderRightWidth) || 0;
    const bb = parseFloat(ccs.borderBottomWidth) || 0;
    const innerLeft = cr.left + bl;
    const innerRight = cr.right - brw;
    const innerBottom = cr.bottom - bb;
    return {
      scrollTop: Math.round(sheet.scrollTop),
      maxScroll: Math.max(0, Math.round(sheet.scrollHeight - sheet.clientHeight)),
      overflowX: Math.round(sheet.scrollWidth - sheet.clientWidth),
      cardPaddingBottom: parseFloat(ccs.paddingBottom) || 0,
      leftGap: +(fr.left - innerLeft).toFixed(2),
      rightGap: +(innerRight - fr.right).toFixed(2),
      sheetBottomGap: +(sr.bottom - fr.bottom).toFixed(2),
      cardBottomGap: +(innerBottom - fr.bottom).toFixed(2),
      footPos: fcs.position,
      footRadiusBL: fcs.borderBottomLeftRadius,
      footBefore: getComputedStyle(foot, '::before').content,
      hasMore: card.classList.contains('has-more'),
      closeW: +br.width.toFixed(1),
      closeH: +br.height.toFixed(1),
      closeVisible: br.top >= sr.top - 1 && br.bottom <= sr.bottom + 1 && br.bottom <= innerHeight + 1 && br.left >= 0 && br.right <= innerWidth + 1,
    };
  });
}

async function openOverflowingPassport(t, theme) {
  const page = t.page;
  await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));
  await soloGame(t, {
    seed: 1205,
    target: 4,
    players: [H1, { kind: 'ai', level: 'medium' }],
    settings: { motion: 'reduced', sound: false, timer: 0, theme, seenCoach: true, passScreen: false },
  });
  // Earn Quapaw Baths stamp so Passport booklet includes journal banner + facts button and overflows vertically.
  await landOn(t, 5);
  await phase(t, 'question');
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await t.game('act', 'stopAI');
  await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [] } });
  await phase(t, 'roll');

  await t.game('act', 'ui', 'passport');
  await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${theme} passport open`);
  await settle(page);
}

export const tests = [
  {
    name: 'W6-S5-05 passport_sticky_footer_full_bleed_flush: Passport .mfoot spans full card width (0px inset) and sits flush at scrollTop=0, mid-scroll, and bottom across desktop and mobile viewports',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const configs = phone
        ? [
            { tag: '320x568-light', w: 320, h: 568, theme: 'light' },
            { tag: '320x568-dark', w: 320, h: 568, theme: 'dark' },
            { tag: '390x844-light', w: 390, h: 844, theme: 'light' },
          ]
        : [
            { tag: '1280x800-light', w: 1280, h: 800, theme: 'light' },
            { tag: '1280x800-dark', w: 1280, h: 800, theme: 'dark' },
          ];

      for (const cfg of configs) {
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await openOverflowingPassport(t, cfg.theme);

        // Ensure vertical overflow (on tall viewports, expand style tray if needed; on 1280x800 / 320x568 / 390x844 check natural overflow first).
        let top = await measureFooter(page);
        if (top && top.maxScroll <= 10) {
          await page.locator('#modal .passport .pp-style-btn').click();
          await settle(page);
          top = await measureFooter(page);
        }
        t.log(`${cfg.tag} top: ` + JSON.stringify(top));
        t.expect(top && top.maxScroll > 10, `${cfg.tag}: Passport overflows vertically (maxScroll=${top?.maxScroll}px)`);
        t.equal(top.footPos, 'sticky', `${cfg.tag} top: .mfoot is sticky`);
        t.equal(top.cardPaddingBottom, 0, `${cfg.tag} top: .mcard.passport padding-bottom is 0`);
        t.expect(Math.abs(top.leftGap) <= 1, `${cfg.tag} top: .mfoot left edge flush with card inner border (gap=${top.leftGap}px)`);
        t.expect(Math.abs(top.rightGap) <= 1, `${cfg.tag} top: .mfoot right edge flush with card inner border (gap=${top.rightGap}px)`);
        t.expect(Math.abs(top.sheetBottomGap) <= 1, `${cfg.tag} top: .mfoot bottom flush with scrollport bottom (gap=${top.sheetBottomGap}px)`);
        t.expect(top.overflowX <= 1, `${cfg.tag} top: zero horizontal overflow (${top.overflowX}px)`);
        t.equal(top.hasMore, true, `${cfg.tag} top: .has-more active`);
        t.expect(top.footBefore.includes('More below'), `${cfg.tag} top: shows "More below ↓" cue (${top.footBefore})`);
        t.equal(top.footRadiusBL, '0px', `${cfg.tag} top: square bottom corners while overflowing so no text peeks behind`);
        t.expect(top.closeW >= 44 && top.closeH >= 44 && top.closeVisible, `${cfg.tag} top: Close >=44x44 and visible (${top.closeW}x${top.closeH})`);
        await saveShot(page, `w12b02-s505-passport-${cfg.tag}-top`);

        // Mid-scroll measurement.
        await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          sheet.scrollTop = Math.max(20, Math.round((sheet.scrollHeight - sheet.clientHeight) / 2));
        });
        await settle(page);
        const mid = await measureFooter(page);
        t.log(`${cfg.tag} mid: ` + JSON.stringify(mid));
        t.expect(Math.abs(mid.leftGap) <= 1, `${cfg.tag} mid: .mfoot left edge flush (gap=${mid.leftGap}px)`);
        t.expect(Math.abs(mid.rightGap) <= 1, `${cfg.tag} mid: .mfoot right edge flush (gap=${mid.rightGap}px)`);
        t.expect(Math.abs(mid.sheetBottomGap) <= 1, `${cfg.tag} mid: .mfoot bottom flush with scrollport bottom (gap=${mid.sheetBottomGap}px)`);
        t.expect(mid.overflowX <= 1, `${cfg.tag} mid: zero horizontal overflow (${mid.overflowX}px)`);
        t.expect(mid.closeW >= 44 && mid.closeH >= 44 && mid.closeVisible, `${cfg.tag} mid: Close >=44x44 and visible`);
        if (cfg.tag === '1280x800-light' || cfg.tag === '320x568-light') {
          await saveShot(page, `w12b02-s505-passport-${cfg.tag}-mid`);
        }

        // Scroll to bottom: .has-more clears and .mfoot bottom sits flush with .mcard.passport inner bottom border.
        await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          sheet.scrollTop = sheet.scrollHeight;
        });
        await page.waitForFunction(() => !document.querySelector('#modal .mcard.passport')?.classList.contains('has-more'), null, { timeout: 2000 });
        await settle(page);
        const bot = await measureFooter(page);
        t.log(`${cfg.tag} bot: ` + JSON.stringify(bot));
        t.expect(Math.abs(bot.leftGap) <= 1, `${cfg.tag} bot: .mfoot left edge flush (gap=${bot.leftGap}px)`);
        t.expect(Math.abs(bot.rightGap) <= 1, `${cfg.tag} bot: .mfoot right edge flush (gap=${bot.rightGap}px)`);
        t.expect(Math.abs(bot.cardBottomGap) <= 1, `${cfg.tag} bot: .mfoot bottom flush with card inner bottom (gap=${bot.cardBottomGap}px)`);
        t.equal(bot.hasMore, false, `${cfg.tag} bot: .has-more cleared at bottom`);
        t.equal(bot.footBefore, 'none', `${cfg.tag} bot: scroll cue disappears at bottom`);
        t.expect(bot.closeW >= 44 && bot.closeH >= 44 && bot.closeVisible, `${cfg.tag} bot: Close >=44x44 and visible`);

        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.modal === null, 3000, `${cfg.tag} passport closed`);
      }
    },
  },
];
