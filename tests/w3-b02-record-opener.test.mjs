// W3-B02 (W5-S1-04 / w5s1-record-opener):
// Trail Record opened from Win or Title preserves the caller, its scroll position,
// and opener focus across Back, Escape, and Help/Settings detours, while keeping
// the settled Win result, awards, and score identity (runId) intact.
import assert from 'node:assert/strict';
import { soloGame, moveTo, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const CHANNEL = 'hsg-scores-v1';
const GAME = 'trivia';

async function activate(frame, selector, mobile) {
  const loc = frame.locator(selector).first();
  const pg = typeof frame.page === 'function' ? frame.page() : frame;
  const box = await loc.boundingBox();
  const vp = pg.viewportSize();
  if (box && vp && box.y >= 0 && box.y + box.height <= vp.height + 1 && box.x >= 0 && box.x + box.width <= vp.width + 1) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    if (mobile) await pg.touchscreen.tap(cx, cy);
    else await pg.mouse.click(cx, cy);
    return;
  }
  await loc.scrollIntoViewIfNeeded();
  if (mobile) await loc.tap();
  else await loc.click();
}

async function mountHostedFrame(page, id = 'w3b02-record-portal') {
  const targetUrl = page.url();
  await page.evaluate(({ id, targetUrl }) => {
    window.__hostSent = window.__hostSent || {};
    window.__hostSent[id] = [];
    document.getElementById(id)?.remove();
    const iframe = document.createElement('iframe');
    iframe.id = id;
    iframe.dataset.hostSlot = '1';
    iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483640;background:#000';
    if (!window.__hostListenerAdded) {
      window.__hostListenerAdded = true;
      window.addEventListener('message', (e) => {
        for (const el of document.querySelectorAll('iframe[data-host-slot]')) {
          if (e.source === el.contentWindow) window.__hostSent[el.id].push(e.data);
        }
      });
    }
    iframe.src = targetUrl;
    document.body.appendChild(iframe);
  }, { id, targetUrl });
  const frame = await (await page.waitForSelector('#' + id)).contentFrame();
  await frame.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
  const send = async (data) => {
    await page.evaluate(({ id, data }) => {
      document.getElementById(id).contentWindow.postMessage(data, location.origin);
    }, { id, data });
    await page.waitForTimeout(80);
  };
  const msgs = (type = null) => page.evaluate(({ id, type }) => {
    const all = window.__hostSent[id] || [];
    return type ? all.filter((m) => m?.type === type) : all;
  }, { id, type });
  return { frame, send, msgs, id };
}

async function traceScene(frame, sceneId) {
  return frame.evaluate((sc) => {
    const st = window.__game.getState();
    const pageEl = document.querySelector('#scene-' + sc);
    const ae = document.activeElement;
    const r = ae ? ae.getBoundingClientRect() : null;
    const focusVisible = !!(ae && typeof ae.matches === 'function' && ae.matches(':focus-visible'));
    return {
      scene: st.scene,
      scrollTop: pageEl ? Math.round(pageEl.scrollTop) : null,
      maxScroll: pageEl ? Math.max(0, Math.round(pageEl.scrollHeight - pageEl.clientHeight)) : null,
      activeKey: ae?.dataset?.key || null,
      activeId: ae?.id || null,
      activeTag: ae?.tagName || null,
      focusVisible,
      inView: r ? (r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.width >= 44 && r.height >= 44) : false,
      runId: st.trail?.runId || null,
      finishSnapshot: st.trail?.finishSnapshot || null,
    };
  }, sceneId);
}

