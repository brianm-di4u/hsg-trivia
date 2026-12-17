import { soloGame, landOn, phase } from './helpers.mjs';

const phone = { width: 320, height: 568 };
const landscape = { width: 844, height: 390 };
const settings = { motion: 'reduced', seenCoach: true };
const center = (t, id) => t.game('act', 'screenOf', id);
const tap = (t, x, y) => t.viewport === 'mobile' ? t.page.touchscreen.tap(x, y) : t.page.mouse.click(x, y);
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
async function start(t, roll, fit = false) {
  await t.page.setViewportSize(phone);
  await soloGame(t, { seed: 297, settings });
  if ((await t.state()).ui.camera !== (fit ? 'fit' : 'follow')) await t.game('act', 'ui', 'zoom');
  await t.game('act', 'roll', roll);
  await phase(t, 'choose');
  await t.waitForStable(8000);
  return (await t.state()).trail;
}

async function confirm(t, id) {
  const b = t.page.locator('[data-act=route][data-arg="' + id + '"]');
  const box = await b.boundingBox();
  t.expect(box?.width >= 44 && box.height >= 44, 'explicit choice is a full target');
  if (t.viewport === 'mobile') await b.tap();
  else await b.click();
  await t.game('act', 'finishAnim');
  t.equal((await t.state()).trail.players[0].node, id, 'named landing');
}

export const tests = [
  {
    name: 'W1-B10 shared contact waits for a numbered stop and Cancel costs nothing',
    async run(t) {
      for (const id of [21, 49]) {
        const before = await start(t, 1, id === 49);
        const xy = mid(await center(t, 21), await center(t, 49));
        await tap(t, ...xy);
        const s = await t.state();
        t.equal(s.trail, before, 'overlap is not a move');
        t.equal(s.ui.modal, 'routes', 'named choice');
        if (s.ui.modal !== 'routes') return;
        const rows = await t.page.locator('[data-act=route]').allTextContents();
        t.log({ xy, rows });
        t.expect(rows.some(r => /2Arlington Hotel/.test(r)) && rows.some(r => /3Fountain Street/.test(r)), 'original numbers and names');
        await t.shot('shared-' + id);
        await t.page.keyboard.press('Escape');
        t.equal((await t.state()).trail, before, 'free cancellation');
        await tap(t, ...xy);
        await confirm(t, id);
      }
    },
  },
  {
    name: 'W1-B10 unavailable stops cannot buy Southern Club and a clear stop remains direct',
    async run(t) {
      const before = await start(t, 3);
      for (const id of [18, 20]) {
        const xy = await center(t, id);
        await tap(t, ...xy);
        const s = await t.state();
        t.equal(s.trail, before, 'unavailable ' + id);
        t.equal(s.ui.modal, 'routes', 'conflict offers a deliberate choice');
        if (s.ui.modal !== 'routes') return;
        await t.page.locator('#modal [data-act=close-modal]').click();
      }
      const xy = await center(t, 19);
      for (const [x, y] of [[-21,0],[21,0],[0,-21],[0,21],[-21,21],[21,-21]]) {
        const hit = await t.game('act', 'mapHit', xy[0]+x, xy[1]+y);
        t.expect(hit.ids.includes(19), 'full touch box');
      }
      await tap(t, ...xy);
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, 19, 'clear direct contact');
    },
  },
  {
    name: 'W1-B10 docked Warp leaves map live and resolves the printed pair',
    async run(t) {
      await t.page.setViewportSize(phone);
      await soloGame(t, { seed: 297, settings });
      await landOn(t, (await t.state()).board.types.indexOf('warp'));
      await t.game('act', 'orderCorrect');
      await t.game('act', 'continue');
      const { trail: before, ui } = await phase(t, 'warp');
      // The initial camera can be Fit when startup races a desktop resize.
      // Set the requested view, even when the browser has already fitted it.
      if (ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
      await t.waitForStable(8000);
      const xy = mid(await center(t, 21), await center(t, 46));
      const hit = await t.game('act', 'mapHit', ...xy);
      t.log({ initial: ui.camera, final: (await t.state()).ui.camera, xy, hit });
      t.expect(hit?.ids?.includes(21) && hit.ids.includes(46), 'Fit presents both landmarks at that point');
      const board = await t.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, xy);
      t.equal(board, 'board', 'Warp list leaves projected stops open');
      if (board !== 'board') return;
      await tap(t, ...xy);
      const pick = await t.state();
      t.equal(pick.trail, before, 'no premature warp');
      t.equal(pick.ui.modal, 'routes', 'both landmarks offered before rotation');
      if (pick.ui.modal !== 'routes') return;
      await t.page.setViewportSize(landscape);
      await t.waitForStable(8000);
      t.equal((await t.state()).ui.modal, 'routes', 'choice remains open after rotation');
      await confirm(t, 46);
    },
  },
  {
    name: 'W1-B10 a stale release after rotation or a second pointer cannot choose',
    viewports: ['mobile'],
    async run(t) {
      const before = await start(t, 3);
      const pt = await center(t, 19);
      const cdp = await t.page.context().newCDPSession(t.page);
      const send = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: pts.map(([x,y], id) => ({ x, y, id })),
      });
      await send('touchStart', pt);
      await send('touchStart', pt, [pt[0]+3, pt[1]]);
      await send('touchEnd');
      t.equal((await t.state()).trail, before, 'both contacts retired');
      await t.page.mouse.move(...pt);
      await t.page.mouse.down();
      await t.page.setViewportSize(landscape);
      await t.waitForStable(8000);
      await t.page.setViewportSize(phone);
      await t.waitForStable(8000);
      await t.page.mouse.up();
      t.equal((await t.state()).trail, before, 'rotated contact retired');
      await tap(t, ...pt);
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, 19, 'fresh tap');
      await cdp.detach();
    },
  },
  {
    name: 'W1-B10 enlarged protected brand and manually panned center survive rotation',
    viewports: ['mobile'],
    async run(t) {
      await start(t, 1);
      await t.game('setState', { settings: { textScale: 1.3 } });
      await t.game('backGuard', { android: true });
      await t.page.evaluate(() => {
        document.documentElement.style.cssText += '; --sat:28px; --sab:24px;';
      });
      await t.waitForStable(8000);
      const brand = await t.page.locator('.brand-text').evaluate(el => el.getClientRects().length);
      t.equal(brand, 0, 'show the named mark in a narrow rail');
      const [x,y] = await center(t, 0);
      await t.page.mouse.move(x,y);
      await t.page.mouse.down();
      await t.page.mouse.move(x+45,y+22);
      await t.page.mouse.up();
      const before = await t.state();
      await t.page.setViewportSize(landscape);
      await t.waitForStable(8000);
      const after = await t.state();
      t.equal([after.ui.motion.cam.x,after.ui.motion.cam.y], [before.ui.motion.cam.x,before.ui.motion.cam.y], 'pan retained');
      t.equal(after.trail, before.trail, 'same roll and balance');
    },
  },
];

