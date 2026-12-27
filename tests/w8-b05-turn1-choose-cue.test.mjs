// WF-7 Wave 8 Batch W8-B05 regression tests for W6-S2-05:
// 1. mobile_turn1_no_duplicate_roll_line:
//    Fresh 2-player Trail Game on 320x568 mobile with first-run tips enabled: rolling 1 from
//    Arlington Lawn suppresses the redundant 'rolled a 1.' .lastline above '.status.rolled',
//    keeps COACH[1] wholly visible at bottom <= 568px, and still shows prior-turn .lastline
//    when the human's next roll phase begins after an AI turn.
// 2. mobile_turn1_hidden_stamp_signaled:
//    On 320x568 mobile Turn-1 choose after rolling 1 from Start (4 stops in left-to-right map
//    order with Arlington Hotel landmark at row 2 clipped below the fold), .dests-cue explicitly
//    reports both hidden stop count and hidden available stamp count (e.g. '3 more stops below · 1 stamp ↓'),
//    updates dynamically as .dests scrolls past Arlington Hotel, and clears at scroll bottom.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B05_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B05_SHOT_PREFIX || 'after';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export const tests = [
  {
    name: 'W6-S2-05 mobile_turn1_no_duplicate_roll_line & mobile_turn1_hidden_stamp_signaled: 320x568 Turn-1 choose deduplicates roll .lastline, keeps COACH[1] <= 568px & left-to-right order, signals hidden stamp count in .dests-cue, and preserves post-AI roll .lastline',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('act', 'ui', 'coach-replay');

      await soloGame(t, {
        seed: 825,
        target: 6,
        players: [H1, { kind: 'ai', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, theme: 'light', passScreen: false, aiSpeed: 'fast' },
      });
      await settle(page);
      await waitFor(t, () => true, 80, 'COACH[0] paint');

      // Roll a 1 from Arlington Lawn -> 4 stops in left-to-right order with Arlington Hotel (node 21) at row 2.
      await t.game('act', 'roll', 1);
      const stChoose = await phase(t, 'choose');
      await settle(page);
      await t.waitForStable(4000);

      const m = await page.evaluate(() => {
        const panel = document.querySelector('#panel');
        const lastline = panel?.querySelector('.lastline');
        const rolled = panel?.querySelector('.status.rolled');
        const dests = panel?.querySelector('.dests');
        const cue = panel?.querySelector('.dests-cue');
        const coach = panel?.querySelector('.coach');
        const stage = document.querySelector('#stage');
        const llCS = lastline ? getComputedStyle(lastline) : null;
        const llVisible = !!(lastline && llCS.display !== 'none' && llCS.visibility !== 'hidden' && lastline.getBoundingClientRect().height > 0);
        const cueCS = cue ? getComputedStyle(cue) : null;
        const cueVisible = !!(cue && cueCS.display !== 'none' && cue.getBoundingClientRect().height > 0);
        const dr = dests?.getBoundingClientRect() || null;
        const rows = [...(panel?.querySelectorAll('.dest') || [])].map((b, i) => {
          const r = b.getBoundingClientRect();
          return {
            i,
            id: Number(b.dataset.arg),
            name: b.querySelector('.dname')?.textContent?.trim() || '',
            stamp: b.querySelector('[data-stamp]')?.dataset?.stamp || null,
            clippedBelow: !!(dr && r.bottom > dr.bottom + 2),
          };
        });
        return {
          overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
          stageH: stage ? +stage.getBoundingClientRect().height.toFixed(1) : 0,
          llVisible,
          llText: llVisible ? lastline.textContent.trim() : '',
          rolledText: rolled ? rolled.textContent.replace(/\s+/g, ' ').trim() : '',
          cueVisible,
          cueText: cueVisible ? cue.textContent.trim() : '',
          cueRect: cueVisible ? cue.getBoundingClientRect().toJSON() : null,
          coachId: coach?.dataset?.tip || '',
          coachBot: coach ? +coach.getBoundingClientRect().bottom.toFixed(1) : null,
          destsBot: dr ? +dr.bottom.toFixed(1) : null,
          destsHasMore: !!dests?.classList.contains('has-more'),
          rows,
        };
      });
      t.log('320x568 Turn-1 choose (roll 1): ' + JSON.stringify(m));
      await saveShot(page, 's205-turn1-choose-320x568');

      // 1. No duplicate roll .lastline, COACH[1] <= 568px, board >= 180px, zero horizontal overflow.
      t.equal(m.overflowX, false, 'zero horizontal overflow on 320x568 Turn-1 choose');
      t.expect(m.stageH >= 180, `#stage height >= 180px (got ${m.stageH})`);
      t.equal(m.llVisible, false, `redundant roll .lastline suppressed during human choose (got "${m.llText}")`);
      t.expect(/rolled 1/i.test(m.rolledText), `.status.rolled announces the roll ("${m.rolledText}")`);
      t.equal(m.coachId, 'move', 'COACH[1] active on Turn-1 choose');
      t.expect(m.coachBot !== null && m.coachBot <= 568, `COACH[1] stays wholly inside 568px (bottom=${m.coachBot})`);

      // 2. Left-to-right destination order preserved (Whittington Ave at Y first, Arlington Hotel at row 2).
      t.equal(m.rows.length, 4, 'roll 1 from Start offers 4 destinations');
      t.equal(m.rows[0].id, stChoose.trail.dests[0], 'row 1 preserves left-to-right order');
      t.equal(m.rows[1].id, 21, 'Arlington Hotel (node 21) stays at row 2 (left-to-right order preserved, not reordered)');
      t.equal(m.rows[1].stamp, 'available', 'Arlington Hotel is an available stamp landmark');
      t.equal(m.rows[1].clippedBelow, true, 'Arlington Hotel sits below the bounded .dests fold before scrolling');

      // 3. .dests-cue explicitly signals remaining stop count AND available stamp count below the fold.
      t.equal(m.destsHasMore, true, '.dests carries .has-more');
      t.equal(m.cueVisible, true, '.dests-cue is visible before scrolling');
      t.expect(/3 more stops below/i.test(m.cueText) && /1 stamp/i.test(m.cueText) && m.cueText.includes('↓'),
        `.dests-cue signals both 3 hidden stops and 1 available stamp (got "${m.cueText}")`);

      // Scrolling Arlington Hotel into view updates .dests-cue dynamically (stamp no longer hidden below fold).
      await page.evaluate(() => {
        const b = document.querySelector('#panel .dest[data-arg="21"]');
        b?.scrollIntoView({ block: 'start' });
      });
      await settle(page);
      const midCue = await page.evaluate(() => {
        const d = document.querySelector('#panel .dests');
        const c = document.querySelector('#panel .dests-cue');
        return { hasMore: !!d?.classList.contains('has-more'), text: c?.textContent?.trim() || '' };
      });
      t.log('320x568 Turn-1 after scrolling to Arlington Hotel: ' + JSON.stringify(midCue));
      t.equal(midCue.hasMore, true, 'still more stops below after revealing Arlington Hotel');
      t.expect(/2 more stops below/i.test(midCue.text) && !/stamp/i.test(midCue.text),
        `after revealing Arlington Hotel, .dests-cue drops hidden stamp tag and shows 2 more stops (got "${midCue.text}")`);

      // Scroll to bottom -> .has-more and .dests-cue clear cleanly.
      await page.evaluate(() => {
        const d = document.querySelector('#panel .dests');
        d.scrollTop = d.scrollHeight;
      });
      await page.waitForFunction(() => !document.querySelector('#panel .dests')?.classList.contains('has-more'), null, { timeout: 2000 });

      // 4. Advance to next human roll phase after an AI turn -> prior-turn .lastline MUST appear cleanly!
      await t.game('act', 'stopAI');
      await t.game('setState', {
        trail: {
          turn: 0,
          round: 2,
          phase: 'roll',
          roll: null,
          dests: [],
          log: ['Miss Promenade answered correctly (Food & Culture). +2 tickets', 'Ada rolled a 1.', 'A new trip begins.'],
        },
      });
      await phase(t, 'roll');
      await settle(page);
      const postAi = await page.evaluate(() => {
        const el = document.querySelector('#panel .lastline');
        const cs = el ? getComputedStyle(el) : null;
        return {
          visible: !!(el && cs.display !== 'none' && el.getBoundingClientRect().height > 0),
          text: el?.textContent?.trim() || '',
        };
      });
      t.log('Post-AI human roll .lastline: ' + JSON.stringify(postAi));
      t.equal(postAi.visible, true, 'prior-turn .lastline reappears on human roll phase after AI turn');
      t.expect(postAi.text.includes('Miss Promenade'), `prior-turn .lastline shows AI turn outcome ("${postAi.text}")`);
    },
  },
];
