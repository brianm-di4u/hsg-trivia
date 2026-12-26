// WF-7 Wave 8 Batch W8-B02 regression tests for W6-S5-02 (merged W6-S4-04):
// 1. win_primary_actions_visible_above_fold & win_scene_sticky_actions_and_clean_stamps:
//    2-seat & 4-seat #scene-win on 1280x800 desktop & 390x844 mobile (Day & Night) pin .win-card > .row
//    as a zero-leak sticky bar keeping Play again & Title >= 44px inside viewport at scrollTop === 0,
//    showing "More below ↓" while .win-card.has-more overflows and clearing at bottom, keeping .podium
//    and .standings intact, and taming @keyframes deal to scale(1.45) rotate(-12deg) with zero stamp overlap.
// 2. full_page_scenes_show_scroll_cue: #scene-record (1280x800, 390x844), #scene-help (1280x800),
//    and #scene-results (320x568 at 130% textScale) set .has-more with visible "More below ↓" at scrollTop === 0
//    and clear it cleanly at scroll bottom.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { H1, soloGame, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOT_DIR = process.env.W8_B02_SHOT_DIR || '';
const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];
const STAMPS_6 = ['History', 'Sports', 'People', 'Food & Culture', 'Places & Landmarks', 'Entertainment'];

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settleLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectWin(page) {
  return page.evaluate(() => {
    const pg = document.querySelector('#scene-win');
    const card = pg?.querySelector('.win-card');
    const row = card?.querySelector(':scope > .row');
    const playAgain = row?.querySelector('[data-act="restart"]');
    const titleBtn = row?.querySelector('[data-act="goto"][data-arg="title"]');
    const podium = card?.querySelector('.podium');
    const standings = card?.querySelector('.standings');
    const pgRect = pg.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const rowCS = getComputedStyle(row);
    const beforeCS = getComputedStyle(row, '::before');
    const clientBottom = pgRect.top + pg.clientTop + pg.clientHeight;
    const overflowY = pg.scrollHeight - pg.clientHeight;
    const leaked = [];
    for (const el of card.querySelectorAll('h2, h3, p, li, tr, table, ul, div')) {
      if (row.contains(el) || el === row || el.contains(row)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const visTop = Math.max(r.top, pgRect.top);
      const visBot = Math.min(r.bottom, clientBottom);
      if (visBot > rowRect.bottom + 0.5 && visBot > visTop + 0.5) {
        leaked.push({ tag: el.tagName, cls: el.className, visBot: +visBot.toFixed(1), rowBot: +rowRect.bottom.toFixed(1) });
      }
    }
    const stampBoxes = [...card.querySelectorAll('.win-stamps > span')].map((s) => s.getBoundingClientRect().toJSON());
    let stampOverlap = false;
    for (let i = 0; i < stampBoxes.length; i++) {
      for (let j = i + 1; j < stampBoxes.length; j++) {
        const a = stampBoxes[i], b = stampBoxes[j];
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1) {
          stampOverlap = true;
        }
      }
    }
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      scrollTop: Math.round(pg.scrollTop),
      overflowY: Math.round(overflowY),
      overflowing: overflowY > 2,
      pgHasMore: pg.classList.contains('has-more'),
      cardHasMore: card.classList.contains('has-more'),
      rowPos: rowCS.position,
      cueContent: beforeCS.content,
      gapToClientBottom: +(clientBottom - rowRect.bottom).toFixed(2),
      playAgain: playAgain?.getBoundingClientRect().toJSON() || null,
      titleBtn: titleBtn?.getBoundingClientRect().toJSON() || null,
      hasPodium: !!podium,
      hasStandings: !!standings,
      stampCount: stampBoxes.length,
      stampOverlap,
      leaked,
    };
  });
}

async function inspectPageCue(page, sceneSel, cardSel) {
  return page.evaluate(({ sceneSel, cardSel }) => {
    const pg = document.querySelector(sceneSel);
    const card = pg?.querySelector(cardSel);
    const csAfter = card ? getComputedStyle(card, '::after') : null;
    const overflowY = pg ? pg.scrollHeight - pg.clientHeight : 0;
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      scrollTop: Math.round(pg?.scrollTop ?? -1),
      overflowY: Math.round(overflowY),
      overflowing: overflowY > 2,
      pgHasMore: !!pg?.classList.contains('has-more'),
      cardHasMore: !!card?.classList.contains('has-more'),
      cue: csAfter?.content || 'none',
      cuePe: csAfter?.pointerEvents || '',
      cuePos: csAfter?.position || '',
    };
  }, { sceneSel, cardSel });
}

