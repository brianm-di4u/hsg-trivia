// WF-7 Wave 9 Batch W9-B04 regression tests for W6-S1-03:
// Desktop 1280x800 2-player human-win and AI-win #scene-win screens fit .podium,
// all .standings tbody tr rows, and opening .cast closing remarks completely above
// the sticky .win-card > .row action bar at scrollTop === 0, preserving identical
// traveler ordering, grounded .plinth, and non-overlapping .win-stamps.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B04_SHOT_DIR || '';
const STAMPS_6 = ['History', 'Sports', 'People', 'Food & Culture', 'Places & Landmarks', 'Entertainment'];

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectDesktopWin(page) {
  return page.evaluate(() => {
    const clean = (el) => {
      if (!el) return '';
      const c = el.cloneNode(true);
      c.querySelectorAll('.sr-only').forEach((n) => n.remove());
      return c.textContent.replace(/\s+/g, ' ').trim();
    };
    const pg = document.querySelector('#scene-win');
    const card = pg.querySelector('.win-card');
    const row = card.querySelector(':scope > .row');
    const rr = row.getBoundingClientRect();
    const podium = [...card.querySelectorAll('.podium .pod')].map((li) => ({
      name: clean(li.querySelector('strong')),
      bottom: +li.getBoundingClientRect().bottom.toFixed(1),
    }));
    const standings = [...card.querySelectorAll('.standings tbody tr')].map((tr) => ({
      name: clean(tr.querySelector('td')),
      top: +tr.getBoundingClientRect().top.toFixed(1),
      bottom: +tr.getBoundingClientRect().bottom.toFixed(1),
    }));
    const cast = [...card.querySelectorAll('.cast li')].map((li) => ({
      text: clean(li),
      top: +li.getBoundingClientRect().top.toFixed(1),
      bottom: +li.getBoundingClientRect().bottom.toFixed(1),
    }));
    const plinth = card.querySelector('.plinth-top')?.getBoundingClientRect();
    const stamps = [...card.querySelectorAll('.win-stamps > span')].map((s) => s.getBoundingClientRect());
    let stampOverlap = false;
    for (let i = 0; i < stamps.length; i++) {
      for (let j = i + 1; j < stamps.length; j++) {
        const a = stamps[i], b = stamps[j];
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1) stampOverlap = true;
      }
    }
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      scrollTop: Math.round(pg.scrollTop),
      hasMore: card.classList.contains('has-more'),
      rowTop: +rr.top.toFixed(1),
      rowBot: +rr.bottom.toFixed(1),
      podium,
      standings,
      cast,
      plinthBot: plinth ? +plinth.bottom.toFixed(1) : null,
      stampsTop: stamps.length ? +Math.min(...stamps.map((s) => s.top)).toFixed(1) : null,
      stampOverlap,
      hasWinRecord: !!card.querySelector('.win-record'),
    };
  });
}

export const tests = [
  {
    name: 'W6-S1-03 w6s1_desktop_win_climax_above_fold: 1280x800 2-player human-win (Day) and AI-win (Night) fit all standings rows and opening .cast remark above sticky footer',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });

      const cases = [
        {
          tag: 'human-win',
          theme: 'light',
          shot: 'w9b04-s103-win-human-1280',
          winner: 0,
          players: [
            { kind: 'human', name: 'Scout', node: 69, stamps: STAMPS_6, tickets: 6, correct: 7, answered: 8 },
            { kind: 'ai', name: 'Miss Promenade', level: 'medium', node: 21, stamps: STAMPS_6.slice(0, 4), tickets: 4, correct: 5, answered: 7 },
          ],
          final: [
            { name: 'Miss Promenade', event: 'lose', text: 'My congratulations at the Top! Save me a bench by the spring.' },
          ],
          expectedOrder: ['Scout', 'Miss Promenade'],
        },
        {
          tag: 'ai-win',
          theme: 'dark',
          shot: 'w9b04-s103-win-ai-1280',
          winner: 1,
          players: [
            { kind: 'human', name: 'Ada', node: 46, stamps: STAMPS_6.slice(0, 5), tickets: 5, correct: 6, answered: 8 },
            { kind: 'ai', name: 'The Professor', level: 'hard', node: 69, stamps: STAMPS_6, tickets: 8, correct: 8, answered: 9 },
          ],
          final: [
            { name: 'The Professor', event: 'win', text: 'Every arch along Bathhouse Row has its date—and today the Tower is mine.' },
          ],
          expectedOrder: ['The Professor', 'Ada'],
        },
      ];

      for (const c of cases) {
        await soloGame(t, {
          seed: 103,
          target: 6,
          players: [H1, { kind: 'ai', name: c.players[1].name, level: c.players[1].level }],
          settings: { motion: 'reduced', sound: false, theme: c.theme, timer: 0, seenCoach: true },
        });
        // Seed a realistic Trail Record achievement block too so we verify both with and without sticky .has-more!
        await t.game('setState', {
          lastRecord: {
            best: [{ kind: 'fastest', target: 6, rounds: 11, prev: null }],
            earned: ['first-stamp'],
          },
          trail: {
            phase: 'over',
            winner: c.winner,
            round: 11,
            players: c.players,
            final: c.final,
          },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 5000, `${c.tag} win`);
        await settle(page);

        const m = await inspectDesktopWin(page);
        t.log(`${c.tag}: ` + JSON.stringify(m));
        t.equal(m.overflowX, false, `${c.tag}: zero horizontal overflow`);
        t.equal(m.scrollTop, 0, `${c.tag}: starts at scrollTop === 0`);
        t.equal(m.podium.map((p) => p.name), c.expectedOrder, `${c.tag}: .podium order matches`);
        t.equal(m.standings.map((r) => r.name), c.expectedOrder, `${c.tag}: .standings order matches .podium`);
        t.equal(m.standings.length, 2, `${c.tag}: both standings rows rendered`);
        for (const r of m.standings) {
          t.expect(r.bottom <= m.rowTop + 0.5,
            `${c.tag}: standings row "${r.name}" clears sticky footer (bottom=${r.bottom} <= rowTop=${m.rowTop})`);
        }
        t.expect(m.cast.length >= 1, `${c.tag}: .cast closing remark rendered`);
        t.expect(m.cast[0].bottom <= m.rowTop + 0.5,
          `${c.tag}: first .cast closing remark clears sticky footer (bottom=${m.cast[0].bottom} <= rowTop=${m.rowTop})`);
        t.expect(m.rowBot <= 800.5, `${c.tag}: sticky footer inside 800px viewport (rowBot=${m.rowBot})`);
        t.equal(m.stampOverlap, false, `${c.tag}: zero overlap among .win-stamps`);
        t.expect(m.stampsTop >= m.plinthBot + 2, `${c.tag}: .win-stamps stay below .plinth-top (${m.stampsTop} >= ${m.plinthBot} + 2)`);
        await maybeShot(page, c.shot);
      }
    },
  },
];
