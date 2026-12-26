// WF-7 Wave 8 Batch W8-B02 regression tests for W6-S5-01 (merged W6-S6-02, CD-WF6-31):
// 1. quiz_top_pinned_across_rotation_130: Quick 10 at 130% textScale + reduced motion + cutout insets
//    across 320x568 -> 430x932 -> 844x390 -> 320x568 keeps .quiz-top pinned above .qcard
//    (top >= #topbar.bottom, zero clipping) and unanswered .qcard.scrollTop === 0.
// 2. quiz_top_stays_above_feedback_130: Tapping an answer on 320x568 130% keeps .quiz-top unclipped
//    above .qcard (.quiz-top.bottom <= .qcard.top), .fb at top of .qcard, and Next question >= 44px inside safe area.
// 3. mobile_rotation_preserves_qcard_header_visibility: Trail Game docked timed question (timer=30)
//    under touch/android + 130% across 320x568 -> 430x932 -> 844x390 -> 320x568 keeps .qcard.scrollTop === 0
//    and .qhead.top >= sticky .timer.bottom at every viewport.
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B02_SHOT_DIR || '';
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_HS0002 = bank.find((q) => q.id === 'hs-0002');
const entry = (b) => ({
  id: b.id, text: b.question, category: b.category,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era,
});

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

async function settleLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const ROTATION_STEPS = [
  { tag: '320-start', w: 320, h: 568, insets: { top: 28, bottom: 24, left: 0, right: 0 } },
  { tag: '430-port', w: 430, h: 932, insets: { top: 28, bottom: 24, left: 0, right: 0 } },
  { tag: '844-land', w: 844, h: 390, insets: { top: 0, bottom: 12, left: 42, right: 42 } },
  { tag: '320-return', w: 320, h: 568, insets: { top: 28, bottom: 24, left: 0, right: 0 } },
];

