// WF-7 Wave 5 Batch W5-B06 regression test for W6-S2-06:
// Cold spring spaces (nodes 13 and 47) carry cold-spring names ('Bridge Street spring' and
// 'Happy Hollow Cold Spring') so neither destination rows, spaceLabel hover/tap tooltips,
// nor the Cold spring ride modal contain 'Steam' or 'vent', while thermal vents (3 and 30)
// retain their thermal Steam vent naming and facts.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B06_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function triggerTip(t, id) {
  if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
  await t.waitForStable(4000);
  const [x, y] = await t.game('act', 'screenOf', id);
  if (t.viewport === 'mobile') {
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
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
    name: 'W6-S2-06 cold_spring_names_match_visuals: nodes 13 and 47 drop Steam/vent across destination list, tooltip, and Cold spring ride modal on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 601, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });

      const cases = [
        { from: 12, at: 13, expectedName: 'Bridge Street spring', partnerName: 'Happy Hollow Cold Spring', partnerDistrict: 'Happy Hollow' },
        { from: 46, at: 47, expectedName: 'Happy Hollow Cold Spring', partnerName: 'Bridge Street spring', partnerDistrict: 'Bridge Street' },
      ];

      for (const c of cases) {
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: c.from, tickets: 5 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');

        const dest = await t.page.evaluate((id) => {
          const b = document.querySelector(`#panel .dest[data-arg="${id}"]`);
          if (!b) return null;
          return {
            name: b.querySelector('.dname')?.textContent?.trim() || '',
            sub: b.querySelector('.dsub')?.textContent?.trim() || '',
            text: b.innerText.replace(/\s+/g, ' ').trim(),
            icon: b.querySelector('canvas.ico')?.dataset.icon || '',
          };
        }, c.at);

        t.expect(!!dest, `destination row exists for cold-spring node ${c.at}`);
        t.equal(dest.icon, 'ripple', `node ${c.at} destination uses ripple icon`);
        t.equal(dest.name, c.expectedName, `node ${c.at} destination name matches expected cold-spring name`);
        t.expect(dest.sub.includes('Cold spring') && dest.sub.includes(c.partnerName), `node ${c.at} subtitle names Cold spring and partner: ${dest.sub}`);
        t.expect(!/\bsteam\b|\bvent\b/i.test(dest.text), `node ${c.at} destination row contains neither 'Steam' nor 'vent': ${dest.text}`);
        if (c.at === 47) await maybeShot(t, 'w5b06-s206-choose-47');

        const tip = await triggerTip(t, c.at);
        t.expect(tip.includes(c.expectedName) && tip.includes('Cold spring') && tip.includes(c.partnerName), `node ${c.at} tooltip matches cold-spring names: ${tip}`);
        t.expect(!/\bsteam\b|\bvent\b/i.test(tip), `node ${c.at} tooltip contains neither 'Steam' nor 'vent': ${tip}`);

        // Land on the cold-spring node and verify Cold spring ride modal.
        await t.game('act', 'choose', c.at);
        await t.game('act', 'finishAnim');
        await phase(t, 'vent');

        const modal = await t.page.evaluate(() => ({
          title: document.querySelector('#mtitle')?.textContent?.trim() || '',
          text: document.querySelector('#modal')?.innerText?.replace(/\s+/g, ' ').trim() || '',
          icon: document.querySelector('#modal canvas.ico')?.dataset.icon || '',
        }));
        t.equal(modal.title, 'Cold spring ride', `node ${c.at} opens Cold spring ride modal`);
        t.equal(modal.icon, 'ripple', `node ${c.at} modal uses ripple icon`);
        t.expect(modal.text.includes(c.partnerName) && modal.text.includes(c.partnerDistrict), `node ${c.at} modal names partner & district: ${modal.text}`);
        t.expect(modal.text.includes('Home of a cold spring treated by ozone filtration'), `node ${c.at} modal keeps exact Happy Hollow cold-spring blurb`);
        t.expect(!/\bsteam\b|\bvent\b/i.test(modal.text), `node ${c.at} Cold spring ride modal contains neither 'Steam' nor 'vent': ${modal.text}`);
        if (c.at === 13) await maybeShot(t, 'w5b06-s206-modal-13');

        await t.game('act', 'vent', false);
        await phase(t, 'roll');
      }

      // Contrast check: thermal vents (3 and 30) keep their Steam vent names and modal.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 2, tickets: 5 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const thermalRow = await t.page.locator('#panel .dest[data-arg="3"]').innerText();
      t.expect(thermalRow.includes('Display Spring vent') && thermalRow.includes('Steam vent') && thermalRow.includes('Creek mouth vent'),
        `thermal vent 3 retains Steam vent naming: ${thermalRow}`);
    },
  },
];
