// WF-7 Wave 7 Batch W7-B05 regression tests for W6-S5-07 (mobile_recovery_lastline_two_lines):
// On portrait mobile (320x568 and 390x844), resting roll turns after a Summit miss allow #panel .lastline
// to wrap cleanly up to 2 lines (with graceful ellipsis only past 2 lines) without crowding Roll,
// pushing COACH[1] past 568px (CD-WF6-22), or shrinking #stage below 180px, while choose (.rolled)
// and compact landscape keep 1-line clamping and desktop keeps .lastline hidden (S2-06).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor } from './helpers.mjs';

const SCOUT = { kind: 'human', name: 'Scout' };
const FOUR_STAMPS = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
const SHOT_DIR = process.env.W7_B05_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W7_B05_SHOT_PREFIX || 'w7b05-s507';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}-${t.viewport}.png`) });
}

const overlap = (a, b) => !!a && !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

async function triggerSummitMissRecovery(t, { seenCoach = true, theme = 'light', tickets = 6 } = {}) {
  await soloGame(t, {
    seed: 705,
    target: 4,
    players: [SCOUT],
    settings: { motion: 'reduced', seenCoach, sound: false, timer: 0, theme },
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
  const st = await waitFor(t, (s) => s.trail?.phase === 'roll' && s.trail.players[0].node === 6, 4000, 'Summit miss returned to node 6');
  await t.waitForStable(4000);
  return st;
}

async function inspectLastline(t) {
  return t.page.evaluate(() => {
    const rect = (sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() || null;
    const el = document.querySelector('#panel .lastline');
    const panel = document.querySelector('#panel');
    const cs = el ? getComputedStyle(el) : null;
    const lineH = cs ? parseFloat(cs.lineHeight) : 0;
    const elRect = el ? el.getBoundingClientRect().toJSON() : null;
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (panel ? panel.scrollWidth > panel.clientWidth + 1 : false),
      display: cs?.display || '',
      clamp: cs?.webkitLineClamp || cs?.getPropertyValue('-webkit-line-clamp') || '',
      lineHeight: lineH,
      text: el?.textContent?.trim() || '',
      clientH: el?.clientHeight || 0,
      scrollH: el?.scrollHeight || 0,
      linesApprox: lineH > 0 && elRect ? +(elRect.height / lineH).toFixed(2) : 0,
      lastline: elRect,
      turn: rect('#panel .turn'),
      roll: rect('#panel [data-act="roll"]'),
      coach: rect('#panel .coach'),
      coachId: document.querySelector('#panel .coach')?.dataset?.tip || '',
      dests: rect('#panel .dests'),
      stage: rect('#stage'),
      panel: rect('#panel'),
    };
  });
}

export const tests = [
  {
    name: 'W6-S5-07 mobile_recovery_lastline_two_lines: portrait mobile Summit miss wraps .lastline to 2 lines without crowding Roll, while choose/landscape/desktop keep their clamps',
    viewports: ['mobile', 'desktop'],
    async run(t) {
      if (t.viewport === 'desktop') {
        await t.page.setViewportSize({ width: 1280, height: 800 });
        await triggerSummitMissRecovery(t, { seenCoach: true, theme: 'light', tickets: 6 });
        const d = await inspectLastline(t);
        t.equal(d.display, 'none', 'desktop keeps .lastline hidden beside full log (S2-06)');
        return;
      }

      // 1) 320x568 and 390x844 portrait mobile after Summit miss (Day and Night).
      for (const [w, h, theme, tag] of [
        [320, 568, 'light', '320-light'],
        [320, 568, 'dark', '320-dark'],
        [390, 844, 'light', '390-light'],
      ]) {
        await t.page.setViewportSize({ width: w, height: h });
        const st = await triggerSummitMissRecovery(t, { seenCoach: true, theme, tickets: 6 });
        t.equal(st.trail.players[0].node, 6, `${tag}: returned to Grand Promenade trailhead (node 6)`);
        t.equal(st.trail.players[0].tickets, 5, `${tag}: lost 1 ticket on Summit miss (6 -> 5)`);
        t.equal(st.trail.players[0].stamps.length, 4, `${tag}: kept all 4 stamps`);

        const m = await inspectLastline(t);
        t.log(`${tag} recovery: ` + JSON.stringify({
          clamp: m.clamp,
          lineHeight: m.lineHeight,
          height: m.lastline?.height,
          scrollH: m.scrollH,
          linesApprox: m.linesApprox,
          stageH: m.stage?.height,
          rollBot: m.roll?.bottom,
          text: m.text,
        }));

        t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
        t.expect(m.stage && m.stage.height >= 180, `${tag}: board canvas height >= 180px (got ${m.stage?.height?.toFixed(1)})`);
        t.expect(/Grand Promenade trailhead/i.test(m.text) && /8 movement points/i.test(m.text), `${tag}: .lastline carries full Summit recovery log: ${m.text}`);
        t.equal(m.clamp, '2', `${tag}: resting roll .lastline allows 2 lines (-webkit-line-clamp: 2, got ${m.clamp})`);
        t.expect(m.linesApprox >= 1.75 && m.linesApprox <= 2.25,
          `${tag}: Summit recovery .lastline renders 2 full wrapped lines (height=${m.lastline?.height?.toFixed(1)}, lineH=${m.lineHeight.toFixed(1)}, ratio=${m.linesApprox})`);
        t.expect(m.turn && m.lastline && m.lastline.top >= m.turn.bottom - 1 && !overlap(m.turn, m.lastline),
          `${tag}: .lastline clears turn header without overlap`);
        t.expect(m.roll && m.roll.height >= 44 && m.roll.top >= m.lastline.bottom - 1 && m.roll.bottom <= h && !overlap(m.lastline, m.roll),
          `${tag}: Roll button >= 44px clears 2-line .lastline and stays inside ${h}px (roll=${m.roll?.top?.toFixed(1)}..${m.roll?.bottom?.toFixed(1)})`);
        await maybeShot(t, `recovery-${tag}`);
      }

      // 2) Portrait 320x568 with newcomer tips still active (seenCoach: false -> COACH[3] on recovery roll):
      //    .lastline still allows 2 lines AND Roll + COACH[3] stay inside 568px with zero overlap.
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.game('act', 'ui', 'coach-replay');
      await triggerSummitMissRecovery(t, { seenCoach: false, theme: 'light', tickets: 6 });
      const mCoach = await inspectLastline(t);
      t.equal(mCoach.clamp, '2', '320 recovery with active tip still allows 2-line .lastline');
      t.expect(mCoach.linesApprox >= 1.75 && mCoach.linesApprox <= 2.25,
        `320 recovery with active tip wraps to 2 lines (ratio=${mCoach.linesApprox})`);
      t.expect(mCoach.roll && mCoach.roll.bottom <= 568 && !overlap(mCoach.lastline, mCoach.roll),
        '320 recovery with active tip keeps Roll uncrowded inside 568px');
      if (mCoach.coach) {
        t.expect(mCoach.coach.bottom <= 568 && !overlap(mCoach.coach, mCoach.roll),
          `320 recovery keeps active tip inside 568px (bottom=${mCoach.coach.bottom.toFixed(1)})`);
      }

      // 3) Choose phase (.rolled) on 320x568 with COACH[1] retains 1-line clamp so CD-WF6-22 holds.
      await t.game('act', 'ui', 'coach-replay');
      await soloGame(t, {
        seed: 709,
        target: 6,
        players: [SCOUT],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, theme: 'light' },
      });
      await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await t.game('act', 'roll', 4);
      await phase(t, 'choose');
      await t.waitForStable(4000);
      const mChoose = await inspectLastline(t);
      t.equal(mChoose.lastline, null, '320 human choose suppresses redundant roll .lastline (W6-S2-05)');
      t.equal(mChoose.coachId, 'move', '320 choose phase has COACH[1] active');
      t.expect(mChoose.coach && mChoose.coach.bottom <= 568 && !overlap(mChoose.coach, mChoose.dests),
        `320 choose phase keeps COACH[1] <= 568px (bottom=${mChoose.coach?.bottom?.toFixed(1)})`);
      t.expect(mChoose.stage && mChoose.stage.height >= 180, '320 choose phase keeps #stage >= 180px');

      // 4) Compact landscape (568x320) retains 1-line clamp for tight side-panel layout.
      await t.page.setViewportSize({ width: 568, height: 320 });
      await triggerSummitMissRecovery(t, { seenCoach: true, theme: 'light', tickets: 6 });
      const mLand = await inspectLastline(t);
      t.equal(mLand.clamp, '1', 'compact landscape 568x320 retains 1-line .lastline clamp');
      t.equal(mLand.overflowX, false, 'compact landscape 568x320 zero horizontal overflow');
    },
  },
];