export const tests = [
  {
    name: 'W6-S5-01 quiz_top_pinned_across_rotation_130 & quiz_top_stays_above_feedback_130: .quiz-top stays pinned above .qcard with scrollTop === 0 across 130% rotations and feedback',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
      await applyCutout(page, ROTATION_STEPS[0].insets);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1.3, theme: 'dark', seenCoach: true },
      });

      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick 10 open');
      await t.game('setState', { question: entry(Q_HS0002) });
      await settleLayout(page);

      for (const step of ROTATION_STEPS) {
        await page.setViewportSize({ width: step.w, height: step.h });
        await applyCutout(page, step.insets);
        await settleLayout(page);

        const m = await page.evaluate(() => {
          const scene = document.querySelector('#scene-quiz');
          const topbar = document.querySelector('#topbar');
          const wrap = document.querySelector('#scene-quiz .quiz-wrap');
          const qtop = document.querySelector('#scene-quiz .quiz-top');
          const card = document.querySelector('#scene-quiz .qcard');
          const qhead = card?.querySelector('.qhead');
          const r = (el) => el?.getBoundingClientRect().toJSON() || null;
          const spans = [...(qtop?.querySelectorAll('span') || [])].map((s) => ({
            cls: s.className,
            text: s.textContent.trim(),
            rect: s.getBoundingClientRect().toJSON(),
          }));
          return {
            vw: innerWidth,
            vh: innerHeight,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
            sceneScrollTop: scene?.scrollTop ?? -1,
            cardScrollTop: card?.scrollTop ?? -1,
            topInsideCard: !!(card && qtop && card.contains(qtop)),
            topDirectInWrap: !!(wrap && qtop && qtop.parentElement === wrap),
            topbar: r(topbar),
            scene: r(scene),
            qtop: r(qtop),
            card: r(card),
            qhead: r(qhead),
            spans,
            activeKey: document.activeElement?.dataset?.key || document.activeElement?.className || '',
          };
        });

        t.log(`quick ${step.tag}: ` + JSON.stringify({
          scrollTop: m.cardScrollTop,
          topInsideCard: m.topInsideCard,
          topbarBot: m.topbar?.bottom,
          qtop: m.qtop ? [m.qtop.top, m.qtop.bottom] : null,
          card: m.card ? [m.card.top, m.card.bottom] : null,
        }));

        t.equal(m.overflowX, false, `quick ${step.tag}: zero horizontal overflow`);
        t.equal(m.cardScrollTop, 0, `quick ${step.tag}: unanswered .qcard.scrollTop === 0 (got ${m.cardScrollTop})`);
        t.equal(m.topInsideCard, false, `quick ${step.tag}: .quiz-top is outside scrolling .qcard`);
        t.equal(m.topDirectInWrap, true, `quick ${step.tag}: .quiz-top is pinned directly inside .quiz-wrap`);
        t.expect(m.qtop && m.topbar && m.qtop.top >= m.topbar.bottom - 0.5,
          `quick ${step.tag}: .quiz-top clears #topbar (qtop.top=${m.qtop?.top?.toFixed(1)}, topbar.bottom=${m.topbar?.bottom?.toFixed(1)})`);
        t.expect(m.qtop && m.card && m.qtop.bottom <= m.card.top + 0.5,
          `quick ${step.tag}: .quiz-top sits cleanly above .qcard (qtop.bottom=${m.qtop?.bottom?.toFixed(1)}, card.top=${m.card?.top?.toFixed(1)})`);
        for (const sp of m.spans) {
          t.expect(sp.rect.top >= m.qtop.top - 0.5 && sp.rect.bottom <= m.qtop.bottom + 0.5 && sp.rect.top >= m.topbar.bottom - 0.5,
            `quick ${step.tag}: .quiz-top span "${sp.text}" completely unclipped`);
        }
        t.expect(m.qhead && m.card && m.qhead.top >= m.card.top - 0.5,
          `quick ${step.tag}: .qhead sits cleanly inside .qcard top`);

        if (step.tag === '844-land') await saveShot(page, 'w8b02-s501-quick-844');
        if (step.tag === '320-return') await saveShot(page, 'w8b02-s501-quick-320-return');
      }

      // Tap answer A on 320x568 return state -> feedback card opens cleanly below pinned .quiz-top.
      await page.locator('#scene-quiz [data-key="ans0"]').tap();
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.chosen === 0, 3000, 'quick feedback');
      await settleLayout(page);

      const fb = await page.evaluate(() => {
        const topbar = document.querySelector('#topbar');
        const qtop = document.querySelector('#scene-quiz .quiz-top');
        const card = document.querySelector('#scene-quiz .qcard');
        const fbEl = card?.querySelector('.fb');
        const nextBtn = document.querySelector('#scene-quiz [data-key="quiz-next:"]');
        const r = (el) => el?.getBoundingClientRect().toJSON() || null;
        return {
          overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
          cardScrollTop: card?.scrollTop ?? -1,
          topbar: r(topbar),
          qtop: r(qtop),
          card: r(card),
          fb: r(fbEl),
          nextBtn: r(nextBtn),
        };
      });
      t.log('quick 320 feedback: ' + JSON.stringify(fb));
      t.equal(fb.overflowX, false, 'quick 320 feedback: zero horizontal overflow');
      t.equal(fb.cardScrollTop, 0, 'quick 320 feedback: .qcard starts at scrollTop 0');
      t.expect(fb.qtop && fb.topbar && fb.qtop.top >= fb.topbar.bottom - 0.5,
        `quick 320 feedback: .quiz-top stays unclipped below #topbar (qtop.top=${fb.qtop?.top?.toFixed(1)}, topbar.bottom=${fb.topbar?.bottom?.toFixed(1)})`);
      t.expect(fb.qtop && fb.card && fb.qtop.bottom <= fb.card.top + 0.5,
        `quick 320 feedback: .quiz-top stays strictly above .qcard (qtop.bottom=${fb.qtop?.bottom?.toFixed(1)}, card.top=${fb.card?.top?.toFixed(1)})`);
      t.expect(fb.fb && fb.card && fb.fb.top >= fb.card.top - 1 && fb.fb.top < fb.card.top + 24,
        `quick 320 feedback: .fb starts at top of .qcard (fb.top=${fb.fb?.top?.toFixed(1)}, card.top=${fb.card?.top?.toFixed(1)})`);
      t.expect(fb.nextBtn && fb.nextBtn.height >= 44 && fb.nextBtn.bottom <= 568 - 24 + 1,
        `quick 320 feedback: sticky Next question >= 44px inside safe area (h=${fb.nextBtn?.height?.toFixed(1)}, bot=${fb.nextBtn?.bottom?.toFixed(1)})`);
      await saveShot(page, 'w8b02-s501-quick-320-feedback');

      await applyCutout(page, { top: 0, bottom: 0, left: 0, right: 0 });
      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S5-01 mobile_rotation_preserves_qcard_header_visibility: Trail Game docked timed question keeps scrollTop === 0 and .qhead clear of sticky .timer across 130% rotations',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
      await applyCutout(page, ROTATION_STEPS[0].insets);

      await soloGame(t, {
        seed: 297,
        target: 4,
        settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1.3, theme: 'light', seenCoach: true },
      });
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await settleLayout(page);

      for (const step of ROTATION_STEPS) {
        await page.setViewportSize({ width: step.w, height: step.h });
        await applyCutout(page, step.insets);
        await settleLayout(page);

        const m = await page.evaluate(() => {
          const card = document.querySelector('#modal.dock .qcard');
          const timer = card?.querySelector('.timer');
          const qhead = card?.querySelector('.qhead');
          const qcat = card?.querySelector('.qcat');
          const qtext = card?.querySelector('.qtext');
          const r = (el) => el?.getBoundingClientRect().toJSON() || null;
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
            cardScrollTop: card?.scrollTop ?? -1,
            card: r(card),
            timer: r(timer),
            qhead: r(qhead),
            qcat: r(qcat),
            qtext: r(qtext),
          };
        });

        t.log(`trail ${step.tag}: ` + JSON.stringify({
          scrollTop: m.cardScrollTop,
          timer: m.timer ? [m.timer.top, m.timer.bottom] : null,
          qhead: m.qhead ? [m.qhead.top, m.qhead.bottom] : null,
          qcat: m.qcat ? [m.qcat.top, m.qcat.bottom] : null,
        }));

        t.equal(m.overflowX, false, `trail ${step.tag}: zero horizontal overflow`);
        t.equal(m.cardScrollTop, 0, `trail ${step.tag}: unanswered docked .qcard.scrollTop === 0 (got ${m.cardScrollTop})`);
        t.expect(m.timer && m.card && m.timer.top >= m.card.top - 1,
          `trail ${step.tag}: sticky .timer visible at top of .qcard`);
        t.expect(m.qhead && m.timer && m.qhead.top >= m.timer.bottom - 1,
          `trail ${step.tag}: .qhead clears sticky .timer bottom (qhead.top=${m.qhead?.top?.toFixed(1)}, timer.bottom=${m.timer?.bottom?.toFixed(1)})`);
        t.expect(m.qcat && m.timer && m.qcat.top >= m.timer.bottom - 1,
          `trail ${step.tag}: .qcat unoccluded below sticky .timer`);
        t.expect(m.qtext && m.qhead && m.qtext.top >= m.qhead.bottom - 1,
          `trail ${step.tag}: .qtext sits cleanly below .qhead`);

        if (step.tag === '844-land') await saveShot(page, 'w8b02-s501-trail-844');
        if (step.tag === '320-return') await saveShot(page, 'w8b02-s501-trail-320-return');
      }

      // Also open a longer Trail docked question on 430x932 (so focusFirst() silently focuses ans0),
      // then rotate 430x932 -> 844x390 -> 320x568 without scrolling or pressing keys:
      // without the CD-WF6-31 guard, resize scrollIntoView() scrolls .qcard and buries .qhead behind sticky .timer.
      const Q_LONG = bank.find((q) => q.id === 'hs-0477');
      await page.setViewportSize({ width: 430, height: 932 });
      await applyCutout(page, { top: 28, bottom: 24, left: 0, right: 0 });
      await soloGame(t, {
        seed: 297,
        target: 4,
        settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1.3, theme: 'light', seenCoach: true },
      });
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await t.game('setState', { question: entry(Q_LONG) });
      await page.evaluate(() => { document.querySelector('#modal.dock [data-key="ans0"]')?.focus({ preventScroll: true }); });
      await settleLayout(page);

      for (const step of [
        { tag: 'long-430', w: 430, h: 932, insets: { top: 28, bottom: 24, left: 0, right: 0 } },
        { tag: 'long-844', w: 844, h: 390, insets: { top: 0, bottom: 12, left: 42, right: 42 } },
        { tag: 'long-320', w: 320, h: 568, insets: { top: 28, bottom: 24, left: 0, right: 0 } },
      ]) {
        await page.setViewportSize({ width: step.w, height: step.h });
        await applyCutout(page, step.insets);
        await settleLayout(page);
        const m = await page.evaluate(() => {
          const card = document.querySelector('#modal.dock .qcard');
          const timer = card?.querySelector('.timer');
          const qhead = card?.querySelector('.qhead');
          const qcat = card?.querySelector('.qcat');
          const r = (el) => el?.getBoundingClientRect().toJSON() || null;
          return {
            cardScrollTop: card?.scrollTop ?? -1,
            timer: r(timer),
            qhead: r(qhead),
            qcat: r(qcat),
          };
        });
        t.log(`trail ${step.tag}: ` + JSON.stringify(m));
        t.equal(m.cardScrollTop, 0, `trail ${step.tag}: unanswered docked .qcard.scrollTop === 0 (got ${m.cardScrollTop})`);
        t.expect(m.qhead && m.timer && m.qhead.top >= m.timer.bottom - 1,
          `trail ${step.tag}: .qhead clears sticky .timer bottom (qhead.top=${m.qhead?.top?.toFixed(1)}, timer.bottom=${m.timer?.bottom?.toFixed(1)})`);
        t.expect(m.qcat && m.timer && m.qcat.top >= m.timer.bottom - 1,
          `trail ${step.tag}: .qcat unoccluded below sticky .timer`);
      }

      await applyCutout(page, { top: 0, bottom: 0, left: 0, right: 0 });
      await t.game('backGuard', { android: false });
    },
  },
];
