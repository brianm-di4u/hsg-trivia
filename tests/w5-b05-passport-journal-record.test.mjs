// WF-7 Wave 5 Batch W5-B05 regression test for W6-S2-03 (merged W6-S1-05):
// In-game Passport exposes collapsed-by-default journal facts strictly for human travelers
// with unlocked G.save.data.journal[d.key] pages (never from raw p.stamps or on AI turns,
// honoring LEGACY-CD-WF0-08 & CD-WF6-17), preserves Trail Record notice and focus/turn state,
// and Trail Record top jump links scroll directly to Journal / Achievements / Covers while
// keeping Trail only as the default accuracy view (CD-WF0-16).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S2-03 human-only inline Passport journal facts (no AI/stamp leakage) and Trail Record jump links on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      if (mobile) await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, {
        seed: 505,
        target: 6,
        players: [H1, { kind: 'ai', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false },
      });

      // Human earns Quapaw Baths stamp (node 5 -> unlocks Bathhouse Row journal page in G.save.data.journal).
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');

      // Return to human's turn, add an unjournaled stamp ('Sports') to human p.stamps and give AI stamps
      // ('Food & Culture' + 'Places & Landmarks') to verify strict LEGACY-CD-WF0-08 & CD-WF6-17 gating.
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 5, stamps: ['Places & Landmarks', 'Sports'] },
            { node: 0, stamps: ['Food & Culture', 'Places & Landmarks'] },
          ],
        },
      });
      await phase(t, 'roll');
      const trailBefore = (await t.state()).trail;

      // Focus Passport opener and open Passport (P on desktop, tap on mobile).
      const ppBtn = t.page.locator('#panel [data-act="passport"]');
      await ppBtn.evaluate((b) => { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); });
      if (mobile) await ppBtn.tap();
      else await t.page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'human passport open');

      // Only Bathhouse Row ('row') is unlocked in G.save.data.journal — never Sports (raw p.stamps) or others.
      const btns = await t.page.locator('#modal .passport .jfacts-btn').evaluateAll((els) => els.map((e) => ({
        arg: e.dataset.arg,
        expanded: e.getAttribute('aria-expanded'),
        text: e.textContent.trim(),
        h: e.getBoundingClientRect().height,
      })));
      t.equal(btns.length, 1, 'only 1 unlocked journal disclosure button in human Passport (no stamp backfill)');
      t.equal(btns[0].arg, 'row', 'unlocked disclosure belongs to Bathhouse Row');
      t.equal(btns[0].expanded, 'false', 'inline journal disclosure starts collapsed');
      t.equal(btns[0].text, 'Show 5 facts', 'button says Show 5 facts');
      t.expect(btns[0].h >= 44, `disclosure button >= 44px (${btns[0].h.toFixed(1)}px)`);

      const ppNotice = await t.page.locator('#modal .passport .pp-journal').innerText();
      t.expect(ppNotice.includes('1 earned page') && ppNotice.includes('Passport journal') && ppNotice.includes('Trail Record'),
        'preserves Trail Record journal notice: ' + ppNotice);

      // Expand Bathhouse Row facts inline inside Passport without leaving the game.
      const toggle = t.page.locator('#modal .passport [data-act="journal-facts"][data-arg="row"]');
      if (mobile) await toggle.tap(); else await toggle.click();
      await t.page.locator('#modal .passport #jfacts-row').waitFor({ timeout: 3000 });
      const expandedInfo = await t.page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        const list = document.querySelector('#modal .passport #jfacts-row');
        const btn = document.querySelector('#modal .passport [data-act="journal-facts"][data-arg="row"]');
        return {
          facts: list.querySelectorAll('li').length,
          sources: list.querySelectorAll('.src').length,
          expanded: btn.getAttribute('aria-expanded'),
          btnText: btn.textContent.trim(),
          focusKey: document.activeElement?.dataset?.key || '',
          overflowX: sheet.scrollWidth - sheet.clientWidth,
        };
      });
      t.equal(expandedInfo.facts, 5, '5 approved Bathhouse Row facts expanded inline');
      t.equal(expandedInfo.sources, 5, 'all 5 Bathhouse Row facts include Source attributions');
      t.equal(expandedInfo.expanded, 'true', 'aria-expanded becomes true');
      t.equal(expandedInfo.btnText, 'Hide 5 facts', 'button label toggles to Hide 5 facts');
      t.equal(expandedInfo.focusKey, 'jfacts-row', 'focus remains on disclosure toggle after expand');
      t.expect(expandedInfo.overflowX <= 1, `no horizontal overflow in expanded Passport (${expandedInfo.overflowX}px)`);
      await maybeShot(t, 'w5b05-s203-passport-open');

      // Collapse facts again, then close Passport (Esc on desktop, Close tap on mobile).
      if (mobile) await toggle.tap(); else await toggle.click();
      await waitFor(t, () => true, 50);
      t.equal(await t.page.locator('#modal .passport #jfacts-row').count(), 0, 'facts collapse cleanly');
      if (mobile) await t.page.locator('#modal .passport [data-act="close-modal"]').tap();
      else {
        await waitFor(t, (s) => s.ui.keyGuard === 0, 2000, 'keyGuard clear');
        await t.page.keyboard.press('Escape');
      }
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'human passport closed');
      const afterClose = await t.state();
      t.equal(afterClose.scene, 'game', 'closing Passport stays in active game');
      t.equal(afterClose.trail, trailBefore, 'opening/expanding/closing Passport leaves turn state untouched');
      t.expect(/^passport:/.test(afterClose.ui.focus), 'focus returns to Passport opener on close: ' + afterClose.ui.focus);

      // AI turn: Passport MUST NEVER expose any journal disclosures or human journal pages (CD-WF6-17).
      await t.game('setState', { trail: { turn: 1, phase: 'roll' } });
      await t.game('act', 'stopAI');
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'AI passport open');
      const aiPassport = await t.page.evaluate(() => ({
        title: document.querySelector('#modal .passport #mtitle')?.textContent?.trim() || '',
        factBtns: document.querySelectorAll('#modal .passport .jfacts-btn').length,
        factLists: document.querySelectorAll('#modal .passport .jfacts').length,
        journalNotice: document.querySelectorAll('#modal .passport .pp-journal').length,
      }));
      t.expect(/Miss Promenade/.test(aiPassport.title), 'AI passport displays AI traveler: ' + aiPassport.title);
      t.equal(aiPassport.factBtns, 0, 'CD-WF6-17: AI passport exposes 0 journal disclosure buttons');
      t.equal(aiPassport.factLists, 0, 'CD-WF6-17: AI passport exposes 0 journal fact lists');
      t.equal(aiPassport.journalNotice, 0, 'CD-WF6-17: AI passport omits human journal page notice');
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'AI passport closed');

      // Trail Record from Title: top jump links scroll directly to Journal / Achievements / Covers & keep Trail only default.
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title', 3000, 'title scene');
      const recBtn = t.page.locator('#scene-title [data-act="goto"][data-arg="record"]');
      if (mobile) await recBtn.tap(); else await recBtn.click();
      await waitFor(t, (s) => s.scene === 'record', 3000, 'record scene');

      const recInit = await t.page.evaluate(() => {
        const jumps = [...document.querySelectorAll('#scene-record .rec-jump [data-act="record-jump"]')];
        const trailOnly = document.querySelector('#scene-record [data-act="accuracy"][data-arg="trail"]');
        const allModes = document.querySelector('#scene-record [data-act="accuracy"][data-arg="all"]');
        return {
          jumpArgs: jumps.map((b) => b.dataset.arg),
          minH: Math.min(...jumps.map((b) => b.getBoundingClientRect().height)),
          trailPressed: trailOnly?.getAttribute('aria-pressed'),
          allPressed: allModes?.getAttribute('aria-pressed'),
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      t.equal(recInit.jumpArgs, ['rec-accuracy', 'rec-journal', 'rec-ach', 'rec-titles', 'rec-covers'], 'Trail Record top jump strip lists Accuracy, Journal, Achievements, Titles, Covers');
      t.expect(recInit.minH >= 44, `all Trail Record jump links >= 44px (${recInit.minH.toFixed(1)}px)`);
      t.equal(recInit.trailPressed, 'true', 'CD-WF0-16: Trail only remains default accuracy scope');
      t.equal(recInit.allPressed, 'false', 'CD-WF0-16: All modes is not initially selected');
      t.equal(recInit.overflowX, false, 'zero horizontal overflow on Trail Record with jump strip');

      for (const targetId of ['rec-journal', 'rec-ach', 'rec-titles', 'rec-covers']) {
        await t.page.evaluate(() => { document.querySelector('#scene-record').scrollTop = 0; });
        const jumpBtn = t.page.locator(`#scene-record [data-act="record-jump"][data-arg="${targetId}"]`);
        if (mobile) await jumpBtn.tap(); else await jumpBtn.click();
        await t.page.waitForTimeout(80);
        const jumped = await t.page.evaluate((id) => {
          const page = document.querySelector('#scene-record');
          const el = document.getElementById(id);
          const pr = page.getBoundingClientRect();
          const er = el.getBoundingClientRect();
          return {
            scrollTop: page.scrollTop,
            inView: er.top >= pr.top - 2 && er.top < pr.bottom,
            focusedId: document.activeElement?.id || '',
            hash: location.hash,
          };
        }, targetId);
        t.expect(jumped.scrollTop > 0 && jumped.inView, `jump to ${targetId} scrolls section into view (scrollTop=${jumped.scrollTop})`);
        t.equal(jumped.focusedId, targetId, `jump to ${targetId} focuses section heading for keyboard/SR users`);
        t.equal(jumped.hash, '', `jump to ${targetId} does not pollute location.hash`);
        if (targetId === 'rec-journal') await maybeShot(t, 'w5b05-s203-record-journal');
      }
    },
  },
];
