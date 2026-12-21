// WF-7 Wave 3 Batch W3-B08 regression tests for W5-S4-14 (w5a-winner-contact):
// Unified grounded winner plinth slot (.plinth-slot) and single directional contact shadow (.plinth-shadow)
// across all 6 shapes, painted + ?art=0 + missing-image fallback, Day/dusk/Night, Full rise & still Reduced,
// and unobstructed stamp order without overlapping .win-stamps.
import { TOKEN_SHAPES, TOKEN_COLORS, TOKEN_NAMES } from '../src/js/art.js';
import { soloGame, H1, waitFor } from './helpers.mjs';

const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];

async function inspectPlinth(page) {
  return page.evaluate(() => {
    const plinth = document.querySelector('.plinth');
    const slot = document.querySelector('.plinth-slot');
    const shadow = document.querySelector('.plinth-shadow');
    const top = document.querySelector('.plinth-top');
    const tok = document.querySelector('.plinth-slot .tok');
    const stamps = document.querySelector('.win-stamps');
    const h2 = document.querySelector('.win-card h2');
    const pod1 = document.querySelector('.podium .pod.p1');
    const row1 = document.querySelector('.standings tbody tr');
    const rect = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height, cx: (b.left + b.right) / 2 };
    };
    const pr = rect(plinth), sr = rect(shadow), tr = rect(top), tokr = rect(tok), stR = rect(stamps);
    let footY = null, topY = null, botY = null;
    if (tok?.tagName === 'IMG') {
      footY = tokr.top + tokr.h * 0.686;
      topY = tokr.top;
      botY = tokr.bottom;
    } else if (tok?.tagName === 'CANVAS') {
      const d = tok.getContext('2d').getImageData(0, 0, tok.width, tok.height).data;
      let minY = tok.height, maxY = -1;
      for (let y = 0; y < tok.height; y++) {
        for (let x = 0; x < tok.width; x++) {
          if (d[(y * tok.width + x) * 4 + 3] > 20) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
        }
      }
      topY = tokr.top + (minY / tok.height) * tokr.h;
      botY = tokr.top + (maxY / tok.height) * tokr.h;
      footY = botY;
    }
    const csSlot = slot ? getComputedStyle(slot) : null;
    const csShadow = shadow ? getComputedStyle(shadow) : null;
    const csTok = tok ? getComputedStyle(tok) : null;
    const csStamps = [...document.querySelectorAll('.win-stamps span')].map((s) => getComputedStyle(s).animationName);
    return {
      shape: plinth?.dataset?.shape || null,
      tokTag: tok?.tagName || null,
      tokShape: tok?.dataset?.shape || null,
      tokFilter: csTok?.filter || null,
      slotAnim: csSlot?.animationName || null,
      slotTransform: csSlot?.transform || null,
      shadowAnim: csShadow?.animationName || null,
      stampAnims: csStamps,
      pr, sr, tr, tokr, stR,
      footY, topY, botY,
      h2: h2?.textContent || '',
      pod1Text: pod1?.textContent || '',
      row1Text: row1?.textContent || '',
      broken: [...document.querySelectorAll('img')].filter((i) => !i.complete || i.naturalWidth === 0).length,
    };
  });
}

