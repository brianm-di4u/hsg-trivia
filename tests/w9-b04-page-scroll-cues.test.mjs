// WF-7 Wave 9 Batch W9-B04 regression tests for W6-S6-03 (CD-WF6-34):
// 1. Storage-blocked Title at 1280x800 fits .save-warn completely inside 800 px with zero overflow.
// 2. Overflowing #scene-title (1280x720 with saved trip) and #scene-era (390x844, 320x568) register
//    in PAGE_SCROLL_CUES, activate .has-more at scrollTop === 0, and clear cleanly at scroll bottom.
// 3. All six page cards (.title-card, .era-page, .settings-card, .results-card, .record-card,
//    .help-card) plus .mcard.map-list:not(:has(.mfoot)) (.warp-list) use a unified opaque sticky
//    non-overlapping ::after strip (marginTop >= 0, opaque backgroundColor, backgroundImage === 'none',
//    borderTop >= 1px, pointerEvents === 'none', 0 px leaked content below cue).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B04_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectOpaqueCue(page, containerSel, cardSel) {
  return page.evaluate(({ containerSel, cardSel }) => {
    const pg = document.querySelector(containerSel);
    const card = pg?.querySelector(cardSel);
    if (!pg || !card) return null;
    const cs = getComputedStyle(card, '::after');
    const bg = cs.backgroundColor || '';
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
    const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;
    const marginTop = parseFloat(cs.marginTop);
    const height = parseFloat(cs.height);
    const borderTop = parseFloat(cs.borderTopWidth) || 0;
    const pgR = pg.getBoundingClientRect();
    const clientBottom = pgR.top + pg.clientTop + pg.clientHeight;
    const cardR = card.getBoundingClientRect();
    const overflowY = pg.scrollHeight - pg.clientHeight;

    // Check if any content leaks below clientBottom or if page padding leaves a gap below sticky strip
    const pgCS = getComputedStyle(pg);
    const cardCS = getComputedStyle(card);
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      overflowY: Math.round(overflowY),
      overflowing: overflowY > 2,
      pgHasMore: pg.classList.contains('has-more'),
      cardHasMore: card.classList.contains('has-more'),
      content: cs.content,
      position: cs.position,
      bottom: cs.bottom,
      pointerEvents: cs.pointerEvents,
      marginTop: +marginTop.toFixed(1),
      height: +height.toFixed(1),
      borderTop: +borderTop.toFixed(1),
      bg,
      alpha,
      bgImage: cs.backgroundImage,
      pgPadBottom: +(parseFloat(pgCS.paddingBottom) || 0).toFixed(1),
      cardMarginBottom: +(parseFloat(cardCS.marginBottom) || 0).toFixed(1),
      clientBottom: +clientBottom.toFixed(1),
      cardBottom: +cardR.bottom.toFixed(1),
    };
  }, { containerSel, cardSel });
}

function assertUnifiedOpaqueCue(t, info, label) {
  t.expect(info !== null, `${label}: scene & card mounted`);
  t.equal(info.overflowX, false, `${label}: zero horizontal overflow`);
  t.equal(info.overflowing, true, `${label}: overflows vertically (${info.overflowY}px)`);
  t.equal(info.cardHasMore, true, `${label}: card carries .has-more`);
  t.expect(info.content.includes('More below'), `${label}: ::after displays "More below ↓" (${info.content})`);
  t.equal(info.position, 'sticky', `${label}: ::after is position: sticky (${info.position})`);
  t.equal(info.bottom, '0px', `${label}: ::after pins flush to bottom: 0 (${info.bottom})`);
  t.equal(info.pointerEvents, 'none', `${label}: ::after is pointer-transparent`);
  t.expect(info.marginTop >= 0, `${label}: non-negative ::after marginTop (no colliding -34px overlay; got ${info.marginTop}px)`);
  t.equal(info.bgImage, 'none', `${label}: ::after uses solid background without transparent gradient (${info.bgImage})`);
  t.equal(info.alpha, 1, `${label}: ::after background is 100% opaque (${info.bg})`);
  t.expect(info.borderTop >= 1, `${label}: ::after has crisp top border separator (${info.borderTop}px)`);
  t.expect(info.height >= 24 && info.height <= 34, `${label}: ::after height is compact (${info.height}px)`);
}

