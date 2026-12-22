// WF-7 Wave 3 Batch W3-B08 regression tests for W5-S2-05 (w5a-pass-identity):
// Shared centered handover token+name slot (.pass-who / .pass-tok) across painted and ?art=0 fallback,
// long names at 130% text on desktop & 320px portrait, non-color shape label, privacy pause & inert
// shielding, keyboard/touch confirmation, and matching turn indicator on handoff.
import { soloGame, phase, waitFor } from './helpers.mjs';

const P0 = { kind: 'human', name: 'Ada' };
const P1 = { kind: 'human', name: 'Bartholomew West' };

async function measureHandover(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('#modal');
    const sheet = modal?.querySelector('.sheet');
    const card = sheet?.querySelector('.mcard.pass-card');
    const who = card?.querySelector('#pass-who.pass-who');
    const tokSlot = who?.querySelector('.pass-tok');
    const tok = tokSlot?.querySelector('.tok');
    const name = who?.querySelector('.pass-name');
    const shapeEl = who?.querySelector('.pass-shape');
    const btn = card?.querySelector('[data-act="pass"]');
    const rect = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height, cx: (b.left + b.right) / 2 };
    };
    const cr = rect(card), wr = rect(who), tr = rect(tok), sr = rect(tokSlot), nr = rect(name), br = rect(btn);
    return {
      blocking: modal?.classList.contains('blocking') || false,
      inertAll: ['#stage', '#topbar', '#scenes', '#panel'].every((id) => document.querySelector(id)?.inert === true),
      ariaModal: sheet?.getAttribute('aria-modal'),
      labelledby: sheet?.getAttribute('aria-labelledby'),
      describedby: sheet?.getAttribute('aria-describedby'),
      activeKey: document.activeElement?.dataset?.key || null,
      activeName: document.activeElement?.textContent?.trim() || '',
      cardShape: card?.dataset?.shape || null,
      tokTag: tok?.tagName || null,
      tokShape: tok?.dataset?.shape || null,
      tokSrc: tok?.getAttribute('src') || null,
      nameText: name?.textContent?.trim() || '',
      shapeText: shapeEl?.textContent?.trim() || '',
      cr, wr, tr, sr, nr, br,
      cardOverflowX: card ? card.scrollWidth > card.clientWidth + 1 : true,
      docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      broken: [...document.querySelectorAll('img')].filter((i) => !i.complete || i.naturalWidth === 0).length,
    };
  });
}

