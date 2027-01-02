// WF-7 Wave 5 Batch W5-B06 regression test for W6-S4-07 (merged W6-S5-08):
// On 320x568 portrait mobile with safe-area insets (top 28, bottom 24) and Text size 130%:
// 1. Quick 10 with an intentionally overflowing multi-line question (hs-0168; Wave 16 W6-S5-03
//    intentionally compacted concise 130% cards like hs-0169 so they fit above .mfoot without
//    overflow) exposes a clear bottom scroll-shadow + "More below ↓" cue above .mfoot while
//    scrollTop + clientHeight < scrollHeight, clears the cue once scrolled to the bottom so
//    Choice D is fully in view, and keeps every interactive control >= 44px in both Day and Night themes.
// 2. Mobile Passport similarly displays the bottom scroll-overflow cue above its sticky Close bar
//    while rows extend below the fold and clears it once scrolled to the bottom.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B06_PROOF_DIR || '';
const BANK = JSON.parse(fs.readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8')).questions;
const Q_OVERFLOW = BANK.find((q) => q.id === 'hs-0168'); // 109-char prompt + multi-line choices that still overflow 320x568 @ 130%

const entry = (b, extra = {}) => ({
  id: b.id, text: b.question, category: b.category,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era, difficulty: b.difficulty,
  chosen: null, removed: [],
  ...extra,
});

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function setupPortrait320(t, theme = 'light') {
  await t.page.setViewportSize({ width: 320, height: 568 });
  await t.game('backGuard', { android: true });
  await t.page.evaluate(() => {
    document.documentElement.style.setProperty('--sat', '28px');
    document.documentElement.style.setProperty('--sab', '24px');
  });
  await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1.3, theme, seenCoach: true } });
}

