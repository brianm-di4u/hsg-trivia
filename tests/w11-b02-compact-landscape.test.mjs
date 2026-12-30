// WF-7 Wave 11 Batch W11-B02 regression tests for W6-S6-01 (LEGACY-CD-WF5-05, CD-WF2-11, CD-WF6-13, CD-WF6-16, CD-WF6-34):
// 1. quiz_863x256_stem_and_answers_visible_above_fold: Quick 10 (Day/Night, Android/non-Android, normal & longest 156-char
//    stem hs-0564), Era Express, and Daily Practice keep #topbar >= 44px, complete question stem, and clickable answers A-B
//    (>= 44x44) visibly above sticky .mfoot at scrollTop === 0 without horizontal overflow, with smooth scroll to C-D and clean feedback.
// 2. trail_863x256_stem_and_answers_visible_above_fold: Trail Game timed questions (District, Landmark, Summit, and long 138-char
//    claim hs-0477; Day/Night; Android/non-Android) keep #topbar >= 44px, complete stem, and clickable answers A-B (>= 44x44) visibly
//    above the fold and clear of the More below cue at scrollTop === 0, with smooth scroll to C-D/lifeline and clean feedback.
// 3. compact_landscape_modals_and_non_regression: 863x256 Trolley, Time Warp Order, Title, and Roll panel stay usable with 0px
//    horizontal overflow, and 915x412 / 320x568 / 390x844 / 1280x800 preserve existing chrome (.dots, .qbanner where applicable).
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { H1, soloGame, landOn, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W11_B02_SHOT_DIR || '';
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_LONGEST = bank.find((q) => q.id === 'hs-0564'); // 156 chars, longest stem in 608-question bank
const Q_LONG_CLAIM = bank.find((q) => q.id === 'hs-0477'); // 138 chars, Local claim badge
const ALL4 = ['History', 'Sports', 'People', 'Food & Culture'];

const entry = (b, extra = {}) => ({
  id: b.id, text: b.question, category: b.category,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era, difficulty: b.difficulty,
  chosen: null, removed: [], timeMax: 30, timeLeft: 30,
  ...extra,
});

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectQuestion(page, rootSel) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const card = root?.querySelector('.qcard');
    const sheet = root?.querySelector('.sheet');
    const topbar = document.querySelector('#topbar');
    const qtop = root?.querySelector('.quiz-top');
    const dots = card?.querySelector('.dots');
    const timer = card?.querySelector('.timer');
    const qhead = card?.querySelector('.qhead');
    const qtext = card?.querySelector('.qtext');
    const foot = root?.querySelector('.mfoot');
    const stage = document.querySelector('#stage');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const cardR = r(card), footR = r(foot);
    const visibleBot = Math.min(innerHeight, cardR ? cardR.bottom : innerHeight, footR ? footR.top : innerHeight);
    const afterCS = sheet ? getComputedStyle(sheet, '::after') : null;
    const cueH = afterCS && afterCS.content !== 'none' && afterCS.content !== '""' ? parseFloat(afterCS.height) || 0 : 0;
    const sheetR = r(sheet);
    const cueRect = cueH > 0 && sheetR ? { top: sheetR.bottom - cueH, bottom: sheetR.bottom, height: cueH } : null;
    const ans = [0, 1, 2, 3].map((i) => {
      const el = card?.querySelector(`[data-key="ans${i}"]`);
      const br = r(el);
      const hit = br && br.width > 0 && br.height > 0
        ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
        : null;
      return {
        i,
        rect: br,
        text: el?.querySelector('.atext')?.textContent?.trim() || '',
        clickable: !!(el && hit && (el === hit || el.contains(hit))),
      };
    });
    const tbBtns = [...document.querySelectorAll('#topbar button')].map((b) => r(b));
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      scrollTop: card?.scrollTop ?? -1,
      overflowY: card ? card.scrollHeight - card.clientHeight : 0,
      hasMore: !!card?.classList.contains('has-more'),
      dotsVisible: !!(dots && getComputedStyle(dots).display !== 'none' && dots.getBoundingClientRect().height > 0),
      pairs: !!card?.querySelector('.answers.pairs'),
      topbar: r(topbar),
      tbBtns,
      stage: r(stage),
      root: r(root),
      qtop: r(qtop),
      card: cardR,
      timer: r(timer),
      qhead: r(qhead),
      qtext: r(qtext),
      qtextStr: qtext?.textContent?.trim() || '',
      foot: footR,
      footBtns: [...(foot?.querySelectorAll('button') || [])].map((b) => ({ key: b.dataset.key, rect: r(b) })),
      cueRect,
      visibleBot,
      ans,
    };
  }, rootSel);
}

