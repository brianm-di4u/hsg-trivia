// Android: a tap that drifts inside the system Back-gesture strip at either side edge is read as Back and leaves the game
// (REPORT, 2026-12-10). On Android no control starts inside that strip and the board keeps its spaces out of it, a stray Back
// while a trip or a quiz is in progress is caught once, and the board repaints itself after the GPU process drops its canvases.
import { soloGame, landOn, moveTo, phase, waitFor, H1 } from './helpers.mjs';

const GUARD = 32; // CSS px kept clear at each side edge (Android's strip is 24 dp by default, ~32 dp at high sensitivity)
const SIZES = [[412, 915], [915, 412], [863, 256]]; // a phone upright, on its side, and the site's player frame on a phone on its side
const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];

const bg = (t, o) => t.game('backGuard', o);
const settle = (t, ms = 150) => t.page.waitForTimeout(ms);
async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle(t, 250);
}
// Every visible control: its distance from each side edge. A control inside a scrolling box may sit below the fold; any other one
// must be inside the viewport.
const controls = (t) => t.page.evaluate(() => {
  const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return true; } return false; };
  const out = [];
  for (const el of document.querySelectorAll('button, input, select, textarea, a[href], [data-act]')) {
    const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (!b.width || !b.height || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
    const inScroll = scrolls(el);
    if (inScroll && (b.bottom < 0 || b.top > innerHeight)) continue; // scrolled out of view: it is checked when it is scrolled in
    out.push({ id: el.id || el.dataset.key || el.dataset.act || el.tagName.toLowerCase(), w: b.width, l: b.left, r: innerWidth - b.right, t: b.top, b: innerHeight - b.bottom, inScroll });
  }
  return { list: out, vw: innerWidth, over: document.documentElement.scrollWidth - innerWidth };
});
async function checkInsets(t, tag, { android = true } = {}) {
  const m = await controls(t);
  t.expect(m.list.length > 0, `${tag}: controls found`);
  t.expect(m.over <= 1, `${tag}: no horizontal overflow (${m.over}px)`);
  for (const c of m.list) {
    const name = `${tag}: ${c.id} (${c.w.toFixed(0)} px wide, left ${c.l.toFixed(0)}, right ${c.r.toFixed(0)})`;
    t.expect(c.l >= -0.5 && c.r >= -0.5, `${name} is inside the viewport`);
    if (!c.inScroll) t.expect(c.t >= -0.5 && c.b >= -0.5, `${tag}: ${c.id} is not cut off (top ${c.t.toFixed(0)}, bottom ${c.b.toFixed(0)})`);
    if (!android) continue;
    // A wide control (a menu button or answer card across most of the screen) may keep 12 px; every other one keeps the whole strip.
    const need = c.w > 0.6 * m.vw ? 12 : GUARD;
    t.expect(c.l >= need - 0.5 && c.r >= need - 0.5, `${name} clears the Back strips (≥ ${need})`);
  }
  return m;
}
async function checkTimedFold(t, rootSel, tag) {
  const m = await t.page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const card = root?.querySelector('.qcard');
    const topbar = document.querySelector('#topbar');
    const qtop = root?.querySelector('.quiz-top');
    const timer = card?.querySelector('.timer');
    const qhead = card?.querySelector('.qhead');
    const qtext = card?.querySelector('.qtext');
    const foot = root?.querySelector('.mfoot');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const cardR = r(card), footR = r(foot);
    const visibleBot = Math.min(innerHeight, cardR ? cardR.bottom : innerHeight, footR ? footR.top : innerHeight);
    const ans = [0, 1, 2, 3].map((i) => {
      const el = card?.querySelector(`[data-key="ans${i}"]`);
      const br = r(el);
      const hit = br && br.width > 0 && br.height > 0
        ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
        : null;
      return {
        i,
        rect: br,
        text: el?.querySelector('.atext')?.textContent?.trim() || '',
        clickable: !!(el && hit && (el === hit || el.contains(hit))),
      };
    });
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      scrollTop: card?.scrollTop ?? -1,
      topbar: r(topbar),
      qtop: r(qtop),
      card: cardR,
      timer: r(timer),
      qhead: r(qhead),
      qtext: r(qtext),
      qtextStr: qtext?.textContent?.trim() || '',
      foot: footR,
      visibleBot,
      pairs: !!card?.querySelector('.answers.pairs'),
      ans,
    };
  }, rootSel);
  t.equal(m.overflowX, false, `${tag}: zero horizontal overflow`);
  t.equal(m.scrollTop, 0, `${tag}: unanswered .qcard starts at scrollTop 0`);
  t.expect(m.topbar && m.topbar.height >= 44 && m.topbar.top >= -0.5, `${tag}: #topbar stays >= 44px (${m.topbar?.height?.toFixed(1)})`);
  t.expect(m.timer && m.card && m.timer.top >= m.card.top - 1 && m.timer.bottom <= m.visibleBot + 0.5,
    `${tag}: timer visible inside .qcard (timer=${m.timer?.top?.toFixed(1)}..${m.timer?.bottom?.toFixed(1)})`);
  t.expect(m.qhead && m.timer && m.qhead.top >= m.timer.bottom - 1,
    `${tag}: .qhead clears sticky timer (${m.qhead?.top?.toFixed(1)} >= ${m.timer?.bottom?.toFixed(1)})`);
  t.expect(m.qtext && m.qtextStr.length > 0 && m.qtext.top >= m.qhead.bottom - 1 && m.qtext.bottom <= m.visibleBot + 0.5,
    `${tag}: complete stem visible above fold (${m.qtext?.top?.toFixed(1)}..${m.qtext?.bottom?.toFixed(1)} <= ${m.visibleBot?.toFixed(1)})`);
  if (m.qtop) {
    t.expect(m.qtop.top >= m.topbar.bottom - 0.5 && m.qtop.bottom <= m.card.top + 0.5,
      `${tag}: .quiz-top clears #topbar and sits above .qcard`);
  }
  if (m.foot) {
    t.expect(m.card.bottom <= m.foot.top + 0.5 && m.foot.bottom <= m.vh + 0.5,
      `${tag}: .qcard sits cleanly above sticky .mfoot (${m.card?.bottom?.toFixed(1)} <= ${m.foot?.top?.toFixed(1)})`);
  }
  for (const a of m.ans.slice(0, 2)) {
    const label = `${tag}: ans${a.i} (${a.text.slice(0, 24)})`;
    t.expect(a.rect && a.text.length > 0 && a.rect.width >= 44 && a.rect.height >= 44,
      `${label} >= 44x44 (${a.rect?.width?.toFixed(1)}x${a.rect?.height?.toFixed(1)})`);
    t.expect(a.rect && a.rect.top >= m.qtext.bottom - 1 && a.rect.bottom <= m.visibleBot + 0.5,
      `${label} visible above fold without scrolling (${a.rect?.top?.toFixed(1)}..${a.rect?.bottom?.toFixed(1)} <= ${m.visibleBot?.toFixed(1)})`);
    t.equal(a.clickable, true, `${label} directly clickable above fold`);
  }
  const [a0, a1] = m.ans;
  if (a0.rect && a1.rect) {
    const overlap = Math.min(a0.rect.right, a1.rect.right) > Math.max(a0.rect.left, a1.rect.left) + 0.5
      && Math.min(a0.rect.bottom, a1.rect.bottom) > Math.max(a0.rect.top, a1.rect.top) + 0.5;
    t.equal(overlap, false, `${tag}: ans0 and ans1 do not overlap`);
  }
  return m;
}
// The board's spaces on screen: how far each circle (whose centre is on the stage) is from the side edges of the screen.
const spaces = (t) => t.page.evaluate(() => {
  const G = window.__game, g = G.act('geo'), st = document.getElementById('stage').getBoundingClientRect();
  const a = G.act('screenOf', 0), b = G.act('screenOf', 1);
  const s = Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.hypot(g.nodes[0].x - g.nodes[1].x, g.nodes[0].y - g.nodes[1].y); // CSS px per board unit
  const out = [];
  g.nodes.forEach((n, i) => {
    const [x, y] = G.act('screenOf', i); if (x < st.left || x > st.right || y < st.top || y > st.bottom) return;
    out.push({ i, l: x - n.r * s, r: innerWidth - x - n.r * s });
  });
  return { list: out, stageL: st.left, stageR: innerWidth - st.right };
});

