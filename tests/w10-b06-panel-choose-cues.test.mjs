// WF-7 Wave 10 Batch W10-B06 regression tests for W6-S5-02:
// Mobile portrait (320x568, 390x693) Trail choose phase with >= 3 destinations
// (seenCoach: false and true) and Re-roll below .panel-fold:
// - syncDests() reserves full rendered #panel.has-more::after height (>= 24px)
// - .dests-cue (and COACH[1] when visible) clears #panel.has-more::after with 0 overlap
// - COACH[1] stays <= 568px on 320x568 (CD-WF6-22)
// - [data-act="reroll"] top edge starts at or below #panel.has-more::after top (zero clipped sliver)
// - outer cue distinguishes panel tools/log when .dests.has-more is active while containing "More below"
// - scrolling .dests to bottom clears .dests.has-more & reverts outer cue; scrolling #panel to bottom clears #panel.has-more with 0px scrollHeight reflow.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase } from './helpers.mjs';

const SHOT_DIR = process.env.W10_B06_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const overlapY = (a, b) => (a && b ? Number(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)).toFixed(2)) : 0);

async function measureChoosePanel(page) {
  return page.evaluate(() => {
    const p = document.querySelector('#panel');
    const fold = p.querySelector('.panel-fold');
    const d = p.querySelector('.dests');
    const cue = p.querySelector('.dests-cue');
    const coach = p.querySelector('.coach');
    const reroll = p.querySelector('[data-act="reroll"]');
    const acs = getComputedStyle(p, '::after');
    const pr = p.getBoundingClientRect();
    const cueActive = acs.content !== 'none' && acs.content !== '""' && parseFloat(acs.height) > 0;
    const cueH = cueActive ? parseFloat(acs.height) || 0 : 0;
    const cueRect = cueActive ? { top: +(pr.bottom - cueH).toFixed(2), bottom: +pr.bottom.toFixed(2), height: +cueH.toFixed(2) } : null;
    const bg = acs.backgroundColor || '';
    const m = bg.match(/rgba?\(([^)]+)\)/);
    const cueAlpha = m ? (m[1].split(',')[3] !== undefined ? parseFloat(m[1].split(',')[3]) : 1) : 0;
    const r = (el) => {
      if (!el || getComputedStyle(el).display === 'none') return null;
      const b = el.getBoundingClientRect();
      return { top: +b.top.toFixed(2), bottom: +b.bottom.toFixed(2), height: +b.height.toFixed(2) };
    };
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || p.scrollWidth > p.clientWidth + 1,
      panelScrollTop: p.scrollTop,
      panelScrollH: p.scrollHeight,
      panelClientH: p.clientHeight,
      panelHasMore: p.classList.contains('has-more'),
      destCount: d?.children.length || 0,
      destsHasMore: !!d?.classList.contains('has-more'),
      destsCueText: cue?.textContent?.trim() || '',
      destsRect: r(d),
      destsCueRect: r(cue),
      coachId: coach?.dataset?.tip || '',
      coachRect: r(coach),
      foldRect: r(fold),
      rerollRect: r(reroll),
      afterCue: { active: cueActive, content: acs.content, pe: acs.pointerEvents, alpha: cueAlpha, bgImg: acs.backgroundImage, rect: cueRect },
    };
  });
}

