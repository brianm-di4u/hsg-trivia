import { H1, H2, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const districts = ['Bathhouse Row', 'Bridge Street', 'Central Avenue', 'Oaklawn', 'The Lakes', 'The Ballfields', 'Happy Hollow', 'Park Avenue'];
const categories = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const sets = [districts.map((_, i) => i), [0, 3], [2, 6]];
const themes = ['light', 'dark'];

export const tests = [true, false].flatMap(art => themes.map(theme => ({
  name: 'W1-B02 monochrome progress ' + theme + (art ? ' painted' : ' fallback'),
  url: art ? 'index.html' : 'index.html?art=0',
  async run(t) {
    const page = t.page, mobile = t.viewport === 'mobile';
    const prefix = theme + (art ? '-paint' : '-vector');
    const settings = { theme, motion: 'reduced', seenCoach: true, timer: 0, textScale: art ? 1 : 1.3 };
    if (mobile) await page.setViewportSize(theme === 'light' ? { width: 320, height: 568 } : { width: 430, height: 860 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'achromatopsia' });
    const capture = async (id, selector) => {
      const el = page.locator(selector);
      await el.scrollIntoViewIfNeeded({ timeout: 3000 });
      const ax = await el.ariaSnapshot();
      t.log(prefix, id, ax);
      await t.shot(prefix + '-' + id, { wait: false });
      return ax;
    };
    const activate = async selector => {
      const button = page.locator(selector);
      if (mobile) await button.tap({ timeout: 3500 });
      else {
        await waitFor(t, s => s.ui.keyGuard === 0, 3000, 'previous action key released');
        await button.press('Enter', { timeout: 3500 });
      }
    };
    await t.seed(297);
    await t.game('setState', { settings });
    for (const mode of ['daily', 'era', 'quick']) {
      await t.game('newGame', { mode, era: 'roaring', date: '2026-12-12', seed: 297 });
      const total = mode === 'daily' ? 7 : 10;
      for (let i = 0; i < total; i++) {
        if (i === 2) {
          const ax = await capture(mode, '.dots');
          t.expect(ax.includes('1 correct · 2 wrong · 3 current · 4 upcoming'), 'history in tree ' + mode);
          const cells = await page.locator('.dots span').evaluateAll(els => els.map(el => [el.textContent, el.className]));
          t.equal(cells.length, total, 'question count');
          t.equal(cells.slice(0, 4), [['✔', 'correct'], ['✘', 'wrong'], ['', 'current cur'], ['', 'upcoming']], 'four distinct marks');
          if (mode !== 'quick') break;
        }
        await t.game('act', 'answer', i % 2 ? 'wrong' : 'correct');
        if (i === 1) await activate('[data-act="quiz-next"]');
        else await t.game('act', 'continue');
      }
    }
    await waitFor(t, s => s.scene === 'results');
    const review = await capture('results', '.review');
    t.equal(review.match(/img "(correct|wrong)"/g), Array.from({ length: 10 }, (_, i) => i % 2 ? 'img "wrong"' : 'img "correct"'), 'accessible alternating review');
    await soloGame(t, { settings, seed: 297, target: 8, players: [H1, H2, { kind: 'human', name: 'Cal' }] });
    await t.game('setState', { trail: { players: sets.map((ids, i) => ({ stamps: ids.map(id => categories[id]), tickets: 7 - i })) } });
    await waitFor(t, s => s.art.pending === 0);
    const checkRows = async selector => {
      const rows = page.locator(selector);
      t.equal(await rows.count(), 3, 'all travelers');
      const symbols = [];
      for (const [i, ids] of sets.entries()) {
        const row = rows.nth(i);
        const tree = await row.ariaSnapshot();
        t.log(selector, i, tree);
        t.expect(tree.includes(['Ada', 'Bo', 'Cal'][i]), 'rank or seat');
        for (const id of ids) t.expect(tree.includes(districts[id]), 'named ' + districts[id]);
        const icons = await row.locator('canvas.pip').evaluateAll(els => els.map(el => el.dataset.icon));
        t.equal(icons.length, ids.length, 'earned count');
        symbols.push(icons);
      }
      return symbols;
    };
    const icons = await checkRows('#panel .pl');
    t.equal(new Set(icons[0]).size, 8, 'eight distinct symbols');
    await capture('roster', '#panel .pl:first-child');
    await activate('[data-act="passport"]');
    const passport = await capture('passport', '.passport .stamps');
    t.equal(await page.locator('.passport .stamp.have').count(), 8, 'passport held');
    t.expect(districts.every(name => passport.includes(name)), 'passport tree');
    await activate('.passport [data-act="close-modal"]');
    const tower = (await t.state()).board.tower;
    await moveTo(t, tower - 1, 1, tower);
    await phase(t, 'summit');
    await t.game('act', 'continue');
    await phase(t, 'question');
    await t.game('act', 'answer', 'correct');
    await phase(t, 'feedback');
    await t.game('act', 'continue');
    await waitFor(t, s => s.scene === 'win');
    await capture('podium', '.podium');
    t.equal(await checkRows('.pod'), icons, 'symbols match in podium order');
    t.equal(await page.locator('.win-stamps > span').count(), 8, 'separate keepsakes');
    t.equal(await page.locator('.win-stamps img').count(), art ? 8 : 0, 'art path');
    t.expect(await page.locator('.pod').evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1)), 'podium wraps');
    await capture('controls', '.win-card button:visible >> nth=0');
  },
})));
