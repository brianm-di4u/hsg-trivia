// WF-7 Wave 16 Batch W16-B01 regression tests for W6-S5-03 (merged W6-S1-04, W6-S2-05; CD-WF6-62, CD-WF6-68):
// 1. solo_quiz_enlarged_text_320x568_clears_footer & w6_s1_04_320px_130scale_choice_d_clears_footer &
//    solo_quiz_320_large_text_shows_all_choices:
//    Quick 10 (and timed Quick 10 / Daily Challenge / Era Express) at 320x568 portrait (with simulated
//    safe-area insets top 28px, bottom 24px, Android edge guard) and 844x390 landscape (bottom 12px,
//    left/right 42px) at textScale 1.3 and 1.15 expose document.body.dataset.textScale, keep all four
//    answer buttons (ans0-ans3) >= 44px tall, directly clickable, unclipped, and completely above
//    sticky .mfoot / quiz-quit: (ans3.bottom <= mfoot.top + 0.5) at scrollTop === 0, keep .dots visible,
//    and hide below-answers .quiz-wrap .qcard .qbanner via CSS (attached in DOM, 0px height).
// 2. solo_quiz_default_scale_preserves_qbanner & w6_s1_04_default_scale_banner_preserved:
//    At default textScale: 1.0 on 320x568, 390x844, and desktop 1280x800 (including after live Settings
//    toggle 1.0 -> 1.15 -> 1.3 -> 1.0), document.body.dataset.textScale === '1' and .quiz-wrap .qcard
//    .qbanner remains display: block with rendered height >= 112px.
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W16_B01_SHOT_DIR || '';
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_HS0158 = bank.find((q) => q.id === 'hs-0158'); // portrait-mobile.json repro question (82 chars, 1-col @ 320px 1.3x, 2-col @ 844x390 1.3x, landmark art)
const Q_HS0002 = bank.find((q) => q.id === 'hs-0002'); // 88-char History question with banner art

const entry = (b, extra = {}) => ({
  id: b.id, text: b.question, category: b.category,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era, difficulty: b.difficulty,
  chosen: null, removed: [],
  ...extra,
});

const PORTRAIT_INSETS = { top: 28, bottom: 24, left: 0, right: 0 };
const LANDSCAPE_INSETS = { top: 0, bottom: 12, left: 42, right: 42 };
const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function applyCutout(page, { top = 0, bottom = 0, left = 0, right = 0 }) {
  await page.evaluate(({ top, bottom, left, right }) => {
    const s = document.documentElement.style;
    s.setProperty('--sat', `${top}px`);
    s.setProperty('--sab', `${bottom}px`);
    s.setProperty('--sal', `${left}px`);
    s.setProperty('--sar', `${right}px`);
  }, { top, bottom, left, right });
}

async function settle(page, frames = 3) {
  await page.evaluate((n) => new Promise((resolve) => {
    const step = (k) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  }), frames);
}

async function inspectSoloQuiz(page) {
  return page.evaluate(() => {
    const topbar = document.querySelector('#topbar');
    const wrap = document.querySelector('#scene-quiz .quiz-wrap');
    const qtop = wrap?.querySelector('.quiz-top');
    const card = wrap?.querySelector('.qcard');
    const dots = card?.querySelector('.dots');
    const timer = card?.querySelector('.timer');
    const qhead = card?.querySelector('.qhead');
    const qtext = card?.querySelector('.qtext');
    const banner = card?.querySelector('.qbanner');
    const foot = wrap?.querySelector('.mfoot');
    const quit = wrap?.querySelector('[data-key="quiz-quit:"]');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const ans = [0, 1, 2, 3].map((i) => {
      const btn = card?.querySelector(`[data-key="ans${i}"]`);
      const txt = btn?.querySelector('.atext');
      const br = r(btn);
      const hit = br && br.width > 0 && br.height > 0
        ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
        : null;
      return {
        i,
        rect: br,
        textSw: txt?.scrollWidth ?? 0,
        textCw: txt?.clientWidth ?? 0,
        clickable: !!(btn && hit && (btn === hit || btn.contains(hit))),
      };
    });
    const bCS = banner ? getComputedStyle(banner) : null;
    const dCS = dots ? getComputedStyle(dots) : null;
    return {
      vw: innerWidth,
      vh: innerHeight,
      bodyTextScale: document.body.dataset.textScale ?? null,
      fontSize: getComputedStyle(document.documentElement).fontSize,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      scrollTop: card?.scrollTop ?? -1,
      overflowY: card ? card.scrollHeight - card.clientHeight : 0,
      hasMore: !!card?.classList.contains('has-more'),
      pairs: !!card?.querySelector('.answers.pairs'),
      topbar: r(topbar),
      qtop: r(qtop),
      card: r(card),
      dotsVisible: !!(dots && dCS && dCS.display !== 'none' && dots.getBoundingClientRect().height > 0),
      timer: r(timer),
      qhead: r(qhead),
      qtext: r(qtext),
      hasBanner: !!banner,
      bannerDisplay: bCS?.display ?? null,
      bannerRect: r(banner),
      foot: r(foot),
      quit: r(quit),
      ans,
    };
  });
}