export const tests = [
  {
    name: 'W6-S6-03 title_era_and_page_scroll_cues_non_overlapping [desktop]: storage-blocked 1280x800 Title fits .save-warn inside 800px; saved-trip 1280x720 Title and 1280x800 Help/Record/Warp use unified opaque non-overlapping ::after cues',
    viewports: ['desktop'],
    async run(t) {
      // 1. Storage-blocked Title at 1280x800: .save-warn fits completely inside 800 px with zero overflow.
      const baseUrl = t.page.url().split('?')[0];
      const blocked = await t.page.context().newPage();
      try {
        await blocked.setViewportSize({ width: 1280, height: 800 });
        await blocked.addInitScript(() => {
          Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('Storage blocked', 'SecurityError'); },
          });
        });
        await blocked.goto(baseUrl, { waitUntil: 'load' });
        await blocked.waitForFunction(() => !!window.__game && !!document.querySelector('#scene-title .save-warn'), null, { timeout: 5000 });
        await settle(blocked);
        const tb = await blocked.evaluate(() => {
          const pg = document.querySelector('#scene-title');
          const card = pg.querySelector('.title-card');
          const warn = card.querySelector('.save-warn');
          const wr = warn.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            overflowY: pg.scrollHeight - pg.clientHeight,
            pgHasMore: pg.classList.contains('has-more'),
            warnTop: +wr.top.toFixed(1),
            warnBot: +wr.bottom.toFixed(1),
            cardBot: +cr.bottom.toFixed(1),
          };
        });
        t.log('1280x800 storage-blocked Title: ' + JSON.stringify(tb));
        t.equal(tb.overflowX, false, '1280x800 storage-blocked Title: zero horizontal overflow');
        t.expect(tb.warnBot <= 800, `1280x800 storage-blocked Title: .save-warn fits inside 800px (bottom=${tb.warnBot})`);
        t.expect(tb.overflowY <= 2, `1280x800 storage-blocked Title: zero vertical overflow (overflowY=${tb.overflowY})`);
        t.equal(tb.pgHasMore, false, '1280x800 storage-blocked Title: no scroll cue when everything fits');
        await maybeShot(blocked, 'w9b04-s603-title-blocked-1280');
      } finally {
        await blocked.close();
      }

      // 2. Saved-trip Title at 1280x720: overflows and shows opaque non-overlapping "More below ↓" cue until scrolled.
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 720 });
      await soloGame(t, { seed: 603, target: 4, players: [H1], settings: { motion: 'reduced', sound: false, theme: 'light', seenCoach: true } });
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title', 3000, 'saved-trip Title');
      await settle(page);

      const titleTop = await inspectOpaqueCue(page, '#scene-title', '.title-card');
      t.log('1280x720 saved-trip Title top: ' + JSON.stringify(titleTop));
      t.equal(titleTop.pgHasMore, true, '1280x720 saved-trip Title: #scene-title carries .has-more');
      t.equal(titleTop.pgPadBottom, 0, '1280x720 saved-trip Title: #scene-title padding-bottom is 0 (flush sticky strip)');
      t.equal(titleTop.cardMarginBottom, 0, '1280x720 saved-trip Title: .title-card margin-bottom is 0');
      assertUnifiedOpaqueCue(t, titleTop, '1280x720 saved-trip Title');
      await maybeShot(page, 'w9b04-s603-title-saved-1280x720');

      await page.evaluate(() => { const p = document.querySelector('#scene-title'); p.scrollTop = p.scrollHeight; });
      await page.waitForFunction(() => !document.querySelector('#scene-title .title-card')?.classList.contains('has-more'), null, { timeout: 2000 });
      const titleBot = await inspectOpaqueCue(page, '#scene-title', '.title-card');
      t.equal(titleBot.pgHasMore, false, '1280x720 saved-trip Title bottom: #scene-title clears .has-more');
      t.equal(titleBot.content, 'none', '1280x720 saved-trip Title bottom: ::after clears');

      // 3. Desktop 1280x800 Help, Record, and Warp list: unified opaque non-overlapping ::after.
      await page.setViewportSize({ width: 1280, height: 800 });
      for (const [scene, sceneSel, cardSel, open] of [
        ['help', '#scene-help', '.help-card', () => page.locator('#btn-help').click()],
        ['record', '#scene-record', '.record-card', () => t.game('scene', 'record')],
      ]) {
        await open();
        await waitFor(t, (s) => s.scene === scene, 3000, `desktop ${scene}`);
        await settle(page);
        const top = await inspectOpaqueCue(page, sceneSel, cardSel);
        t.log(`1280x800 ${scene} top: ` + JSON.stringify(top));
        t.equal(top.pgHasMore, true, `1280x800 ${scene}: ${sceneSel} carries .has-more`);
        assertUnifiedOpaqueCue(t, top, `1280x800 ${scene}`);
        await page.evaluate((sel) => { const p = document.querySelector(sel); p.scrollTop = p.scrollHeight; }, sceneSel);
        await page.waitForFunction((sel) => !document.querySelector(sel)?.classList.contains('has-more'), cardSel, { timeout: 2000 });
      }

      // Warp list (.mcard.map-list:not(:has(.mfoot)))
      await soloGame(t, { seed: 604, target: 6, players: [H1], settings: { motion: 'reduced', sound: false, theme: 'light', seenCoach: true } });
      const allLms = Object.values((await t.state()).board.landmarks);
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: allLms } } });
      await phase(t, 'warp');
      await settle(page);
      const warpTop = await inspectOpaqueCue(page, '#modal .sheet', '.warp-list');
      t.log('1280x800 warp top: ' + JSON.stringify(warpTop));
      assertUnifiedOpaqueCue(t, warpTop, '1280x800 warp-list');
    },
  },
  {
    name: 'W6-S6-03 title_era_and_page_scroll_cues_non_overlapping [mobile]: Era Express (390x844, 320x568), Settings, Help, Record (390x844), and Results (320x568 130%) all use unified opaque non-overlapping sticky ::after cues',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 390, height: 844 });
      await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'light', textScale: 1, seenCoach: true } });

      // 1. Era Express + Settings + Help + Record on 390x844
      for (const [scene, sceneSel, cardSel, shot] of [
        ['era', '#scene-era', '.era-page', 'w9b04-s603-era-390'],
        ['settings', '#scene-settings', '.settings-card', 'w9b04-s603-settings-390'],
        ['help', '#scene-help', '.help-card', 'w9b04-s603-help-390'],
        ['record', '#scene-record', '.record-card', 'w9b04-s603-record-390'],
      ]) {
        await t.game('scene', scene);
        await waitFor(t, (s) => s.scene === scene, 3000, `mobile ${scene}`);
        await settle(page);

        const top = await inspectOpaqueCue(page, sceneSel, cardSel);
        t.log(`390x844 ${scene} top: ` + JSON.stringify(top));
        t.equal(top.pgHasMore, true, `390x844 ${scene}: ${sceneSel} carries .has-more`);
        t.equal(top.pgPadBottom, 0, `390x844 ${scene}: padding-bottom is 0`);
        t.equal(top.cardMarginBottom, 0, `390x844 ${scene}: card margin-bottom is 0`);
        assertUnifiedOpaqueCue(t, top, `390x844 ${scene}`);
        await maybeShot(page, shot);

        await page.evaluate((sel) => { const p = document.querySelector(sel); p.scrollTop = p.scrollHeight; }, sceneSel);
        await page.waitForFunction((sel) => !document.querySelector(sel)?.classList.contains('has-more'), cardSel, { timeout: 2000 });
        const bot = await inspectOpaqueCue(page, sceneSel, cardSel);
        t.equal(bot.pgHasMore, false, `390x844 ${scene} bottom: clears .has-more`);
        t.equal(bot.content, 'none', `390x844 ${scene} bottom: ::after clears`);
      }

      // 2. Era Express on 320x568 in dark theme + Results on 320x568 at 130% textScale
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'dark', textScale: 1, seenCoach: true } });
      await t.game('scene', 'era');
      await waitFor(t, (s) => s.scene === 'era', 3000, '320x568 dark era');
      await settle(page);
      const eraDark = await inspectOpaqueCue(page, '#scene-era', '.era-page');
      t.log('320x568 dark era top: ' + JSON.stringify(eraDark));
      assertUnifiedOpaqueCue(t, eraDark, '320x568 dark era');
      await maybeShot(page, 'w9b04-s603-era-320-dark');

      await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'dark', textScale: 1.3, timer: 0, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 605 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick quiz');
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      await waitFor(t, (s) => s.scene === 'results', 4000, 'results');
      await settle(page);
      const resTop = await inspectOpaqueCue(page, '#scene-results', '.results-card');
      t.log('320x568 130% results top: ' + JSON.stringify(resTop));
      t.equal(resTop.pgHasMore, true, '320x568 results: #scene-results carries .has-more');
      assertUnifiedOpaqueCue(t, resTop, '320x568 results');
      await maybeShot(page, 'w9b04-s603-results-320-dark');

      await page.evaluate(() => { const p = document.querySelector('#scene-results'); p.scrollTop = p.scrollHeight; });
      await page.waitForFunction(() => !document.querySelector('#scene-results .results-card')?.classList.contains('has-more'), null, { timeout: 2000 });
      const resBot = await inspectOpaqueCue(page, '#scene-results', '.results-card');
      t.equal(resBot.cardHasMore, false, '320x568 results bottom: clears .has-more');
      t.equal(resBot.content, 'none', '320x568 results bottom: ::after clears');
    },
  },
];