export const tests = [
  {
    name: 'W6-S5-02 deal-keyframe-tamed [node]: @keyframes deal uses scale(1.45) rotate(-12deg) over 0.34s with 0.08s stagger',
    node: true,
    async run(t) {
      const feelCss = fs.readFileSync(path.join(REPO, 'src', 'styles', 'feel.css'), 'utf8');
      assert.match(feelCss, /\.win-stamps span\s*\{\s*animation:\s*deal\s+0\.34s\s+calc\(0\.32s\s*\+\s*var\(--i\)\s*\*\s*0\.08s\)/,
        'feel.css .win-stamps span uses 0.34s duration and calc(0.32s + var(--i) * 0.08s) stagger');
      assert.match(feelCss, /@keyframes deal\s*\{\s*from\s*\{\s*transform:\s*scale\(1\.45\)\s+rotate\(-12deg\);\s*opacity:\s*0;\s*\}/,
        'feel.css @keyframes deal uses scale(1.45) rotate(-12deg)');
      t.log('Verified tamed @keyframes deal and .win-stamps stagger in src/styles/feel.css');
    },
  },
  {
    name: 'W6-S5-02 win_primary_actions_visible_above_fold & win_scene_sticky_actions_and_clean_stamps: 2-seat and 4-seat #scene-win keep sticky Play again/Title with 0 px leak, More below cue, and non-overlapping stamps (Day & Night)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      const vp = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      await page.setViewportSize(vp);

      const cases = [
        {
          tag: '2seat-light',
          theme: 'light',
          players: [
            { kind: 'human', name: 'Scout', node: 69, stamps: STAMPS_4, tickets: 6, correct: 4, answered: 5 },
            { kind: 'ai', name: 'Miss Promenade', level: 'medium', node: 21, stamps: STAMPS_4.slice(0, 3), tickets: 4, correct: 3, answered: 4 },
          ],
          final: [
            { name: 'Miss Promenade', event: 'lose', text: 'My congratulations at the Top!' },
          ],
        },
        {
          tag: '4seat-dark',
          theme: 'dark',
          players: [
            { kind: 'human', name: 'Scout', node: 69, stamps: STAMPS_6, tickets: 8, correct: 7, answered: 8 },
            { kind: 'ai', name: 'Professor', level: 'hard', node: 65, stamps: STAMPS_6.slice(0, 5), tickets: 5, correct: 6, answered: 7 },
            { kind: 'ai', name: 'Clara', level: 'medium', node: 46, stamps: STAMPS_6.slice(0, 4), tickets: 3, correct: 5, answered: 7 },
            { kind: 'ai', name: 'Buster', level: 'easy', node: 19, stamps: STAMPS_6.slice(0, 2), tickets: 2, correct: 3, answered: 6 },
          ],
          final: [
            { name: 'Professor', event: 'lose', text: 'A sharp finish from the Grand Promenade!' },
            { name: 'Clara', event: 'lose', text: 'Next trip I am taking the Short Cut.' },
            { name: 'Buster', event: 'lose', text: 'Saved my best tickets for Oaklawn.' },
          ],
        },
      ];

      for (const cfg of cases) {
        await soloGame(t, {
          seed: 802,
          target: cfg.players[0].stamps.length,
          players: cfg.players.map((p) => ({ kind: p.kind, name: p.name, level: p.level })),
          settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, theme: cfg.theme, seenCoach: true, passScreen: false },
        });
        await waitFor(t, (s) => s.art.pending === 0, 8000, 'art settled');
        await t.game('setState', {
          trail: {
            phase: 'over',
            winner: 0,
            round: 14,
            players: cfg.players.map((p) => ({
              node: p.node, stamps: p.stamps, tickets: p.tickets, correct: p.correct, answered: p.answered,
            })),
            final: cfg.final,
          },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win', 4000, `${cfg.tag} win scene`);
        await settleLayout(page);

        const top = await inspectWin(page);
        t.log(`${t.viewport} ${cfg.tag} top: ` + JSON.stringify({
          overflowY: top.overflowY,
          hasMore: top.cardHasMore,
          rowPos: top.rowPos,
          cue: top.cueContent,
          gap: top.gapToClientBottom,
          playAgain: top.playAgain ? [top.playAgain.top, top.playAgain.bottom, top.playAgain.height] : null,
          titleBtn: top.titleBtn ? [top.titleBtn.top, top.titleBtn.bottom, top.titleBtn.height] : null,
          leaked: top.leaked.length,
          stampOverlap: top.stampOverlap,
        }));

        t.equal(top.scrollTop, 0, `${t.viewport} ${cfg.tag}: starts at scrollTop 0`);
        t.equal(top.overflowX, false, `${t.viewport} ${cfg.tag}: zero horizontal overflow`);
        t.equal(top.hasPodium, true, `${t.viewport} ${cfg.tag}: preserves .podium`);
        t.equal(top.hasStandings, true, `${t.viewport} ${cfg.tag}: preserves .standings`);
        t.equal(top.stampOverlap, false, `${t.viewport} ${cfg.tag}: .win-stamps settle without overlapping neighbors`);
        t.equal(top.rowPos, 'sticky', `${t.viewport} ${cfg.tag}: .win-card > .row uses position: sticky`);
        t.equal(top.leaked.length, 0, `${t.viewport} ${cfg.tag}: zero leaked pixels beneath sticky footer (${JSON.stringify(top.leaked)})`);
        t.expect(top.playAgain && top.playAgain.height >= 44 && top.playAgain.top >= 0 && top.playAgain.bottom <= vp.height + 0.5,
          `${t.viewport} ${cfg.tag}: Play again >= 44px inside initial viewport (bot=${top.playAgain?.bottom?.toFixed(1)} <= ${vp.height})`);
        t.expect(top.titleBtn && top.titleBtn.height >= 44 && top.titleBtn.top >= 0 && top.titleBtn.bottom <= vp.height + 0.5,
          `${t.viewport} ${cfg.tag}: Title >= 44px inside initial viewport (bot=${top.titleBtn?.bottom?.toFixed(1)} <= ${vp.height})`);

        if (top.overflowing) {
          t.expect(Math.abs(top.gapToClientBottom) <= 1,
            `${t.viewport} ${cfg.tag}: sticky bar sits flush at #scene-win bottom (gap=${top.gapToClientBottom}px)`);
          t.equal(top.pgHasMore, true, `${t.viewport} ${cfg.tag}: #scene-win carries .has-more while overflowing`);
          t.equal(top.cardHasMore, true, `${t.viewport} ${cfg.tag}: .win-card carries .has-more while overflowing`);
          t.expect(top.cueContent.includes('More below'),
            `${t.viewport} ${cfg.tag}: renders visible "More below ↓" cue (${top.cueContent})`);
          await saveShot(page, `w8b02-s502-win-${cfg.tag}-${t.viewport}-top`);

          // Mid-scroll zero leak check
          await page.evaluate(() => { const p = document.querySelector('#scene-win'); p.scrollTop = Math.round((p.scrollHeight - p.clientHeight) / 2); });
          await settleLayout(page);
          const mid = await inspectWin(page);
          t.equal(mid.leaked.length, 0, `${t.viewport} ${cfg.tag} mid-scroll: zero leaked pixels beneath sticky footer`);
          t.expect(Math.abs(mid.gapToClientBottom) <= 1, `${t.viewport} ${cfg.tag} mid-scroll: sticky bar remains flush`);

          // Bottom scroll clears .has-more and cue
          await page.evaluate(() => { const p = document.querySelector('#scene-win'); p.scrollTop = p.scrollHeight; });
          await page.waitForFunction(() => !document.querySelector('#scene-win .win-card')?.classList.contains('has-more'), null, { timeout: 2000 });
          const bot = await inspectWin(page);
          t.equal(bot.pgHasMore, false, `${t.viewport} ${cfg.tag} bottom: #scene-win clears .has-more`);
          t.equal(bot.cardHasMore, false, `${t.viewport} ${cfg.tag} bottom: .win-card clears .has-more`);
          t.equal(bot.cueContent, 'none', `${t.viewport} ${cfg.tag} bottom: "More below ↓" cue clears`);
          t.equal(bot.leaked.length, 0, `${t.viewport} ${cfg.tag} bottom: zero leaked pixels`);
        }
      }
    },
  },
  {
    name: 'W6-S5-02 full_page_scenes_show_scroll_cue: #scene-record, #scene-help, and #scene-results show More below cue at scrollTop === 0 and clear it at scroll bottom',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';

      if (!mobile) {
        await page.setViewportSize({ width: 1280, height: 800 });
        await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'light', textScale: 1, seenCoach: true } });

        for (const [scene, sceneSel, cardSel, shotTag] of [
          ['record', '#scene-record', '.record-card', 'record-desktop'],
          ['help', '#scene-help', '.help-card', 'help-desktop'],
        ]) {
          await t.game('scene', scene);
          await waitFor(t, (s) => s.scene === scene, 3000, `${scene} scene`);
          await settleLayout(page);

          const top = await inspectPageCue(page, sceneSel, cardSel);
          t.log(`desktop ${scene} top: ` + JSON.stringify(top));
          t.equal(top.overflowX, false, `desktop ${scene}: zero horizontal overflow`);
          t.equal(top.overflowing, true, `desktop ${scene}: overflows vertically (${top.overflowY}px)`);
          t.equal(top.pgHasMore, true, `desktop ${scene}: ${sceneSel} carries .has-more`);
          t.equal(top.cardHasMore, true, `desktop ${scene}: ${cardSel} carries .has-more`);
          t.expect(top.cue.includes('More below'), `desktop ${scene}: shows "More below ↓" cue (${top.cue})`);
          t.equal(top.cuePe, 'none', `desktop ${scene}: cue is pointer-transparent`);
          await saveShot(page, `w8b02-s502-${shotTag}-top`);

          await page.evaluate((sel) => { const p = document.querySelector(sel); p.scrollTop = p.scrollHeight; }, sceneSel);
          await page.waitForFunction((sel) => !document.querySelector(sel)?.classList.contains('has-more'), cardSel, { timeout: 2000 });
          const bot = await inspectPageCue(page, sceneSel, cardSel);
          t.equal(bot.pgHasMore, false, `desktop ${scene} bottom: ${sceneSel} clears .has-more`);
          t.equal(bot.cardHasMore, false, `desktop ${scene} bottom: ${cardSel} clears .has-more`);
          t.equal(bot.cue, 'none', `desktop ${scene} bottom: cue disappears`);
        }
      } else {
        // 1. #scene-record on 390x844
        await page.setViewportSize({ width: 390, height: 844 });
        await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'light', textScale: 1, seenCoach: true } });
        await t.game('scene', 'record');
        await waitFor(t, (s) => s.scene === 'record', 3000, 'mobile record');
        await settleLayout(page);

        const recTop = await inspectPageCue(page, '#scene-record', '.record-card');
        t.log('mobile record top: ' + JSON.stringify(recTop));
        t.equal(recTop.overflowX, false, 'mobile record: zero horizontal overflow');
        t.equal(recTop.overflowing, true, 'mobile record: overflows vertically');
        t.equal(recTop.pgHasMore, true, 'mobile record: #scene-record carries .has-more');
        t.equal(recTop.cardHasMore, true, 'mobile record: .record-card carries .has-more');
        t.expect(recTop.cue.includes('More below'), `mobile record: shows "More below ↓" (${recTop.cue})`);
        await saveShot(page, 'w8b02-s502-record-mobile-top');

        await page.evaluate(() => { const p = document.querySelector('#scene-record'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#scene-record .record-card')?.classList.contains('has-more'), null, { timeout: 2000 });
        const recBot = await inspectPageCue(page, '#scene-record', '.record-card');
        t.equal(recBot.cardHasMore, false, 'mobile record bottom: .has-more clears');
        t.equal(recBot.cue, 'none', 'mobile record bottom: cue disappears');

        // 2. #scene-results on 320x568 at 130% textScale
        await page.setViewportSize({ width: 320, height: 568 });
        await t.game('setState', { settings: { motion: 'reduced', sound: false, theme: 'dark', textScale: 1.3, timer: 0, seenCoach: true } });
        await t.game('newGame', { mode: 'quick', seed: 243 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick quiz');
        for (let i = 0; i < 10; i++) {
          await t.game('act', 'answer', 'correct');
          await t.game('act', 'continue');
        }
        await waitFor(t, (s) => s.scene === 'results', 4000, 'results scene');
        await settleLayout(page);

        const resTop = await inspectPageCue(page, '#scene-results', '.results-card');
        t.log('mobile results 320 130% top: ' + JSON.stringify(resTop));
        t.equal(resTop.overflowX, false, 'mobile results: zero horizontal overflow');
        t.equal(resTop.overflowing, true, 'mobile results: overflows vertically');
        t.equal(resTop.pgHasMore, true, 'mobile results: #scene-results carries .has-more');
        t.equal(resTop.cardHasMore, true, 'mobile results: .results-card carries .has-more');
        t.expect(resTop.cue.includes('More below'), `mobile results: shows "More below ↓" (${resTop.cue})`);
        await saveShot(page, 'w8b02-s502-results-320-130-top');

        await page.evaluate(() => { const p = document.querySelector('#scene-results'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#scene-results .results-card')?.classList.contains('has-more'), null, { timeout: 2000 });
        const resBot = await inspectPageCue(page, '#scene-results', '.results-card');
        t.equal(resBot.cardHasMore, false, 'mobile results bottom: .has-more clears');
        t.equal(resBot.cue, 'none', 'mobile results bottom: cue disappears');
      }
    },
  },
];
