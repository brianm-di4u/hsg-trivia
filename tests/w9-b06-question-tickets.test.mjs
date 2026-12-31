// WF-7 Wave 9 Batch W9-B06 regression test for W6-S2-03 (CD-WF6-16, CD-WF6-28, LEGACY-CD-WF6-06):
// Trail questions with allowLifeline show a read-only ticket balance badge right-aligned inside
// .qhead (0 px height increase on desktop 1280x800 and mobile 320x568, keeping .qtools below
// .answers and all 4 choices + lifeline inside 50dvh on 320x568), update balance and switch
// the spent lifeline label to '50/50 used · N ticket(s) left' / 'Summit hint used · N ticket(s) left'
// after use, show '3 tickets' beside disabled 'Summit hint · 4 tickets', and omit .qbal on
// answered cards, AI turns, and solo quizzes.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B06_SHOT_DIR || '';
const ALL4 = ['History', 'Sports', 'People', 'Places & Landmarks'];

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectQuestion(page) {
  return page.evaluate(() => {
    const dock = document.querySelector('#modal.dock');
    const card = dock?.querySelector('.qcard');
    const head = card?.querySelector('.qhead');
    const bal = head?.querySelector('.qbal');
    const qcat = head?.querySelector('#mtitle');
    const answers = card?.querySelector('.answers');
    const qtools = card?.querySelector('.qtools');
    const life = qtools?.querySelector('[data-act="lifeline"]');
    const timer = card?.querySelector('.timer');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const ans = [0, 1, 2, 3].map((i) => r(card?.querySelector(`[data-key="ans${i}"]`)));
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      hasMfoot: !!dock?.querySelector('.mfoot'),
      dock: r(dock),
      card: r(card),
      head: r(head),
      bal: r(bal),
      balText: bal?.textContent?.replace(/\s+/g, ' ').trim() || '',
      balAria: bal?.getAttribute('aria-label') || '',
      balTag: bal?.tagName || '',
      qcatText: qcat?.textContent?.trim() || '',
      timer: r(timer),
      ans,
      life: r(life),
      lifeText: life?.textContent?.replace(/\s+/g, ' ').trim() || '',
      lifeDis: !!life?.disabled,
      qtoolsAfterAnswers: !!(answers && qtools && (answers.compareDocumentPosition(qtools) & Node.DOCUMENT_POSITION_FOLLOWING)),
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-03 question_shows_ticket_balance_and_used_5050: .qhead shows read-only ticket balance with 0px height increase, updates after 50/50 & Summit hint, and fits 320x568 50dvh dock',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      const vw = mobile ? 320 : 1280;
      const vh = mobile ? 568 : 800;
      await page.setViewportSize({ width: vw, height: vh });

      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 297,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1, theme },
        });
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 3 }] } });
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await settle(page);

        const pre = await inspectQuestion(page);
        t.log(`${t.viewport} ${theme} pre-50/50: ` + JSON.stringify({
          headH: pre.head?.height,
          cardH: pre.card?.height,
          bal: pre.bal,
          balText: pre.balText,
          balAria: pre.balAria,
          lifeText: pre.lifeText,
          lifeDis: pre.lifeDis,
          dockH: pre.dock?.height,
          lifeBot: pre.life?.bottom,
          cardBot: pre.card?.bottom,
        }));

        t.equal(pre.overflowX, false, `${theme} pre: zero horizontal overflow`);
        t.equal(pre.hasMfoot, false, `${theme} pre: no sticky .mfoot (CD-WF6-16)`);
        t.equal(pre.qtoolsAfterAnswers, true, `${theme} pre: .qtools below .answers (CD-WF6-28)`);
        t.equal(pre.qcatText, 'Places & Landmarks', `${theme} pre: #mtitle stays pure category`);
        t.equal(pre.balTag, 'SPAN', `${theme} pre: .qbal is read-only span inside .qhead`);
        t.equal(pre.balText, '3 tickets', `${theme} pre: .qhead visibly shows "3 tickets"`);
        t.equal(pre.balAria, '3 tickets available', `${theme} pre: .qbal aria-label announces available tickets`);
        // Right-aligned on same single flex row with 0px height increase vs baseline (desktop 32/475, 320x568 20/259.5 unclipped after W6-S4-01 removed the 21px spurious More below bar).
        const maxHeadH = mobile ? 20.5 : 32.5;
        const maxCardH = mobile ? 260.5 : 475.5;
        t.expect(pre.head && pre.head.height <= maxHeadH, `${theme} pre: .qhead stays single-row 0px increase (h=${pre.head?.height?.toFixed(1)} <= ${maxHeadH})`);
        t.expect(pre.card && pre.card.height <= maxCardH, `${theme} pre: .qcard 0px height increase (h=${pre.card?.height?.toFixed(1)} <= ${maxCardH})`);
        t.expect(pre.bal && pre.bal.right <= pre.head.right + 0.5 && pre.bal.left > pre.head.left + pre.head.width * 0.45,
          `${theme} pre: .qbal right-aligned inside .qhead`);
        t.equal(pre.lifeDis, false, `${theme} pre: 50/50 enabled at 3 tickets`);
        t.expect(/^Ask the bellhop · 50\/50 · 2 tickets/.test(pre.lifeText), `${theme} pre: pre-use prefix preserved (${pre.lifeText})`);

        if (mobile) {
          t.expect(pre.dock && pre.dock.height <= vh * 0.5 + 1.5, `${theme} 320x568: #modal.dock <= 50dvh (${pre.dock?.height?.toFixed(1)})`);
          for (let i = 0; i < 4; i++) {
            t.expect(pre.ans[i] && pre.ans[i].height >= 44 && pre.ans[i].bottom <= Math.min(vh, pre.card.bottom) + 0.5,
              `${theme} 320x568: ans${i} >= 44px inside 50dvh dock`);
          }
          t.expect(pre.life && pre.life.height >= 44 && pre.life.top >= pre.ans[3].bottom - 1 && pre.life.bottom <= Math.min(vh, pre.card.bottom) + 0.5,
            `${theme} 320x568: lifeline >= 44px below ans3 inside 50dvh dock`);
        }

        if (theme === 'light' || mobile) await saveShot(page, `w9b06-s203-pre-${t.viewport}-${theme}`);

        // Use 50/50 -> balance updates to "1 ticket", lifeline disables with "50/50 used · 1 ticket left".
        const lifeLoc = page.locator('#modal.dock [data-act="lifeline"]');
        if (mobile) await lifeLoc.tap(); else await lifeLoc.click();
        await waitFor(t, (s) => s.question?.removed?.length === 2, 3000, '50/50 applied');
        await settle(page);

        const post = await inspectQuestion(page);
        t.log(`${t.viewport} ${theme} post-50/50: ` + JSON.stringify({ balText: post.balText, balAria: post.balAria, lifeText: post.lifeText, lifeDis: post.lifeDis }));
        t.equal(post.balText, '1 ticket', `${theme} post: .qhead updates to singular "1 ticket"`);
        t.equal(post.balAria, '1 ticket available', `${theme} post: aria-label updates to singular`);
        t.equal(post.lifeDis, true, `${theme} post: lifeline disables after use`);
        t.equal(post.lifeText, '50/50 used · 1 ticket left', `${theme} post: spent label confirms 50/50 used and remaining tickets`);
        if (theme === 'light') await saveShot(page, `w9b06-s203-post-${t.viewport}-${theme}`);

        // Answer question -> feedback omits .qbal cleanly.
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        t.equal(await page.locator('#modal .qbal').count(), 0, `${theme} feedback: .qbal hidden once answered`);
        await t.game('act', 'continue');
        await phase(t, 'roll');

        // Summit question with 3 tickets: shows "3 tickets" alongside disabled "Summit hint · 4 tickets".
        const s0 = await t.state();
        const nb = (await t.game('act', 'adj', s0.board.tower)).find((n) => s0.board.types[n] === 'trail');
        await t.game('setState', { trail: { players: [{ stamps: ALL4, tickets: 3 }] } });
        await moveTo(t, nb, 1, s0.board.tower);
        await phase(t, 'summit');
        await t.game('act', 'continue');
        await phase(t, 'question');
        await settle(page);

        const sum3 = await inspectQuestion(page);
        t.log(`${t.viewport} ${theme} summit-3: ` + JSON.stringify({ balText: sum3.balText, lifeText: sum3.lifeText, lifeDis: sum3.lifeDis, headH: sum3.head?.height }));
        t.equal(sum3.balText, '3 tickets', `${theme} summit(3): .qhead shows "3 tickets"`);
        t.equal(sum3.lifeDis, true, `${theme} summit(3): Summit hint disabled at 3 tickets`);
        t.expect(/^Summit hint · 4 tickets/.test(sum3.lifeText), `${theme} summit(3): pre-use Summit hint prefix preserved (${sum3.lifeText})`);
        if (theme === 'light') await saveShot(page, `w9b06-s203-summit3-${t.viewport}`);

        // Give 5 tickets on Summit and spend Summit hint -> "1 ticket" + "Summit hint used · 1 ticket left".
        await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
        await settle(page);
        t.equal((await inspectQuestion(page)).balText, '5 tickets', `${theme} summit(5): updates to 5 tickets`);
        const sumLife = page.locator('#modal.dock [data-act="lifeline"]');
        if (mobile) { await sumLife.scrollIntoViewIfNeeded(); await sumLife.tap(); } else await sumLife.click();
        await waitFor(t, (s) => s.question?.removed?.length === 2, 3000, 'Summit hint applied');
        await settle(page);
        const sumPost = await inspectQuestion(page);
        t.equal(sumPost.balText, '1 ticket', `${theme} summit post: .qhead updates to "1 ticket"`);
        t.equal(sumPost.lifeDis, true, `${theme} summit post: Summit hint disabled after use`);
        t.equal(sumPost.lifeText, 'Summit hint used · 1 ticket left', `${theme} summit post: spent label confirms Summit hint used`);
      }

      // Solo Quick 10 omits .qbal (allowLifeline === false).
      await t.game('newGame', { mode: 'quick', seed: 91 });
      await waitFor(t, (s) => s.scene === 'quiz', 3000, 'quick quiz');
      t.equal(await page.locator('#scene-quiz .qbal').count(), 0, 'solo quiz omits .qbal');
    },
  },
];
