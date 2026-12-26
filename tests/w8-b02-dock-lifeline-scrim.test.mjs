// WF-7 Wave 8 Batch W8-B02 regression tests for W6-S5-03 (merged W6-S2-07, CD-WF6-28, CD-WF6-16, LEGACY-CD-WF6-06):
// 1. dock_lifeline_clear_of_more_scrim_320 & mobile_landmark_lifeline_clear_of_scroll_cue:
//    On 320x568 Quapaw Baths landmark question (30 s timer, 5 tickets, Day & Night), ans0..ans3 and
//    >= 44px Ask the bellhop (below ans3 per w5-b06-setup-lifeline) sit wholly inside the 50dvh dock
//    with 0 px overlap from any More below ::after scrim and zero sticky .mfoot on unanswered cards.
// 2. mobile_long_prompt_lifeline_clear_without_sticky_footer:
//    On 320x568 with a 3-line hard landmark/Summit question, 30 s timer, and first-run tip active,
//    lifeline stays below .answers, clears the More below ::after overlay (0 px overlap) when scrolled
//    into view, keeps #modal.dock <= 50dvh with board visible above, and removes 2 wrong choices on tap.
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B02_SHOT_DIR || '';
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_LONG_HARD = bank.find((q) => q.id === 'hs-0477');
const entry = (b, purpose = 'landmark') => ({
  id: b.id, text: b.question, category: b.category, purpose,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era, difficulty: b.difficulty,
  chosen: null, removed: [], timeMax: 30, timeLeft: 30,
});

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settleLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectDockLifeline(page) {
  return page.evaluate(() => {
    const dock = document.querySelector('#modal.dock');
    const sheet = dock?.querySelector('.sheet');
    const card = dock?.querySelector('.qcard');
    const stage = document.querySelector('#stage');
    const mfoot = dock?.querySelector('.mfoot');
    const life = dock?.querySelector('[data-act="lifeline"]');
    const qtools = dock?.querySelector('.qtools');
    const answers = dock?.querySelector('.answers');
    const timer = dock?.querySelector('.timer');
    const afterCS = sheet ? getComputedStyle(sheet, '::after') : null;
    const afterActive = !!afterCS && afterCS.content !== 'none' && afterCS.content !== '""' && parseFloat(afterCS.height) > 0;
    const sheetRect = sheet?.getBoundingClientRect().toJSON() || null;
    const afterH = afterActive ? parseFloat(afterCS.height) || 0 : 0;
    const afterBotInset = afterActive ? parseFloat(afterCS.bottom) || 0 : 0;
    const afterRect = afterActive && sheetRect
      ? {
        left: sheetRect.left + (parseFloat(afterCS.left) || 0),
        right: sheetRect.right - (parseFloat(afterCS.right) || 0),
        bottom: sheetRect.bottom - afterBotInset,
        top: sheetRect.bottom - afterBotInset - afterH,
        height: afterH,
      }
      : null;
    const lifeRect = life?.getBoundingClientRect().toJSON() || null;
    const overlapY = afterRect && lifeRect
      ? Number(Math.max(0, Math.min(afterRect.bottom, lifeRect.bottom) - Math.max(afterRect.top, lifeRect.top)).toFixed(2))
      : 0;
    const ansRects = [0, 1, 2, 3].map((i) => dock?.querySelector(`[data-key="ans${i}"]`)?.getBoundingClientRect().toJSON() || null);
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      scrollTop: card?.scrollTop ?? -1,
      overflowY: card ? card.scrollHeight - card.clientHeight : 0,
      hasMore: !!card?.classList.contains('has-more'),
      hasMfoot: !!mfoot,
      afterActive,
      afterContent: afterCS?.content || 'none',
      afterRect,
      overlapY,
      dock: dock?.getBoundingClientRect().toJSON() || null,
      card: card?.getBoundingClientRect().toJSON() || null,
      stage: stage?.getBoundingClientRect().toJSON() || null,
      timer: timer?.getBoundingClientRect().toJSON() || null,
      answers: answers?.getBoundingClientRect().toJSON() || null,
      qtools: qtools?.getBoundingClientRect().toJSON() || null,
      ansRects,
      lifeRect,
      qtoolsAfterAnswers: !!(answers && qtools && (answers.compareDocumentPosition(qtools) & Node.DOCUMENT_POSITION_FOLLOWING)),
    };
  });
}

