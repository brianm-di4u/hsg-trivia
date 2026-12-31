// W10-B02 (W6-S3-04): Render a concise non-interactive Express explanation and fast-return hint
// in #panel during phase === 'roll' when a qualified human traveler off the Mountain Spur has no
// Final Lap free rides (!(p.lap > 0)), keeping expressTarget() and canExpress() rules unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, soloGame, phase } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const STAMPS_4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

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
    name: 'W6-S3-04 qualified_leader_return_route_clarity: qualified off-spur leader with lap 0/undefined and >=6 tickets sees Express explanation and Grand Promenade return routes with 0 Express CTA and 0 overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await soloGame(t, {
          seed: 304,
          target: 4,
          players: [H1, H2],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
        });
        const s0 = await t.state();
        const outerNode = s0.board.landmarks['Nature & Lakes']; // node 32 Lake Ouachita
        const trailhead = s0.board.trailhead; // node 6

        // 1. Pre-target: Express button is present; no .express-note.
        t.equal(await page.locator('#panel .express-note').count(), 0, `${tag}: pre-target omits .express-note`);

        // 2. Qualified leader at Lake Ouachita (node 32) with natural undefined lap and 8 tickets:
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            lapBell: true,
            players: [
              { node: outerNode, stamps: STAMPS_4.slice(), tickets: 8 },
              { node: 0, stamps: ['History'], tickets: 3, lap: 3 },
            ],
          },
        });
        await phase(t, 'roll');
        await settle(page);

        const naturalInfo = await page.evaluate(() => {
          const panel = document.querySelector('#panel');
          const note = panel?.querySelector('.express-note');
          return {
            expressBtns: panel?.querySelectorAll('[data-act="express"]').length || 0,
            noteCount: panel?.querySelectorAll('.express-note').length || 0,
            tagName: note?.tagName || '',
            text: note?.innerText.replace(/\s+/g, ' ').trim() || '',
            overflowDoc: document.documentElement.scrollWidth > innerWidth + 1,
            overflowPanel: panel ? panel.scrollWidth > panel.clientWidth + 1 : false,
          };
        });
        t.equal(naturalInfo.expressBtns, 0, `${tag}: paid Express button remains absent for qualified leader (natural lap undefined)`);
        t.equal(naturalInfo.noteCount, 1, `${tag}: renders one .express-note hint for qualified off-spur leader (lap undefined)`);
        t.equal(naturalInfo.tagName, 'P', `${tag}: .express-note is non-interactive <p>`);
        t.expect(/Express/i.test(naturalInfo.text) && /unstamped landmark/i.test(naturalInfo.text) && /Final Lap/i.test(naturalInfo.text),
          `${tag}: explains why Express is inactive after qualifying: "${naturalInfo.text}"`);
        t.expect(/Grand Promenade/i.test(naturalInfo.text) && /Trolley/i.test(naturalInfo.text) && /Steam Vent/i.test(naturalInfo.text) && /Time Warp/i.test(naturalInfo.text),
          `${tag}: names active return routes toward Grand Promenade: "${naturalInfo.text}"`);
        t.equal(naturalInfo.overflowDoc, false, `${tag}: zero document horizontal overflow`);
        t.equal(naturalInfo.overflowPanel, false, `${tag}: zero #panel horizontal overflow`);

        // 3. Explicit lap === 0 at node 32 with 6 tickets: identical hint, canExpress remains false.
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            players: [{ node: outerNode, stamps: STAMPS_4.slice(), tickets: 6, lap: 0 }, {}],
          },
        });
        await settle(page);
        t.equal(await page.locator('#panel [data-act="express"]').count(), 0, `${tag}: lap=0 paid Express remains absent`);
        t.equal(await page.locator('#panel .express-note').count(), 1, `${tag}: lap=0 displays .express-note`);
        if (tag === 'desktop' || tag === '390') await saveProof(t, `w10b02-s304-qualified-express-${tag}`);

        // 4. Qualified off-spur WITH lap > 0: free Final Lap Express button shows and .express-note disappears.
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            players: [{ node: outerNode, stamps: STAMPS_4.slice(), tickets: 6, lap: 2 }, {}],
          },
        });
        await settle(page);
        t.equal(await page.locator('#panel [data-act="express"]').count(), 1, `${tag}: lap=2 shows free Final Lap Express CTA`);
        t.equal(await page.locator('#panel .express-note').count(), 0, `${tag}: lap=2 hides .express-note`);

        // 5. At Grand Promenade trailhead (node 6) and on Mountain Spur (node 60): .express-note is absent.
        for (const nodeId of [trailhead, 60]) {
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              players: [{ node: nodeId, stamps: STAMPS_4.slice(), tickets: 8, lap: 0 }, {}],
            },
          });
          await settle(page);
          t.equal(await page.locator('#panel [data-act="express"]').count(), 0, `${tag} node ${nodeId}: no Express button`);
          t.equal(await page.locator('#panel .express-note').count(), 0, `${tag} node ${nodeId}: no .express-note at trailhead/spur`);
        }
      }
    },
  },
  {
    name: 'W6-S1-03 qualified_downtown_hint_avoids_outward_transit: qualified leader within 6 spaces of Grand Promenade (nodes 0 and 3) gets roll-toward-trailhead note without outward Trolley/Steam Vent/Time Warp advice',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, '320'], [390, 844, '390']] : [[1280, 800, 'desktop']];
      const w12Dir = process.env.W12_PROOF_DIR || '';

      for (const [w, h, tag] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await soloGame(t, {
          seed: 305,
          target: 4,
          players: [H1, H2],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
        });

        for (const [nodeId, label] of [[0, 'Arlington Lawn (6 spaces)'], [3, 'Display Spring vent (3 spaces)']]) {
          await t.game('setState', {
            trail: {
              turn: 0,
              phase: 'roll',
              lapBell: true,
              players: [
                { node: nodeId, stamps: STAMPS_4.slice(), tickets: 6, lap: 0 },
                { node: 25, stamps: ['History'], tickets: 3, lap: 3 },
              ],
            },
          });
          await phase(t, 'roll');
          await settle(page);

          const info = await page.evaluate(() => {
            const panel = document.querySelector('#panel');
            const note = panel?.querySelector('.express-note');
            return {
              expressBtns: panel?.querySelectorAll('[data-act="express"]').length || 0,
              noteCount: panel?.querySelectorAll('.express-note').length || 0,
              tagName: note?.tagName || '',
              text: note?.innerText.replace(/\s+/g, ' ').trim() || '',
              overflowDoc: document.documentElement.scrollWidth > innerWidth + 1,
              overflowPanel: panel ? panel.scrollWidth > panel.clientWidth + 1 : false,
            };
          });

          t.equal(info.expressBtns, 0, `${tag} ${label}: 0 paid Express CTA`);
          t.equal(info.noteCount, 1, `${tag} ${label}: renders 1 .express-note`);
          t.equal(info.tagName, 'P', `${tag} ${label}: .express-note is non-interactive <p>`);
          t.expect(/Express/i.test(info.text) && /unstamped landmark/i.test(info.text) && /Final Lap/i.test(info.text),
            `${tag} ${label}: explains Express inactivity: "${info.text}"`);
          t.expect(/\broll\b/i.test(info.text) && /Grand Promenade/i.test(info.text),
            `${tag} ${label}: directs player to roll toward Grand Promenade: "${info.text}"`);
          t.expect(!/Trolley|Steam Vent|Time Warp/i.test(info.text),
            `${tag} ${label}: does not recommend outward Trolley/Steam Vent/Time Warp: "${info.text}"`);
          t.equal(info.overflowDoc, false, `${tag} ${label}: zero document horizontal overflow`);
          t.equal(info.overflowPanel, false, `${tag} ${label}: zero #panel horizontal overflow`);

          if (w12Dir && nodeId === 0 && (tag === 'desktop' || tag === '390')) {
            fs.mkdirSync(w12Dir, { recursive: true });
            await page.screenshot({ path: path.join(w12Dir, `w12b04-s103-node0-${tag}.png`) });
          }
        }
      }
    },
  },
];
