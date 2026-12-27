import { H1, H2, soloGame, landOn, phase, waitFor } from './helpers.mjs';

// Observe the shipped canvas at CSS scale, even when the camera changes zoom.
function observeTickets() {
  const proto = CanvasRenderingContext2D.prototype;
  for (const name of ['fillRect', 'fillText', 'arc', 'stroke']) {
    const draw = proto[name];
    proto[name] = function (...args) {
      if (this.canvas.id === 'board') {
        const m = this.getTransform(), scale = m.a / (this.canvas.width / parseFloat(this.canvas.style.width));
        if (name === 'fillRect' && !args[0] && !args[1]) window.receipt = { marks: [], strokes: [] };
        const r = window.receipt;
        if (r && name === 'fillText' && /^[1-9]$/.test(args[0])) r.marks.push({
          value: args[0], x: args[1] * scale, y: args[2] * scale, ink: this.fillStyle,
          size: parseFloat(this.font.match(/[.0-9]+px/)?.[0]) * scale,
        });
        if (r && name === 'arc' && this.fillStyle === '#205537') r.tick = args.slice(0, 3);
        if (r && name === 'stroke' && r.strokes.length < 250) r.strokes.push(this.strokeStyle);
      }
      return draw.apply(this, args);
    };
  }
}

async function read(t, options, tick) {
  await t.waitForStable(8000);
  const { marks, strokes, tick: held } = await t.page.evaluate(() => window.receipt);
  t.log({ options, marks, held });
  t.equal(marks.map(m => +m.value), options.map((_, i) => i + 1), 'one number per list entry');
  t.expect(marks.every(m => m.size >= 12), 'screen-size type');
  t.expect(strokes.includes('#132039') && strokes.includes('#fffaf0'), 'ink and ivory');
  if (tick) t.expect(held && marks.every(m => Math.hypot(held[0] - m.x, held[1] - m.y) >= 17), 'separate earned mark');
}

export const tests = [true, false].map(art => ({
  name: 'W1-B04 route tickets and stamps ' + (art ? 'paint' : 'fallback'),
  url: art ? 'index.html' : 'index.html?art=0',
  initScript: observeTickets,
  async run(t) {
    if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
    const settings = { motion: 'reduced', seenCoach: true, theme: art ? 'light' : 'dark' };
    const stamps = ['Places & Landmarks'];
    await soloGame(t, { seed: 297, settings, players: [H1, H2] });
    await t.game('setState', { trail: { players: [{ stamps }, { node: 5 }] } });
    if (t.viewport === 'mobile') {
      const pre = await t.page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        return [rect('.turn').bottom, rect('.lastline').top];
      });
      t.expect(pre[1] >= pre[0] && pre[1] - pre[0] < 12, 'log sits under turn header before roll');
    }
    await t.game('act', 'roll', 5);
    const { trail } = await phase(t, 'choose');
    if (t.viewport === 'mobile') {
      const line = await t.page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        return [rect('.turn').bottom, rect('.status.rolled').top, rect('.dname').bottom, innerHeight];
      });
      t.expect(line[1] >= line[0] && line[1] - line[0] < 12 && line[2] <= line[3], 'roll status and first name in view together');
    }
    const row = t.page.locator('.dest[data-arg="5"]');
    const label = await row.ariaSnapshot();
    t.log(label);
    t.expect(label.includes('Stamp held') && label.includes(String(trail.dests.indexOf(5) + 1)), 'number and held status');
    await row.focus();
    await waitFor(t, s => s.trail.dests[s.trail.sel] === 5);
    for (const camera of ['fit', 'follow']) {
      if ((await t.state()).ui.camera !== camera) await t.game('act', 'ui', 'zoom');
      await read(t, trail.dests, true);
      await t.shot('held-' + camera + '-' + settings.theme, { wait: false });
    }
    if (t.viewport === 'mobile') await row.tap();
    else await row.click();
    await t.game('act', 'finishAnim');
    await phase(t, 'question');
    await t.game('act', 'answer', 'correct');
    t.equal((await t.state()).trail.players[0].stamps, stamps, 'no second credit');
    await soloGame(t, { seed: 297, settings });
    await t.game('setState', { trail: { players: [{ stamps }] } });
    await landOn(t, (await t.state()).board.types.indexOf('warp'));
    await t.game('act', 'orderCorrect');
    await t.game('act', 'continue');
    const options = (await phase(t, 'warp')).trail.pending.options;
    t.equal(options.length, 7, 'missing seals only');
    t.equal(await t.page.locator('[data-act="warp"] .num:visible').allTextContents(),
      options.map((_, i) => String(i + 1)), 'visible Warp order');
    await read(t, options, true);
    await t.shot('warp-' + settings.theme, { wait: false });
  },
}));