export const tests = [
  {
    name: 'W5-S4-14 w5a-winner-contact painted: all 6 shapes across Day, dusk, Night, Full rise & still Reduced share .plinth-slot and one grounded shadow',
    async run(t) {
      await soloGame(t, { target: 4, seed: 81, players: [H1, { kind: 'human', name: 'Bo' }], settings: { motion: 'reduced', theme: 'light', seenCoach: true, passScreen: false, timer: 0 } });
      await waitFor(t, (s) => s.art.pending === 0, 8000, 'trail art settled');

      // 1. Reduced motion across all 6 shapes in Day, dusk, and Night
      const themes = ['light', 'dusk', 'dark'];
      for (let i = 0; i < TOKEN_SHAPES.length; i++) {
        const shape = TOKEN_SHAPES[i];
        const theme = themes[i % themes.length];
        const name = `Winner ${i + 1}`;
        await t.game('setState', {
          settings: { motion: 'reduced', theme },
          trail: {
            phase: 'over', winner: 0, round: 8,
            players: [
              { node: 69, name, shape, color: TOKEN_COLORS[i], stamps: STAMPS_4, tickets: 6 },
              { node: 21, name: 'Bo', shape: TOKEN_SHAPES[(i + 1) % 6], color: TOKEN_COLORS[(i + 1) % 6], stamps: STAMPS_4.slice(0, 2), tickets: 3 },
            ],
          },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 6000, `win painted ${shape}`);
        const m = await inspectPlinth(t.page);
        t.equal(m.shape, shape, `plinth data-shape matches ${shape}`);
        t.equal(m.tokTag, 'IMG', `painted mode renders IMG inside .plinth-slot for ${shape}`);
        t.equal(m.tokShape, shape, `painted token shape matches ${shape}`);
        t.equal(m.tokFilter, 'none', `painted plinth piece uses no duplicate drop-shadow filter (${shape})`);
        t.equal(m.slotAnim, 'none', `Reduced disables rise-pawn on .plinth-slot (${shape})`);
        t.equal(m.slotTransform, 'none', `Reduced shows settled pose with zero travel (${shape})`);
        t.equal(m.shadowAnim, 'none', `Reduced disables shadow travel (${shape})`);
        t.expect(m.stampAnims.every((a) => a === 'none'), `Reduced keeps dealt stamps still (${shape})`);
        t.expect(m.footY >= m.tr.top && m.footY <= m.tr.bottom, `painted ${shape} (${theme}) foot ${m.footY.toFixed(1)} sits on plinth-top [${m.tr.top.toFixed(1)}, ${m.tr.bottom.toFixed(1)}]`);
        t.expect(m.sr && m.sr.top >= m.tr.top - 2 && m.sr.bottom <= m.tr.bottom + 2, `grounded shadow sits on plinth-top (${shape})`);
        t.expect(m.sr.cx < m.tr.cx, `directional shadow shifts upper-left away from lower-right sun (${shape})`);
        t.expect(m.topY >= m.pr.top - 2, `finial clears plinth top (${shape})`);
        t.expect(m.stR.top >= m.tr.bottom + 2 && m.stR.top >= m.botY - 1, `stamps unobstructed below plinth (${shape}: stamps.top=${m.stR.top.toFixed(1)}, top.bot=${m.tr.bottom.toFixed(1)}, tok.bot=${m.botY.toFixed(1)})`);
        t.expect(m.h2.includes(name), `winner heading preserves original name (${name})`);
        t.expect(m.pod1Text.includes(TOKEN_NAMES[i]) && m.row1Text.includes(TOKEN_NAMES[i]), `podium and standings expose matching shape name ${TOKEN_NAMES[i]}`);
        t.equal(m.broken, 0, `zero broken images for ${shape}`);
      }

      // 2. Full motion: verify shared .plinth-slot rise animation + .plinth-shadow settle
      await t.game('scene', 'title');
      await t.game('setState', { settings: { motion: 'full', theme: 'light' } });
      await t.game('scene', 'win');
      const fullStart = await inspectPlinth(t.page);
      t.equal(fullStart.slotAnim, 'rise-pawn', 'Full motion runs rise-pawn on shared .plinth-slot');
      t.equal(fullStart.shadowAnim, 'rise-shadow', 'Full motion runs rise-shadow on .plinth-shadow');
      await t.page.waitForFunction(() => {
        const s = document.querySelector('.plinth-slot');
        if (!s) return false;
        const anims = s.getAnimations();
        const tf = getComputedStyle(s).transform;
        return anims.every((a) => a.playState === 'finished') && (tf === 'none' || tf === 'matrix(1, 0, 0, 1, 0, 0)') && getComputedStyle(s).opacity === '1';
      }, null, { timeout: 3000 });
      const fullSettled = await inspectPlinth(t.page);
      t.expect(fullSettled.footY >= fullSettled.tr.top && fullSettled.footY <= fullSettled.tr.bottom, 'Full motion settles with foot on plinth-top');
      t.expect(fullSettled.stR.top >= fullSettled.tr.bottom + 2, 'Full motion stamps stay clear after settlement');
    },
  },
  {
    name: 'W5-S4-14 w5a-winner-contact fallback (?art=0): all 6 shapes across Day, dusk, Night, Full & Reduced share .plinth-slot and grounded shadow',
    url: 'index.html?art=0',
    async run(t) {
      await soloGame(t, { target: 4, seed: 82, players: [H1], settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0 } });
      const themes = ['light', 'dusk', 'dark'];
      const bottoms = [];
      for (let i = 0; i < TOKEN_SHAPES.length; i++) {
        const shape = TOKEN_SHAPES[i];
        const theme = themes[i % themes.length];
        await t.game('setState', {
          settings: { motion: 'reduced', theme },
          trail: { phase: 'over', winner: 0, round: 7, players: [{ node: 69, name: `Fallback ${i + 1}`, shape, color: TOKEN_COLORS[i], stamps: STAMPS_4, tickets: 5 }] },
        });
        await t.game('scene', 'win');
        const m = await inspectPlinth(t.page);
        bottoms.push(m.botY);
        t.equal(m.shape, shape, `fallback plinth data-shape matches ${shape}`);
        t.equal(m.tokTag, 'CANVAS', `fallback renders CANVAS inside shared .plinth-slot (${shape})`);
        t.equal(m.slotAnim, 'none', `fallback Reduced disables rise-pawn (${shape})`);
        t.equal(m.shadowAnim, 'none', `fallback Reduced disables shadow travel (${shape})`);
        t.expect(m.botY >= m.tr.top && m.botY <= m.tr.bottom, `fallback ${shape} (${theme}) bottom ${m.botY.toFixed(1)} rests on plinth-top [${m.tr.top.toFixed(1)}, ${m.tr.bottom.toFixed(1)}]`);
        t.expect(m.sr && m.sr.top >= m.tr.top - 2 && m.sr.bottom <= m.tr.bottom + 2 && m.sr.cx < m.tr.cx, `fallback ${shape} has one directional shadow on plinth-top`);
        t.expect(m.topY >= m.pr.top - 2, `fallback ${shape} clears plinth top`);
        t.expect(m.stR.top >= m.tr.bottom + 2 && m.stR.top >= m.botY + 2, `fallback ${shape} stamps unobstructed below plinth`);
      }
      const spread = Math.max(...bottoms) - Math.min(...bottoms);
      t.expect(spread <= 3.0, `fallback 6-shape plinth contact spread ${spread.toFixed(2)} px <= 3.0 px`);

      // Full motion in fallback uses the EXACT SAME .plinth-slot rise-pawn & .plinth-shadow animation!
      await t.game('scene', 'title');
      await t.game('setState', { settings: { motion: 'full', theme: 'dark' } });
      await t.game('scene', 'win');
      const fullFallback = await inspectPlinth(t.page);
      t.equal(fullFallback.slotAnim, 'rise-pawn', 'fallback Full motion runs rise-pawn on shared .plinth-slot');
      t.equal(fullFallback.shadowAnim, 'rise-shadow', 'fallback Full motion runs rise-shadow on .plinth-shadow');
    },
  },
  {
    name: 'W5-S4-14 missing winner pawn image falls back inside .plinth-slot with grounded contact and zero broken images',
    allowConsoleErrors: true,
    async run(t) {
      const abortStar = async (route) => route.abort('failed');
      await t.page.route('**/assets/pawn-star.webp', abortStar);
      try {
        await t.reload();
        await soloGame(t, { target: 4, seed: 83, players: [H1], settings: { motion: 'reduced', theme: 'dark', seenCoach: true, timer: 0 } });
        await t.game('setState', {
          trail: { phase: 'over', winner: 0, round: 10, players: [{ node: 69, name: 'Nova', shape: 'star', color: TOKEN_COLORS[4], stamps: STAMPS_4, tickets: 7 }] },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win' && s.art.states['pawn-star'] === 'failed', 8000, 'pawn-star failed');
        await t.waitFrames(2);
        const m = await inspectPlinth(t.page);
        t.equal(m.tokTag, 'CANVAS', 'failed pawn-star swaps in place to CANVAS inside .plinth-slot');
        t.equal(m.tokShape, 'star', 'fallback canvas keeps star shape');
        t.expect(m.botY >= m.tr.top && m.botY <= m.tr.bottom, 'missing-image fallback winner stays grounded on plinth-top');
        t.expect(m.sr && m.sr.cx < m.tr.cx, 'missing-image fallback keeps single grounded directional shadow');
        t.equal(m.broken, 0, 'zero broken images after pawn-star failure');
      } finally {
        await t.page.unroute('**/assets/pawn-star.webp', abortStar);
      }
    },
  },
];
