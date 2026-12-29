// WF-7 Wave 10 Batch W10-B05 regression tests for W6-S4-01 (callout_clears_active_choice_tickets, CD-WF6-41):
// During active human choose (and travelOffer), paintCall() avoids active destination rings,
// every numbered ticket in view.travelMarks.tickets (plus corner stars), #btn-zoom, and sibling
// callouts (bubbleBox vs tipBox), preserving voiced AI quips whenever clear space exists and
// suppressing drawBubble() during human choose only when zero candidate slots clear active tickets.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
  const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  return +(ox * oy).toFixed(1);
}

function ticketRects(tk) {
  const r = tk.r || 10;
  const out = [{ l: tk.x - r, r: tk.x + r, t: tk.y - r, b: tk.y + r }];
  if (tk.star && Number.isFinite(tk.sx) && Number.isFinite(tk.sy)) {
    out.push({ l: tk.sx - 4, r: tk.sx + 4, t: tk.sy - 4, b: tk.sy + 4 });
  }
  return out;
}

async function triggerAiQuipOnLandmark(t, aiStartNode, humanNode) {
  await t.game('act', 'stopAI');
  await t.game('setState', {
    trail: {
      turn: 1,
      phase: 'roll',
      roll: null,
      dests: [],
      pending: null,
      round: 1,
      players: [
        { node: humanNode, stamps: [], tickets: 3 },
        { node: aiStartNode, stamps: [], tickets: 3 },
      ],
    },
  });
  await t.game('act', 'stopAI');
  await t.game('act', 'roll', 1);
  const ch = await phase(t, 'choose');
  const dest = ch.trail.dests.find((id) => ch.board.types[id] === 'landmark')
    ?? ch.trail.dests.find((id) => ['cat', 'district'].includes(ch.board.types[id]))
    ?? ch.trail.dests[0];
  await t.game('act', 'choose', dest);
  await phase(t, 'question');
  await t.game('act', 'answer', ch.board.types[dest] === 'landmark' ? 'right' : 'wrong');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await t.game('act', 'stopAI');
  await waitFor(t, (s) => s.trail?.turn === 0 && s.trail?.phase === 'roll' && !!s.ui.bubble, 4000, 'AI quip active on human turn');
}

async function triggerTip(t, nodeId) {
  const [x, y] = await t.game('act', 'screenOf', nodeId);
  if (t.viewport === 'mobile') {
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    }, { x, y });
    await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === nodeId, 4000, `long-press tip on N${nodeId}`);
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    }, { x, y });
  } else {
    await t.page.mouse.move(Math.max(4, x - 36), Math.max(4, y - 36));
    await t.page.mouse.move(x, y);
    await waitFor(t, (s) => s.ui.tip && s.ui.tip.id === nodeId, 4000, `hover tip on N${nodeId}`);
  }
}