tests.push({
  name: 'W1-B10 one departure gives way to the map while the goal remains available',
  async run(t) {
    await t.page.setViewportSize(phone);
    await soloGame(t, { seed: 297, settings: { ...settings, textScale: 1.3, seenCoach: false } });
    const banner = t.page.locator('#toast');
    t.expect((await banner.textContent()).includes('Collect 6 stamps'), 'departure names the goal');
    const roll = t.page.locator('[data-act=roll]');
    const b = await roll.boundingBox();
    t.expect(b.y + b.height <= phone.height, 'Roll starts visible');
    await tap(t, b.x + b.width / 2, b.y + b.height / 2);
    t.equal((await t.state()).trail.phase, 'choose', 'Roll works through the notice');
    t.expect(!(await banner.textContent()).includes('Departure'), 'the notice cannot cover stops');
    t.expect(/6 stamps/.test(await t.page.locator('#panel .objective').innerText()), 'persistent stamp goal');
  },
});

// Look at the actual numbered ticket, including the stage clip and the
// floating control. The painted node may be just outside the camera.
tests.push({
  name: 'W1-B10 the second ticket on four clears Whole map and takes a real press',
  initScript: () => {
    const proto = CanvasRenderingContext2D.prototype;
    const fill = proto.fillText;
    proto.fillText = function (text, x, y, ...args) {
      if (this.canvas.id === 'board' && text === '2' && this.font.includes('13px')) {
        const m = this.getTransform(), b = this.canvas.getBoundingClientRect();
        window.ticketTwo = [b.left + (m.a * x + m.e) * b.width / this.canvas.width,
          b.top + (m.d * y + m.f) * b.height / this.canvas.height];
      }
      return fill.call(this, text, x, y, ...args);
    };
  },
  async run(t) {
    await t.page.setViewportSize(phone);
    await t.game('backGuard', { android: true });
    await t.page.evaluate(() => {
      const root = document.documentElement.style;
      root.setProperty('--sat', '28px');
      root.setProperty('--sab', '24px');
    });
    await soloGame(t, { seed: 297, settings: { ...settings, textScale: 1.3 } });
    if ((await t.state()).ui.camera !== 'follow') await t.game('act', 'ui', 'zoom');
    await t.game('act', 'roll', 4);
    const before = (await phase(t, 'choose')).trail;
    t.equal(before.dests[1], 42, 'second printed stop');
    await t.waitForStable(8000);
    const info = await t.page.evaluate(() => {
      const [x,y] = window.ticketTwo;
      const zoom = document.querySelector('#btn-zoom').getBoundingClientRect();
      const board = document.querySelector('#board').getBoundingClientRect();
      return { x, y, zoom: zoom.toJSON(), board: board.toJSON(), hit: document.elementFromPoint(x,y)?.id };
    });
    t.log(JSON.stringify(info));
    const {x, y, zoom, board} = info;
    t.expect(y + 10 <= board.bottom && y - 10 >= board.top && x - 10 >= board.left && x + 10 <= board.right, 'ticket clears stage clip');
    t.expect(x - 10 >= zoom.right || x + 10 <= zoom.left || y + 10 <= zoom.top || y - 10 >= zoom.bottom, 'ticket clears zoom');
    t.equal(info.hit, 'board', 'uncovered ticket');
    await t.shot('second-ticket', { wait: false });
    if (info.hit !== 'board') return;
    await tap(t, x, y);
    const s = await t.state();
    if (s.ui.modal === 'routes') {
      t.equal(s.trail, before, 'shared hit is free');
      await confirm(t, 42);
    } else {
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, 42, 'ticket and stop agree');
    }
  },
});
