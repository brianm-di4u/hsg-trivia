// WF-7 Wave 12 Batch W12-B04 regression tests for W6-S2-07 (win_screen_row_has_compact_trail_record_entry):
// Verifies that #scene-win places a single compact 'Trail Record' quick-entry button (with unlock badge
// when new achievements/covers are earned) directly inside .win-card > .row above the fold on both
// desktop (1280x800) and portrait mobile (320x568), without hoisting any banner above .standings (CD-WF6-47),
// preserving desktop .cast[0] clearance above the sticky action bar, opening #scene-record cleanly, and
// returning to #scene-win with focus restored to goto:record.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W12_PROOF_DIR || '';
const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];

async function saveProof(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function reachRealVictory(t, viewport) {
  const { page } = t;
  await page.setViewportSize(viewport);
  // Start fresh with a 2-player Trail Game so winning earns achievements & unlocks (e.g. Summit / First win)
  // AND populates .cast closing remarks + .win-record entries naturally.
  await soloGame(t, {
    seed: 1207,
    target: 4,
    players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
    settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' },
  });
  await t.game('setState', {
    trail: {
      round: 9,
      turn: 0,
      phase: 'roll',
      players: [
        { node: 68, stamps: STAMPS_4, tickets: 8, correct: 6, answered: 7 },
        { node: 21, stamps: STAMPS_4.slice(0, 3), tickets: 4, correct: 4, answered: 6 },
      ],
    },
  });
  // Roll 1 from node 68 -> reaches Mountain Tower (69) -> Summit vane -> Take question -> Answer right -> Celebrate -> Win.
  await t.game('act', 'roll', 1);
  await waitFor(t, (s) => s.trail.phase === 'choose', 3000, 'choose tower');
  await t.game('act', 'choose', 69);
  await waitFor(t, (s) => s.trail.phase === 'summit', 3000, 'summit vane');
  await t.game('act', 'continue');
  await waitFor(t, (s) => s.trail.phase === 'question' && s.question?.purpose === 'summit', 3000, 'summit question');
  const q = (await t.state()).question;
  await t.game('act', 'answer', q.correctIndex);
  await waitFor(t, (s) => s.trail.phase === 'feedback', 3000, 'summit feedback');
  await t.game('act', 'continue');
  await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 5000, 'win scene');
  await settle(page);
}

