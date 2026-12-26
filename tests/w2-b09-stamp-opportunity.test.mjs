// WF-7 Wave 2 Batch W2-B09 regression tests for W2-S5-03 (w2s5-stamp-opportunity):
// Separate truthful pre-roll nearest-missing-stamp planning from the current roll's exact legal stamp
// opportunities during choose: annotate legal landmark rows as available vs already held, distinguish
// indirect rides from direct stamps, label non-reachable nearest goals as future planning without
// recommending a move, and preserve geographic ordering, alternate inspection, Passport reopen, and reroll.
import fs from 'node:fs';
import path from 'node:path';
import { H1, phase, soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W2_B09_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

function geoOrder(ids, geo) {
  return ids.slice().sort((a, b) => geo.nodes[a].x - geo.nodes[b].x || geo.nodes[a].y - geo.nodes[b].y || a - b);
}

async function inspectChoose(t) {
  return t.page.evaluate(() => {
    const parseRgb = (c) => (c.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
    const lum = (c) => {
      const [r, g, b] = parseRgb(c).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.722 * b;
    };
    const bgOf = (el) => {
      let cur = el;
      while (cur) {
        const bg = getComputedStyle(cur).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
        cur = cur.parentElement;
      }
      return 'rgb(255,255,255)';
    };
    const ratio = (el) => {
      if (!el) return null;
      const l1 = lum(getComputedStyle(el).color);
      const l2 = lum(bgOf(el));
      return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
    };
    const rows = [...document.querySelectorAll('#panel .dest')].map((b) => {
      const stampEl = b.querySelector('.stamp-state');
      return {
        id: Number(b.dataset.arg),
        name: b.querySelector('.dname')?.textContent?.trim() || '',
        firstSub: b.querySelector('.dsub')?.textContent?.trim() || '',
        stampText: stampEl?.textContent?.trim() || '',
        stampAttr: stampEl?.dataset.stamp || '',
        stampContrast: ratio(stampEl),
        allText: b.innerText.replace(/\s+/g, ' ').trim(),
      };
    });
    const rollEl = document.querySelector('#panel .roll-stamps');
    const kickerEl = document.querySelector('#panel .plan-kicker');
    const nearEl = document.querySelector('#panel .nearest');
    return {
      rows,
      hasPlan: !!document.querySelector('#panel .stamp-plan'),
      rollText: rollEl?.innerText.replace(/\s+/g, ' ').trim() || '',
      rollContrast: ratio(rollEl),
      kickerText: kickerEl?.innerText.replace(/\s+/g, ' ').trim() || '',
      kickerContrast: ratio(kickerEl),
      nearestCount: document.querySelectorAll('#panel .nearest').length,
      nearestText: nearEl?.innerText.replace(/\s+/g, ' ').trim() || '',
      nearestContrast: ratio(nearEl),
    };
  });
}

export const tests = [
  {
    name: 'W2-S5-03 w2s5-stamp-opportunity: rolls 1, 3, and 5 from Start with 0 stamps and holding Row stamp separate this roll from future planning in Day and Night',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 61, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const geo = await t.game('act', 'geo');
      const s0 = await t.state();
      const arlington = s0.board.landmarks['History'];
      const quapaw = s0.board.landmarks['Places & Landmarks'];
      t.equal(arlington, 21, 'Arlington Hotel is node 21');
      t.equal(quapaw, 5, 'Quapaw Baths is node 5');

      // Pre-roll at Start with 0 stamps: truthful nearest missing stamp, no choose-only roll summary.
      await t.waitForStable(4000);
      let pre = await inspectChoose(t);
      t.equal(pre.nearestCount, 1, 'pre-roll shows one nearest line');
      t.equal(pre.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'pre-roll nearest is Arlington Hotel 1 away');
      t.equal(pre.hasPlan, false, 'pre-roll has no choose-only stamp-plan container');

      const resetRoll = async (stamps, theme = 'light') => {
        await t.game('setState', {
          settings: { theme },
          trail: { phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0, players: [{ node: 0, stamps, tickets: 3 }] },
        });
        await waitFor(t, (x) => x.trail.phase === 'roll', 3000, 'roll phase');
      };

      // --- Case A: 0 stamps ---
      // 1) Roll 1: Arlington Hotel is legal and available; W6-S2-08 suppresses redundant future-planning duplication without reordering.
      await resetRoll([], 'light');
      await t.game('act', 'roll', 1);
      const s1Zero = await phase(t, 'choose');
      t.equal(s1Zero.trail.dests, geoOrder(s1Zero.trail.dests, geo), 'roll 1 (0 stamps) keeps geographic order');
      t.equal(s1Zero.trail.sel, 0, 'roll 1 (0 stamps) keeps sel=0');
      const v1Zero = await inspectChoose(t);
      const r1Arl = v1Zero.rows.find((r) => r.id === arlington);
      t.expect(r1Arl && r1Arl.stampAttr === 'available' && /Stamp available · \+2 tickets/i.test(r1Arl.stampText), 'roll 1 flags Arlington stamp available: ' + JSON.stringify(r1Arl));
      t.expect(v1Zero.hasPlan && /On this roll \(1\):/i.test(v1Zero.rollText) && /Arlington Hotel/.test(v1Zero.rollText), 'roll 1 summary names Arlington Hotel: ' + v1Zero.rollText);
      t.equal(v1Zero.kickerText, '', 'roll 1 suppresses redundant future-planning kicker when Arlington Hotel is already reachable on this roll');
      t.equal(v1Zero.nearestCount, 0, 'roll 1 omits duplicate nearest line inside stamp-plan');
      t.expect(r1Arl.stampContrast >= 4.5 && v1Zero.rollContrast >= 4.5,
        `Day roll-1 contrast >= 4.5: stamp=${r1Arl.stampContrast} roll=${v1Zero.rollContrast}`);
      await maybeShot(t, 'w2b09-day-roll1-zero');

      // 2) Roll 3: Arlington is NOT legal; summary says no stamp landmark reachable + distinguishes indirect spring ride;
      //    future planning explicitly labels Arlington as not reachable on a 3.
      await resetRoll([], 'light');
      await t.game('act', 'roll', 3);
      const s3Zero = await phase(t, 'choose');
      t.equal(s3Zero.trail.dests, geoOrder(s3Zero.trail.dests, geo), 'roll 3 (0 stamps) keeps geographic order');
      t.expect(!s3Zero.trail.dests.includes(arlington), 'roll 3 excludes Arlington Hotel');
      const v3Zero = await inspectChoose(t);
      t.expect(v3Zero.rows.every((r) => !r.stampAttr), 'roll 3 has no landmark stamp badge on non-landmark rows');
      t.expect(/On this roll \(3\): no stamp landmark reachable/i.test(v3Zero.rollText) && /indirect/i.test(v3Zero.rollText),
        'roll 3 says no stamp landmark reachable and distinguishes indirect ride: ' + v3Zero.rollText);
      t.expect(!/Arlington Hotel/.test(v3Zero.rollText), 'roll 3 current-roll line never suggests Arlington landing: ' + v3Zero.rollText);
      t.expect(/Future planning \(not reachable on a 3\)/i.test(v3Zero.kickerText), 'roll 3 labels nearest as future planning not reachable on 3: ' + v3Zero.kickerText);
      t.equal(v3Zero.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'roll 3 future distance stays truthful');
      t.expect(v3Zero.rollContrast >= 4.5 && v3Zero.kickerContrast >= 4.5 && v3Zero.nearestContrast >= 4.5,
        `Day roll-3 contrast >= 4.5: roll=${v3Zero.rollContrast} kicker=${v3Zero.kickerContrast} nearest=${v3Zero.nearestContrast}`);
      await maybeShot(t, 'w2b09-day-roll3-zero');

      // 3) Roll 5 with 0 stamps (Night theme): Quapaw Baths is available; Arlington is clearly future planning.
      await resetRoll([], 'dark');
      await t.game('act', 'roll', 5);
      const s5Zero = await phase(t, 'choose');
      t.equal(s5Zero.trail.dests, geoOrder(s5Zero.trail.dests, geo), 'roll 5 (0 stamps) keeps geographic order');
      const v5Zero = await inspectChoose(t);
      const r5QuapZero = v5Zero.rows.find((r) => r.id === quapaw);
      t.expect(r5QuapZero && r5QuapZero.stampAttr === 'available' && /Stamp available · \+2 tickets/i.test(r5QuapZero.stampText),
        'roll 5 (0 stamps) marks Quapaw Baths stamp available: ' + JSON.stringify(r5QuapZero));
      t.expect(/On this roll \(5\): new stamp available at Quapaw Baths/i.test(v5Zero.rollText),
        'roll 5 (0 stamps) summary names Quapaw Baths: ' + v5Zero.rollText);
      t.expect(/Future planning \(not reachable on a 5\)/i.test(v5Zero.kickerText), 'roll 5 separates future planning: ' + v5Zero.kickerText);
      t.equal(v5Zero.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'roll 5 nearest stays Arlington Hotel');
      t.expect(r5QuapZero.stampContrast >= 4.5 && v5Zero.rollContrast >= 4.5 && v5Zero.kickerContrast >= 4.5 && v5Zero.nearestContrast >= 4.5,
        `Night contrast >= 4.5: stamp=${r5QuapZero.stampContrast} roll=${v5Zero.rollContrast} kicker=${v5Zero.kickerContrast} nearest=${v5Zero.nearestContrast}`);
      await maybeShot(t, 'w2b09-night-roll5-zero');

      // --- Case B: Holding Row stamp ('Places & Landmarks') ---
      // Pre-roll still truthfully names Arlington Hotel (1 away).
      await resetRoll(['Places & Landmarks'], 'dark');
      pre = await inspectChoose(t);
      t.equal(pre.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'pre-roll with Row stamp still names Arlington Hotel');

      // 4) Roll 1 holding Row stamp: Arlington Hotel is still available.
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const v1Row = await inspectChoose(t);
      const r1RowArl = v1Row.rows.find((r) => r.id === arlington);
      t.expect(r1RowArl && r1RowArl.stampAttr === 'available', 'roll 1 holding Row still shows Arlington available');
      t.expect(/On this roll \(1\): new stamp available at Arlington Hotel/i.test(v1Row.rollText), 'roll 1 holding Row summary names Arlington');

      // 5) Roll 3 holding Row stamp: still no stamp reachable, Arlington labeled future planning.
      await resetRoll(['Places & Landmarks'], 'light');
      await t.game('act', 'roll', 3);
      await phase(t, 'choose');
      const v3Row = await inspectChoose(t);
      t.expect(/On this roll \(3\): no stamp landmark reachable/i.test(v3Row.rollText), 'roll 3 holding Row has no stamp landmark');
      t.expect(/Future planning \(not reachable on a 3\)/i.test(v3Row.kickerText), 'roll 3 holding Row separates future planning');

      // 6) Roll 5 holding Row stamp (Night): Quapaw Baths is explicitly flagged as already held;
      //    summary says no new stamp and notes Quapaw Baths is already held; ordering & balance unchanged.
      await resetRoll(['Places & Landmarks'], 'dark');
      await t.game('act', 'roll', 5);
      const s5Row = await phase(t, 'choose');
      t.equal(s5Row.trail.dests, s5Zero.trail.dests, 'holding Row stamp never alters legal choices or ordering');
      t.equal(s5Row.trail.players[0].tickets, 3, 'tickets unchanged before reroll');
      const v5Row = await inspectChoose(t);
      const r5QuapHeld = v5Row.rows.find((r) => r.id === quapaw);
      t.expect(r5QuapHeld && r5QuapHeld.stampAttr === 'held' && /Stamp held · \+2 tickets/i.test(r5QuapHeld.stampText),
        'roll 5 holding Row flags Quapaw Baths held: ' + JSON.stringify(r5QuapHeld));
      t.expect(/On this roll \(5\): no new stamp — Quapaw Baths stamp already held/i.test(v5Row.rollText),
        'roll 5 holding Row summary states no new stamp + Quapaw already held: ' + v5Row.rollText);
      t.expect(/Future planning \(not reachable on a 5\)/i.test(v5Row.kickerText), 'roll 5 holding Row separates Arlington future planning');
      t.expect(r5QuapHeld.stampContrast >= 4.5, `Night held stamp contrast >= 4.5: ${r5QuapHeld.stampContrast}`);
      await maybeShot(t, 'w2b09-night-roll5-rowheld');
    },
  },
  {
    name: 'W2-S5-03 w2s5-stamp-opportunity: inspecting alternate choices, reopening Passport, and explicit reroll preserve state and update opportunities truthfully',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 67, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', {
        trail: { phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0, players: [{ node: 0, stamps: ['Places & Landmarks'], tickets: 3 }] },
      });
      await waitFor(t, (x) => x.trail.phase === 'roll', 3000, 'roll phase');

      // Roll 5 at Start holding Row stamp.
      await t.game('act', 'roll', 5);
      const sBefore = await phase(t, 'choose');
      const destsBefore = sBefore.trail.dests.slice();

      // Inspect alternate choices via keyboard ArrowRight (desktop) or focus: changes sel only, no ticket/stamp change.
      await t.page.locator('#panel .dest').first().focus();
      await t.page.keyboard.press('ArrowRight');
      await waitFor(t, (x) => x.trail.sel === 1, 3000, 'selected second destination');
      let st = await t.state();
      t.equal(st.trail.players[0].tickets, 3, 'inspecting alternate choice spends 0 tickets');
      t.equal(st.trail.dests, destsBefore, 'inspecting alternate choice preserves legal destinations');
      const vAlt = await inspectChoose(t);
      t.expect(/Quapaw Baths stamp already held/i.test(vAlt.rollText), 'alternate inspection keeps roll summary stable');

      // Open Passport and verify Bathhouse Row is stamped while History is not yet; close Passport -> exact choose state intact.
      await t.page.locator('#panel [data-act="passport"]').click();
      await waitFor(t, (x) => x.ui.modal === 'passport', 3000, 'passport open');
      const ppText = await t.page.locator('#modal .passport').innerText();
      t.expect(/Bathhouse Row[\s\S]*Places & Landmarks · stamped/i.test(ppText), 'Passport confirms Row stamp held');
      t.expect(/Central Avenue[\s\S]*History · not yet/i.test(ppText), 'Passport confirms History stamp not yet held');
      await t.page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (x) => x.ui.modal === null, 3000, 'passport closed');
      st = await t.state();
      t.equal(st.trail.phase, 'choose', 'closing Passport keeps choose phase');
      t.equal(st.trail.roll, 5, 'closing Passport keeps roll 5');
      t.equal(st.trail.players[0].tickets, 3, 'closing Passport keeps 3 tickets');
      t.equal(st.trail.dests, destsBefore, 'closing Passport keeps identical destinations');

      // Explicit reroll spends 1 ticket and refreshes both legal rows and stamp-plan text truthfully for the new roll.
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 0; });
      await waitFor(t, (x) => x.ui.keyGuard === 0, 3000, 'key guard cleared');
      await t.page.locator('#panel [data-act="reroll"]').click();
      await waitFor(t, (x) => x.trail.rerolled === true, 3000, 'rerolled');
      const sAfter = await t.state();
      t.equal(sAfter.trail.players[0].tickets, 2, 'explicit reroll spends exactly 1 ticket');
      t.expect(sAfter.trail.roll !== 5 && sAfter.trail.roll >= 1 && sAfter.trail.roll <= 6, 'reroll produced a new die face: ' + sAfter.trail.roll);
      const vAfter = await inspectChoose(t);
      t.expect(vAfter.rollText.includes(`On this roll (${sAfter.trail.roll}):`), 'reroll updates roll summary face: ' + vAfter.rollText);
      t.equal(vAfter.nearestText, 'Nearest missing stamp: Arlington Hotel, 1 space away.', 'reroll keeps truthful nearest missing stamp');
    },
  },
  {
    name: 'W2-S5-03 w2s5-stamp-opportunity: board hover label reflects landmark stamp ownership (available vs already held)',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, { seed: 71, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const s0 = await t.state();
      const quapaw = s0.board.landmarks['Places & Landmarks'];
      const arlington = s0.board.landmarks['History'];
      const hoverTip = async (id) => {
        const [x, y] = await t.game('act', 'screenOf', id);
        await t.page.mouse.move(x - 40, y - 40);
        await t.page.mouse.move(x, y);
        const st = await waitFor(t, (v) => v.ui.tip && v.ui.tip.id === id, 4000, 'hover tip on ' + id);
        return st.ui.tip.text;
      };
      const tipZero = await hoverTip(quapaw);
      t.expect(/Quapaw Baths/.test(tipZero) && /New stamp available/.test(tipZero), '0 stamps hover shows Quapaw new stamp available: ' + tipZero);

      await t.game('setState', { trail: { players: [{ stamps: ['Places & Landmarks'] }] } });
      await t.waitForStable(4000);
      const tipHeld = await hoverTip(quapaw);
      t.expect(/Quapaw Baths/.test(tipHeld) && /Stamp already held/.test(tipHeld), 'Row held hover shows Quapaw already held: ' + tipHeld);
      const tipArl = await hoverTip(arlington);
      t.expect(/Arlington Hotel/.test(tipArl) && /New stamp available/.test(tipArl), 'Row held hover shows Arlington still available: ' + tipArl);
    },
  },
];
