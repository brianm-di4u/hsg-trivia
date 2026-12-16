import { soloGame, landOn } from './helpers.mjs';

export const tests = [
  {
    name: 'W1-B04 ink and enamel keyboard treatment',
    async run(t) {
      const p = t.page;
      for (const theme of ['light', 'dark', 'dusk']) {
        await soloGame(t, { seed: 297, settings: { theme, motion: 'reduced', seenCoach: true, timer: 30 } });
        await p.keyboard.press('Tab');
        const roll = p.locator('[data-act="roll"]');
        await roll.focus();
        const focused = await roll.evaluate(b => {
          const s = getComputedStyle(b);
          return [b.matches(':focus-visible'), s.outlineStyle, s.outlineColor, s.boxShadow];
        });
        t.log(theme, focused);
        t.expect(focused[0] && focused[1] === 'solid' && focused[3].includes('inset') &&
          focused[3].includes('0px 0px 0px 2px'), 'second stroke plus bevel');
        await landOn(t, 5);
        const treatment = await p.locator('.qcard').evaluate(card => {
          const cat = getComputedStyle(card.querySelector('.qcat'));
          return [cat.filter, cat.color === getComputedStyle(card).color,
            [...card.querySelectorAll('.qcap,.qera')].every(el => getComputedStyle(el).backgroundColor.startsWith('rgb('))];
        });
        t.equal(treatment, ['none', true, true], 'paper ink and solid caption stock');
        const keys = [];
        for (let i = 0; i < 5; i++) {
          const key = await p.evaluate(() => {
            const el = document.activeElement, css = getComputedStyle(el);
            if (el.matches(':focus-visible') && css.outlineStyle === 'solid' && css.boxShadow !== 'none') return el.dataset.key;
          });
          keys.push(key);
          if (i < 4) await p.keyboard.press('Tab');
        }
        t.equal(keys, ['ans0', 'ans1', 'ans2', 'ans3', 'lifeline:'], 'visible edge through all choices');
        await p.keyboard.press('Shift+Tab');
        await t.shot('focus-D-' + theme, { wait: false });
      }
    },
  },
  {
    name: 'W1-B04 upper inset and compact touch targets',
    viewports: ['mobile'],
    async run(t) {
      await t.game('setState', { settings: { motion: 'reduced', textScale: 1.3 } });
      await t.page.evaluate(() => {
        const root = document.documentElement;
        root.classList.add('android');
        root.style.setProperty('--sat', '28px');
        root.style.setProperty('--sab', '24px');
      });
      await t.game('scene', 'setup');
      for (const width of [320, 360, 375, 390, 412, 430]) {
        await t.page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        const bounds = await t.page.locator('#topbar button').evaluateAll(bs => bs.map(b => {
          const r = b.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height, r.right, r.bottom];
        }));
        t.log(width, bounds);
        t.expect(bounds.every(([x, y, w, h, right, bottom]) => w >= 44 && h >= 44 && x >= 32 &&
          right <= width - 32 && y >= 28 && bottom <= 76), 'header controls ' + width);
        const fits = await t.page.locator('.seat select').evaluateAll(els => els.every(el => {
          const cs = getComputedStyle(el), ctx = document.createElement('canvas').getContext('2d');
          ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
          const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          return [...el.options].every(opt => ctx.measureText(opt.text).width <= room);
        }));
        t.expect(fits, 'whole player-type label ' + width);
        if (width === 320) await t.shot('android-320-inset', { wait: false });
      }
    },
  },
];