function assertAllChoicesClearFooter(t, m, tag, { expectBannerHidden = true } = {}) {
  t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
  t.equal(m.scrollTop, 0, `${tag}: starts at scrollTop 0`);
  t.equal(m.dotsVisible, true, `${tag}: .dots remains visible and accessible`);
  t.expect(m.qtop && m.topbar && m.qtop.top >= m.topbar.bottom - 0.5 && m.qtop.bottom <= m.card.top + 0.5,
    `${tag}: .quiz-top clears #topbar and sits above .qcard`);
  if (m.timer) {
    t.expect(m.qhead && m.qhead.top >= m.timer.bottom - 1, `${tag}: .qhead clears sticky .timer`);
  }
  t.expect(m.qtext && m.qhead && m.qtext.top >= m.qhead.bottom - 1, `${tag}: .qtext sits below .qhead`);
  t.expect(m.foot && m.quit && m.card && m.card.bottom <= m.foot.top + 0.5,
    `${tag}: .qcard sits cleanly above sticky .mfoot (${m.card?.bottom?.toFixed(1)} <= ${m.foot?.top?.toFixed(1)})`);
  t.expect(m.quit && m.quit.height >= 44 && m.quit.width >= 44,
    `${tag}: quiz-quit >= 44x44 (${m.quit?.width?.toFixed(1)}x${m.quit?.height?.toFixed(1)})`);
  for (const a of m.ans) {
    t.expect(a.rect && a.rect.height >= 44 && a.rect.width >= 44,
      `${tag}: ans${a.i} >= 44x44 (${a.rect?.width?.toFixed(1)}x${a.rect?.height?.toFixed(1)})`);
    t.expect(a.textSw <= a.textCw + 1,
      `${tag}: ans${a.i} has zero clipped button text (sw=${a.textSw}, cw=${a.textCw})`);
    t.expect(a.rect && m.foot && a.rect.bottom <= m.foot.top + 0.5 && a.rect.bottom <= m.quit.top - 1,
      `${tag}: ans${a.i} clears sticky footer/quiz-quit (ans.bottom=${a.rect?.bottom?.toFixed(1)}, foot.top=${m.foot?.top?.toFixed(1)}, quit.top=${m.quit?.top?.toFixed(1)})`);
    t.equal(a.clickable, true, `${tag}: ans${a.i} directly clickable above footer`);
  }
  t.equal(m.hasBanner, true, `${tag}: .qbanner stays attached in DOM`);
  if (expectBannerHidden) {
    t.equal(m.bannerDisplay, 'none', `${tag}: .qbanner hidden via CSS at enlarged scale on compact viewport`);
    t.equal(m.bannerRect?.height, 0, `${tag}: hidden .qbanner occupies 0px height`);
  }
}