export const tests = [
  {
    name: 'rail-01 narrow phone landscape keeps the board and Roll button visible',
    viewports: ['mobile'],
    async run(t) {
      await soloGame(t, { settings: { seenCoach: false } });
      for (const [width, height] of [[587, 275], [720, 360], [783, 304]]) {
        await t.page.setViewportSize({ width, height });
        await t.waitForStable();
        const fits = await t.page.evaluate(() => {
          const board = document.querySelector('#stage').getBoundingClientRect();
          const roll = document.querySelector('.action button').getBoundingClientRect();
          return board.height >= innerHeight * .7 && board.right <= roll.left &&
            roll.height >= 44 && roll.bottom <= innerHeight;
        });
        t.expect(fits, width + 'px: Roll is beside the board');
      }
    },
  },
  {
    name: 'android-01 controls stay out of the Back-gesture strips on the title and in play',
    viewports: ['mobile'],
    async run(t) {
      await t.game('setState', { settings: { passScreen: false, aiSpeed: 'fast', timer: 30, seenCoach: true } });
      // Without Android nothing moves: the brand button keeps its 8 px from the edge.
      await sizeTo(t, 412, 915);
      const home0 = await t.page.evaluate(() => document.getElementById('btn-home').getBoundingClientRect().left);
      t.expect(Math.abs(home0 - 8) < 1, `without Android the Home button keeps its place (left ${home0.toFixed(1)})`);
      await bg(t, { android: true });
      t.expect(await t.page.evaluate(() => document.documentElement.classList.contains('android')), 'html.android set');
      for (const [w, h] of SIZES) {
        const tag = `${w}x${h}`;
        await sizeTo(t, w, h);
        await t.game('scene', 'title'); await settle(t, 300);
        await checkInsets(t, `${tag} title`);
        await t.page.click('[data-act="goto"][data-arg="setup"]'); await settle(t, 300);
        await checkInsets(t, `${tag} setup`);
        await t.game('scene', 'settings'); await settle(t, 300);
        await checkInsets(t, `${tag} settings`);
        await t.game('newGame', { mode: 'trail', players: [H1, { kind: 'ai', name: 'Bot', level: 'easy' }], target: 6, seed: 3 });
        await phase(t, 'roll');
        await t.waitForStable();
        await checkInsets(t, `${tag} trail roll`);
        if (w === 412) await t.shot('android-412-roll');
        await landOn(t, (await t.state()).board.types.indexOf('cat'));
        await phase(t, 'question');
        await t.waitForStable();
        await checkInsets(t, `${tag} trail question`);
        if (w === 863 && h === 256) await checkTimedFold(t, '#modal.dock', `${tag} trail question`);
        if (w !== 412) await t.shot(`android-${tag}-question`);
        else await t.shot('android-412-question');
        const q = (await t.state()).question;
        await t.game('act', 'answer', q.correctIndex); await phase(t, 'feedback'); await settle(t, 400);
        await checkInsets(t, `${tag} trail answer feedback`);
        if (w === 412) await t.shot('android-412-feedback');
        await t.game('act', 'ui', 'menu'); await settle(t, 300);
        await checkInsets(t, `${tag} pause menu`);
        await t.game('act', 'ui', 'close-modal');
        await t.game('act', 'ui', 'passport'); await settle(t, 300);
        await checkInsets(t, `${tag} passport`);
        await t.game('act', 'ui', 'close-modal');
        await t.game('newGame', { mode: 'quick' }); await settle(t, 400);
        await checkInsets(t, `${tag} quiz`);
        if (w === 863 && h === 256) await checkTimedFold(t, '#scene-quiz', `${tag} quiz`);
        if (w === 863) await t.shot('android-863x256-quiz');
        await t.game('act', 'answer', 0); await settle(t, 300);
        await checkInsets(t, `${tag} quiz answered`);
      }
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-02 the board keeps its spaces out of the strips; no control is cut off without Android',
    viewports: ['mobile'],
    async run(t) {
      await soloGame(t, { settings: { seenCoach: true } });
      for (const [w, h] of SIZES) {
        await sizeTo(t, w, h);
        await checkInsets(t, `${w}x${h} without Android`, { android: false });
      }
      await bg(t, { android: true });
      const s0 = await t.state();
      const geo = await t.game('act', 'geo');
      const xs = geo.nodes.map((n) => n.x);
      const west = xs.indexOf(Math.min(...xs)), east = xs.indexOf(Math.max(...xs));
      for (const [w, h] of SIZES) {
        await sizeTo(t, w, h);
        for (const [mode, node] of [['follow', west], ['follow', east], ['fit', s0.board.start]]) {
          await t.game('setState', { trail: { players: [{ node }] } });
          const cam = (await t.state()).ui.camera;
          if (cam !== mode) await t.game('act', 'ui', 'zoom');
          await t.waitForStable();
          const sp = await spaces(t);
          t.expect(sp.list.length > 0, `${w}x${h} ${mode}: spaces on screen`);
          // A followed board is bigger than the stage, so spaces in its middle are cut by the screen edge as it scrolls (a pan surface:
          // the Back guard covers it). What the margin keeps clear is the board's own end: with the token at the westmost space the
          // camera stops at the west end, so no space is near the left edge; the same for the east. A fitted board keeps both sides clear.
          const left = mode === 'fit' || node === west, right = mode === 'fit' || node === east;
          for (const p of sp.list) {
            if (left && sp.stageL < GUARD) t.expect(p.l >= 24 - 0.5, `${w}x${h} ${mode}: space ${p.i} is ${p.l.toFixed(0)} px from the left edge (≥ 24)`);
            if (right && sp.stageR < GUARD) t.expect(p.r >= 24 - 0.5, `${w}x${h} ${mode}: space ${p.i} is ${p.r.toFixed(0)} px from the right edge (≥ 24)`);
          }
          if (w === 412 && node === west) await t.shot('android-412-board-west');
        }
      }
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-03 one stray Back is caught during a trip: it pauses a running timer, closes a sheet, then leaves',
    viewports: ['mobile'],
    async run(t) {
      // Put a page before the game, so a Back that is not caught has somewhere to go.
      const url = t.page.url();
      await t.page.goto('about:blank');
      await t.page.goto(url, { waitUntil: 'load' });
      await t.page.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
      await soloGame(t, { settings: { timer: 30, seenCoach: true } });
      await landOn(t, (await t.state()).board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.waitForStable();

      t.expect(!(await bg(t)).armed, 'off Android the guard never arms');
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect(!(await bg(t)).armed && !(await bg(t)).onEntry, 'off Android a press adds no history entry');

      await bg(t, { android: true });
      t.expect(!(await bg(t)).armed, 'not armed before a press');
      await t.page.keyboard.press('Shift'); await settle(t);
      let g = await bg(t);
      t.expect(g.armed && g.onEntry && g.arms === 1 && g.live, `a press during a trip arms the guard ${JSON.stringify(g)}`);
      const before = await t.state();
      t.expect(before.question && before.question.chosen === null && before.question.timeLeft > 0, 'the answer timer is running');

      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      g = await bg(t);
      let s = await t.state();
      t.expect(g.caught === 1 && !g.armed, `the first Back is caught ${JSON.stringify(g)}`);
      t.equal(s.scene, 'game', 'still on the trip after the first Back');
      t.equal(s.ui.menu, true, 'the pause menu opened: the answer timer stops');
      t.equal([s.trail.phase, s.trail.turn, s.trail.round, s.question.id], [before.trail.phase, before.trail.turn, before.trail.round, before.question.id], 'the trip is untouched');
      t.expect(/again to leave the trail/.test(await t.page.evaluate(() => document.getElementById('toast').textContent)), 'a notice says how to leave');
      const left = s.question.timeLeft;
      await settle(t, 1200);
      t.expect(Math.abs((await t.state()).question.timeLeft - left) < 0.01, 'the timer holds while paused');
      await t.shot('back-caught-paused');

      // Resume (a press, which arms again). Per W6-P-N01 / CD-WF6-26, Passport stays closed while a Trail question is
      // unanswered; resolve the question into feedback (matching android-01) before opening Passport so Back closes a sheet without a notice.
      await t.page.click('[data-act="close-modal"]'); await settle(t, 200);
      t.expect((await bg(t)).armed, 'the press on Resume armed the guard again');
      await t.page.keyboard.press('p'); await settle(t, 200);
      t.equal((await t.state()).ui.modal, null, 'Passport stays closed during an unanswered question (W6-P-N01)');
      const q = (await t.state()).question;
      await t.game('act', 'answer', q.correctIndex); await phase(t, 'feedback'); await settle(t, 200);
      await t.page.evaluate(() => { const el = document.getElementById('toast'); el.textContent = ''; el.classList.remove('on'); });
      await t.page.keyboard.press('p'); await settle(t, 300);
      t.equal((await t.state()).ui.modal, 'passport', 'Passport open');
      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      s = await t.state(); g = await bg(t);
      t.equal([s.ui.modal, s.ui.menu, s.scene], [null, false, 'game'], 'Back closed the Passport and stayed on the trip');
      t.equal(g.caught, 2, 'counted as a caught Back');
      t.expect(!/again to leave/.test(await t.page.evaluate(() => document.getElementById('toast').textContent)), 'no notice when Back closed a sheet');

      // Unarmed, Back leaves as usual.
      t.expect(!(await bg(t)).armed, 'not armed again until the next press');
      await t.page.evaluate(() => { setTimeout(() => history.back(), 0); }); // the page goes away under the call, so let it return first
      await t.page.waitForURL('about:blank', { timeout: 5000 });
      t.equal(t.page.url(), 'about:blank', 'the next Back leaves the page');
    },
  },
  {
    name: 'android-04 a stray Back in a quiz stops the clock with the quit question; Back closes that question',
    viewports: ['mobile'],
    async run(t) {
      await t.game('setState', { settings: { timer: 30, seenCoach: true } });
      await bg(t, { android: true });
      await t.game('newGame', { mode: 'quick' });
      await t.waitForStable();
      t.equal((await t.state()).scene, 'quiz', 'quiz on');
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 'a press during a quiz arms the guard');
      const before = await t.state();
      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      let s = await t.state(); const g = await bg(t);
      t.equal([g.caught, s.scene, s.quiz.idx, s.question.id], [1, 'quiz', before.quiz.idx, before.question.id], 'caught; the quiz is untouched');
      t.expect(await t.page.evaluate(() => /Quit this quiz/.test(document.getElementById('modal').textContent)), 'the quit question is open, so the timer stops');
      t.expect(/again to leave the quiz/.test(await t.page.evaluate(() => document.getElementById('toast').textContent)), 'a notice says how to leave');
      const left = s.question.timeLeft;
      await settle(t, 1000);
      t.expect(Math.abs((await t.state()).question.timeLeft - left) < 0.01, 'the timer holds');
      await t.shot('back-caught-quiz');
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 're-armed by a press');
      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      s = await t.state();
      t.expect(await t.page.evaluate(() => document.getElementById('modal').hidden), 'Back closed the quit question');
      t.equal(s.scene, 'quiz', 'still in the quiz');
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-05 the guard is not armed on the title and steps aside on leaving to the title, at a quiz\'s results and at a win',
    viewports: ['mobile'],
    async run(t) {
      await t.game('setState', { settings: { motion: 'reduced', seenCoach: true } });
      await bg(t, { android: true });
      await t.page.mouse.click(5, 300); await settle(t);
      let g = await bg(t);
      t.expect(!g.armed && !g.live, `a press on the title does not arm ${JSON.stringify(g)}`);
      const len = await t.page.evaluate(() => history.length);

      await soloGame(t, { settings: { seenCoach: true, motion: 'reduced' } });
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 'armed in a trip');
      await t.game('act', 'ui', 'goto', 'help'); await settle(t, 200);
      g = await bg(t);
      t.expect(g.armed && g.live, `the help page over a trip keeps the guard ${JSON.stringify(g)}`);
      await t.page.evaluate(() => history.back()); await settle(t, 300);
      t.equal((await t.state()).scene, 'game', 'Back from the help page returned to the trip');
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 'armed again');
      await t.game('scene', 'title'); await settle(t, 300);
      g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live, `the title disarms and steps off the entry ${JSON.stringify(g)}`);
      t.equal(g.caught, 1, 'stepping off is not counted as a caught Back');
      t.equal(await t.page.evaluate(() => history.length), len + 1, 'one history entry was ever added for the trip');

      // A quiz that reaches its results.
      await t.game('newGame', { mode: 'daily' });
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 'armed in a quiz');
      for (let i = 0; i < 7; i++) { await t.game('act', 'answer', 0); await t.game('act', 'continue'); }
      await waitFor(t, (x) => x.scene === 'results', 3000, 'results');
      g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live, `the results disarm ${JSON.stringify(g)}`);
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect(!(await bg(t)).armed, 'a press on the results does not arm');

      // A trip that is won.
      await soloGame(t, { players: [H1, { kind: 'ai', level: 'hard' }], settings: { seenCoach: true, motion: 'reduced' } });
      const s0 = await t.state();
      await t.game('setState', { trail: { round: 9, players: [{ stamps: ALL.slice(0, 6), tickets: 7 }] } });
      await t.page.keyboard.press('Shift'); await settle(t);
      t.expect((await bg(t)).armed, 'armed before the climb to the Tower');
      await moveTo(t, s0.board.tower - 1, 1, s0.board.tower);
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.scene === 'win', 3000, 'win scene');
      await settle(t, 200);
      g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live, `a win disarms ${JSON.stringify(g)}`);
      await t.page.mouse.click(5, 300); await settle(t);
      t.expect(!(await bg(t)).armed, 'a press on the winner\'s page does not arm');
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-06 the board repaints after the canvas context comes back',
    viewports: ['mobile'],
    async run(t) {
      await soloGame(t, { settings: { seenCoach: true } });
      await t.waitForStable();
      const before = await t.game('canvasLoss');
      const builds0 = (await t.state()).ui.cacheBuilds;
      t.expect(before.cache && !before.lost, `the board cache exists before the loss ${JSON.stringify(before)}`);
      await t.page.evaluate(() => document.getElementById('board').dispatchEvent(new Event('contextlost')));
      t.expect((await t.game('canvasLoss')).lost, 'contextlost noted');
      const draws0 = (await t.state()).ui.draws;
      await settle(t, 300);
      t.equal((await t.state()).ui.draws, draws0, 'nothing is drawn while the context is lost');
      await t.page.evaluate(() => document.getElementById('board').dispatchEvent(new Event('contextrestored')));
      await t.waitForStable();
      await settle(t, 200);
      const after = await t.game('canvasLoss');
      t.equal([after.lost, after.recoveries], [false, before.recoveries + 1], 'one recovery');
      const s = await t.state();
      t.expect(after.cache && s.ui.cacheBuilds > builds0, `the board cache was rebuilt (${builds0} → ${s.ui.cacheBuilds})`);
      t.expect(s.ui.draws > draws0, 'drawing resumed');
      t.equal(s.scene, 'game', 'still on the trip');
      await t.shot('after-context-restore');
    },
  },
];