export const tests = [
  {
    name: 'W6-S4-01 callout_clears_active_choice_tickets: bubbleBox and tipBox clear all active destination tickets, sibling callout, and #btn-zoom while preserving AI quips when clear slots exist',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      for (const theme of ['dark', 'light']) {
        await soloGame(t, {
          seed: 19,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme, passScreen: false },
        });
        await t.game('act', 'stopAI');
        await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${t.viewport} ${theme} ready`);
        if ((await t.state()).ui.camera !== 'fit') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'fit', 3000, 'fit camera');
        }
        await t.waitFrames(3);

        // AI starts at N0, moves 1 step to Arlington Hotel (N21) landmark and earns stamp -> guaranteed AI quip right beside Start.
        await triggerAiQuipOnLandmark(t, 0, 0);
        // Human rolls 2 from Start -> 4+ legal destinations around N0/N21/Row (N57, N21 neighbors, N2, N49/50, etc.).
        await t.game('act', 'roll', 2);
        await phase(t, 'choose');
        await waitFor(t, (s) => s.ui.rings === 1, 4000, `${t.viewport} ${theme} rings visible`);
        await t.waitFrames(2);

        // Inspect a destination node right inside the active cluster (ticket #4 / N2 / N5 / N21).
        const dests = (await t.state()).trail.dests;
        const inspectId = dests[Math.min(3, dests.length - 1)] ?? dests[0];
        await triggerTip(t, inspectId);
        await t.waitFrames(3);

        const m = await page.evaluate(() => {
          const g = window.__game.act('geo');
          const cv = document.getElementById('board');
          const br = cv.getBoundingClientRect();
          const zr = document.getElementById('btn-zoom').getBoundingClientRect();
          return {
            boardW: +br.width.toFixed(1),
            boardH: +br.height.toFixed(1),
            zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
            bubble: g.bubble,
            tip: g.tip,
            tickets: g.travelMarks?.tickets || [],
            uiBubble: window.__game.getState().ui.bubble,
          };
        });

        t.log(`${t.viewport} ${theme} choose: tickets=${m.tickets.length} bubble=${JSON.stringify(m.bubble ? [m.bubble.x, m.bubble.y, m.bubble.w, m.bubble.h] : null)} tip=${JSON.stringify(m.tip ? [m.tip.x, m.tip.y, m.tip.w, m.tip.h] : null)}`);
        t.expect(m.tickets.length >= 3, `${t.viewport} ${theme}: active choose tickets rendered (${m.tickets.length} >= 3)`);
        t.expect(!!m.uiBubble, `${t.viewport} ${theme}: AI quip state preserved`);
        t.expect(!!m.bubble, `${t.viewport} ${theme}: CD-WF6-41 voiced AI bubble still renders in clear slot on ${m.boardW}x${m.boardH} board`);
        t.expect(!!m.tip, `${t.viewport} ${theme}: hover/long-press tip renders`);

        const bRect = { l: m.bubble.x, r: m.bubble.x + m.bubble.w, t: m.bubble.y, b: m.bubble.y + m.bubble.h };
        const tRect = { l: m.tip.x, r: m.tip.x + m.tip.w, t: m.tip.y, b: m.tip.y + m.tip.h };

        // Zero overlap between sibling callouts (bubbleBox vs tipBox)
        t.equal(overlapArea(bRect, tRect), 0, `${t.viewport} ${theme}: 0 px overlap between bubbleBox and tipBox`);
        // Zero overlap with #btn-zoom
        t.equal(overlapArea(bRect, m.zoom), 0, `${t.viewport} ${theme}: bubbleBox 0 px overlap with #btn-zoom`);
        t.equal(overlapArea(tRect, m.zoom), 0, `${t.viewport} ${theme}: tipBox 0 px overlap with #btn-zoom`);
        // Both stay within #board bounds
        t.expect(bRect.l >= 0 && bRect.t >= 0 && bRect.r <= m.boardW + 0.5 && bRect.b <= m.boardH + 0.5, `${t.viewport} ${theme}: bubbleBox inside #board`);
        t.expect(tRect.l >= 0 && tRect.t >= 0 && tRect.r <= m.boardW + 0.5 && tRect.b <= m.boardH + 0.5, `${t.viewport} ${theme}: tipBox inside #board`);

        // Zero overlap with EVERY active numbered destination ticket (and corner star)
        for (const tk of m.tickets) {
          for (const tr of ticketRects(tk)) {
            t.equal(overlapArea(bRect, tr), 0, `${t.viewport} ${theme}: bubbleBox clears ticket #${tk.num} (N${tk.id})`);
            t.equal(overlapArea(tRect, tr), 0, `${t.viewport} ${theme}: tipBox clears ticket #${tk.num} (N${tk.id})`);
          }
        }

        if (theme === 'dark') await maybeShot(page, `w10b05-s401-callout-choose-${t.viewport}-dark`);
        if (theme === 'light' && !mobile) await maybeShot(page, 'w10b05-s401-callout-choose-desktop-light');

        // Also test a second active destination inside the Bathhouse Row cluster (roll 1 -> N21, N57, N49, N1)
        await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 0 }, { node: 21 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await waitFor(t, (s) => s.ui.rings === 1, 4000, `${t.viewport} ${theme} roll-1 rings`);
        await triggerTip(t, 21);
        await t.waitFrames(2);
        const m1 = await page.evaluate(() => {
          const g = window.__game.act('geo');
          const br = document.getElementById('board').getBoundingClientRect();
          const zr = document.getElementById('btn-zoom').getBoundingClientRect();
          return {
            zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
            bubble: g.bubble,
            tip: g.tip,
            tickets: g.travelMarks?.tickets || [],
          };
        });
        t.expect(!!m1.tip && m1.tickets.length >= 4, `${t.viewport} ${theme} roll-1: tip and 4 tickets rendered`);
        const t1 = { l: m1.tip.x, r: m1.tip.x + m1.tip.w, t: m1.tip.y, b: m1.tip.y + m1.tip.h };
        t.equal(overlapArea(t1, m1.zoom), 0, `${t.viewport} ${theme} roll-1: tip clears #btn-zoom`);
        for (const tk of m1.tickets) {
          for (const tr of ticketRects(tk)) {
            t.equal(overlapArea(t1, tr), 0, `${t.viewport} ${theme} roll-1: tip clears ticket #${tk.num} (N${tk.id})`);
            if (m1.bubble) {
              const b1 = { l: m1.bubble.x, r: m1.bubble.x + m1.bubble.w, t: m1.bubble.y, b: m1.bubble.y + m1.bubble.h };
              t.equal(overlapArea(b1, tr), 0, `${t.viewport} ${theme} roll-1: bubble clears ticket #${tk.num} (N${tk.id})`);
            }
          }
        }
        if (m1.bubble) {
          const b1 = { l: m1.bubble.x, r: m1.bubble.x + m1.bubble.w, t: m1.bubble.y, b: m1.bubble.y + m1.bubble.h };
          t.equal(overlapArea(b1, t1), 0, `${t.viewport} ${theme} roll-1: bubble clears tip`);
        }
      }
    },
  },
  {
    name: 'W6-S4-01 travelOffer_and_conditional_suppression: tipBox clears Trolley travelOffer tickets and drawBubble suppresses only when zero clear slots exist during human choose (CD-WF6-41)',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, {
        seed: 23,
        target: 6,
        players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme: 'light', passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'trolley ready');
      if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitFrames(2);

      // 1. Trolley travelOffer: open Trolley picker at Start (N0) and hover a Trolley stop -> tip clears all travelOffer tickets.
      await t.game('setState', { trail: { turn: 0, phase: 'roll', players: [{ node: 0, tickets: 4 }, { node: 21, tickets: 3 }] } });
      await t.game('act', 'ui', 'trolley-open');
      await waitFor(t, (s) => s.ui.modal === 'trolley' && !!s.ui.travelPreview, 4000, 'trolley open');
      await t.waitFrames(3);
      const tks = (await t.game('act', 'geo')).travelMarks?.tickets || [];
      t.expect(tks.length >= 2, `trolley travelOffer renders tickets (${tks.length} >= 2)`);
      await triggerTip(t, tks[0].id);
      await t.waitFrames(2);
      const tm = await page.evaluate(() => {
        const g = window.__game.act('geo');
        const br = document.getElementById('board').getBoundingClientRect();
        const zr = document.getElementById('btn-zoom').getBoundingClientRect();
        return {
          zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
          tip: g.tip,
          tickets: g.travelMarks?.tickets || [],
        };
      });
      t.expect(!!tm.tip, 'trolley travelOffer tip rendered');
      const tr0 = { l: tm.tip.x, r: tm.tip.x + tm.tip.w, t: tm.tip.y, b: tm.tip.y + tm.tip.h };
      t.equal(overlapArea(tr0, tm.zoom), 0, 'trolley tip clears #btn-zoom');
      for (const tk of tm.tickets) {
        for (const r of ticketRects(tk)) t.equal(overlapArea(tr0, r), 0, `trolley tip clears ticket #${tk.num} (N${tk.id})`);
      }

      // Close trolley modal
      await page.click('#modal [data-act="close-modal"], #modal .btn:has-text("Cancel")');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'trolley closed');

      // 2. Cramped viewport conditional suppression (CD-WF6-41): when zero slots clear active tickets on a tiny stage,
      //    drawBubble suppresses cleanly (geo.bubble === null) without deleting view.bubble; leaving choose restores it.
      await page.setViewportSize({ width: 220, height: 340 });
      await t.waitFrames(3);
      await triggerAiQuipOnLandmark(t, 0, 0);
      await t.game('act', 'roll', 6);
      await phase(t, 'choose');
      await waitFor(t, (s) => s.ui.rings === 1, 4000, 'cramped choose rings');
      await t.waitFrames(3);
      const cramped = await page.evaluate(() => {
        const g = window.__game.act('geo');
        const br = document.getElementById('board').getBoundingClientRect();
        const zr = document.getElementById('btn-zoom').getBoundingClientRect();
        return {
          board: [Math.round(br.width), Math.round(br.height)],
          zoom: { l: zr.left - br.left, r: zr.right - br.left, t: zr.top - br.top, b: zr.bottom - br.top },
          bubble: g.bubble,
          tickets: g.travelMarks?.tickets || [],
          uiBubble: window.__game.getState().ui.bubble,
        };
      });
      t.log('cramped choose: ' + JSON.stringify({ board: cramped.board, tickets: cramped.tickets.length, suppressed: !cramped.bubble, uiBubble: !!cramped.uiBubble }));
      t.expect(!!cramped.uiBubble, 'CD-WF6-41: view.bubble state stays intact during cramped choose');
      if (cramped.bubble) {
        // If a clear slot actually existed even at 220x340, verify it truly had 0 overlap with every ticket and #btn-zoom!
        const br = { l: cramped.bubble.x, r: cramped.bubble.x + cramped.bubble.w, t: cramped.bubble.y, b: cramped.bubble.y + cramped.bubble.h };
        t.equal(overlapArea(br, cramped.zoom), 0, 'cramped bubble clears #btn-zoom');
        for (const tk of cramped.tickets) for (const r of ticketRects(tk)) t.equal(overlapArea(br, r), 0, `cramped bubble clears ticket #${tk.num}`);
      } else {
        // Suppressed during choose -> verify returning to roll phase paints the bubble again!
        await t.game('setState', { trail: { turn: 0, phase: 'roll', roll: null, dests: [], pending: null } });
        await waitFor(t, (s) => s.trail?.phase === 'roll', 3000, 'back to roll');
        await t.waitFrames(3);
        const restored = await page.evaluate(() => window.__game.act('geo').bubble);
        t.expect(!!restored, 'CD-WF6-41: suppressed AI quip renders cleanly once choose ends');
      }
    },
  },
];