export const tests = [
  {
    name: 'W6-S4-07 portrait_320_scale_130_shows_scroll_cue_for_choice_d & portrait_qcard_signals_below_fold_choices (Day & Night + Passport)',
    viewports: ['mobile'],
    async run(t) {
      for (const theme of ['light', 'dark']) {
        await setupPortrait320(t, theme);
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 3000, `${theme} quick quiz`);
        await t.game('setState', { question: entry(Q_OVERFLOW, { purpose: 'quiz', timeMax: 30, timeLeft: 30 }) });
        await t.waitForStable(2000);

        const topRead = await t.page.evaluate(() => {
          const card = document.querySelector('#scene-quiz .qcard');
          const foot = document.querySelector('#scene-quiz .mfoot');
          const d = document.querySelector('#scene-quiz [data-key="ans3"]');
          const quit = document.querySelector('#scene-quiz [data-key="quiz-quit:"]');
          const csCard = getComputedStyle(card);
          const csBefore = getComputedStyle(foot, '::before');
          const csFoot = getComputedStyle(foot);
          const controls = [...document.querySelectorAll('#scene-quiz button')].map((b) => {
            const r = b.getBoundingClientRect();
            return { key: b.dataset.key, w: r.width, h: r.height };
          });
          return {
            overflowY: card.scrollHeight - card.clientHeight,
            scrollTop: card.scrollTop,
            scrollHeight: card.scrollHeight,
            clientHeight: card.clientHeight,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || card.scrollWidth > card.clientWidth + 1,
            hasMore: card.classList.contains('has-more'),
            bgAttach: csCard.backgroundAttachment,
            footBeforeContent: csBefore.content,
            footShadow: csFoot.boxShadow,
            cardRect: card.getBoundingClientRect().toJSON(),
            footRect: foot.getBoundingClientRect().toJSON(),
            dRect: d.getBoundingClientRect().toJSON(),
            quitRect: quit.getBoundingClientRect().toJSON(),
            controls,
          };
        });
        t.log(`${theme} quick top: ` + JSON.stringify(topRead));

        t.equal(topRead.overflowX, false, `${theme} 320x568 130% Quick 10 has zero horizontal overflow`);
        t.expect(topRead.overflowY > 2, `${theme} Quick 10 card overflows vertically at 320x568 130% (overflow=${topRead.overflowY})`);
        t.equal(topRead.hasMore, true, `${theme} .qcard carries .has-more while scrollTop + clientHeight < scrollHeight`);
        t.expect(topRead.bgAttach.includes('local') && topRead.bgAttach.includes('scroll'),
          `${theme} .qcard uses local+scroll pure-CSS scroll shadow (${topRead.bgAttach})`);
        t.expect(topRead.footBeforeContent.includes('More below'),
          `${theme} .mfoot displays bottom scroll cue (${topRead.footBeforeContent})`);
        t.expect(topRead.footShadow && topRead.footShadow !== 'none', `${theme} .mfoot casts upward overflow shadow`);
        t.expect(topRead.controls.every((c) => c.h >= 44 && c.w >= 44), `${theme} all Quick 10 controls stay >= 44px`);
        t.expect(topRead.quitRect.bottom <= 568 - 24 + 1, `${theme} Quit button stays above bottom safe-area inset`);
        if (theme === 'light') await maybeShot(t, 'w5b06-s407-quick-320-130-top');
        if (theme === 'dark') await maybeShot(t, 'w5b06-s407-quick-320-130-dark-top');

        // Scroll .qcard all the way to the bottom -> Choice D is fully in view and cue clears cleanly.
        await t.page.evaluate(() => {
          const card = document.querySelector('#scene-quiz .qcard');
          card.scrollTop = card.scrollHeight;
        });
        await waitFor(t, () => true, 100, 'tick');
        await t.page.waitForFunction(() => !document.querySelector('#scene-quiz .qcard')?.classList.contains('has-more'), null, { timeout: 2000 });

        const botRead = await t.page.evaluate(() => {
          const card = document.querySelector('#scene-quiz .qcard');
          const foot = document.querySelector('#scene-quiz .mfoot');
          const d = document.querySelector('#scene-quiz [data-key="ans3"]');
          const csBefore = getComputedStyle(foot, '::before');
          return {
            remaining: card.scrollHeight - card.clientHeight - card.scrollTop,
            hasMore: card.classList.contains('has-more'),
            footBeforeContent: csBefore.content,
            dRect: d.getBoundingClientRect().toJSON(),
            cardRect: card.getBoundingClientRect().toJSON(),
            footRect: foot.getBoundingClientRect().toJSON(),
          };
        });
        t.log(`${theme} quick bottom: ` + JSON.stringify(botRead));
        t.equal(botRead.hasMore, false, `${theme} .has-more clears at bottom of .qcard`);
        t.equal(botRead.footBeforeContent, 'none', `${theme} .mfoot scroll cue disappears at bottom`);
        t.expect(botRead.dRect.bottom <= botRead.footRect.top + 1 && botRead.dRect.bottom <= botRead.cardRect.bottom + 1,
          `${theme} Choice D fully visible above .mfoot after scrolling (D.bottom=${botRead.dRect.bottom.toFixed(1)}, foot.top=${botRead.footRect.top.toFixed(1)})`);
        if (theme === 'light') await maybeShot(t, 'w5b06-s407-quick-320-130-bottom');
      }

      // 2. Mobile Passport on 320x568 -> shows overflow cue above sticky Close bar, clears at bottom.
      await setupPortrait320(t, 'light');
      await soloGame(t, { seed: 610, target: 4, settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, seenCoach: true } });
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open');
      await t.waitForStable(2000);

      const ppTop = await t.page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        const pp = document.querySelector('#modal .mcard.passport');
        const foot = pp.querySelector('.mfoot');
        return {
          overflowY: sheet.scrollHeight - sheet.clientHeight,
          hasMore: pp.classList.contains('has-more'),
          footBeforeContent: getComputedStyle(foot, '::before').content,
          closeH: foot.querySelector('button').getBoundingClientRect().height,
        };
      });
      t.log('passport top: ' + JSON.stringify(ppTop));
      t.expect(ppTop.overflowY > 2, 'mobile Passport overflows vertically on 320x568');
      t.equal(ppTop.hasMore, true, 'mobile Passport carries .has-more while rows sit below sticky Close bar');
      t.expect(ppTop.footBeforeContent.includes('More below'), 'Passport .mfoot shows "More below ↓" cue');
      t.expect(ppTop.closeH >= 44, 'Passport Close button stays >= 44px');
      await maybeShot(t, 'w5b06-s407-passport-320-top');

      await t.page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        sheet.scrollTop = sheet.scrollHeight;
      });
      await t.page.waitForFunction(() => !document.querySelector('#modal .mcard.passport')?.classList.contains('has-more'), null, { timeout: 2000 });
      const ppBot = await t.page.evaluate(() => {
        const pp = document.querySelector('#modal .mcard.passport');
        const foot = pp.querySelector('.mfoot');
        return {
          hasMore: pp.classList.contains('has-more'),
          footBeforeContent: getComputedStyle(foot, '::before').content,
        };
      });
      t.equal(ppBot.hasMore, false, 'Passport .has-more clears once scrolled to bottom');
      t.equal(ppBot.footBeforeContent, 'none', 'Passport .mfoot scroll cue disappears at bottom');
    },
  },
];