async function runPassFlow(t, { fallback = false } = {}) {
  if (t.viewport === 'mobile') {
    await t.page.setViewportSize({ width: 320, height: 568 });
  }
  await t.game('setState', { settings: { motion: 'reduced', theme: 'light', textScale: 1.3, seenCoach: true, passScreen: true, timer: 0, sound: false } });
  await t.game('newGame', { mode: 'trail', target: 4, seed: 91, players: [P0, P1] });
  await waitFor(t, (s) => s.art.pending === 0 && s.scene === 'game' && s.trail?.phase === 'pass', 8000, 'initial pass sheet');
  await t.waitFrames(2);

  // 1. Inspect Seat 0 (Ada, circle) handover sheet
  const m0 = await measureHandover(t.page);
  t.equal(m0.blocking, true, 'Seat 0 pass modal has .blocking');
  t.equal(m0.inertAll, true, 'Seat 0 pass shields stage, topbar, scenes, and panel with inert');
  t.equal(m0.ariaModal, 'true', 'pass sheet is aria-modal');
  t.equal(m0.labelledby, 'mtitle', 'pass sheet labelled by heading');
  t.equal(m0.describedby, 'pass-who', 'pass sheet described by #pass-who');
  t.equal(m0.activeKey, 'pass:', 'pass confirm button is focused');
  t.equal(m0.cardShape, 'circle', 'Seat 0 pass card marks circle');
  t.equal(m0.tokTag, fallback ? 'CANVAS' : 'IMG', `Seat 0 renders ${fallback ? 'CANVAS' : 'IMG'} in shared .pass-tok`);
  t.equal(m0.tokShape, 'circle', 'Seat 0 token shape is circle');
  t.equal(m0.shapeText, fallback ? 'Red circle' : 'Bathhouse dome · Red circle', 'Seat 0 shows non-color finial/shape label');
  t.expect(m0.nameText.includes('Ada'), 'Seat 0 name shown in shared slot');
  t.expect(Math.abs(m0.wr.cx - m0.cr.cx) <= 2.5, `Seat 0 .pass-who centered in card (dx=${(m0.wr.cx - m0.cr.cx).toFixed(1)} px)`);
  t.expect(m0.sr.right <= m0.nr.left + 2 && m0.nr.left - m0.sr.right <= 24, `Seat 0 token sits beside name (gap=${(m0.nr.left - m0.sr.right).toFixed(1)} px)`);
  t.expect(m0.tr.top < m0.nr.bottom && m0.tr.bottom > m0.nr.top, 'Seat 0 token and name align vertically beside each other');
  t.expect(m0.br.w >= 44 && m0.br.h >= 44, 'Seat 0 pass button meets 44x44 minimum');
  t.equal(m0.cardOverflowX, false, 'Seat 0 pass card has zero horizontal overflow at 130%');
  t.equal(m0.docOverflowX, false, 'Seat 0 viewport has zero horizontal overflow at 130%');
  t.equal(m0.broken, 0, 'zero broken images on Seat 0 pass sheet');

  // Shielding check: blocked shortcuts must not fire roll, passport, menu, or change turn
  for (const key of ['r', 'p', 'z', 't', 'e', 'Escape']) {
    await t.page.keyboard.press(key);
  }
  const shielded = await t.state();
  t.equal(shielded.trail.phase, 'pass', 'blocked keys cannot bypass pass sheet');
  t.equal(shielded.trail.turn, 0, 'blocked keys keep turn 0');
  t.equal(shielded.trail.roll, null, 'blocked keys do not roll');
  t.equal(shielded.ui.modal, null, 'blocked keys do not open Passport');
  t.equal(shielded.ui.menu, false, 'blocked keys do not open Menu');

  // Confirm Seat 0 via keyboard on desktop, touch tap on mobile
  await waitFor(t, (s) => s.ui.keyGuard === 0, 2000, 'keyGuard clear for Seat 0 pass');
  if (t.viewport === 'desktop') {
    await t.page.keyboard.press('Enter');
  } else {
    await t.page.locator('#modal [data-act="pass"]').tap();
  }
  await phase(t, 'roll');
  const turn0 = await t.page.evaluate(() => ({
    focusKey: document.activeElement?.dataset?.key || null,
    turnText: document.querySelector('#panel .turn')?.textContent || '',
    turnShape: document.querySelector('#panel .turn .tok')?.dataset?.shape || null,
    roll: window.__game.getState().trail.roll,
  }));
  t.equal(turn0.focusKey, 'roll:', 'confirming pass focuses Roll without firing an underlying roll');
  t.equal(turn0.roll, null, 'confirming pass does not trigger an underlying roll');
  t.equal(turn0.turnShape, 'circle', 'panel turn header shape matches Seat 0 circle');
  t.expect(turn0.turnText.includes('Ada') && turn0.turnText.includes('Red circle'), 'panel turn header matches Seat 0 name and accessible shape');

  // Advance cleanly to Seat 1 (Bartholomew West, long name, square) via a real turn (trolley ends turn immediately)
  await t.game('act', 'ui', 'trolley-open');
  await waitFor(t, (s) => s.ui.modal === 'trolley', 4000, 'trolley modal open');
  const stopId = await t.page.evaluate(() => Number(document.querySelector('#modal [data-act="trolley"]').dataset.arg));
  await t.game('act', 'ui', 'trolley', String(stopId));
  await t.game('act', 'finishAnim');
  await waitFor(t, (s) => s.trail.turn === 1 && s.trail.phase === 'pass', 6000, 'Seat 1 pass sheet');
  await t.waitFrames(2);

  // 2. Inspect Seat 1 (Bartholomew West, long name, square) at 130% type
  const m1 = await measureHandover(t.page);
  t.equal(m1.blocking, true, 'Seat 1 pass modal has .blocking');
  t.equal(m1.inertAll, true, 'Seat 1 pass shields underlying play');
  t.equal(m1.activeKey, 'pass:', 'Seat 1 pass confirm button is focused');
  t.equal(m1.cardShape, 'square', 'Seat 1 pass card marks square');
  t.equal(m1.tokTag, fallback ? 'CANVAS' : 'IMG', `Seat 1 renders ${fallback ? 'CANVAS' : 'IMG'} in shared .pass-tok`);
  t.equal(m1.tokShape, 'square', 'Seat 1 token shape is square');
  t.equal(m1.shapeText, fallback ? 'Blue square' : 'Parasol · Blue square', 'Seat 1 shows non-color finial/shape label');
  t.expect(m1.nameText.includes('Bartholomew West'), 'Seat 1 full long name shown beside token');
  t.expect(Math.abs(m1.wr.cx - m1.cr.cx) <= 2.5, `Seat 1 .pass-who centered in card (dx=${(m1.wr.cx - m1.cr.cx).toFixed(1)} px)`);
  t.expect(m1.sr.right <= m1.nr.left + 2 && m1.nr.left - m1.sr.right <= 24, `Seat 1 token sits beside long name (gap=${(m1.nr.left - m1.sr.right).toFixed(1)} px)`);
  t.expect(m1.tr.top < m1.nr.bottom && m1.tr.bottom > m1.nr.top, 'Seat 1 token and long name stay paired side-by-side');
  t.expect(m1.br.w >= 44 && m1.br.h >= 44, 'Seat 1 pass button meets 44x44 minimum');
  t.equal(m1.cardOverflowX, false, 'Seat 1 long name has zero horizontal overflow at 130%');
  t.equal(m1.docOverflowX, false, 'Seat 1 viewport has zero horizontal overflow at 130%');
  t.equal(m1.broken, 0, 'zero broken images on Seat 1 pass sheet');

  // Confirm Seat 1 and verify matching turn indicator
  await waitFor(t, (s) => s.ui.keyGuard === 0, 2000, 'keyGuard clear for Seat 1 pass');
  if (t.viewport === 'desktop') {
    await t.page.keyboard.press('Space');
  } else {
    await t.page.locator('#modal [data-act="pass"]').tap();
  }
  await phase(t, 'roll');
  const turn1 = await t.page.evaluate(() => ({
    turn: window.__game.getState().trail.turn,
    roll: window.__game.getState().trail.roll,
    focusKey: document.activeElement?.dataset?.key || null,
    turnText: document.querySelector('#panel .turn')?.textContent || '',
    turnShape: document.querySelector('#panel .turn .tok')?.dataset?.shape || null,
  }));
  t.equal(turn1.turn, 1, 'confirmed handoff activates Seat 1');
  t.equal(turn1.roll, null, 'confirming Seat 1 pass does not fire underlying roll');
  t.equal(turn1.focusKey, 'roll:', 'confirming Seat 1 pass focuses Roll');
  t.equal(turn1.turnShape, 'square', 'panel turn header shape matches Seat 1 square');
  t.expect(turn1.turnText.includes('Bartholomew West') && turn1.turnText.includes('Blue square'), 'panel turn header matches Seat 1 name and accessible shape');
}

