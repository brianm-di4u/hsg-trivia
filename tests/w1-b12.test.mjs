import { soloGame, moveTo, landOn, phase, waitFor } from './helpers.mjs';
import { press } from './w1-b03-frames.mjs';

function padDriver() {
  window.edge = -1;
  navigator.getGamepads = () => {
    window.polled = window.edge;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.edge })) }];
  };
  window.actions = [];
  document.addEventListener('click', e => {
    const key = e.target.closest('button')?.dataset.key;
    if (key) window.actions.push(key);
  }, true);
}

async function edge(t, i) {
  if (i === 0) await waitFor(t, s => s.ui.keyGuard === 0, 3000, 'key guard');
  await t.page.evaluate(b => { window.edge = b; }, i);
  await t.page.waitForFunction(b => window.polled === b, i, { timeout: 4000 });
}
async function pad(t, i) {
  await edge(t, i);
  await edge(t, -1);
}

async function check(t, key) {
  const s = await t.state();
  const trace = await t.page.evaluate(() => {
    const el = document.activeElement, r = el.getBoundingClientRect();
    const points = [r.top + 5, r.bottom - 5].map(y => el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
    const cs = getComputedStyle(el);
    return { key: el.dataset.key, box: [r.x, r.y, r.width, r.height], points, outline: cs.outlineStyle,
      current: el.getAttribute('aria-current'), actions: window.actions.slice(), name: el.innerText || el.value };
  });
  const tr = s.trail;
  t.log(JSON.stringify({ edge: await t.page.evaluate(() => window.edge), phase: tr?.phase, picks: tr?.pending?.picks,
    path: tr?.destPaths[tr.sel], index: tr?.sel, ...trace }));
  t.equal(trace.key, key, 'focused action');
  t.expect(trace.points.every(Boolean) && trace.box.slice(2).every(n => n >= 44), 'visible full control');
  t.equal(trace.outline, 'solid', 'visible indicator even after touch');
  return s;
}
const settings = { motion: 'reduced', seenCoach: true, sound: false };
async function prepare(t) {
  if (t.viewport === 'mobile') {
    await t.page.setViewportSize({ width: 320, height: 568 });
    await t.game('backGuard', { android: true });
    await t.page.evaluate(() => { document.documentElement.style.cssText += ';--sat:28px;--sab:24px;'; });
  }
  await soloGame(t, { target: 4, seed: 297, settings: { ...settings, textScale: t.viewport === 'mobile' ? 1.3 : 1 } });
}

export const tests = [
  {
    name: 'W1-B12 printed tickets clear both camera labels and offer their own stop',
    viewports: ['mobile'],
    initScript: () => {
      const proto = CanvasRenderingContext2D.prototype;
      const draw = proto.fillText;
      window.tickets = {};
      proto.fillText = function (text, x, y, ...args) {
        if (this.canvas.id === 'board' && this.font.includes('13px') && /^[1-9]$/.test(text)) {
          window.tickets[text] = [x, y];
        }
        return draw.call(this, text, x, y, ...args);
      };
    },
    async run(t) {
      for (const [camera, roll, num] of [['fit', 3, 2], ['fit', 4, 2], ['fit', 5, 3], ['follow', 'warp', 5]]) {
        await prepare(t);
        if ((await t.state()).ui.camera !== camera) await t.game('act', 'ui', 'zoom');
        if (roll === 'warp') {
          await t.game('setState', { trail: { players: [{ stamps: ['Places & Landmarks'] }] } });
          await landOn(t, (await t.state()).board.types.indexOf('warp'));
          await t.game('act', 'orderCorrect');
          await t.game('act', 'continue');
        } else await t.game('act', 'roll', roll);
        const before = (await phase(t, roll === 'warp' ? 'warp' : 'choose')).trail;
        const id = (roll === 'warp' ? before.pending.options : before.dests)[num - 1];
        await t.waitForStable(8000);
        const ticket = await t.page.evaluate(n => {
          const board = document.querySelector('#board').getBoundingClientRect();
          const zoom = document.querySelector('#btn-zoom').getBoundingClientRect();
          const x = board.x + window.tickets[n][0], y = board.y + window.tickets[n][1];
          return { x, y, zoom: zoom.toJSON(), board: board.toJSON(), hit: document.elementFromPoint(x, y)?.id };
        }, num);
        t.log(JSON.stringify({ camera, roll, num, id, ticket }));
        const { x, y, zoom, board } = ticket;
        const clear = x + 10 <= zoom.left - 4 || x - 10 >= zoom.right + 4 ||
          y + 10 <= zoom.top - 4 || y - 10 >= zoom.bottom + 4;
        t.expect(clear && y + 10 <= board.bottom && y - 10 >= board.top && ticket.hit === 'board', 'clear of camera focus ring');
        await t.shot('camera-' + roll, { wait: false });
        if (!clear) continue;
        await t.page.touchscreen.tap(x, y);
        if ((await t.state()).ui.modal === 'routes') {
          t.equal((await t.state()).trail, before, 'inspect without moving');
          await press(t, 'route', id);
        }
        await t.game('act', 'finishAnim');
        t.equal((await t.state()).trail.players[0].node, id, 'one intended arrival');
      }
    },
  },
  {
    name: 'W1-B12 Tab then reverse restores the same ticket and native commitment',
    initScript: padDriver,
    async run(t) {
      await prepare(t);
      await t.game('act', 'roll', 1);
      const p = t.page;
      const tr = (await phase(t, 'choose')).trail;
      t.equal(tr.dests, [57, 21, 49, 1], 'Arlington choices');
      await p.locator('.dest').first().focus();
      // Settle the gauge before the Tab. Its first redraw changes the spin
      // class and can otherwise mask a stale panel cache.
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('ArrowLeft');
      await p.keyboard.press('Tab');
      await check(t, 'dest21');
      await p.keyboard.press('ArrowLeft');
      const back = await check(t, 'dest57');
      t.equal(back.trail.sel, 0, 'back to first row');
      await p.keyboard.press('ArrowRight');
      const next = await check(t, 'dest21');
      t.equal(next.trail.dests[next.trail.sel], 21, 'second preview');
      const row = p.locator('.dest.sel[aria-current=true]');
      const name = await row.ariaSnapshot();
      t.log(name);
      t.expect(name.includes('Arlington Hotel') && name.includes('2'), 'spoken stop');
      await t.shot('ticket-21', { wait: false });
      await p.keyboard.press('Enter');
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, 21, 'one landing');
      t.equal(await p.evaluate(() => window.actions), ['dest21'], 'one activation');
    },
  },
  {
    name: 'W1-B12 player type and volume take D-pad changes in both directions',
    initScript: padDriver,
    async run(t) {
      await t.game('setState', { settings: { ...settings, volume: 0.5 } });
      await t.game('scene', 'setup');
      await t.page.locator('#seat-name-0').focus();
      await pad(t, 13);
      await check(t, 'kind0');
      await pad(t, 15);
      await check(t, 'kind0');
      t.equal(await t.page.locator('#seat-kind-0').inputValue(), 'ai:easy', 'one step');
      await pad(t, 14);
      t.equal(await t.page.locator('#seat-kind-0').inputValue(), 'human', 'return');
      await pad(t, 13);
      await pad(t, 12);
      await check(t, 'kind0');
      await t.game('scene', 'settings');
      await t.page.locator('[data-key=set-sound-false]').focus();
      await pad(t, 13);
      await check(t, 'volume');
      await pad(t, 15);
      t.equal((await t.state()).settings.volume, 0.51, 'one louder');
      await pad(t, 14);
      t.equal((await t.state()).settings.volume, 0.5, 'one quieter');
      await pad(t, 12);
      await check(t, 'set-sound-false');
    },
  },
  {
    name: 'W1-B12 the event list exposes its order and shares inspection with the map',
    initScript: padDriver,
    async run(t) {
      await prepare(t);
      await landOn(t, (await t.state()).board.types.indexOf('warp'));
      const { events } = (await phase(t, 'order')).trail.pending;
      const sorted = [0, 1, 2].sort((a, b) => events[a].y - events[b].y);
      for (const [n, id] of sorted.entries()) {
        await pad(t, 15);
        // All 3 .ev buttons stay enabled while picks.length < 3 for pick 1-2 toggle undo (cd72784d).
        for (let j = 1; j < 3 && (await t.state()).ui.focus !== 'ev' + id; j++) await pad(t, 15);
        await check(t, 'ev' + id);
        await pad(t, 0);
        const snap = await t.page.locator('.events').ariaSnapshot();
        t.log(snap);
        t.expect(snap.includes('Pick ' + (n + 1)), 'order exposed');
        const s = await t.state();
        t.equal(s.trail.pending.picks, sorted.slice(0, n + 1), 'picked once');
        if (n < 2) t.expect(await t.page.locator('.ev:enabled:focus').count() === 1, 'next action enabled');
      }
      await check(t, 'proceed:');
      await pad(t, 0);
      const { trail } = await phase(t, 'warp');
      const opts = trail.pending.options;
      await t.page.keyboard.press('Shift+Tab');
      await check(t, 'btn-zoom');
      await t.page.keyboard.press('Enter');
      await t.page.keyboard.press('Tab');
      await check(t, 'warp:' + opts[0]);
      await pad(t, 15);
      await check(t, 'warp:' + opts[1]);
      t.equal(await t.page.locator('.listb:focus').getAttribute('aria-current'), 'true', 'current Warp');
      t.equal((await t.state()).trail, trail, 'free inspection');
      await t.shot('warp-2', { wait: false });
      await edge(t, 0);
      await t.game('act', 'finishAnim');
      const arrived = await phase(t, 'question');
      t.equal([arrived.trail.players[0].node, arrived.question.chosen], [opts[1], null], 'A cannot leak');
      await edge(t, -1);
    },
  },
  {
    name: 'W1-B12 the bellhop transfers a visible ring after pointer activation',
    initScript: padDriver,
    async run(t) {
      await prepare(t);
      await t.game('setState', { settings: { timer: 30 }, asked: [], trail: { players: [{ tickets: 5 }] } });
      const q = (await moveTo(t, 4, 1, 5)).question;
      t.equal(q.id, 'hs-0069', 'Quapaw');
      await press(t, 'lifeline');
      const s = await check(t, 'ans1');
      t.equal([s.question.removed, s.trail.players[0].tickets], [[0, 2], 3], 'one hint');
      const name = await t.page.locator('.answers').ariaSnapshot();
      t.log(name);
      t.expect(name.includes(q.choices[1]) && name.includes(q.choices[3]), 'both original surviving choices');
      await t.shot('bellhop', { wait: false });
      await t.page.keyboard.press('Tab');
      await check(t, 'ans3');
      await t.page.keyboard.press('Shift+Tab');
      await check(t, 'ans1');
      await t.page.keyboard.press('b');
      await press(t, 'proceed');
      const a = (await phase(t, 'roll')).trail.players[0];
      t.equal([a.tickets, a.stamps.length], [5, 1], 'one correct answer');
    },
  },
  {
    name: 'W1-B12 arrow and controller move across the vent, wager and Summit vane',
    initScript: padDriver,
    async run(t) {
      await prepare(t);
      await landOn(t, 3);
      await t.page.keyboard.press('ArrowRight');
      await check(t, 'vent:0');
      await pad(t, 14);
      await check(t, 'vent:1');
      await pad(t, 15);
      await check(t, 'vent:0');
      await pad(t, 0);
      t.equal((await phase(t, 'roll')).trail.players[0].node, 3, 'Stay');
      await landOn(t, (await t.state()).board.types.indexOf('wager'));
      await pad(t, 14);
      await pad(t, 14);
      await check(t, 'wager:0');
      await edge(t, 0);
      await phase(t, 'question');
      await t.page.waitForFunction(() => window.__game.isIdle());
      await edge(t, -1);
      const q = (await t.state()).question;
      t.equal([q.wager, q.chosen], [0, null], 'a held A chooses only zero');
      await t.page.keyboard.press('a');
      await press(t, 'proceed');
      await t.game('setState', { trail: { players: [{ stamps: ['History', 'Sports', 'People', 'Places & Landmarks'] }] } });
      await moveTo(t, 68, 1, 69);
      await pad(t, 12);
      await check(t, 'summit-redraw:');
      await pad(t, 0);
      const vane = await check(t, 'proceed:');
      t.equal(vane.trail.pending.redraws, 1, 'one fresh draw');
      await pad(t, 0);
      await waitFor(t, s => s.question?.purpose === 'summit');
      t.equal((await t.state()).question.chosen, null, 'fresh press still needed');
    },
  },
];