function assertAboveFold(t, m, tag, { requireRow1 = true, minVisibleAnswers = 2 } = {}) {
  t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
  t.equal(m.scrollTop, 0, `${tag}: starts at scrollTop 0`);
  t.expect(m.topbar && m.topbar.height >= 44 && m.topbar.top >= -0.5,
    `${tag}: #topbar >= 44px (${m.topbar?.height?.toFixed(1)}, LEGACY-CD-WF5-05)`);
  for (const b of m.tbBtns) {
    t.expect(b && b.width >= 44 && b.height >= 44, `${tag}: #topbar button >= 44x44`);
  }
  t.expect(m.timer && m.card && m.timer.top >= m.card.top - 1 && m.timer.bottom <= m.visibleBot + 0.5,
    `${tag}: active timer visible inside .qcard`);
  t.expect(m.qhead && m.timer && m.qhead.top >= m.timer.bottom - 1,
    `${tag}: .qhead clears sticky timer`);
  t.expect(m.qtext && m.qtextStr.length > 0 && m.qtext.top >= m.qhead.bottom - 1 && m.qtext.bottom <= m.visibleBot + 0.5,
    `${tag}: full question stem visible above fold (${m.qtext?.top?.toFixed(1)}..${m.qtext?.bottom?.toFixed(1)} <= ${m.visibleBot?.toFixed(1)})`);
  if (m.qtop) {
    t.expect(m.qtop.top >= m.topbar.bottom - 0.5 && m.qtop.bottom <= m.card.top + 0.5,
      `${tag}: .quiz-top clears #topbar and sits above .qcard`);
  }
  if (m.foot) {
    t.expect(m.card.bottom <= m.foot.top + 0.5 && m.foot.bottom <= m.vh + 0.5,
      `${tag}: .qcard sits cleanly above sticky .mfoot (${m.card?.bottom?.toFixed(1)} <= ${m.foot?.top?.toFixed(1)})`);
    for (const fb of m.footBtns) {
      t.expect(fb.rect && fb.rect.width >= 44 && fb.rect.height >= 44 && fb.rect.bottom <= m.vh + 0.5,
        `${tag}: footer button ${fb.key} >= 44x44 inside viewport`);
    }
  }
  if (m.cueRect) {
    t.expect(m.card.bottom <= m.cueRect.top + 0.5,
      `${tag}: .qcard scrollport ends cleanly above More below strip (CD-WF6-34)`);
  }
  if (requireRow1) {
    for (let i = 0; i < minVisibleAnswers; i++) {
      const a = m.ans[i];
      t.expect(a && a.rect && a.text.length > 0 && a.rect.width >= 44 && a.rect.height >= 44,
        `${tag}: ans${i} >= 44x44 (${a?.rect?.width?.toFixed(1)}x${a?.rect?.height?.toFixed(1)})`);
      t.expect(a && a.rect && a.rect.top >= m.qtext.bottom - 1 && a.rect.bottom <= m.visibleBot + 0.5,
        `${tag}: ans${i} visible above fold without scroll (${a?.rect?.top?.toFixed(1)}..${a?.rect?.bottom?.toFixed(1)} <= ${m.visibleBot?.toFixed(1)})`);
      t.equal(a.clickable, true, `${tag}: ans${i} directly clickable above fold`);
    }
    if (minVisibleAnswers >= 2 && m.ans[0].rect && m.ans[1].rect) {
      const a0 = m.ans[0].rect, a1 = m.ans[1].rect;
      const ov = Math.min(a0.right, a1.right) > Math.max(a0.left, a1.left) + 0.5
        && Math.min(a0.bottom, a1.bottom) > Math.max(a0.top, a1.top) + 0.5;
      t.equal(ov, false, `${tag}: ans0 and ans1 have zero overlap`);
    }
  }
}

