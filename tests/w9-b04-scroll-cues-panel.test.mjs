// WF-7 Wave 9 Batch W9-B04 regression tests for W6-S5-03 (merged W6-S4-05, CD-WF6-16, CD-WF6-22, CD-WF6-28, CD-WF6-34):
// 1. mobile_scroll_cues_clear_content_and_panel & s4_portrait_scroll_cue_no_text_overlap:
//    - Unanswered portrait 320x568 .qcard.has-more renders opaque non-overlapping "More below ↓" strip
//      with 0 px overlap against ans0..ans3, lifeline:, and .qmeta while keeping all 4 answers + lifeline inside 50dvh.
//    - Portrait 390x844 (and 320x568) .win-card.has-more renders "More below ↓" inside sticky .row meta row
//      (matching .setup-card.has-more .setup-bar-meta) with 0 px overlap against .standings rows.
//    - Overflowing Trail #panel on 320x568, 390x844, and 1280x800 toggles #panel.has-more + opaque "More below ↓"
//      cue without reflowing children, preserves mobile COACH[1] <= 568px (and clear of the cue), and clears at scroll bottom.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B04_SHOT_DIR || '';
const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const overlapY = (a, b) => (a && b ? Number(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)).toFixed(2)) : 0);

export const tests = [
  {
    name: 'W6-S5-03 mobile_scroll_cues_clear_content_and_panel & s4_portrait_scroll_cue_no_text_overlap: unanswered 320x568 .qcard, 390x844 .win-card, and overflowing #panel clear all live copy',
    viewports: ['mobile', 'desktop'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';

      // --- Part 1: #panel scroll cue across 320x568, 390x844, and 1280x800 ---
      const panelSizes = mobile ? [[320, 568, '320x568'], [390, 844, '390x844']] : [[1280, 800, '1280x800']];
      for (const [vw, vh, tag] of panelSizes) {
        await page.setViewportSize({ width: vw, height: vh });
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 904,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: !mobile, sound: false, timer: 0, textScale: 1, theme: 'light', passScreen: false },
        });
        await settle(page);
        if (mobile) await waitFor(t, () => true, 80, 'COACH[0] paint');
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await settle(page);

        const pTop = await page.evaluate(() => {
          const panel = document.querySelector('#panel');
          const coach = panel.querySelector('.coach');
          const dests = panel.querySelector('.dests');
          const afterCS = getComputedStyle(panel, '::after');
          const pr = panel.getBoundingClientRect();
          const active = afterCS.content !== 'none' && afterCS.content !== '""' && parseFloat(afterCS.height) > 0;
          const cueH = active ? parseFloat(afterCS.height) || 0 : 0;
          const bg = afterCS.backgroundColor || '';
          const m = bg.match(/rgba?\(([^)]+)\)/);
          const alpha = m ? (m[1].split(',')[3] !== undefined ? parseFloat(m[1].split(',')[3]) : 1) : 0;
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || panel.scrollWidth > panel.clientWidth + 1,
            overflowY: panel.scrollHeight - panel.clientHeight,
            hasMore: panel.classList.contains('has-more'),
            active,
            cueContent: afterCS.content,
            cuePos: afterCS.position,
            cuePe: afterCS.pointerEvents,
            cueBgImg: afterCS.backgroundImage,
            cueAlpha: alpha,
            cueRect: active ? { top: pr.bottom - cueH, bottom: pr.bottom, height: cueH } : null,
            coachId: coach?.dataset?.tip || '',
            coachRect: coach ? coach.getBoundingClientRect().toJSON() : null,
            destsRect: dests ? dests.getBoundingClientRect().toJSON() : null,
            panelRect: pr.toJSON(),
          };
        });
        t.log(`${tag} #panel choose top: ` + JSON.stringify(pTop));
        t.equal(pTop.overflowX, false, `${tag} #panel: zero horizontal overflow`);
        t.expect(pTop.overflowY > 2, `${tag} #panel: overflows vertically (${pTop.overflowY}px)`);
        t.equal(pTop.hasMore, true, `${tag} #panel: carries .has-more when overflowing`);
        t.equal(pTop.active, true, `${tag} #panel: renders active scroll cue`);
        t.expect(pTop.cueContent.includes('More below'), `${tag} #panel: cue says "More below ↓" (${pTop.cueContent})`);
        t.equal(pTop.cuePe, 'none', `${tag} #panel: cue is pointer-transparent`);
        t.expect(pTop.cueAlpha >= 0.99 && pTop.cueBgImg === 'none', `${tag} #panel: cue has opaque solid background (alpha=${pTop.cueAlpha}, bgImg=${pTop.cueBgImg})`);
        if (mobile) {
          t.equal(pTop.coachId, 'move', `${tag} #panel: COACH[1] active`);
          t.expect(pTop.coachRect && pTop.coachRect.bottom <= vh, `${tag} #panel: COACH[1] stays within ${vh}px (bottom=${pTop.coachRect?.bottom?.toFixed(1)})`);
          t.equal(overlapY(pTop.coachRect, pTop.cueRect), 0, `${tag} #panel: COACH[1] clears #panel scroll cue (0px overlap)`);
        }
        await saveShot(page, `w9b04-s503-panel-${tag}`);

        // Scroll #panel to bottom -> .has-more and cue clear
        await page.evaluate(() => { const p = document.querySelector('#panel'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#panel')?.classList.contains('has-more'), null, { timeout: 2000 });
        const pBot = await page.evaluate(() => {
          const panel = document.querySelector('#panel');
          return { hasMore: panel.classList.contains('has-more'), cue: getComputedStyle(panel, '::after').content };
        });
        t.equal(pBot.hasMore, false, `${tag} #panel: .has-more clears at scroll bottom`);
        t.equal(pBot.cue, 'none', `${tag} #panel: cue disappears at scroll bottom`);
      }

      if (!mobile) return;

      // --- Part 2: 320x568 unanswered Trail .qcard.has-more (Day & Night) ---
      // Under CD-WF6-49 mobile Trail hides .qbanner, so seenCoach: false exercises genuine .qcard.has-more overflow (matching w7-b03).
      await page.setViewportSize({ width: 320, height: 568 });
      for (const theme of ['light', 'dark']) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 297,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 30, textScale: 1, theme },
        });
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await settle(page);

        const qm = await page.evaluate(() => {
          const dock = document.querySelector('#modal.dock');
          const sheet = dock.querySelector('.sheet');
          const card = dock.querySelector('.qcard');
          const afterCS = getComputedStyle(sheet, '::after');
          const sr = sheet.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          const cueH = parseFloat(afterCS.height) || 0;
          const active = afterCS.content !== 'none' && afterCS.content !== '""' && cueH > 0;
          const cueBot = sr.bottom - (parseFloat(afterCS.bottom) || 0);
          const cueRect = active ? { top: cueBot - cueH, bottom: cueBot, height: cueH } : null;
          const bg = afterCS.backgroundColor || '';
          const m = bg.match(/rgba?\(([^)]+)\)/);
          const alpha = m ? (m[1].split(',')[3] !== undefined ? parseFloat(m[1].split(',')[3]) : 1) : 0;
          const ans = [0, 1, 2, 3].map((i) => dock.querySelector(`[data-key="ans${i}"]`)?.getBoundingClientRect().toJSON() || null);
          const life = dock.querySelector('[data-key="lifeline:"]')?.getBoundingClientRect().toJSON() || null;
          const meta = dock.querySelector('.qmeta')?.getBoundingClientRect().toJSON() || null;
          return {
            dockH: dock.getBoundingClientRect().height,
            hasMfoot: !!dock.querySelector('.mfoot'),
            hasMore: card.classList.contains('has-more'),
            active,
            cueContent: afterCS.content,
            cuePos: afterCS.position,
            cueAlpha: alpha,
            cueBgImg: afterCS.backgroundImage,
            cueRect,
            cardRect: cr.toJSON(),
            ans,
            life,
            meta,
          };
        });
        t.log(`320x568 ${theme} qcard: ` + JSON.stringify({ hasMore: qm.hasMore, cuePos: qm.cuePos, cardBot: qm.cardRect.bottom, cueRect: qm.cueRect, lifeBot: qm.life?.bottom, metaTop: qm.meta?.top, metaBot: qm.meta?.bottom }));
        t.equal(qm.hasMfoot, false, `320x568 ${theme} qcard: no .mfoot on unanswered question (CD-WF6-16)`);
        t.expect(qm.dockH <= 568 * 0.5 + 1.5, `320x568 ${theme} qcard: stays <= 50dvh`);
        t.equal(qm.hasMore, true, `320x568 ${theme} qcard: .has-more active`);
        t.equal(qm.active, true, `320x568 ${theme} qcard: cue active`);
        t.expect(qm.cueAlpha >= 0.99 && qm.cueBgImg === 'none', `320x568 ${theme} qcard: opaque solid cue band (no transparent gradient overlay)`);
        t.expect(qm.cardRect.bottom <= qm.cueRect.top + 0.5, `320x568 ${theme} qcard: scrollport ends above cue band (card.bottom=${qm.cardRect.bottom.toFixed(1)} <= cue.top=${qm.cueRect.top.toFixed(1)})`);
        for (let i = 0; i < 4; i++) {
          t.expect(qm.ans[i] && qm.ans[i].height >= 44 && qm.ans[i].bottom <= qm.cardRect.bottom + 0.5, `320x568 ${theme} qcard: ans${i} >= 44px inside card`);
          t.equal(overlapY(qm.ans[i], qm.cueRect), 0, `320x568 ${theme} qcard: ans${i} has 0 px overlap with cue`);
        }
        t.expect(qm.life && qm.life.height >= 44 && qm.life.bottom <= qm.cardRect.bottom + 0.5, `320x568 ${theme} qcard: lifeline >= 44px inside card`);
        t.equal(overlapY(qm.life, qm.cueRect), 0, `320x568 ${theme} qcard: lifeline has 0 px overlap with cue`);
        t.equal(overlapY(qm.meta, qm.cueRect), 0, `320x568 ${theme} qcard: .qmeta has 0 px overlap with cue (meta.bot=${qm.meta?.bottom?.toFixed(1)}, cue.top=${qm.cueRect?.top?.toFixed(1)})`);
        await saveShot(page, `w9b04-s503-qcard-320-${theme}`);

        await page.evaluate(() => { const c = document.querySelector('#modal.dock .qcard'); c.scrollTop = c.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#modal.dock .qcard')?.classList.contains('has-more'), null, { timeout: 2000 });
      }

      // --- Part 3: 390x844 .win-card.has-more (Day & Night) ---
      await page.setViewportSize({ width: 390, height: 844 });
      for (const theme of ['light', 'dark']) {
        await soloGame(t, {
          seed: 905,
          target: 4,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme, passScreen: false },
        });
        await t.game('setState', {
          trail: {
            phase: 'over', winner: 0, round: 6,
            players: [
              { node: 69, name: 'Scout', stamps: STAMPS_4, tickets: 6, correct: 3, answered: 4 },
              { node: 21, name: 'Miss Promenade', stamps: STAMPS_4.slice(0, 3), tickets: 4, correct: 2, answered: 4 },
            ],
            final: [{ name: 'Miss Promenade', event: 'lose', text: 'My congratulations at the Top!' }],
          },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win', 3000, `${theme} win scene`);
        await settle(page);

        const wm = await page.evaluate(() => {
          const pg = document.querySelector('#scene-win');
          const card = pg.querySelector('.win-card');
          const row = card.querySelector(':scope > .row');
          const beforeCS = getComputedStyle(row, '::before');
          const rr = row.getBoundingClientRect();
          const trs = [...card.querySelectorAll('.standings tbody tr')].map((tr) => tr.getBoundingClientRect().toJSON());
          const visibleTrs = trs.filter((r) => r.top < rr.top && r.bottom > pg.getBoundingClientRect().top);
          const beforePos = beforeCS.position;
          const beforeH = parseFloat(beforeCS.height) || 0;
          // If positioned absolutely above .row, compute its rect above row.top; if static inside .row, it lies inside rowRect.
          const cueRect = beforePos === 'absolute'
            ? { top: rr.top - (parseFloat(beforeCS.bottom) - rr.height || 0) - beforeH, bottom: rr.top, height: beforeH }
            : { top: rr.top, bottom: rr.top + beforeH, height: beforeH };
          return {
            hasMore: card.classList.contains('has-more'),
            beforeContent: beforeCS.content,
            beforePos,
            beforeBgImg: beforeCS.backgroundImage,
            rowRect: rr.toJSON(),
            cueRect,
            visibleTrs,
          };
        });
        t.log(`390x844 ${theme} win: ` + JSON.stringify(wm));
        t.equal(wm.hasMore, true, `390x844 ${theme} win: .win-card carries .has-more`);
        t.expect(wm.beforeContent.includes('More below'), `390x844 ${theme} win: renders "More below ↓"`);
        t.expect(wm.beforePos !== 'absolute', `390x844 ${theme} win: cue sits inside sticky .row meta strip (position=${wm.beforePos}, not floating absolute)`);
        t.equal(wm.beforeBgImg, 'none', `390x844 ${theme} win: cue uses opaque sticky .row background, not gradient overlay`);
        for (let i = 0; i < wm.visibleTrs.length; i++) {
          const visClipped = { top: wm.visibleTrs[i].top, bottom: Math.min(wm.visibleTrs[i].bottom, wm.rowRect.top) };
          t.equal(overlapY(visClipped, wm.cueRect), 0, `390x844 ${theme} win: visible standings row ${i} has 0 px overlap with cue`);
        }
        await saveShot(page, `w9b04-s503-win-390-${theme}`);

        await page.evaluate(() => { const p = document.querySelector('#scene-win'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#scene-win .win-card')?.classList.contains('has-more'), null, { timeout: 2000 });
      }
    },
  },
];
