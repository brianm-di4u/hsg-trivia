import { soloGame, landOn, phase, waitFor } from './helpers.mjs';

export const tests = [1, 1.3].map(textScale => ({
  name: 'W1-B05 Passport returns to its opener and points to earned pages at ' + textScale,
  async run(t) {
    const page = t.page, phone = t.viewport === 'mobile';
    const enlarged = textScale > 1;
    const size = async (width, height) => {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    };
    if (phone) await size(320, 568);
    await page.addStyleTag({ content: ':root { --sat:28px; --sab:24px; }' });
    await soloGame(t, { target: 4, seed: 297, settings: { timer: 30, textScale, motion: 'reduced', seenCoach: true, theme: enlarged ? 'dark' : 'light' } });
    await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
    await landOn(t, 5);
    await phase(t, 'question');
    const press = async selector => {
      const b = page.locator(selector);
      if (phone) await b.tap({ timeout: 4000 });
      else await b.click({ timeout: 4000 });
    };
    await press('[data-act=lifeline]');
    const q = (await t.state()).question;
    t.equal(q.removed.length, 2, 'advice');
    await press('[data-act=answer][data-arg="' + q.correctIndex + '"]');
    await phase(t, 'feedback');
    await press('[data-act=proceed]');
    await phase(t, 'roll');
    const passport = page.locator('[data-act=passport]');
    const shot = name => t.shot('book-' + textScale + '-' + name, { wait: false });
    const panelTop = () => page.locator('#panel').evaluate(el => el.scrollTop);
    const checkBanner = async () => {
      const banner = await page.locator('#toast').evaluate(el => ({
        label: el.querySelector('.toast-k')?.textContent,
        visible: getComputedStyle(el).visibility === 'visible' && Number(getComputedStyle(el).opacity) > 0,
      }));
      t.log('reading', JSON.stringify(banner));
      t.expect(!(banner.label && banner.visible), 'temporary banner clear of pages');
    };
    const inspect = async (label, end) => {
      const info = await page.evaluate(() => {
        const sheet = document.querySelector('.sheet'), btn = document.querySelector('.passport .mfoot button');
        const r = btn.getBoundingClientRect(), s = sheet.getBoundingClientRect();
        const rows = [...sheet.querySelectorAll('.stamp')].map(el => el.getBoundingClientRect());
        return { key: document.activeElement.dataset.key, button: r.toJSON(), sheet: s.toJSON(),
          ring: getComputedStyle(btn).outlineWidth, first: rows[0].top, last: rows.at(-1).bottom,
          edge: btn.parentElement.getBoundingClientRect().top, overflow: sheet.scrollWidth - sheet.clientWidth,
          clear: [r.left + 2, r.right - 2].every(x => [r.top + 2, r.bottom - 2].every(y => btn.contains(document.elementFromPoint(x, y)))),
          height: innerHeight, width: innerWidth, scroll: sheet.scrollTop };
      });
      t.log(label, JSON.stringify(info));
      await checkBanner();
      const { key, button: b, sheet: s } = info;
      t.expect(/^close-modal:/.test(key) && info.clear && parseFloat(info.ring) >= 2, label + ' focused Close and ring');
      t.expect(b.width >= 44 && b.height >= 44 && b.top >= Math.max(28, s.top) + 4 && b.bottom <= Math.min(info.height - 24, s.bottom) - 4 &&
        b.left >= s.left + 4 && b.right <= s.right - 4, label + ' protected bounds');
      t.expect(info.overflow <= 1, label + ' no clipped lines');
      if (end) t.expect(info.last <= info.edge && info.last > s.top, label + ' last row clear');
      else t.equal(info.scroll, 0, 'opens at cover');
      await shot(label);
    };
    const bottom = () => page.locator('.sheet').evaluate(el => { el.scrollTop = el.scrollHeight; });
    for (const escape of [false, true]) {
      const id = escape ? 'escape' : 'close';
      await passport.evaluate(b => { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); });
      const before = (await t.state()).trail, scroll = await panelTop(), p = before.players[0];
      t.equal([p.node, p.tickets, p.stamps], [5, 5, ['Places & Landmarks']], 'hinted Quapaw award');
      await shot(id + '-before');
      if (escape) await passport.press('Enter');
      else {
        // Simulate browsers that leave focus on another control on activation.
        await passport.evaluate(b => b.addEventListener('click', () => b.blur(), { once: true }));
        await press('[data-act=passport]');
      }
      await page.locator('.passport').waitFor({ timeout: 4000 });
      await inspect(id + '-open', false);
      const text = await page.locator('.passport').innerText();
      t.expect(text.includes('1 earned page') && text.includes('Trail Record') && text.includes('Passport journal'), 'journal cue');
      t.equal(await page.locator('.passport .stamp').count(), 8, 'districts');
      t.expect(/Bathhouse Row[\s\S]*1\/1 right/.test(await page.locator('.passport .stamp.have').innerText()), 'Row tally');
      await bottom();
      await inspect(id + '-end', true);
      if (phone && escape) for (const [w,h] of [[390,844],[844,390],[320,568]]) {
        await size(w,h);
        await bottom();
        await inspect('rotate-' + w, true);
      }
      if (escape) {
        await waitFor(t, s => s.ui.keyGuard === 0);
        await page.keyboard.press('Escape');
      } else await press('.passport [data-act=close-modal]');
      const after = await t.state();
      t.log(id, JSON.stringify({ before, after: after.trail, focus: after.ui.focus, scroll, returned: await panelTop() }));
      t.equal(after.trail, before, 'same trip immediately');
      t.expect(/^passport:/.test(after.ui.focus) && await passport.evaluate(b => {
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), 'visible Passport opener');
      if (!phone || !escape) t.equal(await panelTop(), scroll, 'same panel offset');
      await shot(id + '-return');
    }
    await t.game('scene', 'title');
    await press('#scene-title [data-arg=record]');
    t.equal(await page.locator('.jpage.lock').count(), 7, 'seven locked pages');
    await press('[data-act=journal-facts][data-arg=row]');
    t.equal(await page.locator('#jfacts-row .src').count(), 5, 'five sourced facts');
    await page.locator('#jfacts-row').evaluate(el => el.scrollIntoView());
    await checkBanner();
    await shot('journal');
  },
}));
