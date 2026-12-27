// WF-7 Wave 8 Batch W8-B05 regression tests for W6-S2-02 (merged W6-S1-03):
// 1. passport_mobile_first_facts_clear & mobile_passport_jfacts_clear_of_footer:
//    On 320x568 mobile, winning Quapaw Baths (Bathhouse Row) and opening Passport without scrolling
//    keeps [data-key="jfacts-row"] >= 44x44px wholly above .mcard.passport .mfoot with >= 4px clearance,
//    0px overlap with Close, elementFromPoint() hitting jfacts-row, and clean 5-fact expansion on tap.
// 2. passport_mobile_nonfirst_district_discovery:
//    On 320x568 mobile with a fresh profile, winning Arlington Hotel (Central Avenue, index 2 in DISTRICTS)
//    surfaces Central Avenue and its unobstructed Show 5 facts button first above .mfoot, locked human
//    entries indicate that winning their stamp opens a journal page, and AI-turn Passport stays strictly
//    gated with zero human journal disclosures (CD-WF6-17).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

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

async function measurePassportFacts(page, key) {
  return page.evaluate((k) => {
    const sheet = document.querySelector('#modal .sheet');
    const card = sheet?.querySelector('.mcard.passport');
    const btn = card?.querySelector(`[data-key="jfacts-${k}"]`);
    const foot = card?.querySelector('.mfoot');
    const close = card?.querySelector('[data-act="close-modal"]');
    const rows = [...(card?.querySelectorAll('.stamps > li.stamp') || [])];
    const first = rows[0] || null;
    const br = btn?.getBoundingClientRect() || null;
    const fr = foot?.getBoundingClientRect() || null;
    const cr = close?.getBoundingClientRect() || null;
    const cx = br ? br.left + br.width / 2 : 0;
    const cy = br ? br.top + br.height / 2 : 0;
    const hitEl = br ? document.elementFromPoint(cx, cy) : null;
    const overlap = (a, b) => {
      if (!a || !b) return 0;
      const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return ox * oy;
    };
    return {
      scrollTop: sheet ? Math.round(sheet.scrollTop) : -1,
      scrollPaddingBottom: sheet ? getComputedStyle(sheet).scrollPaddingBottom : '',
      overflowX: sheet ? sheet.scrollWidth - sheet.clientWidth : -1,
      rowCount: rows.length,
      firstDistrict: first?.querySelector('strong')?.textContent?.trim() || '',
      firstHave: !!first?.classList.contains('have'),
      firstHasFactsBtn: !!first?.querySelector(`[data-key="jfacts-${k}"]`),
      lockedHints: rows.filter((r) => !r.querySelector('.jfacts-btn')).map((r) => ({
        name: r.querySelector('strong')?.textContent?.trim() || '',
        text: r.textContent.replace(/\s+/g, ' ').trim(),
      })),
      btn: br ? { top: +br.top.toFixed(2), bottom: +br.bottom.toFixed(2), left: +br.left.toFixed(2), right: +br.right.toFixed(2), width: +br.width.toFixed(2), height: +br.height.toFixed(2), text: btn.textContent.trim() } : null,
      foot: fr ? { top: +fr.top.toFixed(2), bottom: +fr.bottom.toFixed(2), height: +fr.height.toFixed(2) } : null,
      close: cr ? { top: +cr.top.toFixed(2), bottom: +cr.bottom.toFixed(2), width: +cr.width.toFixed(2), height: +cr.height.toFixed(2) } : null,
      clearancePx: br && fr ? +(fr.top - br.bottom).toFixed(2) : null,
      overlapClosePx: +overlap(br, cr).toFixed(2),
      overlapFootPx: +overlap(br, fr).toFixed(2),
      hitMatchesBtn: !!(btn && hitEl && (hitEl === btn || btn.contains(hitEl))),
      hitDesc: hitEl ? `${hitEl.tagName}.${hitEl.className}[data-key=${hitEl.dataset?.key || ''}]` : 'null',
    };
  }, key);
}

