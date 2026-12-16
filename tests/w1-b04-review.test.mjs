import { soloGame, landOn, phase } from './helpers.mjs';

export const tests = [
  {
    name: 'W1-B04 legible settled reviews and hint removals',
    async run(t) {
      for (const theme of ['light', 'dusk', 'dark']) {
        await soloGame(t, { seed: 297, settings: { theme, motion: 'reduced', seenCoach: true, timer: 30 } });
        const { board } = await t.state();
        for (const [i, id] of Object.values(board.landmarks).entries()) {
          await landOn(t, id);
          await phase(t, 'question');
          if (i === 0) await t.game('act', 'lifeline');
          const q = (await t.state()).question;
          await t.game('act', 'answer', ['wrong', 'correct', 'timeout'][i % 3]);
          await phase(t, 'feedback');
          const rows = await t.page.locator('.ans:visible').evaluateAll(buttons => buttons.map(b => ({
            key: b.querySelector('.key').textContent, mark: b.querySelector('.mark')?.textContent,
            opacity: getComputedStyle(b).opacity, filter: getComputedStyle(b).filter, disabled: b.disabled,
          })));
          t.equal(rows.map(r => r.key), [...'ABCD'].filter((_, j) => !q.removed.includes(j)), 'letters retained');
          t.equal(rows.filter(r => r.mark === '✔').length, 1, 'one correction');
          t.equal(rows.filter(r => r.mark === '✘').length, i % 3 === 0 ? 1 : 0, 'mark actual miss only');
          t.expect(rows.every(r => r.disabled && r.opacity === '1' && r.filter === 'none'), 'opaque disabled ink ' + q.category);
          t.expect(await t.page.locator('.answers').ariaSnapshot().then(s => s.includes(rows[0].key + ' ')), 'accessible letter');
          if (i === 2) {
            await t.page.locator('.answers').scrollIntoViewIfNeeded();
            await t.shot('retired-' + theme, { wait: false });
          }
          await t.game('act', 'continue');
          await phase(t, 'roll');
        }
      }
    },
  },
  {
    name: 'W1-B04 separate award impression and lesson',
    async run(t) {
      for (const [motion, textScale] of [['full', 1], ['reduced', 1.3]]) {
        if (t.viewport === 'mobile') await t.page.setViewportSize({ width: motion === 'full' ? 390 : 320, height: 700 });
        await soloGame(t, { seed: 297, settings: { seenCoach: true, motion, textScale } });
        for (const cat of ['Places & Landmarks', 'People']) {
          await landOn(t, (await t.state()).board.landmarks[cat]);
          await t.game('act', 'answer', 'correct');
          await phase(t, 'feedback');
          const result = await t.page.evaluate(() => {
            const seal = document.querySelector('.slam'), r = seal.getBoundingClientRect();
            return { clipped: getComputedStyle(seal).overflow === 'clip',
              leads: document.querySelector('.qcard').firstElementChild.matches('.fb.ok'),
              clear: [...document.querySelectorAll('.fb p, .ans, .mfoot')].every(el => {
                const b = el.getBoundingClientRect();
                return b.right <= r.left || b.left >= r.right || b.top >= r.bottom || b.bottom <= r.top;
              }), bounds: r.toJSON() };
          });
          t.log(motion, cat, result);
          t.expect(result.clipped && result.leads && result.clear, 'own envelope at full impact and rest');
          if (cat === 'People') await t.shot('award-' + motion);
          await t.game('act', 'continue');
          await phase(t, 'roll');
        }
      }
    },
  },
];