export const tests = [
  {
    name: 'W5-S2-05 w5a-pass-identity painted (130% type, long name, desktop & 320px): shared centered slot, shielding, keyboard/touch confirm & turn match',
    async run(t) {
      await runPassFlow(t, { fallback: false });
    },
  },
  {
    name: 'W5-S2-05 w5a-pass-identity fallback (?art=0, 130% type, long name, desktop & 320px): identical centered slot, shielding, confirm & turn match',
    url: 'index.html?art=0',
    async run(t) {
      await runPassFlow(t, { fallback: true });
    },
  },
  {
    name: 'W5-S2-05 failed handover pawn image swaps to vector inside centered .pass-tok without losing focus or alignment',
    allowConsoleErrors: true,
    async run(t) {
      const abortSquare = async (route) => route.abort('failed');
      await t.page.route('**/assets/pawn-square.webp', abortSquare);
      try {
        await t.reload();
        if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('setState', { settings: { motion: 'reduced', theme: 'dark', textScale: 1.3, seenCoach: true, passScreen: true, timer: 0, sound: false } });
        await t.game('newGame', { mode: 'trail', target: 4, seed: 92, players: [P0, P1] });
        await t.game('setState', { trail: { phase: 'pass', turn: 1 } });
        await waitFor(t, (s) => s.art.states['pawn-square'] === 'failed', 8000, 'pawn-square failed');
        await t.waitFrames(2);
        const m = await measureHandover(t.page);
        t.equal(m.tokTag, 'CANVAS', 'failed pawn-square swaps to CANVAS inside .pass-tok');
        t.equal(m.tokShape, 'square', 'fallback canvas preserves square shape');
        t.equal(m.activeKey, 'pass:', 'confirm focus preserved across image failure');
        t.expect(Math.abs(m.wr.cx - m.cr.cx) <= 2.5, 'failed-image .pass-who stays centered');
        t.expect(m.sr.right <= m.nr.left + 2 && m.nr.left - m.sr.right <= 24, 'failed-image fallback stays beside long name');
        t.equal(m.broken, 0, 'zero broken images after pawn-square failure');
      } finally {
        await t.page.unroute('**/assets/pawn-square.webp', abortSquare);
      }
    },
  },
];
