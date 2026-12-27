// WF-7 Wave 8 Batch W8-B08 test for W6-S1-05 (mobile_recovery_lastline_unclipped):
// After a Summit miss on portrait mobile (320x568 and 390x844), #panel .lastline omits the
// duplicated (N stamps, M tickets) parenthetical already shown in .turn and wraps cleanly onto
// 2 unclipped lines (scrollHeight <= clientHeight + 1) while Roll stays >= 44px inside viewport.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor } from './helpers.mjs';

const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
const SHOT_DIR = process.env.W8_B08_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B08_SHOT_PREFIX || 'w8b08-s105';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

async function triggerSummitMiss(t, { name = 'Ada', theme = 'light', tickets = 6 } = {}) {
  await soloGame(t, {
    seed: 805,
    target: 4,
    players: [{ kind: 'human', name }],
    settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme },
  });
  await t.game('setState', {
    trail: {
      phase: 'roll',
      roll: null,
      dests: [],
      players: [{ node: 68, stamps: FOUR_STAMPS.slice(), tickets }],
    },
  });
  await phase(t, 'roll');
  await t.game('act', 'roll', 1);
  await phase(t, 'choose');
  await t.game('act', 'choose', 69);
  await t.game('act', 'finishAnim');
  await phase(t, 'summit');
  await t.game('act', 'continue');
  await phase(t, 'question');
  await t.game('act', 'answer', 'wrong');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await t.game('act', 'finishAnim');
  const st = await waitFor(t, (s) => s.trail?.phase === 'roll' && s.trail.players[0].node === 6, 4000, 'returned to trailhead');
  await t.waitForStable(4000);
  return st;
}

export const tests = [
  {
    name: 'W6-S1-05 mobile_recovery_lastline_unclipped: Summit-miss .lastline wraps cleanly onto 2 unclipped lines on 320x568 and 390x844 with zero ellipsis clipping',
    viewports: ['mobile'],
    async run(t) {
      for (const [w, h, name, theme, tag] of [
        [320, 568, 'Ada', 'light', '320-ada-light'],
        [320, 568, 'Scout', 'dark', '320-scout-dark'],
        [390, 844, 'Ada', 'light', '390-ada-light'],
        [390, 844, 'Scout', 'dark', '390-scout-dark'],
      ]) {
        await t.page.setViewportSize({ width: w, height: h });
        const st = await triggerSummitMiss(t, { name, theme, tickets: 6 });
        t.equal(st.trail.players[0].node, 6, `${tag}: returned to node 6`);
        t.equal(st.trail.players[0].tickets, 5, `${tag}: lost 1 ticket (6 -> 5)`);
        t.equal(st.trail.players[0].stamps.length, 4, `${tag}: preserved all 4 stamps`);

        const m = await t.page.evaluate(() => {
          const el = document.querySelector('#panel .lastline');
          const turn = document.querySelector('#panel .turn');
          const roll = document.querySelector('#panel [data-act="roll"]');
          const stage = document.querySelector('#stage');
          const panel = document.querySelector('#panel');
          const cs = el ? getComputedStyle(el) : null;
          const lh = cs ? parseFloat(cs.lineHeight) : 0;
          const r = el ? el.getBoundingClientRect().toJSON() : null;
          return {
            text: (el?.textContent || '').trim(),
            turnText: (turn?.textContent || '').replace(/\s+/g, ' ').trim(),
            clientH: el?.clientHeight || 0,
            scrollH: el?.scrollHeight || 0,
            lineH: lh,
            linesApprox: lh > 0 && r ? +(r.height / lh).toFixed(2) : 0,
            clamp: cs?.webkitLineClamp || cs?.getPropertyValue('-webkit-line-clamp') || '',
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
            roll: roll?.getBoundingClientRect().toJSON() || null,
            stage: stage?.getBoundingClientRect().toJSON() || null,
            lastline: r,
          };
        });
        await maybeShot(t, tag);

        t.log(`${tag}: ` + JSON.stringify({ clientH: m.clientH, scrollH: m.scrollH, linesApprox: m.linesApprox, clamp: m.clamp, text: m.text }));
        t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
        t.equal(m.text, `${name} returns to Grand Promenade trailhead — 8 movement points to the Mountain Tower.`,
          `${tag}: .lastline has concise un-duplicated recovery copy`);
        t.expect(/4\/4 stamps/.test(m.turnText) && /5 tickets/.test(m.turnText),
          `${tag}: .turn HUD still displays stamp and ticket counts directly above: ${m.turnText}`);
        t.equal(m.clamp, '2', `${tag}: resting roll keeps -webkit-line-clamp: 2`);
        t.expect(m.scrollH <= m.clientH + 1,
          `${tag}: zero ellipsis clipping (scrollHeight=${m.scrollH} <= clientHeight=${m.clientH} + 1)`);
        t.expect(m.linesApprox >= 1.75 && m.linesApprox <= 2.25,
          `${tag}: wraps cleanly across 2 full lines (linesApprox=${m.linesApprox})`);
        t.expect(m.stage && m.stage.height >= 180, `${tag}: #stage height >= 180px (${m.stage?.height?.toFixed(1)})`);
        t.expect(m.roll && m.roll.height >= 44 && m.roll.bottom <= h && m.roll.top >= m.lastline.bottom - 1,
          `${tag}: Roll >= 44px clears .lastline inside ${h}px`);
      }
    },
  },
];