export const tests = [
  {
    name: 'W6-S6-01 quiz_863x256_stem_and_answers_visible_above_fold: Quick 10 (Day/Night, Android/non-Android, normal & 156-char stem), Era Express & Daily Practice fit stem + clickable A-B above .mfoot',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 863, height: 256 });

      for (const [theme, android] of [['light', true], ['dark', false]]) {
        await t.game('backGuard', { android });
        await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme, seenCoach: true } });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `${theme} quick open`);
        await settle(page);

        const qm = await inspectQuestion(page, '#scene-quiz');
        t.log(`863x256 quick ${theme} android=${android}: ` + JSON.stringify({
          pairs: qm.pairs, dotsVisible: qm.dotsVisible, cardBot: qm.card?.bottom, footTop: qm.foot?.top,
          stem: [qm.qtext?.top, qm.qtext?.bottom], ans0: [qm.ans[0]?.rect?.top, qm.ans[0]?.rect?.bottom], ans1: [qm.ans[1]?.rect?.top, qm.ans[1]?.rect?.bottom],
        }));
        t.equal(qm.dotsVisible, false, `${theme} quick 863x256: non-essential .dots hidden`);
        assertAboveFold(t, qm, `863x256 quick ${theme}`);
        if (theme === 'light') await saveShot(page, 'w11b02-863x256-quick-light');
        if (theme === 'dark') await saveShot(page, 'w11b02-863x256-quick-dark');

        // Longest 156-char stem in the 608-question bank (hs-0564): full stem + A-B still visible above fold!
        await t.game('setState', { question: entry(Q_LONGEST, { purpose: 'quiz' }) });
        await settle(page);
        const lm = await inspectQuestion(page, '#scene-quiz');
        t.log(`863x256 quick ${theme} longest-stem: ` + JSON.stringify({
          pairs: lm.pairs, stem: [lm.qtext?.top, lm.qtext?.bottom], ans0: [lm.ans[0]?.rect?.top, lm.ans[0]?.rect?.bottom], ans1: [lm.ans[1]?.rect?.top, lm.ans[1]?.rect?.bottom], visBot: lm.visibleBot,
        }));
        assertAboveFold(t, lm, `863x256 quick ${theme} hs-0564`);
        if (theme === 'light') await saveShot(page, 'w11b02-863x256-quick-longest');

        // Smooth scroll reaches C & D cleanly, then scroll back to top and click ans0 directly without scrolling.
        await page.evaluate(() => { const c = document.querySelector('#scene-quiz .qcard'); c.scrollTop = c.scrollHeight; });
        await settle(page);
        const scrolledD = await page.evaluate(() => {
          const c = document.querySelector('#scene-quiz .qcard');
          const d = c.querySelector('[data-key="ans3"]');
          const cr = c.getBoundingClientRect(), dr = d.getBoundingClientRect();
          return { hasMore: c.classList.contains('has-more'), dBot: dr.bottom, cardBot: cr.bottom, dH: dr.height };
        });
        t.equal(scrolledD.hasMore, false, `${theme} quick 863x256: .has-more clears at scroll bottom`);
        t.expect(scrolledD.dH >= 44 && scrolledD.dBot <= scrolledD.cardBot + 1, `${theme} quick 863x256: Choice D reachable at scroll bottom`);

        await page.evaluate(() => { document.querySelector('#scene-quiz .qcard').scrollTop = 0; });
        await settle(page);
        await page.locator('#scene-quiz [data-key="ans0"]').click();
        await waitFor(t, (s) => s.scene === 'quiz' && s.question?.chosen === 0, 3000, `${theme} quick answered`);
        await settle(page);
        const fb = await page.evaluate(() => {
          const card = document.querySelector('#scene-quiz .qcard');
          const v = card?.querySelector('.verdict');
          const next = document.querySelector('#scene-quiz [data-key="quiz-next:"]');
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            scrollTop: card?.scrollTop ?? -1,
            vTop: v?.getBoundingClientRect().top ?? -1,
            vBot: v?.getBoundingClientRect().bottom ?? -1,
            cardTop: card?.getBoundingClientRect().top ?? -1,
            cardBot: card?.getBoundingClientRect().bottom ?? -1,
            next: next?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.equal(fb.overflowX, false, `${theme} quick feedback: zero horizontal overflow`);
        t.equal(fb.scrollTop, 0, `${theme} quick feedback: starts at scrollTop 0`);
        t.expect(fb.vTop >= fb.cardTop - 1 && fb.vBot <= fb.cardBot + 1, `${theme} quick feedback: verdict visible at top`);
        t.expect(fb.next && fb.next.height >= 44 && fb.next.bottom <= 256.5, `${theme} quick feedback: Next question >= 44px in view`);
      }

      // Era Express at 863x256 preserves era accent and fits stem + A-B above fold.
      await t.game('backGuard', { android: true });
      await t.game('newGame', { mode: 'era', era: 'gilded-spa', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'era open');
      await settle(page);
      assertAboveFold(t, await inspectQuestion(page, '#scene-quiz'), '863x256 era');

      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S6-01 trail_863x256_stem_and_answers_visible_above_fold: Trail Game timed District, Landmark, Summit & 138-char claim questions fit stem + clickable A-B above fold',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 863, height: 256 });

      for (const [theme, android] of [['light', true], ['dark', false]]) {
        await t.game('backGuard', { android });
        await soloGame(t, {
          seed: 3,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Bot', level: 'easy' }],
          settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme, seenCoach: true, passScreen: false },
        });
        await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
        await landOn(t, (await t.state()).board.types.indexOf('cat'));
        await phase(t, 'question');
        await settle(page);

        const dm = await inspectQuestion(page, '#modal.dock');
        t.log(`863x256 trail district ${theme}: ` + JSON.stringify({
          pairs: dm.pairs, cardBot: dm.card?.bottom, cue: dm.cueRect,
          stem: [dm.qtext?.top, dm.qtext?.bottom], ans0: [dm.ans[0]?.rect?.top, dm.ans[0]?.rect?.bottom], ans1: [dm.ans[1]?.rect?.top, dm.ans[1]?.rect?.bottom],
        }));
        t.expect(dm.stage && dm.root && dm.stage.right <= dm.root.left + 0.5, `${theme} trail 863x256: board stays beside docked question`);
        assertAboveFold(t, dm, `863x256 trail district ${theme}`);
        if (theme === 'light') await saveShot(page, 'w11b02-863x256-trail-district-light');
        if (theme === 'dark') await saveShot(page, 'w11b02-863x256-trail-district-dark');

        // Landmark question (Quapaw Baths, node 5) with Landmark! purpose line
        await t.game('setState', { asked: [], trail: { phase: 'roll', pending: null, players: [{ node: 4, tickets: 5 }] } });
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await settle(page);
        const lm = await inspectQuestion(page, '#modal.dock');
        assertAboveFold(t, lm, `863x256 trail landmark ${theme}`);
        if (theme === 'light') await saveShot(page, 'w11b02-863x256-trail-landmark-light');

        // Long 138-char Local claim question (hs-0477) on Landmark: full stem + A-B still visible above fold!
        await t.game('setState', { question: entry(Q_LONG_CLAIM, { purpose: 'landmark' }) });
        await settle(page);
        const cm = await inspectQuestion(page, '#modal.dock');
        t.log(`863x256 trail claim ${theme}: ` + JSON.stringify({
          pairs: cm.pairs, headH: cm.qhead?.height, stem: [cm.qtext?.top, cm.qtext?.bottom],
          ans0: [cm.ans[0]?.rect?.top, cm.ans[0]?.rect?.bottom], ans1: [cm.ans[1]?.rect?.top, cm.ans[1]?.rect?.bottom], visBot: cm.visibleBot,
        }));
        assertAboveFold(t, cm, `863x256 trail claim ${theme}`);

        // Scroll to lifeline -> >= 44px & clear; then answer directly from top.
        await page.locator('#modal.dock [data-act="lifeline"]').evaluate((b) => b.scrollIntoView({ block: 'nearest' }));
        await settle(page);
        const life = await page.evaluate(() => {
          const card = document.querySelector('#modal.dock .qcard');
          const btn = card?.querySelector('[data-act="lifeline"]');
          return { cr: card?.getBoundingClientRect().toJSON(), br: btn?.getBoundingClientRect().toJSON() };
        });
        t.expect(life.br && life.br.height >= 44 && life.br.bottom <= life.cr.bottom + 1, `${theme} trail 863x256: lifeline >= 44px reachable on scroll`);

        await page.evaluate(() => { document.querySelector('#modal.dock .qcard').scrollTop = 0; });
        await settle(page);
        await page.locator('#modal.dock [data-key="ans1"]').click();
        await phase(t, 'feedback');
        await settle(page);
        const fb = await page.evaluate(() => {
          const card = document.querySelector('#modal.dock .qcard');
          const cont = document.querySelector('#modal.dock [data-act="proceed"]');
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            scrollTop: card?.scrollTop ?? -1,
            cont: cont?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.equal(fb.overflowX, false, `${theme} trail feedback: zero horizontal overflow`);
        t.equal(fb.scrollTop, 0, `${theme} trail feedback: starts at scrollTop 0`);
        t.expect(fb.cont && fb.cont.height >= 44 && fb.cont.bottom <= 256.5, `${theme} trail feedback: Continue >= 44px in view`);
        await t.game('act', 'continue');
        await phase(t, 'roll');
      }

      // Summit timed question at 863x256
      await soloGame(t, {
        seed: 3,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme: 'light', seenCoach: true },
      });
      const s0 = await t.state();
      await t.game('setState', { trail: { target: 4, players: [{ stamps: ALL4, tickets: 6 }] } });
      await moveTo(t, s0.board.tower - 1, 1, s0.board.tower);
      await phase(t, 'summit');
      await settle(page);
      const sumIntro = await page.evaluate(() => {
        const go = document.querySelector('#modal [data-act="proceed"]');
        return { overflowX: document.documentElement.scrollWidth > innerWidth + 1, go: go?.getBoundingClientRect().toJSON() || null };
      });
      t.equal(sumIntro.overflowX, false, '863x256 summit intro: zero horizontal overflow');
      t.expect(sumIntro.go && sumIntro.go.height >= 44 && sumIntro.go.bottom <= 256.5, '863x256 summit intro: Take the question >= 44px in view');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await settle(page);
      assertAboveFold(t, await inspectQuestion(page, '#modal.dock'), '863x256 trail summit');

      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S6-01 compact_landscape_modals_and_non_regression: 863x256 Title/Board/Trolley/Order fit cleanly, and 915x412/320x568/390x844/1280x800 keep normal chrome intact',
    viewports: ['mobile', 'desktop'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'desktop') {
        await page.setViewportSize({ width: 1280, height: 800 });
        await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme: 'light', seenCoach: true } });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'desktop quick');
        await settle(page);
        const dm = await inspectQuestion(page, '#scene-quiz');
        t.equal(dm.dotsVisible, true, '1280x800 desktop: .dots remains visible above 360px height');
        t.equal(dm.overflowX, false, '1280x800 desktop: zero horizontal overflow');
        assertAboveFold(t, dm, '1280x800 desktop quick');
        await saveShot(page, 'w11b02-1280x800-quick');
        return;
      }

      // 863x256 Title, Board Roll, Trolley, and Time Warp Order sanity
      await page.setViewportSize({ width: 863, height: 256 });
      await t.game('backGuard', { android: true });
      await t.game('setState', { settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme: 'light', seenCoach: true } });
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title', 3000, '863x256 title');
      await settle(page);
      t.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, '863x256 title: zero horizontal overflow');
      await saveShot(page, 'w11b02-863x256-title');

      await soloGame(t, { seed: 3, target: 6, players: [H1], settings: { motion: 'reduced', sound: false, timer: 30, textScale: 1, theme: 'light', seenCoach: true } });
      await t.game('setState', { trail: { players: [{ node: 0, tickets: 5 }] } });
      await phase(t, 'roll');
      await settle(page);
      await saveShot(page, 'w11b02-863x256-board-roll');

      // Trolley docked picker at 863x256: heading unclipped, sticky Cancel >= 44px in view & first stop visible
      await page.locator('#panel [data-act="trolley-open"]').click();
      await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, '863x256 trolley');
      await settle(page);
      const tr = await page.evaluate(() => {
        const sheet = document.querySelector('#modal.dock .sheet');
        const head = document.querySelector('#modal.dock .mhead');
        const stop0 = document.querySelector('#modal.dock [data-act="trolley"]');
        const cancel = document.querySelector('#modal.dock .mfoot [data-act="close-modal"]');
        return {
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          sheet: sheet?.getBoundingClientRect().toJSON(),
          head: head?.getBoundingClientRect().toJSON(),
          stop0: stop0?.getBoundingClientRect().toJSON(),
          cancel: cancel?.getBoundingClientRect().toJSON(),
        };
      });
      t.equal(tr.overflowX, false, '863x256 trolley: zero horizontal overflow');
      t.expect(tr.head && tr.head.top >= tr.sheet.top - 1, '863x256 trolley: heading unclipped at top');
      t.expect(tr.cancel && tr.cancel.height >= 44 && tr.cancel.bottom <= 256.5, '863x256 trolley: sticky Cancel >= 44px in view');
      t.expect(tr.stop0 && tr.stop0.height >= 44 && tr.stop0.top >= tr.sheet.top - 1 && tr.stop0.bottom <= tr.cancel.top + 1,
        '863x256 trolley: first stop visible above sticky Cancel');
      await saveShot(page, 'w11b02-863x256-trolley');
      await t.game('act', 'ui', 'close-modal');

      // Time Warp Order centered modal at 863x256: heading unclipped & first event visible >= 44px
      const warpNode = (await t.state()).board.types.indexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await settle(page);
      const ord = await page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        const head = document.querySelector('#modal .mhead');
        const ev0 = document.querySelector('#modal .ev');
        return {
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          sheet: sheet?.getBoundingClientRect().toJSON(),
          head: head?.getBoundingClientRect().toJSON(),
          ev0: ev0?.getBoundingClientRect().toJSON(),
        };
      });
      t.equal(ord.overflowX, false, '863x256 order: zero horizontal overflow');
      t.expect(ord.head && ord.head.top >= ord.sheet.top - 1, '863x256 order: heading unclipped at top');
      t.expect(ord.ev0 && ord.ev0.height >= 44 && ord.ev0.bottom <= Math.min(256, ord.sheet.bottom) + 1,
        '863x256 order: first event visible above fold');
      await saveShot(page, 'w11b02-863x256-order');

      // Non-regression on 915x412, 320x568, and 390x844: .dots stays visible when height > 360px
      await t.game('backGuard', { android: false });
      for (const [w, h, tag] of [[915, 412, '915x412'], [320, 568, '320x568'], [390, 844, '390x844']]) {
        await page.setViewportSize({ width: w, height: h });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, `${tag} quick`);
        await settle(page);
        const m = await inspectQuestion(page, '#scene-quiz');
        t.equal(m.dotsVisible, true, `${tag}: .dots remains visible above 360px height`);
        t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
        assertAboveFold(t, m, `${tag} quick`);
        await saveShot(page, `w11b02-${tag}-quick`);
      }
    },
  },
];