export const tests = [
  {
    name: 'W6-S5-03 dock_lifeline_clear_of_more_scrim_320 & mobile_landmark_lifeline_clear_of_scroll_cue: 320x568 Quapaw Baths landmark question keeps ans0..ans3 and Ask the bellhop clear of More below ::after scrim (0 px overlap)',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 297,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1, theme },
        });
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await settleLayout(page);

        const m = await inspectDockLifeline(page);
        t.log(`320x568 ${theme} Quapaw landmark: ` + JSON.stringify({
          overflowY: m.overflowY,
          hasMore: m.hasMore,
          afterActive: m.afterActive,
          overlapY: m.overlapY,
          dockH: m.dock?.height,
          life: m.lifeRect ? [m.lifeRect.top, m.lifeRect.bottom, m.lifeRect.height] : null,
          after: m.afterRect ? [m.afterRect.top, m.afterRect.bottom] : null,
        }));

        t.equal(m.overflowX, false, `${theme} 320 landmark: zero horizontal overflow`);
        t.equal(m.scrollTop, 0, `${theme} 320 landmark: starts at scrollTop 0`);
        t.equal(m.hasMfoot, false, `${theme} 320 landmark: no sticky .mfoot on unanswered question (CD-WF6-16)`);
        t.equal(m.qtoolsAfterAnswers, true, `${theme} 320 landmark: .qtools stays strictly below .answers (CD-WF6-28)`);
        t.expect(m.dock && m.dock.height <= 568 * 0.5 + 1.5,
          `${theme} 320 landmark: #modal.dock <= 50dvh (${m.dock?.height?.toFixed(1)}, LEGACY-CD-WF6-06)`);
        for (let i = 0; i < 4; i++) {
          const a = m.ansRects[i];
          t.expect(a && a.height >= 44 && a.width >= 44, `${theme} 320 landmark: ans${i} >= 44px`);
          t.expect(a && a.top >= m.timer.bottom - 1 && a.bottom <= Math.min(568, m.card.bottom) + 0.5,
            `${theme} 320 landmark: ans${i} wholly inside dock`);
        }
        t.expect(m.lifeRect && m.lifeRect.height >= 44 && m.lifeRect.width >= 44, `${theme} 320 landmark: Ask the bellhop >= 44px`);
        t.expect(m.lifeRect && m.lifeRect.top >= m.ansRects[3].bottom - 1,
          `${theme} 320 landmark: Ask the bellhop sits below ans3 (w5-b06-setup-lifeline:111)`);
        t.expect(m.lifeRect && m.lifeRect.bottom <= Math.min(568, m.card.bottom) + 0.5,
          `${theme} 320 landmark: Ask the bellhop wholly inside 50dvh dock`);
        t.equal(m.overlapY, 0,
          `${theme} 320 landmark: 0 px overlap between Ask the bellhop and More below ::after scrim (got ${m.overlapY} px, after=${JSON.stringify(m.afterRect)}, life=${JSON.stringify(m.lifeRect)})`);
        await saveShot(page, `w8b02-s503-landmark-320-${theme}`);
      }
    },
  },
  {
    name: 'W6-S5-03 mobile_long_prompt_lifeline_clear_without_sticky_footer: 3-line hard landmark/Summit question with 30 s timer & coach keeps lifeline clear of More below overlay when scrolled into view and removes 2 wrong answers',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('act', 'ui', 'coach-replay');
      await soloGame(t, {
        seed: 722,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 30, textScale: 1, theme: 'light' },
      });
      await settleLayout(page);
      await t.game('setState', { trail: { players: [{ tickets: 6 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await t.game('setState', { question: entry(Q_LONG_HARD, 'landmark') });
      await settleLayout(page);

      const initial = await inspectDockLifeline(page);
      t.equal(initial.hasMfoot, false, '320 long prompt: no sticky .mfoot (CD-WF6-16)');
      t.equal(initial.qtoolsAfterAnswers, true, '320 long prompt: .qtools stays below .answers');
      t.expect(initial.dock && initial.dock.height <= 568 * 0.5 + 1.5, '320 long prompt: #modal.dock <= 50dvh');
      t.expect(initial.stage && initial.stage.height >= 180, `320 long prompt: board visible above dock (stage.h=${initial.stage?.height?.toFixed(1)})`);

      // Scroll lifeline button into view using scrollIntoView({ block: 'nearest' }) (matching Tab/revealControl)
      await page.locator('#modal.dock [data-act="lifeline"]').evaluate((b) => b.scrollIntoView({ block: 'nearest' }));
      await settleLayout(page);

      const scrolled = await inspectDockLifeline(page);
      t.log('320 long prompt scrolled lifeline: ' + JSON.stringify({
        scrollTop: scrolled.scrollTop,
        hasMore: scrolled.hasMore,
        afterActive: scrolled.afterActive,
        overlapY: scrolled.overlapY,
        life: scrolled.lifeRect ? [scrolled.lifeRect.top, scrolled.lifeRect.bottom] : null,
        after: scrolled.afterRect ? [scrolled.afterRect.top, scrolled.afterRect.bottom] : null,
      }));
      t.expect(scrolled.lifeRect && scrolled.lifeRect.top >= scrolled.timer.bottom - 1 && scrolled.lifeRect.bottom <= scrolled.card.bottom + 0.5,
        '320 long prompt: scrolled lifeline sits inside visible card below timer');
      t.equal(scrolled.overlapY, 0,
        `320 long prompt: scrolled lifeline has 0 px overlap with More below ::after scrim (got ${scrolled.overlapY} px)`);
      await saveShot(page, 'w8b02-s503-long-320-lifeline');

      // Tap lifeline -> removes exactly 2 wrong answers cleanly and spends 2 tickets.
      await page.locator('#modal.dock [data-act="lifeline"]').tap();
      await waitFor(t, (s) => s.question?.removed?.length === 2, 3000, 'lifeline removed 2 choices');
      const afterUse = await t.state();
      t.equal(afterUse.question.removed.length, 2, 'lifeline removes 2 wrong answers');
      t.expect(!afterUse.question.removed.includes(afterUse.question.correctIndex), 'lifeline never removes the correct answer');
      t.equal(afterUse.trail.players[0].tickets, 4, 'lifeline spends 2 tickets (6 -> 4)');
    },
  },
];
