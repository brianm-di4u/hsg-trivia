// W10-B02 (W6-S2-04): Human-only collapsed Passport style disclosure reusing `wear` once any
// Title or extra Cover is unlocked, live .pp-sub / .pp-cover update and localStorage persistence
// without mutating live trip state, and strict AI-tab isolation per CD-WF6-17.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export const tests = [
  {
    name: 'W6-S2-04 passport_midgame_cosmetic_disclosure_human_only: collapsed human style disclosure equips unlocked Title and Cover live, persists without mutating trip, and hides on AI tab (CD-WF6-17)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));
      await soloGame(t, {
        seed: 204,
        target: 4,
        players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
      });

      // 1. Fresh profile with zero unlocks: Passport omits the style disclosure.
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'fresh passport open');
      await settle(page);
      t.equal(await page.locator('#modal .passport .pp-style-btn').count(), 0, 'fresh profile with 0 unlocks omits Passport style disclosure');
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'fresh passport closed');

      // 2. Human wins first landmark stamp (Quapaw Baths -> unlocks first-stamp / Title: Stamp Collector).
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');
      await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [] } });
      await phase(t, 'roll');

      const trailBefore = (await t.state()).trail;

      // Open Passport (P on desktop, tap on mobile).
      if (mobile) {
        const ppBtn = page.locator('#panel [data-act="passport"]');
        await ppBtn.evaluate((b) => b.scrollIntoView({ block: 'center' }));
        await ppBtn.tap();
      } else {
        await page.keyboard.press('p');
      }
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'human passport open after first stamp');
      await settle(page);

      // 3. Collapsed style disclosure is rendered for human once Title: Stamp Collector is unlocked.
      const collapsed = await page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        const btn = document.querySelector('#modal .passport .pp-style-btn');
        const r = btn?.getBoundingClientRect();
        return {
          exists: !!btn,
          text: btn?.textContent?.replace(/\s+/g, ' ').trim() || '',
          expanded: btn?.getAttribute('aria-expanded') || '',
          h: r ? +r.height.toFixed(1) : 0,
          panelCount: document.querySelectorAll('#modal .passport #pp-style').length,
          wearCount: document.querySelectorAll('#modal .passport [data-act="wear"]').length,
          sub: document.querySelector('#modal .passport .pp-sub')?.textContent?.trim() || '',
          overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
        };
      });
      t.equal(collapsed.exists, true, 'human Passport shows collapsed style disclosure after first-stamp unlock');
      t.equal(collapsed.expanded, 'false', 'style disclosure starts collapsed');
      t.equal(collapsed.panelCount, 0, 'style options are hidden while collapsed');
      t.equal(collapsed.wearCount, 0, 'wear buttons are hidden while collapsed');
      t.expect(collapsed.h >= 44, `style disclosure toggle >= 44px (${collapsed.h}px)`);
      t.equal(collapsed.overflowX, false, 'zero horizontal overflow with collapsed style disclosure');

      // 4. Expand style disclosure and equip 'Stamp Collector'.
      const styleToggle = page.locator('#modal .passport .pp-style-btn');
      if (mobile) await styleToggle.tap({ timeout: 2000 }); else await styleToggle.click({ timeout: 2000 });
      await page.locator('#modal .passport #pp-style').waitFor({ timeout: 3000 });
      await settle(page);

      const expanded = await page.evaluate(() => {
        const sheet = document.querySelector('#modal .sheet');
        const panel = document.querySelector('#modal .passport #pp-style');
        const btn = document.querySelector('#modal .passport .pp-style-btn');
        return {
          expanded: btn?.getAttribute('aria-expanded') || '',
          hasStampCollector: !!panel?.querySelector('[data-act="wear"][data-arg="title:first-stamp"]'),
          hasNoTitle: !!panel?.querySelector('[data-act="wear"][data-arg="title:"]'),
          mentionsRecord: /Trail Record/i.test(panel?.textContent || ''),
          overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
        };
      });
      t.equal(expanded.expanded, 'true', 'style disclosure aria-expanded=true when open');
      t.equal(expanded.hasStampCollector, true, 'Stamp Collector wear button is shown inside Passport style disclosure');
      t.equal(expanded.hasNoTitle, true, 'No title wear button is shown inside Passport style disclosure');
      t.equal(expanded.mentionsRecord, true, 'style disclosure points to Trail Record for full unlock requirements');
      t.equal(expanded.overflowX, false, 'zero horizontal overflow with expanded style disclosure');

      const equipBtn = page.locator('#modal .passport [data-act="wear"][data-arg="title:first-stamp"]');
      if (mobile) await equipBtn.tap(); else await equipBtn.click();
      await settle(page);

      const equipped = await page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}');
        const btn = document.querySelector('#modal .passport [data-act="wear"][data-arg="title:first-stamp"]');
        return {
          sub: document.querySelector('#modal .passport .pp-sub')?.textContent?.trim() || '',
          pressed: btn?.getAttribute('aria-pressed') || '',
          worn: !!btn?.classList.contains('worn'),
          savedTitle: raw?.profile?.title || null,
        };
      });
      t.expect(/Stamp Collector/i.test(equipped.sub), `.pp-sub updates live with worn title: "${equipped.sub}"`);
      t.equal(equipped.pressed, 'true', 'Stamp Collector button marks aria-pressed="true"');
      t.equal(equipped.worn, true, 'Stamp Collector button carries .worn class');
      t.equal(equipped.savedTitle, 'first-stamp', 'worn title persisted immediately to localStorage');
      t.equal((await t.state()).trail, trailBefore, 'equipping Title mid-game never mutates live trip state');
      await saveProof(t, `w10b02-s204-passport-style-human-${t.viewport}`);

      // 5. Switch Passport tab to AI traveler -> strict CD-WF6-17 isolation (hides human style/profile/journal).
      const aiTab = page.locator('#modal .passport [data-act="passport-who"][data-arg="1"]');
      if (mobile) await aiTab.tap(); else await aiTab.click();
      await settle(page);

      const aiView = await page.evaluate(() => {
        const card = document.querySelector('#modal .passport');
        const cover = card?.querySelector('.pp-cover');
        return {
          title: card?.querySelector('#mtitle')?.textContent?.trim() || '',
          sub: card?.querySelector('.pp-sub')?.textContent?.trim() || '',
          coverFrom: cover?.style.getPropertyValue('--cv-from') || '',
          styleBtn: card?.querySelectorAll('.pp-style-btn').length || 0,
          stylePanel: card?.querySelectorAll('#pp-style').length || 0,
          wearBtns: card?.querySelectorAll('[data-act="wear"]').length || 0,
          factBtns: card?.querySelectorAll('.jfacts-btn').length || 0,
          journalNotice: card?.querySelectorAll('.pp-journal').length || 0,
        };
      });
      t.expect(/Miss Promenade/.test(aiView.title), `switched to AI Passport tab: "${aiView.title}"`);
      t.expect(!/Stamp Collector/i.test(aiView.sub), `CD-WF6-17: AI .pp-sub hides human worn title: "${aiView.sub}"`);
      t.equal(aiView.coverFrom, '#23433a', 'CD-WF6-17: AI cover uses default green-and-gold');
      t.equal(aiView.styleBtn, 0, 'CD-WF6-17: AI tab omits style disclosure button');
      t.equal(aiView.stylePanel, 0, 'CD-WF6-17: AI tab omits style disclosure panel');
      t.equal(aiView.wearBtns, 0, 'CD-WF6-17: AI tab exposes 0 wear buttons');
      t.equal(aiView.factBtns, 0, 'CD-WF6-17: AI tab exposes 0 journal buttons');
      t.equal(aiView.journalNotice, 0, 'CD-WF6-17: AI tab omits pp-journal notice');
      await saveProof(t, `w10b02-s204-passport-style-ai-${t.viewport}`);

      // 6. Close and reopen Passport -> disclosure starts collapsed again while worn Title persists.
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport reopened');
      await settle(page);
      const reopened = await page.evaluate(() => ({
        sub: document.querySelector('#modal .passport .pp-sub')?.textContent?.trim() || '',
        expanded: document.querySelector('#modal .passport .pp-style-btn')?.getAttribute('aria-expanded') || '',
        panelCount: document.querySelectorAll('#modal .passport #pp-style').length,
      }));
      t.expect(/Stamp Collector/i.test(reopened.sub), `reopened Passport retains worn title: "${reopened.sub}"`);
      t.equal(reopened.expanded, 'false', 'reopened Passport starts style disclosure collapsed');
      t.equal(reopened.panelCount, 0, 'reopened Passport hides style panel until toggled');
      await t.game('act', 'ui', 'close-modal');

      // 7. Extra Passport Cover unlock (Copper via first-summit) equips live inside Passport too.
      await page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}');
        d.ach = { ...(d.ach || {}), 'first-summit': '2026-12-29' };
        localStorage.setItem('hs-trivia-v1', JSON.stringify(d));
      });
      await t.reload();
      await t.game('act', 'ui', 'continue-trail');
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 4000, 'resumed after cover unlock');
      await t.game('act', 'stopAI');
      await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [] } });
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open with cover unlock');
      const styleToggle2 = page.locator('#modal .passport .pp-style-btn');
      if (mobile) await styleToggle2.tap({ timeout: 2000 }); else await styleToggle2.click({ timeout: 2000 });
      await page.locator('#modal .passport #pp-style').waitFor({ timeout: 3000 });
      const copperBtn = page.locator('#modal .passport [data-act="wear"][data-arg="cover:copper"]');
      t.equal(await copperBtn.count(), 1, 'unlocked Copper cover option appears inside Passport style disclosure');
      if (mobile) await copperBtn.tap(); else await copperBtn.click();
      await settle(page);
      const afterCover = await page.evaluate(() => ({
        from: document.querySelector('#modal .passport .pp-cover')?.style.getPropertyValue('--cv-from') || '',
        savedCover: JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}')?.profile?.cover || null,
      }));
      t.equal(afterCover.from, '#8a4f2a', 'Copper cover updates .pp-cover --cv-from live');
      t.equal(afterCover.savedCover, 'copper', 'Copper cover persists to localStorage');
    },
  },
];
