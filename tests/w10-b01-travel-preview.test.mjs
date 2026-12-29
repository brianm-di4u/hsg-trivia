// W10-B01 (W6-S2-03): Docked Trolley and Time Warp map-preview buttons carry a visible
// 'Map' label (>=44x44 px), style aria-pressed="true" with --color-selected instead of
// --color-primary (both Day and Night themes), show input-aware lead copy distinguishing
// commit vs Map preview, and preview stops without spending tickets or closing the picker.
import path from 'node:path';
import { soloGame, phase, landOn, waitFor } from './helpers.mjs';

const H1 = { name: 'You', kind: 'human', level: 'medium', token: 0 };
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
async function saveProof(t, name) {
  if (PROOF_DIR) await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function inspectSheet(page) {
  return page.evaluate(() => {
    const sheet = document.querySelector('#modal .sheet');
    const card = document.querySelector('#modal .map-list');
    const lead = card?.querySelector('p')?.innerText.replace(/\s+/g, ' ').trim() || '';
    const probe = document.createElement('span');
    probe.style.cssText = 'position:fixed;left:-9999px;background:var(--color-primary);border:2px solid var(--color-selected);color:var(--color-selected)';
    document.body.appendChild(probe);
    const pcs = getComputedStyle(probe);
    const primaryBg = pcs.backgroundColor;
    const selectedBorder = pcs.borderTopColor;
    probe.remove();

    const rows = [...document.querySelectorAll('#modal .travel-row')].map((row) => {
      const main = row.querySelector('[data-act="trolley"], [data-act="warp"]');
      const prev = row.querySelector('.preview-btn');
      const r = prev?.getBoundingClientRect();
      const cs = prev ? getComputedStyle(prev) : null;
      return {
        id: Number(main?.dataset.arg),
        sel: row.classList.contains('sel'),
        pressed: prev?.getAttribute('aria-pressed'),
        label: prev?.innerText.replace(/\s+/g, ' ').trim() || '',
        aria: prev?.getAttribute('aria-label') || '',
        w: r?.width || 0,
        h: r?.height || 0,
        bg: cs?.backgroundColor || '',
        border: cs?.borderTopColor || '',
        color: cs?.color || '',
      };
    });
    return {
      lead,
      primaryBg,
      selectedBorder,
      overflowDoc: document.documentElement.scrollWidth > innerWidth + 1,
      overflowSheet: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
      rows,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-03 docked Trolley & Time Warp preview buttons are labeled Map, styled with --color-selected, and spend 0 tickets',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 320, height: 568 });
      const tag = mobile ? '320' : 'desktop';
      const expectVerb = mobile ? /\bTap\b/ : /\bClick\b/;

      // --- 1. Trolley (Light & Dark themes) ---
      for (const theme of (mobile ? ['light', 'dark'] : ['light'])) {
        await soloGame(t, {
          seed: 731,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme },
        });
        await t.game('setState', { trail: { players: [{ node: 0, tickets: 5 }] } });
        const trBtn = page.locator('#panel [data-act="trolley-open"]');
        if (mobile) await trBtn.tap(); else await trBtn.click();
        await waitFor(t, (s) => s.ui.modal === 'trolley', 3000, `${tag}/${theme} trolley open`);
        await t.waitForStable(1500);

        const tr = await inspectSheet(page);
        t.equal(tr.overflowDoc, false, `${tag}/${theme} trolley: zero document horizontal overflow`);
        t.equal(tr.overflowSheet, false, `${tag}/${theme} trolley: zero sheet horizontal overflow`);
        t.expect(expectVerb.test(tr.lead), `${tag}/${theme} trolley lead uses input-aware verb (${tr.lead})`);
        t.expect(/\bMap\b/.test(tr.lead) && /preview/i.test(tr.lead) && /ride/i.test(tr.lead),
          `${tag}/${theme} trolley lead distinguishes riding from Map preview: ${tr.lead}`);

        t.expect(tr.rows.length >= 3, `${tag}/${theme} trolley lists >= 3 stops`);
        const pressedRow = tr.rows.find((r) => r.pressed === 'true');
        const unpressedRow = tr.rows.find((r) => r.pressed === 'false');
        t.expect(!!pressedRow && !!unpressedRow, `${tag}/${theme} trolley has active and inactive preview rows`);
        for (const r of tr.rows) {
          t.equal(r.label, 'Map', `${tag}/${theme} trolley stop ${r.id} preview button displays visible 'Map' label`);
          t.expect(r.w >= 44 && r.h >= 44, `${tag}/${theme} trolley stop ${r.id} preview button >= 44x44 (${r.w.toFixed(1)}x${r.h.toFixed(1)})`);
        }
        t.expect(pressedRow.bg !== tr.primaryBg,
          `${tag}/${theme} trolley active preview bg (${pressedRow.bg}) differs from --color-primary (${tr.primaryBg})`);
        t.expect(pressedRow.bg !== unpressedRow.bg,
          `${tag}/${theme} trolley active preview bg (${pressedRow.bg}) distinguishes from inactive (${unpressedRow.bg})`);
        t.equal(pressedRow.border, tr.selectedBorder,
          `${tag}/${theme} trolley active preview border matches --color-selected`);

        // Tap/click the second stop's preview button -> pans/highlights, spends 0 tickets, stays open.
        const targetId = unpressedRow.id;
        const prevLoc = page.locator(`#modal [data-act="preview-stop"][data-arg="${targetId}"]`);
        if (mobile) await prevLoc.tap(); else await prevLoc.click();
        await waitFor(t, (s) => s.ui.travelPreview?.selected === targetId, 3000, `${tag}/${theme} trolley preview switched`);
        const after = await t.state();
        t.equal(after.trail.players[0].tickets, 5, `${tag}/${theme} trolley preview spent 0 tickets`);
        t.equal(after.ui.modal, 'trolley', `${tag}/${theme} trolley stayed open after preview`);
        t.equal(after.trail.phase, 'roll', `${tag}/${theme} trolley stayed in roll phase`);

        const trAfter = await inspectSheet(page);
        const nowPressed = trAfter.rows.find((r) => r.id === targetId);
        t.equal(nowPressed?.pressed, 'true', `${tag}/${theme} tapped preview button is now aria-pressed=true`);
        t.expect(nowPressed?.bg !== trAfter.primaryBg, `${tag}/${theme} updated active preview bg still differs from --color-primary`);

        if (mobile) await saveProof(t, `w10b01-s203-trolley-320-${theme}`);
        else await saveProof(t, 'w10b01-s203-trolley-desktop');
      }

      // --- 2. Time Warp ('Warp to a landmark') ---
      await soloGame(t, {
        seed: 732,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' },
      });
      const s0 = await t.state();
      const warpNode = s0.board.types.indexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      await phase(t, 'warp');
      await t.waitForStable(1500);

      const wp = await inspectSheet(page);
      t.equal(wp.overflowDoc, false, `${tag} warp: zero document horizontal overflow`);
      t.equal(wp.overflowSheet, false, `${tag} warp: zero sheet horizontal overflow`);
      t.expect(expectVerb.test(wp.lead), `${tag} warp lead uses input-aware verb (${wp.lead})`);
      t.expect(/\bMap\b/.test(wp.lead) && /preview/i.test(wp.lead) && /warp/i.test(wp.lead),
        `${tag} warp lead distinguishes warping from Map preview: ${wp.lead}`);

      t.equal(wp.rows.length, 8, `${tag} warp lists 8 landmarks`);
      const wpPressed = wp.rows.find((r) => r.pressed === 'true');
      const wpOther = wp.rows.find((r) => r.pressed === 'false');
      t.expect(!!wpPressed && !!wpOther, `${tag} warp has active and inactive preview rows`);
      for (const r of wp.rows) {
        t.equal(r.label, 'Map', `${tag} warp landmark ${r.id} preview button displays visible 'Map' label`);
        t.expect(r.w >= 44 && r.h >= 44, `${tag} warp landmark ${r.id} preview button >= 44x44 (${r.w.toFixed(1)}x${r.h.toFixed(1)})`);
      }
      t.expect(wpPressed.bg !== wp.primaryBg,
        `${tag} warp active preview bg (${wpPressed.bg}) differs from --color-primary (${wp.primaryBg})`);
      t.equal(wpPressed.border, wp.selectedBorder, `${tag} warp active preview border matches --color-selected`);

      const wpTarget = wpOther.id;
      const wpPrevLoc = page.locator(`#modal [data-act="preview-stop"][data-arg="${wpTarget}"]`);
      if (mobile) await wpPrevLoc.tap(); else await wpPrevLoc.click();
      await waitFor(t, (s) => s.ui.travelPreview?.selected === wpTarget, 3000, `${tag} warp preview switched`);
      const wpState = await t.state();
      t.equal(wpState.trail.phase, 'warp', `${tag} warp stayed open after preview`);
      t.equal(wpState.trail.players[0].tickets, s0.trail.players[0].tickets, `${tag} warp preview spent 0 tickets`);

      await saveProof(t, mobile ? 'w10b01-s203-warp-320' : 'w10b01-s203-warp-desktop');
    },
  },
];
