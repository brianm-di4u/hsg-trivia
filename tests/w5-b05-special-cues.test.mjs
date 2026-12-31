// WF-7 Wave 5 Batch W5-B05 regression test for W6-S2-02:
// Special board spaces (Grand Jury, Time Warp, Postcard, Post Time, Trolley stop, Start) display
// crisp consequence micro-cues in choose destination rows and hover/long-press map tooltips on
// desktop (1280x800) and mobile (320x568) without inflating row height or duplicating district labels.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, neighborOf, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function triggerTip(t, id) {
  if (t.viewport === 'mobile') {
    if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
    await t.waitForStable(4000);
  }
  const [x, y] = await t.game('act', 'screenOf', id);
  if (t.viewport === 'mobile') {
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      const down = new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true });
      c.dispatchEvent(down);
    }, { x, y });
    const st = await waitFor(t, (v) => v.ui.tip && v.ui.tip.id === id, 4000, `long-press tip on ${id}`);
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    }, { x, y });
    return st.ui.tip.text;
  }
  await t.page.mouse.move(Math.max(4, x - 40), Math.max(4, y - 40));
  await t.page.mouse.move(x, y);
  const st = await waitFor(t, (v) => v.ui.tip && v.ui.tip.id === id, 4000, `hover tip on ${id}`);
  return st.ui.tip.text;
}

export const tests = [
  {
    name: 'W6-S2-02 special-space consequence micro-cues appear in destination rows and map tooltips on desktop & 320x568 mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 502, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const s0 = await t.state();
      const firstOf = (type) => s0.board.types.indexOf(type);

      const cases = [
        { type: 'jury', id: firstOf('jury'), cueRe: /skip turn/i, expectText: 'Risk: miss = skip turn' },
        { type: 'warp', id: firstOf('warp'), cueRe: /3 events.*warp/i, expectText: 'Order 3 events → warp' },
        { type: 'postcard', id: firstOf('postcard'), cueRe: /\+1 ticket/i, expectText: 'History card · +1 ticket' },
        { type: 'wager', id: firstOf('wager'), cueRe: /wager tickets/i, expectText: 'Wager tickets on a question' },
        { type: 'trolley', id: firstOf('trolley'), cueRe: /next turn.*2-ticket ride/i, expectText: 'Next turn: 2-ticket ride' },
        { type: 'start', id: s0.board.start, cueRe: /next turn.*2-ticket ride/i, expectText: 'Next turn: 2-ticket ride' },
      ];

      for (const c of cases) {
        t.expect(c.id >= 0, `found board node for ${c.type} (id=${c.id})`);
        const from = await neighborOf(t, c.id);
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: from, tickets: 5 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');

        const row = await t.page.evaluate((id) => {
          const b = document.querySelector(`#panel .dest[data-arg="${id}"]`);
          if (!b) return null;
          const r = b.getBoundingClientRect();
          const panel = document.querySelector('#panel');
          return {
            name: b.querySelector('.dname')?.textContent?.trim() || '',
            sub: b.querySelector('.dsub')?.textContent?.trim() || '',
            cue: b.querySelector('.special-cue')?.textContent?.trim() || '',
            full: b.innerText.replace(/\s+/g, ' ').trim(),
            height: r.height,
            panelOverflowX: panel.scrollWidth > panel.clientWidth + 1,
          };
        }, c.id);

        t.expect(!!row, `${c.type} (node ${c.id}) present in #panel .dest`);
        t.equal(row.cue, c.expectText, `${c.type} row shows exact consequence cue`);
        t.expect(c.cueRe.test(row.full), `${c.type} row text states consequence: ${row.full}`);
        t.expect(row.height >= 44 && row.height <= 104, `${c.type} row stays compact (${row.height.toFixed(1)}px)`);
        t.equal(row.panelOverflowX, false, `${c.type} row introduces zero panel horizontal overflow`);

        if (c.type === 'jury') await maybeShot(t, 'w5b05-s202-jury-row');
        if (c.type === 'warp') await maybeShot(t, 'w5b05-s202-warp-row');

        const tipText = await triggerTip(t, c.id);
        t.expect(c.cueRe.test(tipText), `${c.type} map tooltip states consequence: ${tipText}`);
      }
    },
  },
  {
    name: 'W6-S2-04 vent_special_cue_communicates_free_optional_ride: both Steam Vents and both Cold Springs state free optional ride in destination rows and map tooltips on desktop & 320x568 mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });
      const w12Dir = process.env.W12_PROOF_DIR || '';

      await soloGame(t, { seed: 524, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      const vents = [
        { id: 3, cold: false, partner: 'Creek mouth vent', label: 'Display Spring vent' },
        { id: 30, cold: false, partner: 'Display Spring vent', label: 'Creek mouth vent' },
        { id: 13, cold: true, partner: 'Happy Hollow Cold Spring', label: 'Bridge Street spring' },
        { id: 47, cold: true, partner: 'Bridge Street spring', label: 'Happy Hollow Cold Spring' },
      ];

      for (const v of vents) {
        const from = await neighborOf(t, v.id);
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: from, tickets: 5 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');

        const row = await t.page.evaluate((id) => {
          const b = document.querySelector(`#panel .dest[data-arg="${id}"]`);
          if (!b) return null;
          const r = b.getBoundingClientRect();
          const panel = document.querySelector('#panel');
          return {
            cue: b.querySelector('.special-cue')?.textContent?.trim() || '',
            full: b.innerText.replace(/\s+/g, ' ').trim(),
            height: r.height,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || panel.scrollWidth > panel.clientWidth + 1,
          };
        }, v.id);

        t.expect(!!row, `${v.label} (node ${v.id}) present in #panel .dest`);
        t.equal(row.cue, 'Free optional ride', `${v.label} .special-cue states Free optional ride`);
        t.expect(/free\s+optional/i.test(row.full) && /\bride\b/i.test(row.full) && row.full.includes(v.partner),
          `${v.label} destination row states free optional ride and partner ${v.partner}: ${row.full}`);
        t.expect(row.height >= 44 && row.height <= 104, `${v.label} destination row stays compact (${row.height.toFixed(1)}px)`);
        t.equal(row.overflowX, false, `${v.label} introduces zero horizontal overflow`);
        if (v.cold) t.expect(!/\bsteam\b|\bvent\b/i.test(row.full), `${v.label} cold spring row keeps zero Steam/vent wording: ${row.full}`);

        const tipText = await triggerTip(t, v.id);
        t.expect(/free\s+optional/i.test(tipText) && /\bride\b/i.test(tipText) && tipText.includes(v.partner),
          `${v.label} map tooltip states free optional ride and partner ${v.partner}: ${tipText}`);
        if (v.cold) t.expect(!/\bsteam\b|\bvent\b/i.test(tipText), `${v.label} cold spring tooltip keeps zero Steam/vent wording: ${tipText}`);

        if (w12Dir && ((t.viewport === 'desktop' && v.id === 3) || (t.viewport === 'mobile' && v.id === 13))) {
          fs.mkdirSync(w12Dir, { recursive: true });
          await t.page.screenshot({ path: path.join(w12Dir, `w12b04-s204-vent-${v.id}-${t.viewport}.png`) });
        }
      }
    },
  },
];
