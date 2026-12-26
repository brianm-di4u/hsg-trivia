// WF-7 Wave 7 Batch W7-B03 regression tests for W6-S5-02 (merged W6-S4-04, W6-S2-07):
// 1. Portrait mobile (320x568, 390x844) & desktop (1280x800) docked .map-list sheets (.trolley-list,
//    .warp-list), #scene-settings, #scene-setup, and unanswered #modal.dock .qcard show visible
//    "More below ↓" overflow cues that clear at scroll bottom with zero horizontal overflow.
// 2. .trolley-list pins .mfoot sticky so Cancel is never bottom-clipped on portrait mobile.
// 3. Narrow Setup keeps .setup-card > .row sticky (CD-WF6-23) and shows a live compact plan summary
//    ('6 stamps · Adaptive') near the sticky action bar.
// 4. Unanswered mobile #modal.dock .qcard shows bottom fade + "More below ↓" without adding .mfoot
//    or shrinking answers (honoring CD-WF6-16 and LEGACY-CD-WF6-06).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, moveTo, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B03_SHOT_DIR || '';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S5-02 overflow_cues_on_trolley_warp_settings_and_unanswered_dock & mobile_map_list_and_setup_scroll_cues: sticky Trolley Cancel, Warp/Settings/Setup scroll cues, and narrow Setup plan summary',
    viewports: ['mobile', 'desktop'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });

        // --- A. Trolley picker (.trolley-list): sticky Cancel + overflow cue ---
        await soloGame(t, { seed: 721, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' } });
        await t.game('setState', { trail: { players: [{ node: 0, tickets: 5 }] } });
        await page.locator('#panel [data-act="trolley-open"]').click();
        await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, `${tag} trolley open`);
        await t.waitForStable(2000);

        const trTop = await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          const card = document.querySelector('#modal .trolley-list');
          const foot = card?.querySelector('.mfoot');
          const cancel = foot?.querySelector('[data-act="close-modal"]');
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            overflowY: sheet ? sheet.scrollHeight - sheet.clientHeight : 0,
            hasMore: !!card?.classList.contains('has-more'),
            footPos: foot ? getComputedStyle(foot).position : '',
            cue: foot ? getComputedStyle(foot, '::before').content : 'none',
            cancel: cancel?.getBoundingClientRect().toJSON() || null,
            sheet: sheet?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.equal(trTop.overflowX, false, `${tag} trolley: zero horizontal overflow`);
        t.equal(trTop.footPos, 'sticky', `${tag} trolley: .mfoot is sticky`);
        t.expect(trTop.cancel && trTop.cancel.height >= 44 && trTop.cancel.top >= 0 && trTop.cancel.bottom <= h + 0.5,
          `${tag} trolley: Cancel sits unclipped inside viewport (bottom=${trTop.cancel?.bottom?.toFixed(1)} <= ${h})`);
        if (trTop.overflowY > 2) {
          t.equal(trTop.hasMore, true, `${tag} trolley: overflowing .trolley-list carries .has-more`);
          t.expect(trTop.cue.includes('More below'), `${tag} trolley: .mfoot::before renders "More below ↓" (${trTop.cue})`);
          if (tag === '320' || tag === '390') await maybeShot(t, `w7b03-s502-trolley-${tag}-top`);
          await page.evaluate(() => { const s = document.querySelector('#modal .sheet'); s.scrollTop = s.scrollHeight; });
          await page.waitForFunction(() => !document.querySelector('#modal .trolley-list')?.classList.contains('has-more'), null, { timeout: 2000 });
          const trBot = await page.evaluate(() => ({
            hasMore: !!document.querySelector('#modal .trolley-list')?.classList.contains('has-more'),
            cue: getComputedStyle(document.querySelector('#modal .trolley-list .mfoot'), '::before').content,
          }));
          t.equal(trBot.hasMore, false, `${tag} trolley: .has-more clears at scroll bottom`);
          t.equal(trBot.cue, 'none', `${tag} trolley: cue disappears at scroll bottom`);
        }
        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.modal === null, 3000, `${tag} trolley closed`);

        // --- B. Time Warp picker (.warp-list with all 8 landmarks): overflow cue on mobile & desktop ---
        const allLms = Object.values((await t.state()).board.landmarks);
        await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: allLms } } });
        await phase(t, 'warp');
        await t.waitForStable(2000);

        const wpTop = await page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          const card = document.querySelector('#modal .warp-list');
          const csAfter = card ? getComputedStyle(card, '::after') : null;
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            overflowY: sheet ? sheet.scrollHeight - sheet.clientHeight : 0,
            hasMore: !!card?.classList.contains('has-more'),
            cue: csAfter?.content || 'none',
            cuePe: csAfter?.pointerEvents || '',
          };
        });
        t.equal(wpTop.overflowX, false, `${tag} warp: zero horizontal overflow`);
        t.expect(wpTop.overflowY > 2, `${tag} warp: 8-landmark list overflows sheet (overflowY=${wpTop.overflowY})`);
        t.equal(wpTop.hasMore, true, `${tag} warp: overflowing .warp-list carries .has-more`);
        t.expect(wpTop.cue.includes('More below'), `${tag} warp: renders "More below ↓" cue (${wpTop.cue})`);
        t.equal(wpTop.cuePe, 'none', `${tag} warp: cue is pointer-transparent`);
        if (tag === '320' || tag === 'desktop') await maybeShot(t, `w7b03-s502-warp-${tag}-top`);

        await page.evaluate(() => { const s = document.querySelector('#modal .sheet'); s.scrollTop = s.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#modal .warp-list')?.classList.contains('has-more'), null, { timeout: 2000 });
        const wpBot = await page.evaluate(() => ({
          hasMore: !!document.querySelector('#modal .warp-list')?.classList.contains('has-more'),
          cue: getComputedStyle(document.querySelector('#modal .warp-list'), '::after').content,
        }));
        t.equal(wpBot.hasMore, false, `${tag} warp: .has-more clears at scroll bottom`);
        t.equal(wpBot.cue, 'none', `${tag} warp: cue disappears at scroll bottom`);

        // --- C. Settings scene (#scene-settings / .settings-card): overflow cue ---
        await t.game('scene', 'settings');
        await waitFor(t, (s) => s.scene === 'settings', 3000, `${tag} settings`);
        await t.waitForStable(2000);

        const setTop = await page.evaluate(() => {
          const pg = document.querySelector('#scene-settings');
          const card = pg?.querySelector('.settings-card');
          const csAfter = card ? getComputedStyle(card, '::after') : null;
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            overflowY: pg ? pg.scrollHeight - pg.clientHeight : 0,
            pgHasMore: !!pg?.classList.contains('has-more'),
            cardHasMore: !!card?.classList.contains('has-more'),
            cue: csAfter?.content || 'none',
            cuePe: csAfter?.pointerEvents || '',
          };
        });
        t.equal(setTop.overflowX, false, `${tag} settings: zero horizontal overflow`);
        t.expect(setTop.overflowY > 2, `${tag} settings: page overflows vertically (${setTop.overflowY})`);
        t.equal(setTop.pgHasMore, true, `${tag} settings: #scene-settings carries .has-more`);
        t.equal(setTop.cardHasMore, true, `${tag} settings: .settings-card carries .has-more`);
        t.expect(setTop.cue.includes('More below'), `${tag} settings: renders "More below ↓" cue (${setTop.cue})`);
        t.equal(setTop.cuePe, 'none', `${tag} settings: cue is pointer-transparent`);
        if (tag === '320') await maybeShot(t, 'w7b03-s502-settings-320-top');

        await page.evaluate(() => { const p = document.querySelector('#scene-settings'); p.scrollTop = p.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#scene-settings .settings-card')?.classList.contains('has-more'), null, { timeout: 2000 });
        const setBot = await page.evaluate(() => {
          const pg = document.querySelector('#scene-settings');
          const card = pg?.querySelector('.settings-card');
          const done = card?.querySelector('[data-act="back"]');
          return {
            pgHasMore: !!pg?.classList.contains('has-more'),
            cardHasMore: !!card?.classList.contains('has-more'),
            cue: getComputedStyle(card, '::after').content,
            done: done?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.equal(setBot.pgHasMore, false, `${tag} settings: #scene-settings clears .has-more at bottom`);
        t.equal(setBot.cardHasMore, false, `${tag} settings: .settings-card clears .has-more at bottom`);
        t.equal(setBot.cue, 'none', `${tag} settings: cue disappears at bottom`);
        t.expect(setBot.done && setBot.done.height >= 44 && setBot.done.bottom <= h + 1, `${tag} settings: Done visible at bottom`);

        // --- D. Setup scene (#scene-setup / .setup-card): sticky footer, overflow cue, narrow plan summary ---
        if (mobile) {
          await t.game('scene', 'setup');
          await waitFor(t, (s) => s.scene === 'setup', 3000, `${tag} setup`);
          await t.waitForStable(2000);

          const suTop = await page.evaluate(() => {
            const pg = document.querySelector('#scene-setup');
            const card = pg?.querySelector('.setup-card');
            const row = card?.querySelector(':scope > .row');
            const plan = row?.querySelector('.setup-plan');
            const more = row?.querySelector('.scroll-more');
            const moreCS = more ? getComputedStyle(more) : null;
            const planCS = plan ? getComputedStyle(plan) : null;
            const start = row?.querySelector('[data-key="start-trail:"]');
            return {
              overflowX: document.documentElement.scrollWidth > innerWidth + 1,
              overflowY: pg ? pg.scrollHeight - pg.clientHeight : 0,
              rowPos: row ? getComputedStyle(row).position : '',
              hasMore: !!card?.classList.contains('has-more'),
              planVisible: !!plan && planCS.display !== 'none' && plan.getBoundingClientRect().height > 0,
              planText: plan?.textContent?.trim() || '',
              moreVisible: !!more && moreCS.display !== 'none' && moreCS.visibility !== 'hidden' && more.getBoundingClientRect().height > 0,
              moreText: more?.textContent?.trim() || '',
              start: start?.getBoundingClientRect().toJSON() || null,
            };
          });
          t.equal(suTop.overflowX, false, `${tag} setup: zero horizontal overflow`);
          t.equal(suTop.rowPos, 'sticky', `${tag} setup: .setup-card > .row remains sticky (CD-WF6-23)`);
          t.expect(suTop.start && suTop.start.height >= 44 && suTop.start.bottom <= h + 0.5, `${tag} setup: Start sits unclipped inside viewport`);
          t.equal(suTop.planVisible, true, `${tag} setup: narrow active-plan summary visible near sticky footer`);
          t.equal(suTop.planText, '6 stamps · Adaptive', `${tag} setup: initial plan summary reads "6 stamps · Adaptive"`);
          if (suTop.overflowY > 2) {
            t.equal(suTop.hasMore, true, `${tag} setup: overflowing .setup-card carries .has-more`);
            t.equal(suTop.moreVisible, true, `${tag} setup: visible "More below ↓" cue renders`);
            t.equal(suTop.moreText, 'More below ↓', `${tag} setup: cue text reads "More below ↓"`);
            if (tag === '320') await maybeShot(t, 'w7b03-s502-setup-320-top');
          }

          // Scroll to bottom -> cue clears, then change target=4 and qdiff=expert -> plan summary updates live.
          await page.evaluate(() => { const p = document.querySelector('#scene-setup'); p.scrollTop = p.scrollHeight; });
          await page.waitForFunction(() => !document.querySelector('#scene-setup .setup-card')?.classList.contains('has-more'), null, { timeout: 2000 });
          const suBot = await page.evaluate(() => {
            const card = document.querySelector('#scene-setup .setup-card');
            const more = card?.querySelector('.scroll-more');
            return {
              hasMore: !!card?.classList.contains('has-more'),
              moreVisible: !!more && getComputedStyle(more).display !== 'none' && more.getBoundingClientRect().height > 0,
            };
          });
          t.equal(suBot.hasMore, false, `${tag} setup: .has-more clears at scroll bottom`);
          t.equal(suBot.moreVisible, false, `${tag} setup: "More below ↓" hides at scroll bottom`);

          await page.locator('#scene-setup [data-key="target4"]').click();
          await page.locator('#scene-setup [data-key="qdiff-expert"]').click();
          const updatedPlan = await page.locator('#scene-setup .setup-plan').innerText();
          t.equal(updatedPlan.trim(), '4 stamps · Expert', `${tag} setup: plan summary updates live to "4 stamps · Expert"`);
          // Reset setup choices for next viewport loop.
          await page.locator('#scene-setup [data-key="target6"]').click();
          await page.locator('#scene-setup [data-key="qdiff-adaptive"]').click();
        }
      }
    },
  },
  {
    name: 'W6-S5-02 mobile-unanswered-qcard-scroll-cue: 320x568 unanswered Trail landmark question with newcomer .coach shows fade + "More below ↓" without .mfoot (CD-WF6-16) and clears at bottom',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });

      for (const theme of ['light', 'dark']) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 722,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 30, textScale: 1, theme },
        });
        // Advance COACH[0] -> COACH[1] -> COACH[2] ('answer') naturally on landmark node 5.
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await moveTo(t, 4, 1, 5);
        await phase(t, 'question');
        await t.waitForStable(2000);

        const qTop = await page.evaluate(() => {
          const dock = document.querySelector('#modal.dock');
          const sheet = dock?.querySelector('.sheet');
          const card = dock?.querySelector('.qcard');
          const mfoot = dock?.querySelector('.mfoot');
          const coach = card?.querySelector('.coach');
          const csSheet = sheet ? getComputedStyle(sheet) : null;
          const csAfter = sheet ? getComputedStyle(sheet, '::after') : null;
          const csCard = card ? getComputedStyle(card) : null;
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
            dockH: dock?.getBoundingClientRect().height || 0,
            hasMfoot: !!mfoot,
            hasCoach: !!coach,
            sheetOverflowY: csSheet?.overflowY || '',
            cardOverflowY: card ? card.scrollHeight - card.clientHeight : 0,
            hasMore: !!card?.classList.contains('has-more'),
            bgAttach: csCard?.backgroundAttachment || '',
            cue: csAfter?.content || 'none',
            cuePe: csAfter?.pointerEvents || '',
          };
        });
        t.equal(qTop.overflowX, false, `${theme} 320 unanswered dock: zero horizontal overflow`);
        t.equal(qTop.hasMfoot, false, `${theme} 320 unanswered dock: no sticky .mfoot (CD-WF6-16)`);
        t.expect(qTop.dockH <= 568 * 0.5 + 1.5, `${theme} 320 unanswered dock: stays <= 50dvh (${qTop.dockH.toFixed(1)}, LEGACY-CD-WF6-06)`);
        t.equal(qTop.sheetOverflowY, 'visible', `${theme} 320 unanswered dock: .qcard is sole scroll surface (no nested scroll trap)`);
        t.expect(qTop.cardOverflowY > 2, `${theme} 320 unanswered dock: card overflows vertically (${qTop.cardOverflowY})`);
        t.equal(qTop.hasMore, true, `${theme} 320 unanswered dock: .qcard carries .has-more`);
        t.expect(qTop.bgAttach.includes('local') && qTop.bgAttach.includes('scroll'), `${theme} 320 unanswered dock: preserves CSS bottom fade (${qTop.bgAttach})`);
        t.expect(qTop.cue.includes('More below'), `${theme} 320 unanswered dock: renders "More below ↓" cue (${qTop.cue})`);
        t.equal(qTop.cuePe, 'none', `${theme} 320 unanswered dock: cue is pointer-transparent`);
        await maybeShot(t, `w7b03-s502-qcard-320-${theme}-top`);

        await page.evaluate(() => { const c = document.querySelector('#modal.dock .qcard'); c.scrollTop = c.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('#modal.dock .qcard')?.classList.contains('has-more'), null, { timeout: 2000 });
        const qBot = await page.evaluate(() => {
          const sheet = document.querySelector('#modal.dock .sheet');
          const card = document.querySelector('#modal.dock .qcard');
          return {
            hasMore: !!card?.classList.contains('has-more'),
            cue: getComputedStyle(sheet, '::after').content,
          };
        });
        t.equal(qBot.hasMore, false, `${theme} 320 unanswered dock: .has-more clears at scroll bottom`);
        t.equal(qBot.cue, 'none', `${theme} 320 unanswered dock: "More below ↓" clears at scroll bottom`);
        if (theme === 'light') await maybeShot(t, 'w7b03-s502-qcard-320-light-bottom');
      }
    },
  },
];
