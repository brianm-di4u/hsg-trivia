// WF-7 Wave 9 Batch W9-B06 regression test for W6-S2-05 (CD-WF6-17, CD-WF6-26, LEGACY-CD-WF0-08):
// In-game Passport displays a compact traveler switcher (data-act="passport-who") when players.length > 1:
// - Defaults on open to Game.cur() (AI turn opens on AI with 0 human journal disclosures/locks/notice).
// - Switching to the human tab immediately shows human stamps, unlocked journal fact disclosures (strictly
//   gated on viewed.kind === 'human' && G.save.data.journal[d.key]), and lock hints; switching back to AI
//   immediately returns to 0 journal disclosures/lists even after expanding facts on the human tab.
// - Solo 1-player trips omit the switcher; live unanswered questions keep Passport blocked (CD-WF6-26).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B06_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectPassport(page) {
  return page.evaluate(() => {
    const sheet = document.querySelector('#modal .sheet');
    const card = sheet?.querySelector('.mcard.passport');
    const tabs = [...(card?.querySelectorAll('[data-act="passport-who"]') || [])].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        arg: b.dataset.arg,
        key: b.dataset.key,
        text: b.textContent.trim(),
        pressed: b.getAttribute('aria-pressed'),
        on: b.classList.contains('on'),
        w: +r.width.toFixed(1),
        h: +r.height.toFixed(1),
      };
    });
    return {
      overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
      title: card?.querySelector('#mtitle')?.textContent?.trim() || '',
      stats: card?.querySelector('.pp-stats')?.textContent?.trim() || '',
      firstDistrict: card?.querySelector('.stamps > li.stamp strong')?.textContent?.trim() || '',
      factBtns: [...(card?.querySelectorAll('.jfacts-btn') || [])].map((b) => b.dataset.arg),
      factLists: card?.querySelectorAll('.jfacts').length || 0,
      journalNotice: card?.querySelectorAll('.pp-journal').length || 0,
      lockHints: card?.querySelectorAll('.pp-lock').length || 0,
      hasJournalText: /journal page/i.test(card?.textContent || ''),
      focusKey: document.activeElement?.dataset?.key || '',
      tabs,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-05 passport_traveler_switcher_respects_ai_gate: AI-turn Passport defaults to AI (0 disclosures), switches cleanly to human (unlocked facts) and back to AI (0 disclosures), and omits switcher solo',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1280, height: 800 });

      await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));
      await soloGame(t, {
        seed: 605,
        target: 4,
        players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 20, theme: 'light', passScreen: false },
      });

      // Human earns Quapaw Baths stamp (node 5 -> unlocks G.save.data.journal.row).
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');

      // Pause on AI turn (turn 1, roll) with AI holding stamps & human holding an unjournaled stamp ('Sports').
      await t.game('setState', {
        trail: {
          turn: 1,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 5, stamps: ['Places & Landmarks', 'Sports'], tickets: 5 },
            { node: 21, stamps: ['History', 'Places & Landmarks'], tickets: 4 },
          ],
        },
      });
      await t.game('act', 'stopAI');
      await phase(t, 'roll');

      // Open Passport on AI turn -> MUST default to AI traveler with 0 journal disclosures (CD-WF6-17).
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'AI-turn passport open');
      await settle(page);

      const ai0 = await inspectPassport(page);
      t.log(`${t.viewport} AI-turn initial Passport: ` + JSON.stringify(ai0));
      t.equal(ai0.overflowX, false, 'AI tab: zero horizontal overflow');
      t.expect(/Miss Promenade/.test(ai0.title), 'defaults on open to Game.cur() (AI): ' + ai0.title);
      t.equal(ai0.tabs.length, 2, '2-player trip renders 2 traveler switcher tabs');
      t.expect(ai0.tabs.every((x) => x.h >= 44 && x.w >= 44), `all switcher tabs >= 44x44px (${JSON.stringify(ai0.tabs)})`);
      t.equal(ai0.tabs[0].pressed, 'false', 'human tab initially unselected');
      t.equal(ai0.tabs[1].pressed, 'true', 'AI tab initially selected');
      t.equal(ai0.factBtns.length, 0, 'CD-WF6-17: AI tab exposes 0 journal buttons');
      t.equal(ai0.factLists, 0, 'CD-WF6-17: AI tab exposes 0 journal lists');
      t.equal(ai0.journalNotice, 0, 'CD-WF6-17: AI tab omits pp-journal notice');
      t.equal(ai0.lockHints, 0, 'CD-WF6-17: AI tab omits pp-lock hints');
      t.equal(ai0.hasJournalText, false, 'CD-WF6-17: AI tab exposes zero journal-page text');
      t.equal(ai0.firstDistrict, 'Bathhouse Row', 'CD-WF6-17: AI tab preserves default DISTRICTS order');
      await saveShot(page, `w9b06-s205-ai-tab-${t.viewport}`);

      // Switch to human traveler tab -> immediately displays human stamps and unlocked journal disclosure!
      const humanTab = page.locator('#modal .passport [data-act="passport-who"][data-arg="0"]');
      if (mobile) await humanTab.tap({ timeout: 2000 }); else await humanTab.click({ timeout: 2000 });
      await settle(page);

      const hum = await inspectPassport(page);
      t.log(`${t.viewport} switched to human tab: ` + JSON.stringify(hum));
      t.equal(hum.overflowX, false, 'human tab: zero horizontal overflow');
      t.expect(/Ada/.test(hum.title), 'switched to human traveler passport: ' + hum.title);
      t.equal(hum.tabs[0].pressed, 'true', 'human tab now selected');
      t.equal(hum.tabs[1].pressed, 'false', 'AI tab now unselected');
      t.equal(hum.factBtns, ['row'], 'human tab exposes strictly G.save.data.journal unlocked page (row, not unjournaled Sports)');
      t.equal(hum.journalNotice, 1, 'human tab displays pp-journal notice');
      t.equal(hum.lockHints, 7, 'human tab shows 7 unread-page lock hints');
      t.expect(/2 of 4 stamps/.test(hum.stats), 'human tab displays human stamp count: ' + hum.stats);
      await saveShot(page, `w9b06-s205-human-tab-${t.viewport}`);

      // Expand Bathhouse Row facts on human tab, then switch back to AI tab -> 0 facts/disclosures leak!
      const factBtn = page.locator('#modal .passport [data-key="jfacts-row"]');
      if (mobile) await factBtn.tap(); else await factBtn.click();
      await page.locator('#modal .passport #jfacts-row').waitFor({ timeout: 3000 });
      t.equal(await page.locator('#modal .passport #jfacts-row li').count(), 5, 'human tab expands 5 sourced facts');

      const aiTab = page.locator('#modal .passport [data-act="passport-who"][data-arg="1"]');
      if (mobile) await aiTab.tap(); else await aiTab.click();
      await settle(page);

      const aiBack = await inspectPassport(page);
      t.expect(/Miss Promenade/.test(aiBack.title), 'switched back to AI traveler: ' + aiBack.title);
      t.equal(aiBack.factBtns.length, 0, 'CD-WF6-17: returning to AI tab restores 0 journal buttons');
      t.equal(aiBack.factLists, 0, 'CD-WF6-17: expanded human facts never leak onto AI tab');
      t.equal(aiBack.journalNotice, 0, 'CD-WF6-17: returning to AI tab omits pp-journal notice');
      t.equal(aiBack.lockHints, 0, 'CD-WF6-17: returning to AI tab omits pp-lock hints');
      t.equal(aiBack.hasJournalText, false, 'CD-WF6-17: returning to AI tab has zero journal-page text');

      // Close Passport, switch to human turn, reopen -> defaults cleanly back to Game.cur() (human).
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');
      await t.game('setState', { trail: { turn: 0, phase: 'roll' } });
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'human-turn passport reopened');
      const humReopen = await inspectPassport(page);
      t.expect(/Ada/.test(humReopen.title), 'reopening on human turn defaults to Game.cur() (Ada): ' + humReopen.title);
      t.equal(humReopen.tabs[0].pressed, 'true', 'human tab selected by default on human turn');
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed again');

      // CD-WF6-26: live unanswered question keeps Passport locked.
      await landOn(t, 21);
      await phase(t, 'question');
      await page.keyboard.press('p');
      await t.game('act', 'ui', 'passport');
      t.equal((await t.state()).ui.modal, null, 'CD-WF6-26: Passport stays blocked on live unanswered question');

      // Solo 1-player Trail Game omits the traveler switcher completely.
      await soloGame(t, { seed: 606, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'solo passport open');
      const soloPp = await inspectPassport(page);
      t.equal(soloPp.tabs.length, 0, 'solo 1-player Trail Game omits traveler switcher');
      await t.game('act', 'ui', 'close-modal');
    },
  },
];