async function measureWinRow(page) {
  return page.evaluate(() => {
    const pg = document.querySelector('#scene-win');
    const card = pg?.querySelector('.win-card');
    const row = card?.querySelector(':scope > .row');
    const recBtns = [...(card?.querySelectorAll('[data-act="goto"][data-arg="record"]') || [])];
    const rowRec = row?.querySelector('[data-act="goto"][data-arg="record"]') || null;
    const badge = rowRec?.querySelector('.rec-badge') || null;
    const standings = card?.querySelector('.standings');
    const winRecord = card?.querySelector('.win-record');
    const cast0 = card?.querySelector('.cast li');
    const rowBtns = [...(row?.querySelectorAll('button, a[href]') || [])].map((b) => ({
      act: b.dataset.act,
      arg: b.dataset.arg || '',
      text: b.textContent.replace(/\s+/g, ' ').trim(),
      rect: b.getBoundingClientRect().toJSON(),
    }));
    let btnOverlap = false;
    for (let i = 0; i < rowBtns.length; i++) {
      for (let j = i + 1; j < rowBtns.length; j++) {
        const a = rowBtns[i].rect, b = rowBtns[j].rect;
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1) btnOverlap = true;
      }
    }
    return {
      scrollTop: Math.round(pg?.scrollTop || 0),
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      recCount: recBtns.length,
      inRow: !!rowRec,
      inWinRecord: !!winRecord?.querySelector('[data-act="goto"][data-arg="record"]'),
      rowRecText: rowRec?.textContent?.replace(/\s+/g, ' ').trim() || '',
      rowRecRect: rowRec?.getBoundingClientRect().toJSON() || null,
      badgeText: badge?.textContent?.trim() || '',
      rowRect: row?.getBoundingClientRect().toJSON() || null,
      standingsRect: standings?.getBoundingClientRect().toJSON() || null,
      winRecordRect: winRecord?.getBoundingClientRect().toJSON() || null,
      cast0Rect: cast0?.getBoundingClientRect().toJSON() || null,
      rowBtns,
      btnOverlap,
      earnedItems: winRecord?.querySelectorAll('li').length || 0,
      toastH: parseFloat(getComputedStyle(document.body).getPropertyValue('--toast-h')) || 0,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-07 desktop 1280x800 Trail Victory places single compact Trail Record button with unlock badge in .win-card > .row above fold while preserving .cast[0] clearance',
    viewports: ['desktop'],
    async run(t) {
      const { page } = t;
      await reachRealVictory(t, { width: 1280, height: 800 });
      const m = await measureWinRow(page);
      t.log('desktop win row: ' + JSON.stringify(m));

      t.equal(m.scrollTop, 0, 'desktop Win starts at scrollTop === 0');
      t.equal(m.overflowX, false, 'desktop Win: zero horizontal overflow');
      t.equal(m.recCount, 1, 'exactly one Trail Record button on #scene-win');
      t.equal(m.inRow, true, 'Trail Record button lives directly inside .win-card > .row');
      t.equal(m.inWinRecord, false, 'no duplicate Trail Record button inside .win-record');
      t.expect(/Trail Record/i.test(m.rowRecText), `row button reads Trail Record (${m.rowRecText})`);
      t.expect(m.earnedItems >= 1 && /^\+\d+$/.test(m.badgeText), `unlock count badge rendered when achievements earned (${m.badgeText}, items=${m.earnedItems})`);
      t.expect(m.rowRecRect && m.rowRecRect.width >= 44 && m.rowRecRect.height >= 44 && m.rowRecRect.top >= 0 && m.rowRecRect.bottom <= 800.5,
        `desktop Trail Record button >= 44x44 above fold (${JSON.stringify(m.rowRecRect)})`);
      t.equal(m.btnOverlap, false, 'desktop .win-card > .row buttons do not overlap');
      t.expect(m.rowRect && m.rowRect.height <= 84, `desktop .win-card > .row stays single-row compact (h=${m.rowRect?.height?.toFixed(1)})`);
      t.expect(m.winRecordRect && m.standingsRect && m.winRecordRect.top >= m.standingsRect.bottom - 1,
        'CD-WF6-47: .win-record stays below .standings (no hoisted unlock banner)');
      t.expect(m.cast0Rect && m.rowRect && (m.cast0Rect.bottom - m.toastH) <= m.rowRect.top + 0.5,
        `CD-WF6-47: desktop .cast[0] clears sticky .row once toast settles (cast0.bottom=${m.cast0Rect?.bottom?.toFixed(1)}, toastH=${m.toastH}, row.top=${m.rowRect?.top?.toFixed(1)})`);
      await saveProof(page, 'w12b04-s207-win-desktop');

      // Click opens Trail Record cleanly and Back restores Win with focus on goto:record.
      await page.locator('#scene-win .win-card > .row [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 3000, 'desktop opened Trail Record');
      await page.locator('#scene-record [data-act="goto"][data-arg="win"]').click();
      await waitFor(t, (s) => s.scene === 'win', 3000, 'desktop returned to Win');
      t.equal(await page.evaluate(() => document.activeElement?.dataset?.key || ''), 'goto:record', 'desktop Back restores focus to Trail Record button');
    },
  },
  {
    name: 'W6-S2-07 mobile 320x568 Trail Victory places compact Trail Record button with unlock badge above fold in .win-card > .row without horizontal overflow',
    viewports: ['mobile'],
    async run(t) {
      const { page } = t;
      await reachRealVictory(t, { width: 320, height: 568 });
      const m = await measureWinRow(page);
      t.log('mobile 320x568 win row: ' + JSON.stringify(m));

      t.equal(m.scrollTop, 0, '320x568 Win starts at scrollTop === 0');
      t.equal(m.overflowX, false, '320x568 Win: zero horizontal overflow');
      t.equal(m.recCount, 1, 'exactly one Trail Record button on mobile #scene-win');
      t.equal(m.inRow, true, 'Trail Record button lives directly inside .win-card > .row on mobile');
      t.equal(m.inWinRecord, false, 'no duplicate Trail Record button inside .win-record on mobile');
      t.expect(/Trail Record/i.test(m.rowRecText), `mobile row button reads Trail Record (${m.rowRecText})`);
      t.expect(m.earnedItems >= 1 && /^\+\d+$/.test(m.badgeText), `mobile unlock count badge rendered (${m.badgeText})`);
      t.expect(m.rowRecRect && m.rowRecRect.width >= 44 && m.rowRecRect.height >= 44 && m.rowRecRect.top >= 0 && m.rowRecRect.bottom <= 568.5,
        `320x568 Trail Record button >= 44x44 and clickable above fold before scrolling (${JSON.stringify(m.rowRecRect)})`);
      t.equal(m.btnOverlap, false, '320x568 .win-card > .row buttons do not overlap');
      t.expect(m.winRecordRect && m.standingsRect && m.winRecordRect.top >= m.standingsRect.bottom - 1,
        'CD-WF6-47: mobile .win-record stays below .standings');
      await saveProof(page, 'w12b04-s207-win-320');

      // Tap above-the-fold Trail Record button BEFORE any scrolling -> opens #scene-record -> Back restores Win + focus.
      await page.locator('#scene-win .win-card > .row [data-act="goto"][data-arg="record"]').tap();
      await waitFor(t, (s) => s.scene === 'record', 3000, 'mobile opened Trail Record above fold');
      await page.locator('#scene-record [data-act="goto"][data-arg="win"]').tap();
      await waitFor(t, (s) => s.scene === 'win', 3000, 'mobile returned to Win');
      t.equal(await page.evaluate(() => document.activeElement?.dataset?.key || ''), 'goto:record', 'mobile Back restores focus to Trail Record button');
    },
  },
];
