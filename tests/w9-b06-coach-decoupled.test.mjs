// WF-7 Wave 9 Batch W9-B06 regression test for W6-S2-02 (CD-WF6-16, CD-WF6-28, CD-WF6-33, LEGACY-CD-WF6-06):
// On a fresh profile (seenCoach: false) on desktop 1280x800 and mobile 320x568:
// - Turn 1 Roll 4 -> Postcard (node 18) -> Continue -> Turn 2 roll displays 'tickets' without skipping 'answer'.
// - Rolling on Turn 2 and landing on a question space renders 'answer' inside #modal strictly below .qtools
//   while keeping ans0..ans3 and lifeline: 100% inside the 50dvh 320x568 dock.
// - On 320x568 where 'answer' sits below the fold at scrollTop === 0, closing Q1 without scrolling preserves
//   'answer' for Q2 instead of discarding it unseen; once scrolled into view and answered, seenCoach becomes true.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B06_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function readTip(page) {
  return page.evaluate(() => {
    const c = document.querySelector('.coach');
    if (!c) return null;
    return {
      id: c.dataset.tip,
      where: c.closest('#modal') ? 'modal' : c.closest('#panel') ? 'panel' : '?',
      box: c.getBoundingClientRect().toJSON(),
      text: c.querySelector('p')?.textContent?.trim() || '',
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-02 coach_answer_persists_after_non_question_turn1: Postcard Turn 1 holds answer tip for first actual question inside #modal below .qtools and preserves 320x568 50dvh fit',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      const vw = mobile ? 320 : 1280;
      const vh = mobile ? 568 : 800;
      await page.setViewportSize({ width: vw, height: vh });
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'fresh title');

      await soloGame(t, {
        seed: 15,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 30, textScale: 1, theme: 'light' },
      });
      await phase(t, 'roll');
      await settle(page);
      t.equal((await readTip(page))?.id, 'goal', 'Turn 1 roll shows goal tip');

      // Turn 1: Roll 4 -> choose Postcard (node 18).
      await t.game('act', 'roll', 4);
      await phase(t, 'choose');
      await settle(page);
      t.equal((await readTip(page))?.id, 'move', 'Turn 1 choose shows move tip');

      await t.game('act', 'choose', 18);
      await t.game('act', 'finishAnim');
      await phase(t, 'postcard');
      await settle(page);
      t.equal(await readTip(page), null, 'Postcard shows no coach tip');

      // Continue to Turn 2 roll -> 'tickets' shows while 'answer' stays pending (seenCoach still false).
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await settle(page);
      const t2Tip = await readTip(page);
      t.equal(t2Tip?.id, 'tickets', 'Turn 2 roll shows tickets tip after non-question Turn 1');
      t.equal(t2Tip?.where, 'panel', 'tickets tip renders in #panel');
      t.equal((await t.state()).settings.seenCoach, false, 'seenCoach stays false before first question');

      // Turn 2 roll 3 -> tickets finishes, but seenCoach MUST stay false because 'answer' has not been shown!
      await t.game('act', 'roll', 3);
      await phase(t, 'choose');
      await settle(page);
      t.equal(await readTip(page), null, 'no coach tip during Turn 2 choose');
      t.equal((await t.state()).settings.seenCoach, false, 'seenCoach remains false until answer tip is shown');

      // Land on Arlington Hotel (node 21, landmark question hs-0041) -> 'answer' renders inside #modal below .qtools!
      await t.game('act', 'choose', 21);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await settle(page);

      const qInfo = await page.evaluate(() => {
        const dock = document.querySelector('#modal.dock');
        const card = dock?.querySelector('.qcard');
        const c = dock?.querySelector('.coach');
        const qtools = card?.querySelector('.qtools');
        const answers = card?.querySelector('.answers');
        const r = (el) => el?.getBoundingClientRect().toJSON() || null;
        return {
          hasMfoot: !!dock?.querySelector('.mfoot'),
          dock: r(dock),
          card: r(card),
          qtools: r(qtools),
          life: r(card?.querySelector('[data-key="lifeline:"]')),
          ans: [0, 1, 2, 3].map((i) => r(card?.querySelector(`[data-key="ans${i}"]`))),
          coachId: c?.dataset?.tip || '',
          coachInModal: !!c?.closest('#modal'),
          coachBox: r(c),
          qtoolsAfterAnswers: !!(answers && qtools && (answers.compareDocumentPosition(qtools) & Node.DOCUMENT_POSITION_FOLLOWING)),
          coachAfterQtools: !!(qtools && c && (qtools.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)),
        };
      });
      t.log(`${t.viewport} Q1 after Postcard: ` + JSON.stringify({
        coachId: qInfo.coachId,
        coachInModal: qInfo.coachInModal,
        coachTop: qInfo.coachBox?.top,
        qtoolsBot: qInfo.qtools?.bottom,
        dockH: qInfo.dock?.height,
        cardBot: qInfo.card?.bottom,
        lifeBot: qInfo.life?.bottom,
      }));
      t.equal(qInfo.coachId, 'answer', 'answer coach tip renders on first actual question after non-question Turn 1');
      t.equal(qInfo.coachInModal, true, 'CD-WF6-33: answer coach tip stays inside #modal');
      t.equal(qInfo.qtoolsAfterAnswers, true, 'CD-WF6-28: .qtools stays below .answers');
      t.equal(qInfo.coachAfterQtools, true, 'CD-WF6-33: answer coach tip stays below .qtools');
      t.expect(qInfo.coachBox && qInfo.qtools && qInfo.coachBox.top >= qInfo.qtools.bottom - 1,
        'answer coach tip renders strictly below .qtools');
      t.equal(qInfo.hasMfoot, false, 'CD-WF6-16: no sticky .mfoot on unanswered question');

      if (mobile) {
        t.expect(qInfo.dock && qInfo.dock.height <= vh * 0.5 + 1.5, `320x568 #modal.dock <= 50dvh (${qInfo.dock?.height?.toFixed(1)})`);
        for (let i = 0; i < 4; i++) {
          t.expect(qInfo.ans[i] && qInfo.ans[i].height >= 44 && qInfo.ans[i].bottom <= Math.min(vh, qInfo.card.bottom) + 0.5,
            `320x568 ans${i} >= 44px inside 50dvh dock`);
        }
        t.expect(qInfo.life && qInfo.life.height >= 44 && qInfo.life.bottom <= Math.min(vh, qInfo.card.bottom) + 0.5,
          '320x568 lifeline >= 44px inside 50dvh dock');
        await saveShot(page, 'w9b06-s202-q1-mobile-320');

        // On 320x568, closing Q1 without scrolling down to COACH[2] must NOT silently discard 'answer'.
        const belowFold = qInfo.coachBox.top >= qInfo.card.bottom - 8;
        t.equal(belowFold, true, '320x568 Q1 coach sits below initial fold');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await phase(t, 'roll');
        t.equal((await t.state()).settings.seenCoach, false, '320x568: answering Q1 without viewing below-fold answer tip does not discard it');

        // Turn 3: roll 1 from node 21 -> Medical Arts (node 20, district question) -> answer tip STILL appears!
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await t.game('act', 'choose', 20);
        await t.game('act', 'finishAnim');
        await phase(t, 'question');
        await settle(page);
        t.equal((await readTip(page))?.id, 'answer', '320x568 Q2 still offers unseen answer tip');

        // Scroll answer tip into view -> mark seen -> answering completes seenCoach.
        await page.locator('#modal .qcard .coach[data-tip="answer"]').scrollIntoViewIfNeeded();
        await settle(page);
        await saveShot(page, 'w9b06-s202-q2-scrolled-mobile-320');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await waitFor(t, (s) => s.settings.seenCoach === true, 3000, 'seenCoach completes after viewing answer tip');
      } else {
        await saveShot(page, 'w9b06-s202-q1-desktop');
        // Desktop: answer tip is visible in #modal -> answering Q1 completes seenCoach.
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await waitFor(t, (s) => s.settings.seenCoach === true, 3000, 'desktop seenCoach completes after Q1 answer');
      }
    },
  },
];