export const tests = [
  {
    name: 'W6-S2-02 passport_mobile_first_facts_clear & mobile_passport_jfacts_clear_of_footer: 320x568 initial Passport keeps Quapaw Baths Show 5 facts >=4px above sticky footer with 0px overlap and clean tap expansion',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });

      for (const theme of ['light', 'dark']) {
        await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));
        await soloGame(t, {
          seed: 822,
          target: 4,
          players: [H1, { kind: 'ai', level: 'medium' }],
          settings: { motion: 'reduced', sound: false, timer: 0, theme, seenCoach: true, passScreen: false },
        });

        // Human wins Quapaw Baths stamp (node 5 -> unlocks Bathhouse Row journal page).
        await landOn(t, 5);
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await t.game('act', 'stopAI');
        await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [] } });
        await phase(t, 'roll');

        // Open Passport without scrolling.
        const ppBtn = page.locator('#panel [data-act="passport"]');
        await ppBtn.evaluate((b) => { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); });
        await ppBtn.tap();
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${theme} passport open`);
        await settle(page);

        const m = await measurePassportFacts(page, 'row');
        t.log(`${theme} 320x568 Quapaw Passport: ` + JSON.stringify({
          scrollTop: m.scrollTop,
          scrollPaddingBottom: m.scrollPaddingBottom,
          overflowX: m.overflowX,
          rowCount: m.rowCount,
          firstDistrict: m.firstDistrict,
          btn: m.btn,
          foot: m.foot,
          close: m.close,
          clearancePx: m.clearancePx,
          overlapClosePx: m.overlapClosePx,
          hitMatchesBtn: m.hitMatchesBtn,
          hitDesc: m.hitDesc,
        }));
        await saveShot(page, `s202-quapaw-320x568-${theme}`);

        t.equal(m.scrollTop, 0, `${theme}: opens at top without scrolling`);
        t.expect(m.overflowX <= 1, `${theme}: zero horizontal overflow (${m.overflowX}px)`);
        t.equal(m.rowCount, 8, `${theme}: renders all 8 districts`);
        t.equal(m.firstDistrict, 'Bathhouse Row', `${theme}: Bathhouse Row surfaced first`);
        t.expect(m.btn && m.btn.height >= 44 && m.btn.width >= 44, `${theme}: jfacts-row >= 44x44px (${JSON.stringify(m.btn)})`);
        t.expect(m.close && m.close.height >= 44 && m.close.width >= 44, `${theme}: close-modal >= 44x44px (${JSON.stringify(m.close)})`);
        t.expect(m.clearancePx !== null && m.clearancePx >= 4, `${theme}: jfacts-row clears .mfoot.top by >= 4px (got ${m.clearancePx}px)`);
        t.equal(m.overlapClosePx, 0, `${theme}: 0px overlap between jfacts-row and Close`);
        t.equal(m.overlapFootPx, 0, `${theme}: 0px overlap between jfacts-row and .mfoot`);
        t.equal(m.hitMatchesBtn, true, `${theme}: elementFromPoint at jfacts-row center hits button (got ${m.hitDesc})`);

        // Tapping 'Show 5 facts' expands the 5 sourced facts cleanly without prior scroll.
        await page.locator('#modal .passport [data-key="jfacts-row"]').tap();
        await page.locator('#modal .passport #jfacts-row').waitFor({ timeout: 3000 });
        const exp = await page.evaluate(() => ({
          facts: document.querySelectorAll('#modal .passport #jfacts-row li').length,
          sources: document.querySelectorAll('#modal .passport #jfacts-row .src').length,
          expanded: document.querySelector('#modal .passport [data-key="jfacts-row"]')?.getAttribute('aria-expanded'),
        }));
        t.equal(exp.facts, 5, `${theme}: 5 Bathhouse Row facts expanded on tap`);
        t.equal(exp.sources, 5, `${theme}: all 5 expanded facts show Source`);
        t.equal(exp.expanded, 'true', `${theme}: jfacts-row aria-expanded=true`);

        // Collapse disclosure cleanly before closing so the next theme iteration starts collapsed.
        await page.locator('#modal .passport [data-key="jfacts-row"]').tap();
        await waitFor(t, () => true, 50);
        t.equal(await page.locator('#modal .passport #jfacts-row').count(), 0, `${theme}: jfacts-row collapses cleanly`);

        // Close Passport restores phase: roll.
        await page.locator('#modal .passport [data-act="close-modal"]').tap();
        await waitFor(t, (s) => s.ui.modal === null && s.trail.phase === 'roll', 3000, `${theme} passport closed`);
      }
    },
  },
  {
    name: 'W6-S2-02 passport_mobile_nonfirst_district_discovery: 320x568 fresh profile winning Arlington Hotel surfaces Central Avenue first above .mfoot, hints journal unlock on locked human rows, and gates AI Passport',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));

      await soloGame(t, {
        seed: 823,
        target: 4,
        players: [H1, { kind: 'ai', level: 'medium' }],
        settings: { motion: 'reduced', sound: false, timer: 0, theme: 'light', seenCoach: true, passScreen: false },
      });

      // Human wins Arlington Hotel stamp (node 21 -> Central Avenue, index 2 in DISTRICTS).
      await landOn(t, 21);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');
      await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [] } });
      await phase(t, 'roll');

      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'Central Avenue passport open');
      await settle(page);

      const m = await measurePassportFacts(page, 'central');
      t.log('320x568 Central Avenue Passport: ' + JSON.stringify({
        scrollTop: m.scrollTop,
        rowCount: m.rowCount,
        firstDistrict: m.firstDistrict,
        firstHave: m.firstHave,
        firstHasFactsBtn: m.firstHasFactsBtn,
        btn: m.btn,
        foot: m.foot,
        clearancePx: m.clearancePx,
        overlapClosePx: m.overlapClosePx,
        hitMatchesBtn: m.hitMatchesBtn,
        hitDesc: m.hitDesc,
        lockedCount: m.lockedHints.length,
        sampleLocked: m.lockedHints[0]?.text || '',
      }));
      await saveShot(page, 's202-central-320x568-light');

      t.equal(m.scrollTop, 0, 'opens at top without scrolling');
      t.equal(m.rowCount, 8, 'renders all 8 districts');
      t.equal(m.firstDistrict, 'Central Avenue', 'earned Central Avenue district surfaces first');
      t.equal(m.firstHave, true, 'first card carries .have earned class');
      t.equal(m.firstHasFactsBtn, true, 'first card owns Show 5 facts button for Central Avenue');
      t.expect(m.btn && m.btn.height >= 44 && m.btn.width >= 44, `jfacts-central >= 44x44px (${JSON.stringify(m.btn)})`);
      t.expect(m.clearancePx !== null && m.clearancePx >= 4, `jfacts-central clears .mfoot.top by >= 4px (got ${m.clearancePx}px)`);
      t.equal(m.overlapClosePx, 0, '0px overlap between jfacts-central and Close');
      t.equal(m.hitMatchesBtn, true, `elementFromPoint at jfacts-central hits button (got ${m.hitDesc})`);
      t.equal(m.lockedHints.length, 7, '7 locked human districts present');
      t.expect(
        m.lockedHints.every((h) => /journal page/i.test(h.text) && /win/i.test(h.text)),
        `every locked human district indicates winning its stamp opens a journal page (sample: ${m.lockedHints[0]?.text})`,
      );

      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'human passport closed');

      // AI-turn Passport MUST still render zero human journal disclosures or human journal ordering (CD-WF6-17).
      await t.game('setState', {
        trail: {
          turn: 1,
          phase: 'roll',
          players: [{}, { stamps: ['History', 'Places & Landmarks'] }],
        },
      });
      await t.game('act', 'stopAI');
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'AI passport open');
      const aiCheck = await page.evaluate(() => ({
        title: document.querySelector('#modal .passport #mtitle')?.textContent?.trim() || '',
        firstDistrict: document.querySelector('#modal .passport .stamps > li.stamp strong')?.textContent?.trim() || '',
        factBtns: document.querySelectorAll('#modal .passport .jfacts-btn').length,
        factLists: document.querySelectorAll('#modal .passport .jfacts').length,
        journalNotice: document.querySelectorAll('#modal .passport .pp-journal').length,
        lockHints: document.querySelectorAll('#modal .passport .pp-lock').length,
        hasJournalText: /journal page/i.test(document.querySelector('#modal .passport')?.textContent || ''),
      }));
      t.log('AI Passport isolation: ' + JSON.stringify(aiCheck));
      t.equal(aiCheck.factBtns, 0, 'CD-WF6-17: AI Passport has 0 jfacts-btn');
      t.equal(aiCheck.factLists, 0, 'CD-WF6-17: AI Passport has 0 jfacts lists');
      t.equal(aiCheck.journalNotice, 0, 'CD-WF6-17: AI Passport has 0 pp-journal notice');
      t.equal(aiCheck.lockHints, 0, 'CD-WF6-17: AI Passport has 0 pp-lock hints');
      t.equal(aiCheck.hasJournalText, false, 'CD-WF6-17: AI Passport has zero journal-page leakage');
      t.equal(aiCheck.firstDistrict, 'Bathhouse Row', 'CD-WF6-17: AI Passport preserves default DISTRICTS order');
      await t.game('act', 'ui', 'close-modal');
    },
  },
];
