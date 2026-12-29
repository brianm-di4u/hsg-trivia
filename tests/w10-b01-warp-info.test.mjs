// WF-7 Wave 10 Batch W10-B01 regression tests for W6-S2-02:
// Time Warp landmark picker (.warp-list) displays each missing landmark's trivia category label,
// distinct district name (without duplicating identical landmark/district names), and exact
// unweighted hop distance from the player's current node, dropping the 8x redundant 'landmark question'
// suffix, keeping Grand Promenade trailhead subtitle unchanged when eligible, and causing zero
// horizontal overflow across 1280x800 desktop, 320x568 mobile, and 390x844 mobile.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase } from './helpers.mjs';

const SHOT_DIR = process.env.W10_B01_SHOT_DIR || '';
const CAT_BY_LANDMARK = {
  'Quapaw Baths': { cat: 'Places & Landmarks', short: 'Places', dist: 'Bathhouse Row', distinct: true },
  'Bridge Street': { cat: 'Food & Culture', short: 'Food & Culture', dist: 'Bridge Street', distinct: false },
  'Arlington Hotel': { cat: 'History', short: 'History', dist: 'Central Avenue', distinct: true },
  'Oaklawn': { cat: 'Entertainment', short: 'Entertainment', dist: 'Oaklawn', distinct: false },
  'Lake Ouachita': { cat: 'Nature & Lakes', short: 'Nature & Lakes', dist: 'The Lakes', distinct: true },
  'Whittington Park': { cat: 'Sports', short: 'Sports', dist: 'The Ballfields', distinct: true },
  'Happy Hollow': { cat: 'Legends & Oddities', short: 'Legends', dist: 'Happy Hollow', distinct: false },
  'Park Avenue': { cat: 'People', short: 'People', dist: 'Park Avenue', distinct: false },
};

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function bfsHops(t, from, to) {
  // Compute exact unweighted shortest-path distance over non-spur board graph using public adj hook.
  const s = await t.state();
  const types = s.board.types;
  const seen = new Map([[from, 0]]);
  const q = [from];
  while (q.length) {
    const u = q.shift();
    if (u === to) return seen.get(u);
    const nbrs = await t.game('act', 'adj', u);
    for (const v of nbrs) {
      if (types[v] === 'trail' || types[v] === 'tower') continue;
      if (!seen.has(v)) { seen.set(v, seen.get(u) + 1); q.push(v); }
    }
  }
  return -1;
}

export const tests = [
  {
    name: 'W6-S2-02 warp_picker_shows_category_and_distance: all 8 Time Warp landmarks show category label, exact hops() distance, non-duplicated district, and zero overflow on desktop 1280x800 and mobile 320x568 / 390x844',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];

      for (const [vw, vh, tag] of sizes) {
        await page.setViewportSize({ width: vw, height: vh });
        await soloGame(t, { seed: 102, target: 8, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' } });
        const warpNode = (await t.state()).board.types.indexOf('warp');
        await landOn(t, warpNode);
        await phase(t, 'order');
        await t.game('act', 'orderCorrect');
        await phase(t, 'orderResult');
        await t.game('act', 'continue');
        const st = await phase(t, 'warp');
        await settle(page);

        const fromNode = st.trail.players[0].node;
        t.equal(fromNode, warpNode, `${tag}: traveler stands on Time Warp node ${warpNode}`);

        const info = await page.evaluate(() => {
          const card = document.querySelector('#modal .warp-list');
          const rows = [...(card?.querySelectorAll('[data-act="warp"]') || [])].map((b) => {
            const name = b.querySelector('.dname')?.textContent?.trim() || '';
            const sub = b.querySelector('.dsub')?.textContent?.replace(/\s+/g, ' ').trim() || '';
            const full = b.innerText.replace(/\s+/g, ' ').trim();
            return {
              id: Number(b.dataset.arg),
              name,
              sub,
              full,
              ariaLabel: b.getAttribute('aria-label') || '',
              overflow: b.scrollWidth > b.clientWidth + 1,
            };
          });
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
            rows,
          };
        });

        t.equal(info.overflowX, false, `${tag}: zero horizontal overflow on .warp-list`);
        t.equal(info.rows.length, 8, `${tag}: 0 stamps lists all 8 landmarks`);

        for (const r of info.rows) {
          const meta = CAT_BY_LANDMARK[r.name];
          t.expect(!!meta, `${tag}: recognized landmark "${r.name}"`);
          const dist = await bfsHops(t, fromNode, r.id);
          const distStr = `${dist} ${dist === 1 ? 'space' : 'spaces'} away`;
          t.equal(r.overflow, false, `${tag} ${r.name}: button does not overflow horizontally`);
          t.expect(r.sub.includes(meta.short) || r.sub.includes(meta.cat),
            `${tag} ${r.name}: .dsub includes category "${meta.short}"/"${meta.cat}" (got "${r.sub}")`);
          t.expect(r.full.includes(meta.short) || r.full.includes(meta.cat),
            `${tag} ${r.name}: accessible text includes category (got "${r.full}")`);
          t.expect(r.sub.includes(distStr),
            `${tag} ${r.name}: .dsub includes exact hops distance "${distStr}" (got "${r.sub}")`);
          t.expect(!/landmark question/i.test(r.sub),
            `${tag} ${r.name}: drops redundant "landmark question" suffix (got "${r.sub}")`);
          if (meta.distinct) {
            t.expect(r.sub.includes(meta.dist),
              `${tag} ${r.name}: distinct district "${meta.dist}" shown in .dsub (got "${r.sub}")`);
          } else {
            t.expect(!r.sub.includes(meta.dist),
              `${tag} ${r.name}: identical district "${meta.dist}" is NOT duplicated in .dsub (got "${r.sub}")`);
          }
        }
        await saveShot(page, `w10b01-s202-warp-${tag}`);
      }

      // Eligible case (4/4 stamps on Day Trip): Grand Promenade trailhead keeps movement points subtitle unchanged while missing landmarks show category + hops.
      await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1280, height: 800 });
      await soloGame(t, { seed: 103, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, theme: 'light' } });
      const s0 = await t.state();
      const allCats = Object.keys(s0.board.landmarks);
      await t.game('setState', { trail: { players: [{ stamps: allCats.slice(0, 4) }] } });
      const warpNode = s0.board.types.indexOf('warp');
      await landOn(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'continue');
      await phase(t, 'warp');
      await settle(page);

      const eligRows = await page.evaluate(() => [...document.querySelectorAll('#modal .warp-list [data-act="warp"]')].map((b) => ({
        id: Number(b.dataset.arg),
        name: b.querySelector('.dname')?.textContent?.trim() || '',
        sub: b.querySelector('.dsub')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      })));
      const th = eligRows.find((r) => r.id === s0.board.trailhead);
      t.expect(!!th && /8 movement points to Tower · ends turn/i.test(th.sub),
        `eligible trailhead subtitle preserved unchanged (got "${th?.sub}")`);
      const lm = eligRows.find((r) => r.id !== s0.board.trailhead);
      t.expect(!!lm && /\d+ spaces? away/i.test(lm.sub) && !/landmark question/i.test(lm.sub),
        `eligible missing landmark shows category + hops distance (got "${lm?.sub}")`);
    },
  },
];
