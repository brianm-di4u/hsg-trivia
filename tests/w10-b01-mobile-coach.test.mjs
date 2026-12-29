// WF-7 Wave 10 Batch W10-B01 regression tests for W6-S2-01 (Major):
// 1. mobile_coach_answer_retires_after_two_answers: on 320x568 with seenCoach:false and bits 0,1,3 done,
//    answering Q1 without scrolling preserves COACH[2] ('answer') onto Q2 (honoring w9-b06-coach-decoupled),
//    and answering Q2 without scrolling retires bit 2 so seenCoach persists true on Q3 and after reload.
// 2. mobile_no_cropped_coach_sliver: across 320x568, 360x640, 375x667, 390x844, 412x915, and 844x390
//    timed questions (including 390x844 Quapaw Baths timed Q1 and 1-column questions), COACH[2] never
//    exposes a cropped 1-31px border sliver or buttonless sliced box, keeping ans0..ans3 & lifeline >=44px
//    inside the 50dvh portrait dock (CD-WF6-16, CD-WF6-28, CD-WF6-33, LEGACY-CD-WF6-06).
// 3. coach_answer_not_shown_with_stamp_copy_on_summit: on 390x844 mobile & 1280x800 desktop while bit 2
//    is unset, Summit questions never display stamp-earning COACH[2] copy and keep answers + Summit hint clear.
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W10_B01_SHOT_DIR || '';
const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_1COL_A = bank.find((q) => q.id === 'hs-0477');
const Q_1COL_B = bank.find((q) => q.id === 'hs-0043');
const makeQ = (b, purpose = 'district') => ({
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

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectCoachCard(page) {
  return page.evaluate(() => {
    const dock = document.querySelector('#modal.dock');
    const card = dock?.querySelector('.qcard');
    const c = dock?.querySelector('.coach');
    const qtools = card?.querySelector('.qtools');
    const answers = card?.querySelector('.answers');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const cardR = r(card);
    const coachR = r(c);
    const vis = cardR && coachR
      ? Math.max(0, Math.min(coachR.bottom, Math.min(innerHeight, cardR.bottom)) - Math.max(coachR.top, Math.max(0, cardR.top)))
      : 0;
    const clipped = !!(cardR && coachR && vis > 0.5 && coachR.bottom > Math.min(innerHeight, cardR.bottom) + 1);
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      hasMfoot: !!dock?.querySelector('.mfoot'),
      pairs: !!answers?.classList.contains('pairs'),
      dock: r(dock),
      card: cardR,
      qtools: r(qtools),
      life: r(card?.querySelector('[data-key="lifeline:"]')),
      ans: [0, 1, 2, 3].map((i) => r(card?.querySelector(`[data-key="ans${i}"]`))),
      coachId: c?.dataset?.tip || '',
      coachText: c?.querySelector('p')?.textContent?.trim() || '',
      coachInModal: !!c?.closest('#modal'),
      coachBox: coachR,
      gotIt: r(c?.querySelector('[data-act="coach-next"]')),
      skip: r(c?.querySelector('[data-act="coach-skip"]')),
      vis: Number(vis.toFixed(2)),
      clipped,
      qtoolsAfterAnswers: !!(answers && qtools && (answers.compareDocumentPosition(qtools) & Node.DOCUMENT_POSITION_FOLLOWING)),
      coachAfterQtools: !!(qtools && c && (qtools.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)),
    };
  });
}

async function advancePastGoalMoveTickets(t, page) {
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
  await t.game('act', 'roll', 4);
  await phase(t, 'choose');
  await settle(page);
  await t.game('act', 'choose', 18); // Postcard
  await t.game('act', 'finishAnim');
  await phase(t, 'postcard');
  await t.game('act', 'continue');
  await phase(t, 'roll'); // tickets tip shown
  await settle(page);
  await t.game('act', 'roll', 3); // tickets retired; only bit 2 ('answer') pending
  await phase(t, 'choose');
  await settle(page);
}

export const tests = [
  {
    name: 'W6-S2-01 mobile_coach_answer_retires_after_two_answers: 320x568 below-fold COACH[2] persists across Q1 to Q2, retires automatically on Q2 answer without scrolling, and stays seen across Q3 & reload',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await advancePastGoalMoveTickets(t, page);
      t.equal((await t.state()).settings.seenCoach, false, 'seenCoach false before Q1');

      // Q1: Land on Arlington Hotel (node 21) -> below-fold COACH[2], all 4 answers + lifeline inside 50dvh, 0px sliver
      await t.game('act', 'choose', 21);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await settle(page);
      const q1 = await inspectCoachCard(page);
      t.log('320x568 Q1: ' + JSON.stringify({ coachId: q1.coachId, vis: q1.vis, clipped: q1.clipped, coachTop: q1.coachBox?.top, cardBot: q1.card?.bottom, lifeBot: q1.life?.bottom }));
      t.equal(q1.coachId, 'answer', 'Q1 renders COACH[2] (answer)');
      t.equal(q1.coachInModal, true, 'CD-WF6-33: COACH[2] stays inside #modal');
      t.equal(q1.qtoolsAfterAnswers, true, 'CD-WF6-28: .qtools below .answers');
      t.equal(q1.coachAfterQtools, true, 'CD-WF6-33: COACH[2] below .qtools');
      t.equal(q1.hasMfoot, false, 'CD-WF6-16: no sticky .mfoot on unanswered question');
      t.expect(q1.dock && q1.dock.height <= 568 * 0.5 + 1.5, 'LEGACY-CD-WF6-06: #modal.dock <= 50dvh');
      for (let i = 0; i < 4; i++) {
        t.expect(q1.ans[i] && q1.ans[i].height >= 44 && q1.ans[i].bottom <= Math.min(568, q1.card.bottom) + 0.5, `Q1 ans${i} >= 44px inside 50dvh`);
      }
      t.expect(q1.life && q1.life.height >= 44 && q1.life.bottom <= Math.min(568, q1.card.bottom) + 0.5, 'Q1 lifeline >= 44px inside 50dvh');
      t.equal(q1.clipped, false, `320x568 Q1 COACH[2] has zero clipped border sliver (vis=${q1.vis})`);
      await saveShot(page, 'w10b01-s201-320-q1');

      // Also verify 1-column tall question on Q1 keeps COACH[2] cleanly below fold (0px sliver), then answer without scrolling!
      await t.game('setState', { question: makeQ(Q_1COL_A, 'landmark') });
      await settle(page);
      const q1Tall = await inspectCoachCard(page);
      t.equal(q1Tall.pairs, false, 'Q1 tall question uses 1-column answers');
      t.equal(q1Tall.coachId, 'answer', 'Q1 tall question keeps COACH[2]');
      t.equal(q1Tall.clipped, false, `Q1 tall 1-col question has 0px clipped sliver (vis=${q1Tall.vis})`);

      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');
      t.equal((await t.state()).settings.seenCoach, false, 'After Q1 without scrolling, seenCoach remains false (honors w9-b06-coach-decoupled)');

      // Q2: Land on Medical Arts (node 20) -> COACH[2] MUST still render below .qtools!
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 20);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('setState', { question: makeQ(Q_1COL_B, 'district') });
      await settle(page);
      const q2 = await inspectCoachCard(page);
      t.log('320x568 Q2: ' + JSON.stringify({ coachId: q2.coachId, vis: q2.vis, clipped: q2.clipped, pairs: q2.pairs }));
      t.equal(q2.coachId, 'answer', 'Q2 still renders COACH[2] (answer) below .qtools');
      t.equal(q2.coachInModal, true, 'Q2 COACH[2] inside #modal');
      t.equal(q2.coachAfterQtools, true, 'Q2 COACH[2] below .qtools');
      t.equal(q2.clipped, false, `Q2 COACH[2] has zero clipped sliver (vis=${q2.vis})`);

      // Answer Q2 WITHOUT scrolling down to .coach -> bit 2 retires and seenCoach persists true!
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await waitFor(t, (s) => s.settings.seenCoach === true, 3000, 'seenCoach becomes true automatically after Q2 answer');
      const savedAfterQ2 = await page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}'));
      t.equal(savedAfterQ2.settings?.seenCoach, true, 'seenCoach: true persisted to localStorage after Q2');

      // Q3: no .coach appended!
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const nextNode = (await t.state()).trail.dests[0];
      await t.game('act', 'choose', nextNode);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await settle(page);
      t.equal((await inspectCoachCard(page)).coachId, '', 'Q3 renders no .coach after retirement');

      // Reload -> seenCoach remains true and Turn-1 tips do not restart.
      await page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'reloaded title');
      t.equal((await t.state()).settings.seenCoach, true, 'reload preserves seenCoach: true');
      await page.locator('#scene-title [data-act="continue-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game', 4000, 'resumed trail');
      await settle(page);
      t.equal(await page.locator('.coach').count(), 0, 'reload does not restart Turn-1 tips');
    },
  },
  {
    name: 'W6-S2-01 mobile_timed_no_9px_sliver: 390x844 timed Quapaw Baths & standard mobile viewports never expose cropped 9px COACH[2] border slivers',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const viewports = [
        [390, 844, '390x844'],
        [412, 915, '412x915'],
        [375, 667, '375x667'],
        [360, 640, '360x640'],
        [844, 390, '844x390'],
      ];
      for (const [vw, vh, tag] of viewports) {
        await page.setViewportSize({ width: vw, height: vh });
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await page.reload({ waitUntil: 'load' });
        await waitFor(t, (s) => s.scene === 'title', 4000, `${tag} fresh title`);
        await soloGame(t, {
          seed: 297,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 30, textScale: 1, theme: 'light' },
        });
        await settle(page);
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
        await moveTo(t, 4, 1, 5); // Quapaw Baths landmark question (exact trial-before-hint setup)
        await phase(t, 'question');
        await settle(page);

        const m = await inspectCoachCard(page);
        t.log(`${tag} timed Quapaw: ` + JSON.stringify({
          coachId: m.coachId, pairs: m.pairs, vis: m.vis, clipped: m.clipped,
          coachH: m.coachBox?.height, coachTop: m.coachBox?.top, coachBot: m.coachBox?.bottom,
          cardBot: m.card?.bottom, gotItH: m.gotIt?.height, skipH: m.skip?.height,
        }));
        t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
        t.equal(m.coachId, 'answer', `${tag}: COACH[2] rendered`);
        t.equal(m.clipped, false, `${tag}: zero cropped border sliver or sliced box (vis=${m.vis}, coachBot=${m.coachBox?.bottom?.toFixed(1)}, cardBot=${m.card?.bottom?.toFixed(1)})`);
        if (m.vis > 0) {
          t.expect(m.gotIt && m.gotIt.height >= 44 && m.gotIt.bottom <= Math.min(vh, m.card.bottom) + 1, `${tag}: visible COACH[2] keeps Got it >= 44px unclipped`);
          t.expect(m.skip && m.skip.height >= 44 && m.skip.bottom <= Math.min(vh, m.card.bottom) + 1, `${tag}: visible COACH[2] keeps Skip tips >= 44px unclipped`);
        }
        if (tag === '390x844') {
          t.expect(m.vis >= Math.min(32, m.coachBox.height * 0.5) && m.coachBox.bottom <= m.card.bottom + 1,
            `390x844 timed 2-col Quapaw fits COACH[2] cleanly inside dock without sliver (vis=${m.vis})`);
          await saveShot(page, 'w10b01-s201-timed-390');
        }
      }
    },
  },
  {
    name: 'W6-S2-01 coach_answer_not_shown_with_stamp_copy_on_summit: Summit questions omit stamp-earning COACH[2] copy on 390x844 mobile and 1280x800 desktop while keeping answers & Summit hint clear',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await advancePastGoalMoveTickets(t, page);
      // Now bits 0, 1, 3 are set and bit 2 ('answer') is still unset (seenCoach === false).
      t.equal((await t.state()).settings.seenCoach, false, 'bit 2 still unset before Summit');

      const s0 = await t.state();
      const nb = (await t.game('act', 'adj', s0.board.tower)).find((n) => s0.board.types[n] === 'trail');
      await t.game('setState', {
        trail: {
          target: 4,
          phase: 'roll',
          dests: [],
          roll: null,
          players: [{ node: nb, stamps: ALL4, tickets: 7 }],
        },
      });
      await moveTo(t, nb, 1, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      const sq = await phase(t, 'question');
      await settle(page);

      t.equal(sq.question.purpose, 'summit', 'entered Summit question phase');
      const m = await inspectCoachCard(page);
      t.log(`${t.viewport} Summit: ` + JSON.stringify({ coachId: m.coachId, coachText: m.coachText, lifeBot: m.life?.bottom, cardBot: m.card?.bottom }));
      t.equal(m.overflowX, false, `${t.viewport} Summit: zero horizontal overflow`);
      t.expect(!/Landmark answers also pay stamps/i.test(m.coachText),
        `${t.viewport} Summit: never displays stamp-earning copy in .coach (got "${m.coachText}")`);
      t.equal(m.coachId, '', `${t.viewport} Summit: omits COACH[2] on Summit question`);
      for (let i = 0; i < 4; i++) {
        t.expect(m.ans[i] && m.ans[i].height >= 44, `${t.viewport} Summit: ans${i} >= 44px unobstructed`);
      }
      t.expect(m.life && m.life.height >= 44, `${t.viewport} Summit: Summit hint >= 44px unobstructed`);
      await saveShot(page, `w10b01-s201-summit-${t.viewport}`);
    },
  },
];