export const tests = [
  {
    name: 'W6-S5-02 mobile_portrait_choose_nested_scroll_cues_clean: 320x568 and 390x693 choose phase eliminates Re-roll sliver, keeps COACH[1] <= 568px, and disambiguates nested scroll cues',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const cases = [
        { vw: 320, vh: 568, seenCoach: false, roll: 5, theme: 'light', shot: 'w10b06-s502-320-coach' },
        { vw: 320, vh: 568, seenCoach: true, roll: 5, theme: 'dark', shot: 'w10b06-s502-320-nocoach-dark' },
        { vw: 390, vh: 693, seenCoach: false, roll: 5, theme: 'light', shot: 'w10b06-s502-390x693-coach' },
        { vw: 390, vh: 693, seenCoach: true, roll: 5, theme: 'light', shot: 'w10b06-s502-390x693-nocoach' },
      ];

      for (const cfg of cases) {
        const tag = `${cfg.vw}x${cfg.vh} coach=${!cfg.seenCoach} ${cfg.theme}`;
        await page.setViewportSize({ width: cfg.vw, height: cfg.vh });
        await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '0px'); });
        if (!cfg.seenCoach) await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 906,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: cfg.seenCoach, sound: false, timer: 0, textScale: 1, theme: cfg.theme, passScreen: false },
        });
        await t.game('setState', { trail: { players: [{ node: 0, tickets: 6 }, { node: 0, tickets: 6 }] } });
        await phase(t, 'roll');
        await settle(page);
        await t.game('act', 'roll', cfg.roll);
        await phase(t, 'choose');
        await settle(page);

        const top = await measureChoosePanel(page);
        t.log(`${tag} top: ` + JSON.stringify(top));
        t.equal(top.overflowX, false, `${tag}: zero horizontal overflow`);
        t.equal(top.panelScrollTop, 0, `${tag}: panel starts at scrollTop 0`);
        t.expect(top.destCount >= 3, `${tag}: >= 3 destinations (${top.destCount})`);
        t.equal(top.panelHasMore, true, `${tag}: #panel.has-more active`);
        t.equal(top.destsHasMore, true, `${tag}: .dests.has-more active`);
        t.equal(top.afterCue.active, true, `${tag}: #panel.has-more::after active`);
        t.equal(top.afterCue.pe, 'none', `${tag}: outer cue is pointer-transparent`);
        t.expect(top.afterCue.alpha >= 0.99 && top.afterCue.bgImg === 'none', `${tag}: outer cue opaque solid background`);
        t.expect(top.afterCue.content.includes('More below'), `${tag}: outer cue retains "More below" (${top.afterCue.content})`);
        t.expect(/tools|log/i.test(top.afterCue.content), `${tag}: outer cue distinguishes panel tools/log when .dests.has-more active (${top.afterCue.content})`);
        t.expect(top.destsCueRect && /more stops? below/i.test(top.destsCueText), `${tag}: .dests-cue displays stop count ("${top.destsCueText}")`);
        t.equal(overlapY(top.destsCueRect, top.afterCue.rect), 0, `${tag}: .dests-cue clears #panel.has-more::after with 0px overlap`);
        if (!cfg.seenCoach) {
          t.equal(top.coachId, 'move', `${tag}: COACH[1] active`);
          t.expect(top.coachRect && top.coachRect.bottom <= cfg.vh, `${tag}: COACH[1] stays <= ${cfg.vh}px (bottom=${top.coachRect?.bottom})`);
          t.equal(overlapY(top.coachRect, top.destsCueRect), 0, `${tag}: COACH[1] clears .dests-cue`);
          t.equal(overlapY(top.coachRect, top.afterCue.rect), 0, `${tag}: COACH[1] clears #panel.has-more::after`);
        }
        t.expect(top.rerollRect && top.rerollRect.top >= top.afterCue.rect.top - 0.5,
          `${tag}: [data-act="reroll"] top (${top.rerollRect?.top}) >= outer cue top (${top.afterCue.rect?.top}) — zero clipped sliver peeking`);
        await maybeShot(page, cfg.shot);

        // Scroll .dests to bottom -> inner cue clears, outer cue stays active and reverts to plain "More below ↓"
        await page.evaluate(() => { const d = document.querySelector('#panel .dests'); d.scrollTop = d.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#panel .dests')?.classList.contains('has-more'), null, { timeout: 2000 });
        await settle(page);
        const mid = await measureChoosePanel(page);
        t.equal(mid.destsHasMore, false, `${tag}: .dests.has-more clears at .dests scroll bottom`);
        t.equal(mid.destsCueRect, null, `${tag}: .dests-cue hides at .dests scroll bottom`);
        t.equal(mid.panelHasMore, true, `${tag}: #panel.has-more remains active until #panel scrolls`);
        t.expect(mid.afterCue.content.includes('More below') && !/tools/i.test(mid.afterCue.content),
          `${tag}: outer cue reverts to plain "More below ↓" once inner .dests clears (${mid.afterCue.content})`);
        t.expect(mid.rerollRect && mid.rerollRect.top >= mid.afterCue.rect.top - 0.5,
          `${tag}: Re-roll stays clear of sliver after scrolling .dests`);

        // Scroll #panel to bottom -> #panel.has-more clears cleanly and Re-roll is scrolled into view
        await page.evaluate(() => { const p = document.querySelector('#panel'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#panel')?.classList.contains('has-more'), null, { timeout: 2000 });
        await settle(page);
        const bot = await measureChoosePanel(page);
        t.equal(bot.panelHasMore, false, `${tag}: #panel.has-more clears at #panel scroll bottom`);
        t.equal(bot.afterCue.content, 'none', `${tag}: outer cue disappears at #panel scroll bottom`);
      }

      // Bonus check: 390x693 with roll 4 (dests fits) still never leaves a clipped Re-roll sliver straddling #panel.has-more::after;
      // and 390x844 with --sab: 34px keeps safe-area clearance intact.
      await page.setViewportSize({ width: 390, height: 693 });
      await t.game('setState', { settings: { seenCoach: true, theme: 'light' }, trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 0, tickets: 6 }, { node: 0, tickets: 6 }] } });
      await phase(t, 'roll');
      await t.game('act', 'roll', 4);
      await phase(t, 'choose');
      await settle(page);
      const r4 = await measureChoosePanel(page);
      t.expect(r4.rerollRect && (r4.rerollRect.bottom <= r4.afterCue.rect.top + 0.5 || r4.rerollRect.top >= r4.afterCue.rect.top - 0.5),
        `390x693 roll 4: Re-roll never straddles outer cue (reroll=${JSON.stringify(r4.rerollRect)}, cue=${JSON.stringify(r4.afterCue.rect)})`);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '34px'); });
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 0, tickets: 6 }, { node: 0, tickets: 6 }] } });
      await phase(t, 'roll');
      await t.game('act', 'roll', 5);
      await phase(t, 'choose');
      await settle(page);
      const sab = await measureChoosePanel(page);
      t.expect(sab.afterCue.rect.height >= 55, `390x844 sab=34: outer cue includes safe-area bottom (${sab.afterCue.rect.height}px)`);
      t.expect(sab.rerollRect && (sab.rerollRect.bottom <= sab.afterCue.rect.top + 0.5 || sab.rerollRect.top >= sab.afterCue.rect.top - 0.5),
        `390x844 sab=34: Re-roll never straddles outer cue (${JSON.stringify(sab.rerollRect)} vs ${JSON.stringify(sab.afterCue.rect)})`);
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '0px'); });
    },
  },
];