async function winHumanTrailInFrame(frame) {
  await frame.evaluate(() => {
    localStorage.removeItem('hs-trivia-v1');
    const g = window.__game;
    g.setState({ settings: { timer: 20, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' } });
    g.newGame({
      mode: 'trail',
      seed: 297,
      target: 4,
      players: [{ kind: 'human', name: 'Ada' }, { kind: 'ai', level: 'medium' }],
    });
    const stamps = ['History', 'Entertainment', 'Sports', 'People'];
    g.setState({
      trail: {
        round: 11,
        turn: 0,
        players: [{ node: 68, stamps, tickets: 6 }, { node: 0, stamps: ['History'], tickets: 3 }],
      },
    });
    g.act('roll', 1);
    g.act('choose', 69);
    g.act('finishAnim');
    g.act('continue'); // Take the Summit question
    g.act('answer', 'correct');
    g.act('continue'); // Celebrate -> Win
  });
  await frame.waitForFunction(() => window.__game.getState().scene === 'win', null, { timeout: 5000 });
}

export const tests = [
  {
    name: 'W5-S1-04 Win -> Record -> Back & Escape (including Help/Settings detours) restores Win, scroll, opener focus, awards and runId',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const host = await mountHostedFrame(t.page, 'w3b02-win-record');
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });
      await winHumanTrailInFrame(host.frame);

      const preSave = await host.frame.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      const preWin = await host.frame.evaluate(() => {
        const st = window.__game.getState();
        const page = document.querySelector('#scene-win');
        const btn = document.querySelector('#scene-win [data-key="goto:record"]');
        // Scroll #scene-win so the opener sits near mid-viewport with a clear non-zero scrollTop
        const max = Math.max(0, page.scrollHeight - page.clientHeight);
        const want = Math.min(max, Math.max(120, Math.round(btn.offsetTop - page.clientHeight * 0.45)));
        page.scrollTop = want;
        return {
          scrollTop: Math.round(page.scrollTop),
          maxScroll: Math.round(max),
          heading: document.querySelector('#scene-win h2')?.textContent?.trim() || '',
          runId: st.trail?.runId || null,
          finishSnapshot: st.trail?.finishSnapshot || null,
          hasShare: !!document.querySelector('#scene-win [data-act="share-score"]'),
        };
      });
      assert.ok(preWin.scrollTop > 0, 'Win page scrolled to non-zero scrollTop: ' + JSON.stringify(preWin));
      assert.ok(typeof preWin.runId === 'string' && preWin.runId.length >= 8, 'settled human win has runId');
      assert.equal(preWin.hasShare, true, 'Share Score available on Win');

      // 1) Open Record from Win
      await activate(host.frame, '#scene-win [data-key="goto:record"]', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 3000 });
      assert.equal(await host.frame.locator('#scene-record [data-act="goto"][data-arg="win"]').count(), 1, 'Record Back targets Win');

      // Scroll Record and inspect Help via #btn-help -> return via Back button
      const recScroll1 = await host.frame.evaluate(() => {
        const page = document.querySelector('#scene-record');
        const want = Math.min(Math.max(0, page.scrollHeight - page.clientHeight), 420);
        page.scrollTop = want;
        return Math.round(page.scrollTop);
      });
      assert.ok(recScroll1 >= 150, 'Record scrolled before Help detour: ' + recScroll1);

      await activate(host.frame, '#btn-help', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'help', null, { timeout: 3000 });
      await activate(host.frame, '#scene-help [data-act="back"]', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 3000 });

      const afterHelpBack = await traceScene(host.frame, 'record');
      assert.equal(afterHelpBack.scene, 'record');
      assert.ok(Math.abs(afterHelpBack.scrollTop - recScroll1) <= 4, `Record scroll restored after Help->Back: got ${afterHelpBack.scrollTop}, want ${recScroll1}`);
      assert.equal(afterHelpBack.activeId, 'btn-help', 'Help->Back restores focus to #btn-help opener');
      assert.equal(await host.frame.locator('#scene-record [data-act="goto"][data-arg="win"]').count(), 1, 'Record Back still targets Win after Help');

      // Focus an in-page Record control (All modes), open Help via '?', switch to Settings, then press Escape
      const allBtn = host.frame.locator('#scene-record [data-key="accuracy-all"]');
      await allBtn.scrollIntoViewIfNeeded();
      await allBtn.focus();
      const recScroll2 = await host.frame.evaluate(() => Math.round(document.querySelector('#scene-record').scrollTop));
      await t.page.keyboard.press('?');
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'help', null, { timeout: 3000 });
      await activate(host.frame, '#btn-settings', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'settings', null, { timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 3000 });

      const afterChainedDetour = await traceScene(host.frame, 'record');
      assert.equal(afterChainedDetour.scene, 'record');
      assert.ok(Math.abs(afterChainedDetour.scrollTop - recScroll2) <= 4, `Record scroll restored after Help->Settings->Esc: got ${afterChainedDetour.scrollTop}, want ${recScroll2}`);
      assert.equal(afterChainedDetour.activeKey, 'accuracy-all', 'chained detour restores focus to Record control');

      // Return from Record to Win using the Back button
      await activate(host.frame, '#scene-record [data-act="goto"][data-arg="win"]', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'win', null, { timeout: 3000 });

      const winAfterBack = await traceScene(host.frame, 'win');
      const saveAfterBack = await host.frame.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.equal(winAfterBack.scene, 'win', 'Back from Record returns to Win');
      assert.ok(Math.abs(winAfterBack.scrollTop - preWin.scrollTop) <= 4, `Win scroll restored on Back: got ${winAfterBack.scrollTop}, want ${preWin.scrollTop}`);
      assert.equal(winAfterBack.activeKey, 'goto:record', 'Back restores focus to Open the Trail record');
      assert.equal(winAfterBack.inView, true, 'focused opener is visible and >=44px on Win');
      assert.equal(winAfterBack.runId, preWin.runId, 'runId unchanged after Record->Back');
      assert.deepEqual(winAfterBack.finishSnapshot, preWin.finishSnapshot, 'finishSnapshot unchanged');
      assert.deepEqual(saveAfterBack.stats, preSave.stats, 'stats unchanged');
      assert.deepEqual(saveAfterBack.ach, preSave.ach, 'awards unchanged');

      // 2) Re-open Record from Win, inspect Help -> Escape -> back on Record -> Escape -> Win
      await activate(host.frame, '#scene-win [data-key="goto:record"]', mobile);
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 3000 });
      await t.page.keyboard.press('?');
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'help', null, { timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'win', null, { timeout: 3000 });

      const winAfterEsc = await traceScene(host.frame, 'win');
      const saveAfterEsc = await host.frame.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.equal(winAfterEsc.scene, 'win', 'Escape from Record returns to Win');
      assert.ok(Math.abs(winAfterEsc.scrollTop - preWin.scrollTop) <= 4, `Win scroll restored on Escape: got ${winAfterEsc.scrollTop}, want ${preWin.scrollTop}`);
      assert.equal(winAfterEsc.activeKey, 'goto:record', 'Escape restores focus to Open the Trail record');
      assert.equal(winAfterEsc.focusVisible, true, 'Escape return shows visible focus ring');
      assert.equal(winAfterEsc.inView, true, 'Escape return keeps opener visible in viewport');
      assert.equal(winAfterEsc.runId, preWin.runId, 'runId unchanged after Record->Help->Esc->Esc');
      assert.deepEqual(saveAfterEsc.stats, preSave.stats, 'stats unchanged after Escape return');
      assert.deepEqual(saveAfterEsc.ach, preSave.ach, 'awards unchanged after Escape return');

      await t.shot('w3b02-win-return', { wait: false });

      // Share Score on Win still works with the exact preserved runId
      await activate(host.frame, '#scene-win [data-act="share-score"]', mobile);
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      const shares = await host.msgs('share');
      assert.equal(shares.length, 1, 'Share Score emits one trail share after returning from Record');
      assert.equal(shares[0].board, 'trail');
      assert.equal(shares[0].runId, preWin.runId, 'Share Score reuses preserved win runId');
      assert.equal(shares[0].value, 11);

      t.log(JSON.stringify({ viewport: t.viewport, preWin, recScroll1, afterHelpBack, recScroll2, afterChainedDetour, winAfterBack, winAfterEsc, share: shares[0] }));
    },
  },
  {
    name: 'W5-S1-04 Title -> Record -> Back & Escape (including Help detour, even with a completed trip in memory) restores Title, scroll and opener focus',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const mobile = t.viewport === 'mobile';
      // Complete a Trail win first so G.state.trail.winner != null stays in memory, then go to Title
      await soloGame(t, {
        seed: 297,
        target: 4,
        players: [{ kind: 'human', name: 'Ada' }, { kind: 'ai', level: 'easy' }],
        settings: { motion: 'reduced', timer: 0, seenCoach: true, textScale: 1.3 },
      });
      await t.game('setState', {
        trail: {
          players: [{ stamps: ['History', 'Entertainment', 'Sports', 'People'], tickets: 5 }, {}],
        },
      });
      await moveTo(t, 68, 1, 69);
      for (const op of ['continue', 'answer', 'continue']) await t.game('act', op, 'correct');
      await waitFor(t, (s) => s.scene === 'win', 4000, 'completed trip on Win');

      // Navigate Win -> Title
      await activate(t.page, '#scene-win [data-act="goto"][data-arg="title"]', mobile);
      await waitFor(t, (s) => s.scene === 'title', 3000, 'returned to Title');

      const preSave = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      const preTitle = await t.page.evaluate(() => {
        const page = document.querySelector('#scene-title');
        const btn = document.querySelector('#scene-title [data-key="goto:record"]');
        const max = Math.max(0, page.scrollHeight - page.clientHeight);
        // At 130% text scale, Title scrolls on both desktop (800px) and mobile (844px)
        const want = max > 0 ? Math.min(max, Math.max(60, Math.round(btn.offsetTop - page.clientHeight * 0.55))) : 0;
        page.scrollTop = want;
        return { scrollTop: Math.round(page.scrollTop), maxScroll: Math.round(max) };
      });
      assert.ok(preTitle.scrollTop > 0, 'Title scrolled to non-zero scrollTop at 130% text: ' + JSON.stringify(preTitle));

      // Open Record from Title -> must target Title (NOT Win) even with completed trail in memory
      await activate(t.page, '#scene-title [data-key="goto:record"]', mobile);
      await waitFor(t, (s) => s.scene === 'record', 3000, 'Record opened from Title');
      assert.equal(await t.page.locator('#scene-record [data-act="goto"][data-arg="title"]').count(), 1, 'Record Back targets Title');
      assert.equal(await t.page.locator('#scene-record [data-act="goto"][data-arg="win"]').count(), 0, 'Record Back does not target Win');

      // Scroll Record, inspect Help, return via Escape -> back on Record with scroll intact
      const recScroll = await t.page.evaluate(() => {
        const page = document.querySelector('#scene-record');
        page.scrollTop = Math.min(Math.max(0, page.scrollHeight - page.clientHeight), 380);
        return Math.round(page.scrollTop);
      });
      assert.ok(recScroll >= 150, 'Record scrolled before Help: ' + recScroll);
      await activate(t.page, '#btn-help', mobile);
      await waitFor(t, (s) => s.scene === 'help', 3000, 'Help from Record');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.scene === 'record', 3000, 'back on Record from Help');
      const recAfterHelp = await traceScene(t.page, 'record');
      assert.ok(Math.abs(recAfterHelp.scrollTop - recScroll) <= 4, `Record scroll restored after Help->Esc: got ${recAfterHelp.scrollTop}, want ${recScroll}`);

      // Click Back on Record -> returns to Title with scroll & focus restored
      await activate(t.page, '#scene-record [data-act="goto"][data-arg="title"]', mobile);
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Back returned to Title');
      const titleAfterBack = await traceScene(t.page, 'title');
      assert.equal(titleAfterBack.scene, 'title');
      assert.ok(Math.abs(titleAfterBack.scrollTop - preTitle.scrollTop) <= 4, `Title scroll restored on Back: got ${titleAfterBack.scrollTop}, want ${preTitle.scrollTop}`);
      assert.equal(titleAfterBack.activeKey, 'goto:record', 'Back restores focus to Trail Record on Title');
      assert.equal(titleAfterBack.inView, true, 'Trail Record visible and >=44px');

      // Re-open Record from Title -> inspect Help -> Back -> Record -> Escape -> Title
      await activate(t.page, '#scene-title [data-key="goto:record"]', mobile);
      await waitFor(t, (s) => s.scene === 'record', 3000, 'Record opened second time from Title');
      await activate(t.page, '#btn-help', mobile);
      await waitFor(t, (s) => s.scene === 'help', 3000, 'Help opened');
      await activate(t.page, '#scene-help [data-act="back"]', mobile);
      await waitFor(t, (s) => s.scene === 'record', 3000, 'returned to Record');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Escape returned to Title');

      const titleAfterEsc = await traceScene(t.page, 'title');
      const postSave = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.equal(titleAfterEsc.scene, 'title');
      assert.ok(Math.abs(titleAfterEsc.scrollTop - preTitle.scrollTop) <= 4, `Title scroll restored on Escape: got ${titleAfterEsc.scrollTop}, want ${preTitle.scrollTop}`);
      assert.equal(titleAfterEsc.activeKey, 'goto:record', 'Escape restores focus to Trail Record on Title');
      assert.equal(titleAfterEsc.focusVisible, true, 'Escape return shows visible focus ring on Title');
      assert.deepEqual(postSave.stats, preSave.stats, 'stats unchanged');
      assert.deepEqual(postSave.ach, preSave.ach, 'awards unchanged');

      await t.shot('w3b02-title-return', { wait: false });
      t.log(JSON.stringify({ viewport: t.viewport, preTitle, recScroll, recAfterHelp, titleAfterBack, titleAfterEsc }));
    },
  },
];
