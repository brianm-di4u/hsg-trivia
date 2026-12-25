// WF-7 Wave 6 Batch W6-B03 regression tests for W6-S2-01 (merged W6-S1-03):
// On 320x568 and 390x844 portrait mobile with newcomer coach (seenCoach: false) and veteran mode,
// bounded flex-column #panel + compact .coach keeps COACH[1] <= 568px without scrolling,
// preserves >= 180px board canvas, shows zero partial button slivers (>= 2 full rows on 390x844,
// clean full row 1 on 320x568), and displays syncScrollCue()/.has-more + "More below ↓" until
// scrolled to the bottom revealing off-fold destinations (including Stamp Landmarks).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W6_B03_SHOT_DIR || '';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

const overlap = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function inspectChoose(t) {
  return t.page.evaluate(() => {
    const rect = (el) => (el ? el.getBoundingClientRect().toJSON() : null);
    const panel = document.querySelector('#panel');
    const stage = document.querySelector('#stage');
    const dests = document.querySelector('#panel .dests');
    const cue = document.querySelector('#panel .dests-cue');
    const coach = document.querySelector('#panel .coach');
    const dr = rect(dests);
    const cueCS = cue ? getComputedStyle(cue) : null;
    const cueRect = rect(cue);
    const cueVisible = !!cue && cueCS.display !== 'none' && cueCS.visibility !== 'hidden' && parseFloat(cueCS.opacity) > 0 && cueRect.height > 0;
    const rows = [...document.querySelectorAll('#panel .dest')].map((b, i) => {
      const r = b.getBoundingClientRect().toJSON();
      const visTop = dr ? Math.max(r.top, dr.top) : r.top;
      const visBot = dr ? Math.min(r.bottom, dr.bottom) : r.bottom;
      const visH = Math.max(0, visBot - visTop);
      const full = !!dr && r.top >= dr.top - 1 && r.bottom <= dr.bottom + 1;
      const hidden = visH <= 1;
      return { i, id: +b.dataset.arg, lm: b.classList.contains('lm'), r, visH, full, partial: !full && !hidden };
    });
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
      panelScrollTop: panel?.scrollTop ?? -1,
      destsScrollTop: dests?.scrollTop ?? -1,
      destsOverflowY: dests ? dests.scrollHeight - dests.clientHeight : 0,
      hasMore: !!dests?.classList.contains('has-more'),
      destsBg: dests ? getComputedStyle(dests).backgroundImage : '',
      cueVisible,
      cueText: cueVisible ? cue.textContent.trim() : '',
      cueRect: cueVisible ? cueRect : null,
      stage: rect(stage),
      panel: rect(panel),
      dests: dr,
      coach: rect(coach),
      coachId: coach?.dataset?.tip || '',
      coachSkip: rect(document.querySelector('#panel .coach [data-act="coach-skip"]')),
      rows,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-01 mobile-320-first-roll-no-clipped-row2: 320x568 fresh Turn-1 choose keeps board >= 180px, COACH[1] <= 568px, zero partial slivers, and clear "More below ↓" cue',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 320, height: 568 });

      for (const [roll, tag] of [[4, 'roll4'], [1, 'roll1']]) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 603,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, theme: 'light' },
        });
        // Ensure COACH[0] has entered view before rolling so COACH[1] activates on choose.
        await waitFor(t, () => true, 120, 'coach paint');
        await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await t.game('act', 'roll', roll);
        await phase(t, 'choose');
        await t.waitForStable(4000);

        const top = await inspectChoose(t);
        t.log(`320x568 ${tag} top: ` + JSON.stringify({
          stageH: top.stage?.height,
          destsH: top.dests?.height,
          overflowY: top.destsOverflowY,
          hasMore: top.hasMore,
          cueText: top.cueText,
          coach: top.coach ? [top.coach.top, top.coach.bottom] : null,
          rows: top.rows.map((x) => ({ id: x.id, h: Math.round(x.r.height), visH: Math.round(x.visH), full: x.full, partial: x.partial })),
        }));

        t.equal(top.panelScrollTop, 0, `320 ${tag}: #panel starts at scrollTop 0`);
        t.equal(top.overflowX, false, `320 ${tag}: zero horizontal overflow`);
        t.expect(top.stage && top.stage.height >= 180, `320 ${tag}: board canvas height >= 180px (got ${top.stage?.height?.toFixed(1)})`);
        t.equal(top.coachId, 'move', `320 ${tag}: COACH[1] active`);
        t.expect(top.coach && top.coach.top >= top.dests.bottom - 1 && top.coach.bottom <= 568,
          `320 ${tag}: COACH[1] stays inside 568px without scrolling (top=${top.coach?.top?.toFixed(1)}, bottom=${top.coach?.bottom?.toFixed(1)})`);
        t.expect(!overlap(top.coach, top.dests), `320 ${tag}: COACH[1] does not overlap .dests`);
        t.expect(top.coachSkip && top.coachSkip.height >= 44 && top.coachSkip.bottom <= 568,
          `320 ${tag}: COACH[1] Skip tips >= 44px and <= 568px`);

        const fullRows = top.rows.filter((x) => x.full);
        const partialRows = top.rows.filter((x) => x.partial);
        t.expect(fullRows.length >= 1 && top.rows[0].full, `320 ${tag}: Destination 1 is 100% visible inside .dests`);
        t.equal(partialRows.length, 0,
          `320 ${tag}: zero clipped partial button slivers (partial=${JSON.stringify(partialRows.map((x) => ({ id: x.id, visH: x.visH.toFixed(1) })))})`);

        t.expect(top.destsOverflowY > 2, `320 ${tag}: 4-destination list overflows bounded .dests`);
        t.equal(top.hasMore, true, `320 ${tag}: .dests carries .has-more while off-fold rows exist`);
        t.equal(top.cueVisible, true, `320 ${tag}: visible scroll cue renders below .dests`);
        t.equal(top.cueText, 'More below ↓', `320 ${tag}: scroll cue reads "More below ↓"`);
        t.expect(!overlap(top.cueRect, top.dests) && !overlap(top.cueRect, top.coach),
          `320 ${tag}: scroll cue overlaps neither .dests nor .coach`);
        if (roll === 4) await maybeShot(t, 'w6b03-320-turn1-roll4-top');
        if (roll === 1) await maybeShot(t, 'w6b03-320-turn1-roll1-top');

        // Scroll .dests to reveal every off-fold row cleanly and verify cue clears at bottom.
        for (let i = 1; i < top.rows.length; i++) {
          await t.page.evaluate((idx) => {
            const b = document.querySelectorAll('#panel .dest')[idx];
            b?.scrollIntoView({ block: 'nearest' });
          }, i);
          const check = await t.page.evaluate((idx) => {
            const d = document.querySelector('#panel .dests').getBoundingClientRect();
            const r = document.querySelectorAll('#panel .dest')[idx].getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, dTop: d.top, dBot: d.bottom };
          }, i);
          t.expect(check.top >= check.dTop - 1 && check.bottom <= check.dBot + 1,
            `320 ${tag}: scrolled row #${i + 1} fits whole inside .dests (${check.top.toFixed(1)}..${check.bottom.toFixed(1)} in ${check.dTop.toFixed(1)}..${check.dBot.toFixed(1)})`);
        }

        await t.page.evaluate(() => {
          const d = document.querySelector('#panel .dests');
          d.scrollTop = d.scrollHeight;
        });
        await t.page.waitForFunction(() => !document.querySelector('#panel .dests')?.classList.contains('has-more'), null, { timeout: 2000 });
        const bot = await inspectChoose(t);
        t.equal(bot.hasMore, false, `320 ${tag}: .has-more clears at scroll bottom`);
        t.equal(bot.cueVisible, false, `320 ${tag}: "More below ↓" clears at scroll bottom`);
        if (roll === 4) await maybeShot(t, 'w6b03-320-turn1-roll4-bottom');
      }
    },
  },
  {
    name: 'W6-S2-01 mobile_turn1_dests_unclipped: 390x844 Turn-1 5-dest roll (with Stamp Landmark) shows >= 2 full rows, zero slivers, COACH[1] in view, and Day/Night "More below ↓" cue',
    viewports: ['mobile'],
    async run(t) {
      await t.page.setViewportSize({ width: 390, height: 844 });

      for (const theme of ['light', 'dark']) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 605,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, theme },
        });
        await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        // Roll 5 from Arlington Lawn offers 5 destinations with Quapaw Baths (node 5, Stamp Landmark) at row #5.
        await t.game('act', 'roll', 5);
        const st5 = await phase(t, 'choose');
        t.equal(st5.trail.dests.length, 5, `${theme} 390x844: roll 5 offers 5 destinations`);
        t.expect(st5.trail.dests.includes(5), `${theme} 390x844: roll 5 includes Quapaw Baths landmark (node 5)`);
        await t.waitForStable(4000);

        const top = await inspectChoose(t);
        t.log(`390x844 ${theme} roll5 top: ` + JSON.stringify({
          stageH: top.stage?.height,
          destsH: top.dests?.height,
          overflowY: top.destsOverflowY,
          hasMore: top.hasMore,
          cueText: top.cueText,
          coach: top.coach ? [top.coach.top, top.coach.bottom] : null,
          rows: top.rows.map((x) => ({ id: x.id, lm: x.lm, h: Math.round(x.r.height), visH: Math.round(x.visH), full: x.full, partial: x.partial })),
        }));

        t.equal(top.panelScrollTop, 0, `${theme} 390x844: #panel starts at scrollTop 0`);
        t.equal(top.overflowX, false, `${theme} 390x844: zero horizontal overflow`);
        t.expect(top.stage && top.stage.height >= 180, `${theme} 390x844: board canvas height >= 180px (got ${top.stage?.height?.toFixed(1)})`);
        t.equal(top.coachId, 'move', `${theme} 390x844: COACH[1] active`);
        t.expect(top.coach && top.coach.top >= top.dests.bottom - 1 && top.coach.bottom <= 844,
          `${theme} 390x844: COACH[1] visible inside 844px without scrolling`);
        t.expect(!overlap(top.coach, top.dests), `${theme} 390x844: COACH[1] does not overlap .dests`);

        const fullRows = top.rows.filter((x) => x.full);
        const partialRows = top.rows.filter((x) => x.partial);
        t.expect(fullRows.length >= 2, `${theme} 390x844: at least 2 full rows visible (got ${fullRows.length})`);
        t.equal(partialRows.length, 0,
          `${theme} 390x844: zero partial button slivers (partial=${JSON.stringify(partialRows.map((x) => ({ id: x.id, visH: x.visH.toFixed(1) })))})`);

        if (top.destsOverflowY > 2) {
          t.equal(top.hasMore, true, `${theme} 390x844: overflowing .dests carries .has-more`);
          t.equal(top.cueVisible, true, `${theme} 390x844: visible scroll cue renders for off-fold Stamp Landmark`);
          t.equal(top.cueText, 'More below ↓', `${theme} 390x844: scroll cue reads "More below ↓"`);
          t.expect(!overlap(top.cueRect, top.dests) && !overlap(top.cueRect, top.coach),
            `${theme} 390x844: scroll cue overlaps neither .dests nor .coach`);
        }
        await maybeShot(t, `w6b03-390-turn1-roll5-${theme}-top`);

        if (top.destsOverflowY > 2) {
          await t.page.evaluate(() => {
            const d = document.querySelector('#panel .dests');
            d.scrollTop = d.scrollHeight;
          });
          await t.page.waitForFunction(() => !document.querySelector('#panel .dests')?.classList.contains('has-more'), null, { timeout: 2000 });
          const bot = await inspectChoose(t);
          t.equal(bot.hasMore, false, `${theme} 390x844: .has-more clears at scroll bottom`);
          t.equal(bot.cueVisible, false, `${theme} 390x844: "More below ↓" clears at scroll bottom`);
          const lmRow = bot.rows.find((x) => x.id === 5);
          t.expect(lmRow && lmRow.full, `${theme} 390x844: off-fold Stamp Landmark Quapaw Baths (node 5) is 100% visible at scroll bottom`);
          if (theme === 'light') await maybeShot(t, 'w6b03-390-turn1-roll5-light-bottom');
        }
      }

      // Dismiss COACH[1] via Got it -> .dests dynamically expands cleanly with zero partial slivers.
      await t.page.locator('#panel .coach [data-act="coach-next"]').tap();
      await waitFor(t, (s) => s.coach.step >= 2, 2000, 'coach dismissed');
      await t.waitForStable(2000);
      const afterDismiss = await inspectChoose(t);
      t.equal(afterDismiss.coach, null, '390x844: COACH[1] dismissed');
      t.equal(afterDismiss.rows.filter((x) => x.partial).length, 0, '390x844 after coach dismiss: zero partial slivers');
      t.expect(afterDismiss.rows.filter((x) => x.full).length >= 4, '390x844 after coach dismiss: expanded .dests shows >= 4 full rows');
      if (afterDismiss.destsOverflowY <= 2) {
        t.equal(afterDismiss.hasMore, false, '390x844 non-overflowing .dests clears .has-more');
        t.equal(afterDismiss.cueVisible, false, '390x844 non-overflowing .dests hides scroll cue');
      }
      await maybeShot(t, 'w6b03-390-after-coach-dismiss');
    },
  },
];