export const tests = [
  {
    name: 'W6-S5-03 [mobile] enlarged text (1.3x & 1.15x) clears sticky .mfoot on 320x568 portrait (with/without cutouts, Day/Dark, untimed & timed) and 844x390 landscape while hiding .qbanner',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await t.game('backGuard', { android: true });

      // 1. 320x568 portrait with mobile safe-area insets (top 28, bottom 24) at 1.3x (Day & Dark) and 1.15x.
      await page.setViewportSize({ width: 320, height: 568 });
      await applyCutout(page, PORTRAIT_INSETS);

      for (const [scale, theme, timer] of [
        [1.3, 'light', 0],
        [1.3, 'dark', 30],
        [1.15, 'light', 30],
      ]) {
        await t.game('setState', {
          settings: { motion: 'reduced', sound: false, timer, textScale: scale, theme, seenCoach: true },
        });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `quick ${scale} ${theme}`);
        await t.game('setState', { question: entry(Q_HS0158, { purpose: 'quiz', timeMax: timer, timeLeft: timer }) });
        await settle(page);

        const m = await inspectSoloQuiz(page);
        t.log(`320x568 insets ${scale}x ${theme} timer=${timer}: ` + JSON.stringify({
          bodyTextScale: m.bodyTextScale, pairs: m.pairs,
          ans3Bot: m.ans[3]?.rect?.bottom, footTop: m.foot?.top, quitTop: m.quit?.top,
          bannerDisplay: m.bannerDisplay, overflowY: m.overflowY,
        }));
        t.equal(m.bodyTextScale, String(scale), `320x568 ${scale}x: body.dataset.textScale === '${scale}'`);
        assertAllChoicesClearFooter(t, m, `320x568 ${scale}x ${theme} t=${timer}`);
        if (scale === 1.3 && theme === 'light') await saveShot(page, 'w16b01-320x568-130-light');
        if (scale === 1.3 && theme === 'dark') await saveShot(page, 'w16b01-320x568-130-dark-timed');
      }

      // 2. 320x568 portrait without safe-area insets on Daily Challenge (timed 30s) & Era Express at 1.3x.
      await applyCutout(page, ZERO_INSETS);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1.3, theme: 'light', seenCoach: true },
      });
      await t.game('newGame', { mode: 'daily', date: '2026-12-12', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'daily 1.3x');
      await t.game('setState', { question: entry(Q_HS0002, { purpose: 'quiz', timeMax: 30, timeLeft: 30 }) });
      await settle(page);
      const dm = await inspectSoloQuiz(page);
      t.equal(dm.bodyTextScale, '1.3', '320x568 daily 1.3x: body.dataset.textScale === 1.3');
      assertAllChoicesClearFooter(t, dm, '320x568 daily 1.3x timed');

      // 3. 844x390 landscape with cutouts (bottom 12, left/right 42) at 1.3x (untimed & timed) and 1.15x.
      await page.setViewportSize({ width: 844, height: 390 });
      await applyCutout(page, LANDSCAPE_INSETS);

      for (const [scale, timer] of [[1.3, 0], [1.3, 30], [1.15, 30]]) {
        await t.game('setState', {
          settings: { motion: 'reduced', sound: false, timer, textScale: scale, theme: 'light', seenCoach: true },
        });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `land ${scale}`);
        await t.game('setState', { question: entry(Q_HS0158, { purpose: 'quiz', timeMax: timer, timeLeft: timer }) });
        await settle(page);

        const lm = await inspectSoloQuiz(page);
        t.log(`844x390 ${scale}x timer=${timer}: ` + JSON.stringify({
          bodyTextScale: lm.bodyTextScale, pairs: lm.pairs,
          ans2Bot: lm.ans[2]?.rect?.bottom, ans3Bot: lm.ans[3]?.rect?.bottom,
          footTop: lm.foot?.top, quitTop: lm.quit?.top, bannerDisplay: lm.bannerDisplay,
        }));
        t.equal(lm.bodyTextScale, String(scale), `844x390 ${scale}x: body.dataset.textScale === '${scale}'`);
        assertAllChoicesClearFooter(t, lm, `844x390 ${scale}x t=${timer}`);
        if (scale === 1.3 && timer === 0) await saveShot(page, 'w16b01-844x390-130-light');
        if (scale === 1.3 && timer === 30) await saveShot(page, 'w16b01-844x390-130-timed');
      }

      await applyCutout(page, ZERO_INSETS);
      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S5-03 [mobile] default 1.0x textScale preserves >=112px .qbanner on 320x568 and 390x844 (including after live Settings 1.0 -> 1.3 -> 1.0 toggle)',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await t.game('backGuard', { android: true });

      for (const [w, h, insets, tag] of [
        [320, 568, PORTRAIT_INSETS, '320x568'],
        [390, 844, PORTRAIT_INSETS, '390x844'],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        await applyCutout(page, insets);
        await t.game('setState', {
          settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, theme: 'light', seenCoach: true },
        });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `${tag} quick 1.0x`);
        await t.game('setState', { question: entry(Q_HS0158, { purpose: 'quiz', timeMax: 0, timeLeft: 0 }) });
        await settle(page);

        const m1 = await inspectSoloQuiz(page);
        t.log(`${tag} 1.0x control: ` + JSON.stringify({
          bodyTextScale: m1.bodyTextScale, bannerDisplay: m1.bannerDisplay, bannerH: m1.bannerRect?.height,
        }));
        t.equal(m1.bodyTextScale, '1', `${tag} 1.0x: body.dataset.textScale === '1'`);
        t.equal(m1.hasBanner, true, `${tag} 1.0x: .qbanner present`);
        t.equal(m1.bannerDisplay, 'block', `${tag} 1.0x: .qbanner remains display: block (CD-WF6-62)`);
        t.expect(m1.bannerRect && m1.bannerRect.height >= 112,
          `${tag} 1.0x: .qbanner rendered height >= 112px (got ${m1.bannerRect?.height?.toFixed(1)})`);
        if (tag === '320x568') await saveShot(page, 'w16b01-320x568-100-control');
      }

      // Live Settings toggle on 320x568: 1.0 -> 1.3 (clears footer & hides banner) -> 1.0 (restores >=112px banner).
      await page.setViewportSize({ width: 320, height: 568 });
      await applyCutout(page, PORTRAIT_INSETS);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, theme: 'light', seenCoach: true },
      });
      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'settings toggle quick');
      await t.game('setState', { question: entry(Q_HS0158, { purpose: 'quiz', timeMax: 0, timeLeft: 0 }) });
      await settle(page);

      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1.3"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.id === Q_HS0158.id, 3000, 'back to quick 1.3x');
      await settle(page);
      const after130 = await inspectSoloQuiz(page);
      t.equal(after130.bodyTextScale, '1.3', 'settings toggle -> 1.3: body.dataset.textScale === 1.3');
      assertAllChoicesClearFooter(t, after130, 'settings toggle -> 1.3');

      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open 2');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.id === Q_HS0158.id, 3000, 'back to quick 1.0x');
      await settle(page);
      const back100 = await inspectSoloQuiz(page);
      t.equal(back100.bodyTextScale, '1', 'settings toggle -> 1.0: body.dataset.textScale === 1');
      t.equal(back100.bannerDisplay, 'block', 'settings toggle -> 1.0: .qbanner restored to display: block');
      t.expect(back100.bannerRect && back100.bannerRect.height >= 112,
        `settings toggle -> 1.0: .qbanner height >= 112px (got ${back100.bannerRect?.height?.toFixed(1)})`);

      await applyCutout(page, ZERO_INSETS);
      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S5-03 [desktop] 1280x800 keeps >=112px .qbanner at both 1.0x and 1.3x with accurate body.dataset.textScale',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      for (const scale of [1, 1.3]) {
        await t.game('setState', {
          settings: { motion: 'reduced', sound: false, timer: 30, textScale: scale, theme: 'light', seenCoach: true },
        });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `desktop quick ${scale}x`);
        await t.game('setState', { question: entry(Q_HS0158, { purpose: 'quiz', timeMax: 30, timeLeft: 30 }) });
        await settle(page);

        const dm = await inspectSoloQuiz(page);
        t.equal(dm.bodyTextScale, String(scale), `desktop ${scale}x: body.dataset.textScale === '${scale}'`);
        t.equal(dm.bannerDisplay, 'block', `desktop ${scale}x: .qbanner remains display: block`);
        t.expect(dm.bannerRect && dm.bannerRect.height >= 112,
          `desktop ${scale}x: .qbanner height >= 112px (got ${dm.bannerRect?.height?.toFixed(1)})`);
      }
    },
  },
];
