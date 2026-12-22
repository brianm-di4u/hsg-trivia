// WF-7 Wave 5 Batch W5-B06 regression test for W6-S2-07:
// Across 320x568, 375x667, and 390x844 portrait mobile viewports:
// 1. Plan your trip (Setup, default 2 seats) pins Start the trip (start-trail:) >= 44px and
//    100% inside the initial viewport height (rect.bottom <= innerHeight) at scrollTop === 0.
// 2. An active timed Trail Game landmark question with >= 2 tickets displays timer, ans0..ans3,
//    and lifeline: all >= 44px tall and 100% inside the initial viewport height at scrollTop === 0
//    without expanding #modal.dock past 50dvh (LEGACY-CD-WF6-06) or adding an unanswered .mfoot (CD-WF6-16).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B06_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

const VIEWPORTS = [
  { width: 320, height: 568, tag: '320x568' },
  { width: 375, height: 667, tag: '375x667' },
  { width: 390, height: 844, tag: '390x844' },
];

export const tests = [
  {
    name: 'W6-S2-07 mobile_setup_and_lifeline_above_fold: 320x568, 375x667, and 390x844 keep Setup Start and timed landmark timer/ans0..ans3/lifeline inside initial viewport without expanding 50dvh dock',
    viewports: ['mobile'],
    async run(t) {
      for (const vp of VIEWPORTS) {
        await t.page.setViewportSize({ width: vp.width, height: vp.height });
        await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1 } });

        // 1. Open Plan your trip (default 2 seats) and measure at scrollTop === 0.
        await t.game('scene', 'setup');
        await waitFor(t, (s) => s.scene === 'setup', 3000, `${vp.tag} setup scene`);
        await t.waitForStable(2000);

        const setupBox = await t.page.evaluate(() => {
          const page = document.querySelector('#scene-setup');
          const row = document.querySelector('#scene-setup .setup-card > .row');
          const start = document.querySelector('#scene-setup [data-key="start-trail:"]');
          const back = document.querySelector('#scene-setup [data-act="goto"]');
          const seats = document.querySelectorAll('#scene-setup .seat').length;
          return {
            vh: innerHeight,
            vw: innerWidth,
            scrollTop: page?.scrollTop ?? -1,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            seats,
            rowPos: row ? getComputedStyle(row).position : '',
            start: start?.getBoundingClientRect().toJSON() || null,
            back: back?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.log(`${vp.tag} setup: ` + JSON.stringify(setupBox));
        t.equal(setupBox.scrollTop, 0, `${vp.tag} setup starts at scrollTop 0`);
        t.equal(setupBox.seats, 2, `${vp.tag} default setup has 2 seats`);
        t.equal(setupBox.overflowX, false, `${vp.tag} setup has zero horizontal overflow`);
        t.equal(setupBox.rowPos, 'sticky', `${vp.tag} .setup-card > .row is sticky`);
        t.expect(setupBox.start && setupBox.start.height >= 44 && setupBox.start.width >= 44, `${vp.tag} start-trail: >= 44px`);
        t.expect(setupBox.start && setupBox.start.top >= 0 && setupBox.start.bottom <= vp.height + 0.5,
          `${vp.tag} start-trail: 100% inside initial viewport (bottom=${setupBox.start?.bottom?.toFixed(1)} <= ${vp.height})`);
        t.expect(setupBox.back && setupBox.back.height >= 44 && setupBox.back.bottom <= vp.height + 0.5,
          `${vp.tag} setup Back button >= 44px and inside viewport`);
        if (vp.tag === '320x568') await maybeShot(t, 'w5b06-s207-setup-320');

        // 2. Open an active timed Trail Game landmark question with >= 2 tickets (natural seed 297 -> hs-0069).
        await soloGame(t, { seed: 297, target: 4, settings: { seenCoach: true, timer: 30, textScale: 1, motion: 'reduced', sound: false } });
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await t.waitForStable(2000);

        const qBox = await t.page.evaluate(() => {
          const dock = document.querySelector('#modal.dock');
          const card = document.querySelector('#modal.dock .qcard');
          const mfoot = document.querySelector('#modal.dock .mfoot');
          const r = (sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() || null;
          const ans = [0, 1, 2, 3].map((i) => r(`#modal.dock [data-key="ans${i}"]`));
          return {
            vh: innerHeight,
            vw: innerWidth,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
            scrollTop: card?.scrollTop ?? -1,
            dock: dock?.getBoundingClientRect().toJSON() || null,
            card: card?.getBoundingClientRect().toJSON() || null,
            hasUnansweredMfoot: !!mfoot,
            timer: r('#modal.dock .timer'),
            ans,
            lifeline: r('#modal.dock [data-key="lifeline:"]'),
          };
        });
        t.log(`${vp.tag} landmark: ` + JSON.stringify(qBox));
        t.equal(qBox.scrollTop, 0, `${vp.tag} landmark qcard starts at scrollTop 0`);
        t.equal(qBox.overflowX, false, `${vp.tag} landmark qcard has zero horizontal overflow`);
        t.equal(qBox.hasUnansweredMfoot, false, `${vp.tag} unanswered question has NO sticky .mfoot (CD-WF6-16)`);
        t.expect(qBox.dock && qBox.dock.height <= vp.height * 0.5 + 1.5,
          `${vp.tag} #modal.dock stays <= 50dvh (${qBox.dock?.height?.toFixed(1)} <= ${(vp.height * 0.5).toFixed(1)}, LEGACY-CD-WF6-06)`);
        t.expect(qBox.timer && qBox.timer.top >= qBox.dock.top - 1 && qBox.timer.bottom <= vp.height + 0.5,
          `${vp.tag} timer visible inside dock`);
        for (let i = 0; i < 4; i++) {
          const a = qBox.ans[i];
          t.expect(a && a.height >= 44 && a.width >= 44, `${vp.tag} ans${i} >= 44px`);
          t.expect(a && a.top >= qBox.timer.bottom - 1 && a.bottom <= Math.min(vp.height, qBox.card.bottom) + 0.5,
            `${vp.tag} ans${i} 100% inside viewport & card (bottom=${a?.bottom?.toFixed(1)} <= ${Math.min(vp.height, qBox.card.bottom).toFixed(1)})`);
        }
        t.expect(qBox.lifeline && qBox.lifeline.height >= 44 && qBox.lifeline.width >= 44, `${vp.tag} lifeline: >= 44px`);
        t.expect(qBox.lifeline && qBox.lifeline.top >= qBox.ans[3].bottom - 1 && qBox.lifeline.bottom <= Math.min(vp.height, qBox.card.bottom) + 0.5,
          `${vp.tag} lifeline: 100% inside initial viewport & card (bottom=${qBox.lifeline?.bottom?.toFixed(1)} <= ${Math.min(vp.height, qBox.card.bottom).toFixed(1)})`);
        if (vp.tag === '320x568' || vp.tag === '375x667') await maybeShot(t, `w5b06-s207-landmark-${vp.tag}`);
      }
    },
  },
];
