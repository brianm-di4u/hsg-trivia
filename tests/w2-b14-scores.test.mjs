// W2-B14 (W1-S2-07) + cross-batch closures:
//   W1-B03 hostHold / W2-B11 w4s4-score-dialog-hold
//   W1-B08 summit-one-completion (G.lastRecord.runId)
//   W1-B09 daily-stale-tab + visit-only (q.visitOnly)
//   W1-B10 w5s2-safe (320-430 portrait, safe insets, rotation, >=44x44)
//   W1-B04 w3s2-postcard-actions (4.5:1 text, 3:1 focus, 44px, hosted/direct/standalone)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVE_KEY = 'hs-trivia-v1';
const CHANNEL = 'hsg-scores-v1';
const GAME = 'trivia';
const ERA_IDS = ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern'];

// Helper: load Node-side board/question data for pure inventory crosscheck
function loadInventory() {
  const ws = process.env.HSG_WORKSPACE;
  const p = ws && path.join(ws, '_game_pipeline', 'runs', '_portfolio-2026-12-12', 'boards', 'trivia.json');
  if (p && fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  // Portable canonical fallback matching boards/trivia.json
  const groups = ['human', 'easy', 'medium', 'hard'];
  const table = [];
  for (let h = 0; h <= 5; h++) for (let e = 0; e <= 5 - h; e++)
    for (let m = 0; m <= 5 - h - e; m++) for (let k = 0; k <= 5 - h - e - m; k++) {
      const sorted = [h, e, m, k].flatMap((n, i) => Array(n).fill(groups[i]));
      table.push(sorted.join('-') || 'solo');
    }
  return [
    { id: 'quick', label: 'Quick 10', metric: 'points', min: 0, max: 3200, dimensions: { timer: ['off', '10', '20', '30'] } },
    { id: 'era', label: 'Era Express', metric: 'points', min: 0, max: 3200, dimensions: { era: ERA_IDS, timer: ['off', '10', '20', '30'] } },
    { id: 'daily', label: 'Daily Challenge', metric: 'points', min: 0, max: 1745, dimensions: { date: 'date', timer: ['off', '10', '20', '30'] } },
    { id: 'trail', label: 'Trail Game · Fastest win in rounds', metric: 'turns', min: 1, max: 1000000, dimensions: { stamps: ['4', '6', '8'], difficulty: ['relaxed', 'adaptive', 'expert'], table, timer: ['off', '10', '20', '30', 'mixed'] } },
  ];
}

function fakeFrame({ url = 'https://www.hsargames.com/g/trivia/', direct = false, crypto = webcrypto } = {}) {
  const u = new URL(url);
  const sent = [];
  const handlers = { message: [] };
  const parent = { postMessage(data, target) { sent.push({ data: JSON.parse(JSON.stringify(data)), target }); } };
  const frame = {
    location: { protocol: u.protocol, origin: u.origin, hostname: u.hostname, pathname: u.pathname },
    crypto,
    handlers,
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
  };
  frame.parent = direct ? frame : parent;
  const message = (data, source = frame.parent, origin = u.origin) => {
    for (const fn of handlers.message) fn({ data, source, origin });
  };
  const receive = (type, extra = {}) => message({ channel: CHANNEL, game: GAME, type, ...extra });
  return { frame, sent, message, receive, origin: u.origin, last: () => sent.at(-1)?.data };
}

async function mountHostedFrame(page, { id = 'portal-game', url = null, instrument = false } = {}) {
  const targetUrl = url || page.url();
  await page.evaluate(({ id, targetUrl, channel, instrument }) => {
    window.__hostSent = window.__hostSent || {};
    window.__hostSent[id] = [];
    window.__hostOrigins = window.__hostOrigins || {};
    window.__hostOrigins[id] = [];
    const old = document.getElementById(id);
    if (old) old.remove();
    const iframe = document.createElement('iframe');
    iframe.id = id;
    iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483640;background:#000';
    if (!window.__hostListenerAdded) {
      window.__hostListenerAdded = true;
      window.addEventListener('message', (e) => {
        for (const el of document.querySelectorAll('iframe[data-host-slot]')) {
          if (e.source === el.contentWindow) {
            window.__hostSent[el.id].push(e.data);
            window.__hostOrigins[el.id].push(e.origin);
          }
        }
      });
    }
    iframe.dataset.hostSlot = '1';
    iframe.src = targetUrl;
    document.body.appendChild(iframe);
  }, { id, targetUrl, channel: CHANNEL, instrument });
  const frame = await (await page.waitForSelector('#' + id)).contentFrame();
  await frame.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
  const send = async (data, targetOrigin = null) => {
    await page.evaluate(({ id, data, targetOrigin }) => {
      document.getElementById(id).contentWindow.postMessage(data, targetOrigin || location.origin);
    }, { id, data, targetOrigin });
    await page.waitForTimeout(80);
  };
  const msgs = (type = null) => page.evaluate(({ id, type }) => {
    const all = window.__hostSent[id] || [];
    return type ? all.filter((m) => m?.type === type) : all;
  }, { id, type });
  const call = (m, ...args) => frame.evaluate(([fn, a]) => window.__game[fn](...a), [m, args]);
  return { frame, send, msgs, call, id };
}

async function activateInFrame(frame, selector, mobile) {
  const loc = frame.locator(selector).first();
  await loc.scrollIntoViewIfNeeded({ timeout: 4000 });
  if (mobile) {
    await loc.tap({ timeout: 4000 });
  } else {
    await frame.waitForFunction(() => (window.__game.getState().ui?.keyGuard ?? 0) === 0, null, { timeout: 3000 });
    await loc.focus();
    await loc.press('Enter');
  }
}

async function finishQuizInFrame(frame, mode, { era = null, date = null, timer = 30, answer = 'correct', seed = 297, midTimer = null } = {}) {
  return frame.evaluate(({ mode, era, date, timer, answer, seed, midTimer }) => {
    const g = window.__game;
    g.setState({ settings: { timer, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode, era, date, seed });
    const total = g.getState().quiz.total;
    for (let i = 0; i < total; i++) {
      if (midTimer !== null && i === 2) g.setState({ settings: { timer: midTimer } });
      const ans = typeof answer === 'function' ? answer(i) : answer;
      g.act('answer', ans);
      g.act('continue');
    }
    return g.getState();
  }, { mode, era, date, timer, answer, seed, midTimer });
}

async function winTrailInFrame(frame, { players, target = 4, qdiff = 'adaptive', timer = 20, round = 14, winner = 0, midTimer = null, revertTimer = false, failWriteOnce = false } = {}) {
  await frame.evaluate(({ timer }) => {
    window.__game.setState({ settings: { timer, motion: 'reduced', seenCoach: true } });
  }, { timer });
  const start = await frame.evaluate(({ players, target, qdiff }) => window.__game.newGame({ mode: 'trail', players, target, qdiff, seed: 297 }), { players, target, qdiff });
  if (start.trail.phase === 'pass') {
    await frame.locator('[data-act="pass"]:visible').first().click();
  }
  if (midTimer !== null) {
    await frame.evaluate((t) => window.__game.setState({ settings: { timer: t } }), midTimer);
    if (revertTimer) {
      await frame.evaluate((t) => window.__game.setState({ settings: { timer: t } }), timer);
    }
  }
  const stamps = ['History', 'Sports', 'Places & Landmarks', 'Nature & Lakes', 'People', 'Food & Culture', 'Entertainment', 'Legends & Oddities'].slice(0, target);
  await frame.evaluate(({ winner, round, stamps, failWriteOnce }) => {
    const g = window.__game;
    const tower = g.getState().board.tower;
    const pArr = [];
    pArr[winner] = { node: tower, stamps };
    g.setState({ trail: { turn: winner, phase: 'summit', pending: { cat: 'History' }, round, players: pArr } });
    g.act('continue');
    if (failWriteOnce) {
      const origSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'hs-trivia-v1') { Storage.prototype.setItem = origSet; throw new Error('quota'); }
        return origSet.call(this, k, v);
      };
    }
    g.act('answer', 'correct');
  }, { winner, round, stamps, failWriteOnce });
}

export const tests = [
  {
    name: 'W2-B14 Node: inventory crosscheck, all 5670 Trail combos, quiz bounds, impostors, HTTP UUID, direct URLs',
    node: true,
    async run() {
      globalThis.QUESTIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'questions.json'), 'utf8'));
      globalThis.TIMELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'timeline-lite.json'), 'utf8'));
      globalThis.BOARD_GEO = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'board-geo.json'), 'utf8'));
      const { createScores, randomId } = await import('../src/js/scores.js');
      const { CATS, BANK, ERA_MODES, isDated } = await import('../src/js/data.js');
      const { QDIFF } = await import('../src/js/game.js');
      const inv = loadInventory();
      const [quick, era, daily, trail] = inv;

      // 1. Exact board IDs, metrics, integer bounds, and dimensions
      assert.deepEqual(
        inv.map(({ id, metric, min, max }) => [id, metric, min, max]),
        [['quick', 'points', 0, 3200], ['era', 'points', 0, 3200], ['daily', 'points', 0, 1745], ['trail', 'turns', 1, 1000000]]
      );
      assert.deepEqual(era.dimensions.era, ERA_MODES.map((m) => m.id));
      assert.deepEqual(trail.dimensions.difficulty, Object.keys(QDIFF));
      assert.deepEqual(trail.dimensions.stamps, ['4', '6', '8']);
      for (const b of [quick, era, daily]) assert.deepEqual(b.dimensions.timer, ['off', '10', '20', '30']);
      assert.deepEqual(trail.dimensions.timer, ['off', '10', '20', '30', 'mixed']);

      // Verify arithmetic caps match scoring formula and all 24 Daily pools are populated
      const maxSum = (bases) => bases.reduce((s, base, i) => s + Math.round(base * (1 + Math.min(i, 5) / 10)) + 50, 0);
      assert.equal(maxSum(Array(10).fill(200)), quick.max);
      assert.equal(maxSum([100, 100, 150, 150, 150, 200, 200]), daily.max);
      const quizSrc = fs.readFileSync(path.join(ROOT, 'src', 'js', 'quiz.js'), 'utf8');
      const held = new Set(quizSrc.match(/DAILY_HELD_OUT = [^\n]+/)[0].match(/hs-\d+/g));
      for (const { id } of CATS) {
        for (const diff of ['easy', 'medium', 'hard']) {
          assert.ok(BANK.some((q) => q.category === id && q.difficulty === diff && q.confidence === 'confirmed' && !isDated(q) && !held.has(q.id)), `daily pool ${id}/${diff}`);
        }
      }

      // 2. All 126 legal opponent tables x 3 stamps x 3 difficulties x 5 timers = 5670 records
      const groups = ['human', 'easy', 'medium', 'hard'];
      const labels = new Set();
      for (let h = 0; h <= 5; h++) for (let e = 0; e <= 5 - h; e++)
        for (let m = 0; m <= 5 - h - e; m++) for (let k = 0; k <= 5 - h - e - m; k++) {
          labels.add([h, e, m, k].flatMap((n, i) => Array(n).fill(groups[i])).join('-') || 'solo');
        }
      assert.equal(labels.size, 126);
      assert.deepEqual(new Set(trail.dimensions.table), labels);

      const env = fakeFrame();
      const sc = createScores();
      sc.connect(env.frame, () => {});
      env.receive('ready');
      let count = 0;
      for (const table of labels) {
        for (const stamps of trail.dimensions.stamps) {
          for (const difficulty of trail.dimensions.difficulty) {
            for (const timer of trail.dimensions.timer) {
              const seats = table === 'solo' ? [] : table.split('-').reverse();
              const pos = count % (seats.length + 1);
              seats.splice(pos, 0, 'human');
              const round = count % 2 ? 1 : 1000000;
              const t = {
                phase: 'over', round, target: +stamps, qdiff: difficulty, turn: pos, winner: pos,
                timerStart: timer === 'off' ? 0 : timer === 'mixed' ? 30 : +timer,
                timerMixed: timer === 'mixed',
                players: seats.map((r, id) => ({ id, name: 'Private ' + id, kind: r === 'human' ? 'human' : 'ai', level: r })),
              };
              const runId = `run-${count}`;
              const lastRecord = {
                ok: true, runId,
                snapshot: { board: 'trail', value: round, dimensions: { stamps, difficulty, table, timer }, runId },
              };
              sc.beginTrip(t, t.timerStart, timer === 'mixed');
              sc.finish(t, { lastRecord });
              assert.equal(sc.launch(t, () => {}), true);
              const msg = env.last();
              assert.equal(Object.keys(msg).sort().join(','), 'board,channel,dimensions,game,runId,type,value');
              assert.equal(msg.board, 'trail');
              assert.equal(msg.value, round);
              assert.equal(msg.runId, runId);
              assert.deepEqual(msg.dimensions, { stamps, difficulty, table, timer });
              assert.equal(env.sent.pop().target, env.origin);
              env.receive('closed');
              count++;
            }
          }
        }
      }
      assert.equal(count, 5670);

      // 3. Invalid Trail cases (missing lastRecord, AI winner, mutated roster, out-of-range round) rejected
      const mkTrail = (roles = ['human', 'hard'], winner = 0) => ({
        phase: 'over', round: 12, target: 6, qdiff: 'adaptive', turn: winner, winner, timerStart: 30, timerMixed: false,
        players: roles.map((r, id) => ({ id, name: 'P' + id, kind: r === 'human' ? 'human' : 'ai', level: r })),
      });
      const validRec = (t, table = 'hard') => ({
        ok: true, runId: 'valid-id',
        snapshot: { board: 'trail', value: t.round, dimensions: { stamps: String(t.target), difficulty: t.qdiff, table, timer: '30' }, runId: 'valid-id' },
      });
      // Missing lastRecord must stay ineligible
      {
        const t = mkTrail();
        sc.beginTrip(t, 30);
        sc.finish(t, { lastRecord: null });
        assert.equal(sc.eligible(t), false, 'missing lastRecord rejected');
      }
      // Mismatched snapshot rejected
      {
        const t = mkTrail();
        sc.beginTrip(t, 30);
        sc.finish(t, { lastRecord: { ok: true, runId: 'x', snapshot: { board: 'trail', value: 99, dimensions: { stamps: '6', difficulty: 'adaptive', table: 'hard', timer: '30' }, runId: 'x' } } });
        assert.equal(sc.eligible(t), false, 'mismatched snapshot rejected');
      }
      // AI winner and invalid edits rejected
      for (const edit of [{ round: 0 }, { round: 1000001 }, { round: 4.5 }, { target: 2 }, { qdiff: 'expert' }, { winner: 1, turn: 1 }, { phase: 'feedback' }]) {
        const t = mkTrail();
        sc.beginTrip(t, 30);
        Object.assign(t, edit);
        sc.finish(t, { lastRecord: validRec(t) });
        assert.equal(sc.eligible(t), false, `invalid Trail edit ${JSON.stringify(edit)} rejected`);
      }

      // 4. Quiz boundary points, visitOnly Daily, practice, partial, invalid date/era, mixed timer
      for (const mode of ['quick', 'era', 'daily']) {
        for (const timer of [0, 10, 20, 30]) {
          const max = mode === 'daily' ? (timer ? 1745 : 1395) : (timer ? 3200 : 2700);
          const total = mode === 'daily' ? 7 : 10;
          const cases = [
            { score: 0, pass: true },
            { score: max, pass: true },
            { score: -1 },
            { score: max + 1 },
            { score: 1.5 },
            { score: NaN },
            { done: false },
            { practice: true },
            { total: total - 1 },
          ];
          if (mode === 'daily') cases.push({ visitOnly: true }, { date: '2026-02-29' }, { date: '2028-03-32' }, { savedOk: false });
          if (mode === 'era') cases.push({ era: 'ancient' }, { era: 'unknown' });
          for (const c of cases) {
            const e2 = fakeFrame(), s2 = createScores();
            s2.connect(e2.frame, () => {}); e2.receive('ready');
            const q = {
              kind: mode, total, idx: total, score: c.score ?? 0, done: true, date: '2026-12-12', era: 'modern',
              practice: false, visitOnly: false,
              results: Array.from({ length: total }, (_, i) => ({ points: i ? 0 : (c.score ?? 0), correct: i === 0 && (c.score ?? 0) > 0 })),
              ...c,
            };
            if (mode === 'daily') s2.dailyStart(q, { ok: true, reserved: true, status: q.visitOnly ? 'visit' : 'reserved' });
            const savedIdx = q.idx;
            for (q.idx = 0; q.idx < total; q.idx++) s2.quizQuestion(q, { timeMax: timer });
            q.idx = savedIdx;
            const marks = q.results.map((r) => (r.correct ? '1' : '0')).join('');
            s2.finish(q, { savedDaily: { score: q.score, marks }, savedOk: c.savedOk !== false });
            assert.equal(s2.eligible(q), !!c.pass, `${mode} timer=${timer} case=${JSON.stringify(c)}`);
          }
        }
      }

      // 5. Impostor sources/origins, single listener, duplicate launch, plain-HTTP UUIDv4, direct URL checks
      const httpEnv = fakeFrame({ url: 'http://localhost:8765/g/trivia/', crypto: { getRandomValues: (b) => webcrypto.getRandomValues(b) } });
      let redraws = 0, restores = 0;
      const hs = createScores();
      hs.connect(httpEnv.frame, () => redraws++);
      hs.connect(httpEnv.frame, () => redraws++);
      assert.equal(httpEnv.frame.handlers.message.length, 1, 'single message listener');
      assert.deepEqual(httpEnv.sent, [{ data: { channel: CHANNEL, game: GAME, type: 'hello' }, target: 'http://localhost:8765' }]);
      const readyMsg = { channel: CHANNEL, game: GAME, type: 'ready' };
      for (const bad of [null, '', 0, [], {}, { ...readyMsg, channel: 'wrong' }, { ...readyMsg, game: 'other' }]) httpEnv.message(bad);
      httpEnv.message(readyMsg, {});
      httpEnv.message(readyMsg, httpEnv.frame);
      httpEnv.message(readyMsg, httpEnv.frame.parent, 'https://evil.example');
      httpEnv.message(readyMsg, httpEnv.frame.parent, 'null');
      assert.equal(hs.ready, false);
      httpEnv.receive('ready'); httpEnv.receive('ready');
      assert.equal(hs.ready, true);
      assert.equal(redraws, 1, 'duplicate ready redraws once');
      assert.equal(hs.launch(null, () => restores++), true);
      assert.equal(hs.launch(null, () => restores++), false, 'duplicate launch while pending suppressed');
      httpEnv.message({ channel: CHANNEL, game: GAME, type: 'closed' }, {});
      httpEnv.message({ channel: CHANNEL, game: GAME, type: 'closed' }, httpEnv.frame.parent, 'https://localhost:8765');
      assert.equal(restores, 0, 'invalid closed ignored');
      httpEnv.receive('closed'); httpEnv.receive('closed');
      assert.equal(restores, 1, 'valid closed restores once');
      const uuid = randomId({ getRandomValues: (b) => webcrypto.getRandomValues(b) });
      assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'HTTP UUIDv4 format');

      // Direct production URL vs non-direct standalone / file
      for (const [url, expectDirect] of [
        ['https://www.hsargames.com/g/trivia/', true],
        ['https://www.hsargames.com/g/trivia/index.html', true],
        ['https://www.hsargames.com/g/other/', false],
        ['https://www.hsargames.com.example/g/trivia/', false],
        ['http://localhost:8765/g/trivia/', false],
        ['file:///tmp/index.html', false],
      ]) {
        const dEnv = fakeFrame({ url, direct: true });
        const dSc = createScores();
        dSc.connect(dEnv.frame, () => {});
        assert.equal(dSc.direct, expectDirect, `direct(${url})`);
        assert.equal(dSc.ready, false);
        assert.equal(dEnv.sent.length, 0, 'standalone never sends hello');
      }
    },
  },
  {
    name: 'W2-B14 Host boundary, W1-B03/W2-B11 w4s4-score-dialog-hold (audio/visibility/hostile), direct /g/trivia/, file://, zero network calls',
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const externalReqs = [];
      t.page.on('request', (req) => {
        const u = req.url();
        if (!u.startsWith('http://127.0.0.1') && !u.startsWith('http://localhost') && !u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('https://www.hsargames.com/')) {
          externalReqs.push(u);
        }
      });

      // 1. Standalone localhost hides High Scores and Share Score
      await t.game('scene', 'record');
      assert.equal(await t.page.getByText('High Scores', { exact: true }).count(), 0, 'standalone localhost hides High Scores');
      await finishQuizInFrame(t.page.mainFrame(), 'quick', { timer: 0 });
      assert.equal(await t.page.getByText('Share Score', { exact: true }).count(), 0, 'standalone localhost hides Share Score');

      // 2. Direct https://www.hsargames.com/g/trivia/ shows ONLY user-activated /scores/?game=trivia link (no Share Score, no postMessage)
      const directCtx = await t.page.context().browser().newContext(mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
      const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      try {
        await directCtx.route('https://www.hsargames.com/**', (route) => {
          const url = route.request().url();
          if (url.includes('/g/trivia/assets/')) {
            const name = url.split('/assets/').pop().split('?')[0];
            const fp = path.join(ROOT, 'assets', name);
            if (fs.existsSync(fp)) return route.fulfill({ status: 200, contentType: 'image/webp', body: fs.readFileSync(fp) });
          }
          if (url.includes('/scores/?game=trivia')) {
            return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Scores Mock</title><h1>Scores</h1>' });
          }
          return route.fulfill({ status: 200, contentType: 'text/html', body: indexHtml });
        });
        const directPage = await directCtx.newPage();
        await directPage.goto('https://www.hsargames.com/g/trivia/', { waitUntil: 'domcontentloaded' });
        await directPage.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
        await directPage.evaluate(() => window.__game.scene('record'));
        const link = directPage.locator('a[href="/scores/?game=trivia"]');
        assert.equal(await link.count(), 1, 'direct /g/trivia/ renders High Scores anchor');
        assert.equal(await link.getAttribute('rel'), 'noopener', 'direct link has rel=noopener');
        const lbox = await link.boundingBox();
        assert.ok(lbox.width >= 44 && lbox.height >= 44, `direct link box ${lbox.width}x${lbox.height} >= 44`);
        // User-activated click opens popup cleanly (zero auto-navigation before click)
        const [popup] = await Promise.all([
          directCtx.waitForEvent('page'),
          mobile ? link.tap() : link.click(),
        ]);
        await popup.waitForLoadState('domcontentloaded');
        assert.ok(popup.url().endsWith('/scores/?game=trivia'), `direct link navigated to ${popup.url()}`);
        await popup.close();
        // Direct Quick 10 has NO Share Score
        await finishQuizInFrame(directPage.mainFrame(), 'quick', { timer: 0 });
        assert.equal(await directPage.getByText('Share Score', { exact: true }).count(), 0, 'direct /g/trivia/ hides Share Score');
      } finally {
        await directCtx.close();
      }

      // 3. file:// build works completely offline with zero network controls
      const fileCtx = await t.page.context().browser().newContext();
      try {
        const filePage = await fileCtx.newPage();
        await filePage.goto(pathToFileURL(path.join(ROOT, 'index.html')).href, { waitUntil: 'domcontentloaded' });
        await filePage.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
        await filePage.evaluate(() => window.__game.scene('record'));
        assert.equal(await filePage.getByText('High Scores', { exact: true }).count(), 0, 'file:// hides High Scores');
        await finishQuizInFrame(filePage.mainFrame(), 'quick', { timer: 0 });
        assert.equal(await filePage.getByText('Share Score', { exact: true }).count(), 0, 'file:// hides Share Score');
      } finally {
        await fileCtx.close();
      }

      // 4. Same-origin hosted frame + sibling spoof + W1-B03/W2-B11 hostHold (audio scheduler, visibility, invalid closed, preference preservation)
      const host = await mountHostedFrame(t.page, { id: 'portal-game' });
      // Instrument 25ms audio intervals inside the child frame before unlocking audio
      await host.frame.evaluate(() => {
        const M = (window.__b14Audio = { intervals25: new Set() });
        const oSet = window.setInterval.bind(window);
        const oClr = window.clearInterval.bind(window);
        window.setInterval = (fn, ms, ...r) => { const id = oSet(fn, ms, ...r); if (ms === 25) M.intervals25.add(id); return id; };
        window.clearInterval = (id) => { M.intervals25.delete(id); return oClr(id); };
      });
      await t.page.waitForTimeout(150);
      assert.equal((await host.msgs('hello')).length, 1, 'exactly one hello on boot');

      // Sibling iframe spoof attempt cannot enable controls (even with real targetOrigin = parent.location.origin!)
      await t.page.evaluate((channel) => {
        const sib = document.createElement('iframe');
        sib.id = 'spoof-sibling';
        sib.srcdoc = `<script>
          const target = parent.document.getElementById('portal-game').contentWindow;
          target.postMessage({ channel: '${channel}', game: 'trivia', type: 'ready' }, parent.location.origin);
        </script>`;
        document.body.appendChild(sib);
      }, CHANNEL);
      await t.page.waitForTimeout(120);
      await host.call('scene', 'record');
      assert.equal(await host.frame.getByText('High Scores', { exact: true }).count(), 0, 'sibling spoof cannot expose High Scores');

      // Valid ready (sent twice) enables High Scores once
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });
      assert.equal(await host.frame.getByText('High Scores', { exact: true }).count(), 1, 'High Scores visible after valid ready');
      assert.equal((await host.msgs('open')).length, 0, 'no open before deliberate activation');

      // Configure distinct audio preferences (music OFF, ambience ON, volume 0.45) and unlock AudioContext
      await host.call('setState', { settings: { sound: true, music: false, ambience: true, volume: 0.45, motion: 'reduced' } });
      await host.frame.locator('#scene-record h2').click({ force: true });
      await host.frame.waitForFunction(() => window.__game.audioState().scheduling === true, null, { timeout: 4000 });
      const beforeOpen = await host.frame.evaluate(() => ({
        intervals25: window.__b14Audio.intervals25.size,
        audio: window.__game.audioState(),
        held: window.__game.getState().ui.held,
      }));
      assert.equal(beforeOpen.intervals25, 1, 'one 25ms audio scheduler running before High Scores');
      assert.equal(beforeOpen.audio.music, null, 'music stays off');
      assert.ok(beforeOpen.audio.ambience !== null, 'ambience active before High Scores');

      // Deliberately open High Scores -> verifies hostHold(true) parks scheduler & blocks background interaction
      await activateInFrame(host.frame, '[data-act="high-scores"]', mobile);
      await t.page.waitForTimeout(100);
      assert.equal((await host.msgs('open')).length, 1, 'one open on deliberate High Scores activation');
      const duringOpen = await host.frame.evaluate(() => ({
        intervals25: window.__b14Audio.intervals25.size,
        audio: window.__game.audioState(),
        held: window.__game.getState().ui.held,
      }));
      assert.equal(duringOpen.held, true, 'hostHold pauses mounted game while High Scores open');
      assert.equal(duringOpen.audio.holds.host, true, 'audio host hold engaged on open');
      assert.equal(duringOpen.audio.kitHeld, true, 'audio kit held on open');
      assert.equal(duringOpen.intervals25, 0, '25ms audio scheduler parked during High Scores');
      assert.equal(duringOpen.audio.retiring, 0, 'retired audio nodes drained on open');

      // Background clicks & Escape key blocked while host dialog is open
      await t.page.keyboard.press('Escape');
      await host.frame.locator('[data-act="goto"][data-arg="title"]').click({ force: true }).catch(() => {});
      assert.equal((await host.call('getState')).scene, 'record', 'scene stays mounted on record while host dialog open');
      assert.equal((await host.msgs('open')).length, 1, 'duplicate clicks blocked while pending');

      // Nested visibility hide + show while host dialog is open keeps hostHold active
      await host.frame.evaluate(() => {
        Object.defineProperties(document, { visibilityState: { configurable: true, value: 'hidden' }, hidden: { configurable: true, value: true } });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperties(document, { visibilityState: { configurable: true, value: 'visible' }, hidden: { configurable: true, value: false } });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.waitForTimeout(80);
      const afterVis = await host.frame.evaluate(() => ({
        intervals25: window.__b14Audio.intervals25.size,
        audio: window.__game.audioState(),
        held: window.__game.getState().ui.held,
      }));
      assert.equal(afterVis.held, true, 'visibility restore cannot release hostHold');
      assert.equal(afterVis.audio.holds.host, true, 'audio host hold survives visibility cycle');
      assert.equal(afterVis.intervals25, 0, 'scheduler stays parked after visibility cycle during hostHold');

      // Hostile / invalid closed from sibling, wrong origin, wrong game, wrong channel MUST NOT release hold
      await t.page.evaluate((channel) => {
        const sib = document.getElementById('spoof-sibling').contentWindow;
        const target = document.getElementById('portal-game').contentWindow;
        sib.eval(`parent.document.getElementById('portal-game').contentWindow.postMessage({ channel: '${channel}', game: 'trivia', type: 'closed' }, parent.location.origin)`);
        target.dispatchEvent(new MessageEvent('message', { data: { channel, game: 'trivia', type: 'closed' }, origin: 'https://evil.example', source: window }));
      }, CHANNEL);
      await host.send({ channel: CHANNEL, game: 'other', type: 'closed' });
      await host.send({ channel: 'wrong', game: GAME, type: 'closed' });
      assert.equal((await host.call('getState')).ui.held, true, 'invalid closed cannot release hostHold');

      // Valid same-origin closed releases hold, preserves exact audio prefs, and restores focus to High Scores
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      await host.frame.waitForFunction(() => window.__game.audioState().scheduling === true, null, { timeout: 4000 });
      const afterClose = await host.frame.evaluate(() => ({
        intervals25: window.__b14Audio.intervals25.size,
        audio: window.__game.audioState(),
        held: window.__game.getState().ui.held,
        settings: window.__game.getState().settings,
        activeAct: document.activeElement?.dataset?.act || null,
      }));
      assert.equal(afterClose.held, false, 'valid closed releases hostHold');
      assert.equal(afterClose.audio.holds.host, false, 'audio host hold cleared');
      assert.equal(afterClose.intervals25, 1, 'single audio scheduler resumed');
      assert.equal(afterClose.audio.music, null, 'disabled music stays off after close');
      assert.ok(afterClose.audio.ambience !== null, 'enabled ambience resumes after close');
      assert.equal(afterClose.settings.volume, 0.45, 'volume preserved across score dialog hold');
      assert.equal(afterClose.activeAct, 'high-scores', 'focus restored to High Scores');

      // Zero external requests throughout
      assert.deepEqual(externalReqs, [], 'zero external network requests');
    },
  },
  {
    name: 'W2-B14 All quizzes (Quick, 6 Eras, Daily across midnight, genuine zero below best, mid-quiz timer lock) + W1-B09 stale tab & visitOnly Daily',
    async run(t) {
      const mobile = t.viewport === 'mobile';
      // Seed high personal bests before testing genuine zero scores (w6c-zero-best)
      await t.page.evaluate((k) => {
        localStorage.setItem(k, JSON.stringify({
          v: 1,
          settings: { timer: 30, motion: 'reduced', seenCoach: true },
          best: { quick: 1800, era: { frontier: 1600 } },
          daily: { last: null, streak: 0, results: {} },
          stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 0, summits: 0, fastest: {}, stars: {} },
          ach: {}, profile: { title: null, cover: null }, journal: {},
        }));
      }, SAVE_KEY);

      const host = await mountHostedFrame(t.page, { id: 'portal-quiz' });
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });
      const seenRunIds = new Set();

      // 1. Quick 10 genuine zero (all wrong, timer 20, with mid-quiz edit to 0 proving starting timer locks per CD-WF1-08)
      const qZero = await finishQuizInFrame(host.frame, 'quick', { timer: 20, midTimer: 0, answer: 'wrong', seed: 101 });
      assert.equal(qZero.quiz.score, 0);
      const bestAfterZero = await host.frame.evaluate((k) => JSON.parse(localStorage.getItem(k)).best.quick, SAVE_KEY);
      assert.equal(bestAfterZero, 1800, 'genuine zero leaves higher personal best intact');

      // Share twice -> exact same runId, value 0, timer '20' (not '0'!), fanfare not replayed on close
      const playedBeforeShare = (await host.call('getState')).audio.played;
      const shareStart = (await host.msgs('share')).length;
      for (let tap = 0; tap < 2; tap++) {
        await activateInFrame(host.frame, '[data-act="share-score"]', mobile);
        await t.page.waitForTimeout(80);
        assert.equal((await host.call('getState')).ui.held, true, 'Share Score engages hostHold');
        await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
        assert.equal((await host.call('getState')).ui.held, false, 'closed releases hostHold');
        assert.equal(await host.frame.evaluate(() => document.activeElement?.dataset?.act), 'share-score', 'focus restored to Share Score');
      }
      assert.equal((await host.call('getState')).audio.played, playedBeforeShare, 'finish fanfare never replays on dialog close');
      const sharesQ = await host.msgs('share');
      assert.equal(sharesQ.length, shareStart + 2);
      const m1 = sharesQ[shareStart], m2 = sharesQ[shareStart + 1];
      assert.equal(Object.keys(m1).sort().join(','), 'board,channel,dimensions,game,runId,type,value');
      assert.equal(m1.board, 'quick');
      assert.equal(m1.value, 0);
      assert.deepEqual(m1.dimensions, { timer: '20' });
      assert.equal(m1.runId, m2.runId, 'repeated Share Score taps reuse runId');
      seenRunIds.add(m1.runId);
      assert.equal(await host.frame.evaluate((k) => localStorage.getItem(k), SAVE_KEY).then((s) => s.includes(m1.runId)), false, 'runId never persisted to localStorage');

      // Replay Quick 10 -> fresh runId
      await finishQuizInFrame(host.frame, 'quick', { timer: 0, answer: 'wrong', seed: 102 });
      await activateInFrame(host.frame, '[data-act="share-score"]', mobile);
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      const mReplay = (await host.msgs('share')).at(-1);
      assert.equal(mReplay.board, 'quick');
      assert.equal(mReplay.value, 0);
      assert.deepEqual(mReplay.dimensions, { timer: 'off' });
      assert.ok(!seenRunIds.has(mReplay.runId), 'replay allocates fresh runId');
      seenRunIds.add(mReplay.runId);

      // 2. All 6 Era chapters across timers (including genuine zero on frontier below saved 1600 best)
      const timers = [0, 10, 20, 30, 10, 20];
      for (let i = 0; i < ERA_IDS.length; i++) {
        const era = ERA_IDS[i], tm = timers[i];
        const st = await finishQuizInFrame(host.frame, 'era', { era, timer: tm, answer: i === 0 ? 'wrong' : 'correct', seed: 200 + i });
        await activateInFrame(host.frame, '[data-act="share-score"]', mobile);
        await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
        const m = (await host.msgs('share')).at(-1);
        assert.equal(m.board, 'era');
        assert.deepEqual(m.dimensions, { era, timer: tm === 0 ? 'off' : String(tm) });
        assert.equal(m.value, st.quiz.score);
        if (i === 0) assert.equal(m.value, 0, 'frontier zero shares integer 0');
        assert.ok(!seenRunIds.has(m.runId));
        seenRunIds.add(m.runId);
      }

      // 3. Counted Daily spanning local midnight (started 2026-12-12, finished after clock flips to 2026-12-13) with genuine zero
      await host.frame.evaluate(() => { window.__TEST_DATE__ = '2026-12-12'; });
      await host.call('setState', { settings: { timer: 0, motion: 'reduced' } });
      await host.call('newGame', { mode: 'daily', date: '2026-12-12', seed: 301 });
      await host.frame.evaluate(() => { window.__TEST_DATE__ = '2026-12-13'; });
      for (let i = 0; i < 7; i++) {
        await host.call('act', 'answer', 'wrong');
        await host.call('act', 'continue');
      }
      await activateInFrame(host.frame, '[data-act="share-score"]', mobile);
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      const mMidnight = (await host.msgs('share')).at(-1);
      assert.equal(mMidnight.board, 'daily');
      assert.deepEqual(mMidnight.dimensions, { date: '2026-12-12', timer: 'off' });
      assert.equal(mMidnight.value, 0, 'counted 7-miss Daily spanning midnight shares 0 on original date');
      assert.ok(!seenRunIds.has(mMidnight.runId));
      seenRunIds.add(mMidnight.runId);

      // 4. W1-B09 Stale two-tab Daily (daily-stale-tab) in hosted mounted frames
      const tabBPage = await t.page.context().newPage();
      try {
        await tabBPage.goto(t.page.url());
        const hostB = await mountHostedFrame(tabBPage, { id: 'portal-daily-b' });
        await hostB.send({ channel: CHANNEL, game: GAME, type: 'ready' });
        await host.frame.evaluate(() => { window.__TEST_DATE__ = '2026-12-15'; });
        await hostB.frame.evaluate(() => { window.__TEST_DATE__ = '2026-12-15'; });

        // Tab A starts first (claims durable lock on 2026-12-15)
        await host.call('setState', { settings: { timer: 30, motion: 'reduced' } });
        await host.call('newGame', { mode: 'daily', date: '2026-12-15', seed: 302 });
        const stA0 = await host.call('getState');
        assert.equal(stA0.quiz.practice, false);
        assert.equal(stA0.quiz.visitOnly, false);

        // Stale Tab B starts on same date -> practice from Q1
        await hostB.call('setState', { settings: { timer: 30, motion: 'reduced' } });
        await hostB.call('newGame', { mode: 'daily', date: '2026-12-15', seed: 303 });
        const stB0 = await hostB.call('getState');
        assert.equal(stB0.quiz.practice, true, 'stale Tab B is practice from Q1');
        for (let i = 0; i < 7; i++) {
          await hostB.call('act', 'answer', 'correct');
          await hostB.call('act', 'continue');
        }
        assert.equal(await hostB.frame.getByText('Share Score', { exact: true }).count(), 0, 'stale Tab B offers no Share Score');
        assert.equal((await hostB.msgs('share')).length, 0, 'stale Tab B sends zero share messages');

        // Tab A finishes -> eligible and shares exact score
        for (let i = 0; i < 7; i++) {
          await host.call('act', 'answer', 'correct');
          await host.call('act', 'continue');
        }
        const stADone = await host.call('getState');
        await activateInFrame(host.frame, '[data-act="share-score"]', mobile);
        await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
        const mA = (await host.msgs('share')).at(-1);
        assert.equal(mA.board, 'daily');
        assert.deepEqual(mA.dimensions, { date: '2026-12-15', timer: '30' });
        assert.equal(mA.value, stADone.quiz.score);

        // Reopen on same date -> practice, cannot share
        await finishQuizInFrame(host.frame, 'daily', { date: '2026-12-15', timer: 30, seed: 304 });
        assert.equal(await host.frame.getByText('Share Score', { exact: true }).count(), 0, 'Daily replay offers no Share Score');
      } finally {
        await tabBPage.close();
      }

      // 5. W1-B09 Visit-only Daily (q.visitOnly === true under denied storage) cannot submit
      const deniedPage = await t.page.context().newPage();
      try {
        await deniedPage.addInitScript(() => {
          const deny = () => { throw new Error('blocked'); };
          Storage.prototype.getItem = deny;
          Storage.prototype.setItem = deny;
        });
        await deniedPage.goto(t.page.url());
        const hostDenied = await mountHostedFrame(deniedPage, { id: 'portal-visit-only' });
        await hostDenied.send({ channel: CHANNEL, game: GAME, type: 'ready' });
        const stVisit = await finishQuizInFrame(hostDenied.frame, 'daily', { date: '2026-12-16', timer: 10, seed: 305 });
        assert.equal(stVisit.quiz.practice, false, 'visit-only Daily is locally counted for visit');
        assert.equal(stVisit.quiz.visitOnly, true, 'visit-only Daily sets q.visitOnly === true');
        assert.equal(await hostDenied.frame.getByText('Share Score', { exact: true }).count(), 0, 'visit-only Daily never offers Share Score');
        assert.equal((await hostDenied.msgs('share')).length, 0, 'visit-only Daily sends zero shares');
      } finally {
        await deniedPage.close();
      }
    },
  },
  {
    name: 'W2-B14 W1-B08 summit-one-completion, w6a-retry-host-ownership, sticky mixed timer, 6-seat table, legacy resume, AI win exclusion',
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const hostA = await mountHostedFrame(t.page, { id: 'portal-trail-a' });
      await hostA.send({ channel: CHANNEL, game: GAME, type: 'ready' });

      // 1. Two tabs adopt same pending human Summit trip; timer changed 20 -> 10 -> 20 (sticky mixed); Tab A write interrupted once then retried
      await hostA.call('setState', { settings: { timer: 20, motion: 'reduced', seenCoach: true } });
      await hostA.call('newGame', { mode: 'trail', target: 4, qdiff: 'adaptive', players: [{ kind: 'human', name: 'SecretA' }, { kind: 'ai', level: 'hard' }], seed: 297 });
      // Change timer 20 -> 10 -> 20
      await hostA.call('setState', { settings: { timer: 10 } });
      await hostA.call('setState', { settings: { timer: 20 } });
      const stamps4 = ['History', 'Sports', 'Places & Landmarks', 'Nature & Lakes'];
      await hostA.frame.evaluate(({ stamps4 }) => {
        const g = window.__game;
        const tower = g.getState().board.tower;
        const adj = g.act('adj', tower);
        const costs = g.getState().board.costs;
        const prev = adj.find((id) => costs[id] === 1) ?? adj[0];
        g.setState({ trail: { round: 19, players: [{ node: prev, stamps: stamps4, tickets: 6 }] } });
        g.act('roll', 1);
        g.act('choose', tower);
        g.act('finishAnim');
        g.act('continue');
      }, { stamps4 });
      await hostA.frame.waitForFunction(() => window.__game.getState().trail.phase === 'question', null, { timeout: 4000 });
      assert.equal((await hostA.call('getState')).trail.timerMixed, true, 'reverted timer stays sticky mixed');

      // Tab B adopts the SAME pending Summit trip before Tab A answers
      const tabBPage = await t.page.context().newPage();
      try {
        await tabBPage.goto(t.page.url());
        const hostB = await mountHostedFrame(tabBPage, { id: 'portal-trail-b' });
        await hostB.send({ channel: CHANNEL, game: GAME, type: 'ready' });
        await hostB.frame.locator('[data-act="continue-trail"]').click();
        await hostB.frame.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().trail.phase === 'question', null, { timeout: 4000 });

        // Tab A answers Summit with 1-shot storage fault -> retries cleanly on entering Win!
        await hostA.frame.evaluate(() => {
          const origSet = Storage.prototype.setItem;
          Storage.prototype.setItem = function (k, v) {
            if (k === 'hs-trivia-v1') { Storage.prototype.setItem = origSet; throw new Error('quota'); }
            return origSet.call(this, k, v);
          };
          window.__game.act('answer', 'correct');
        });
        assert.equal((await hostA.call('getState')).storage, false, 'first Summit write failed');
        assert.ok(!(await hostA.call('getState')).trail.runId, 'no runId before confirmed write');

        // Enter Win -> triggers retryUnsavedTrail() -> confirms ONE authorized G.lastRecord.runId
        await hostA.call('act', 'continue');
        const winA = await hostA.call('getState');
        assert.equal(winA.scene, 'win');
        assert.ok(winA.trail.runId, 'retry authorized single runId');

        // Open Trail Record -> High Scores -> Close -> Back to Win -> verify view never shares
        await activateInFrame(hostA.frame, '#scene-win [data-act="goto"][data-arg="record"]', mobile);
        await hostA.frame.waitForFunction(() => window.__game.getState().scene === 'record', null, { timeout: 4000 });
        await activateInFrame(hostA.frame, '[data-act="high-scores"]', mobile);
        await hostA.send({ channel: CHANNEL, game: GAME, type: 'closed' });
        assert.equal((await hostA.msgs('open')).length, 1);
        assert.equal((await hostA.msgs('share')).length, 0, 'High Scores view never shares');
        assert.equal(await hostA.frame.evaluate(() => document.activeElement?.dataset?.act), 'high-scores');
        await activateInFrame(hostA.frame, '.record-card [data-act="goto"][data-arg="win"]', mobile);
        await hostA.frame.waitForFunction(() => window.__game.getState().scene === 'win', null, { timeout: 4000 });

        // Share Score TWICE on Win -> both reuse exact G.lastRecord.runId
        for (let k = 0; k < 2; k++) {
          await activateInFrame(hostA.frame, '#scene-win [data-act="share-score"]', mobile);
          await hostA.send({ channel: CHANNEL, game: GAME, type: 'closed' });
          assert.equal(await hostA.frame.evaluate(() => document.activeElement?.dataset?.act), 'share-score');
        }
        const sharesA = await hostA.msgs('share');
        assert.equal(sharesA.length, 2);
        assert.equal(sharesA[0].runId, winA.trail.runId, 'Share Score reuses exact G.lastRecord.runId');
        assert.equal(sharesA[1].runId, winA.trail.runId, 'second Share Score reuses same runId');
        assert.deepEqual(sharesA[0].dimensions, { stamps: '4', difficulty: 'adaptive', table: 'hard', timer: 'mixed' });
        assert.equal(sharesA[0].value, 19);
        assert.equal(JSON.stringify(sharesA).includes('SecretA'), false, 'zero player names in share payload');

        // Stale Tab B answers Summit -> trail-conflict -> NO Share Score, 0 shares, storage unchanged
        const savedAfterA = await hostA.frame.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
        await hostB.call('act', 'answer', 'correct');
        await hostB.call('act', 'continue');
        assert.equal((await hostB.call('getState')).scene, 'win');
        assert.ok(!(await hostB.call('getState')).trail.runId, 'stale Tab B gets no runId');
        assert.equal(await hostB.frame.getByText('Share Score', { exact: true }).count(), 0, 'stale Tab B hides Share Score');
        assert.equal((await hostB.msgs('share')).length, 0, 'stale Tab B sends zero shares');
        assert.equal(await hostB.frame.evaluate((k) => localStorage.getItem(k), SAVE_KEY), savedAfterA, 'stale Tab B leaves storage intact');

        // Replay via Play again -> fresh runId and clean timer '20'
        await activateInFrame(hostA.frame, '#scene-win [data-act="restart"]', mobile);
        await hostA.frame.waitForFunction(() => window.__game.getState().scene === 'game', null, { timeout: 4000 });
        await hostA.frame.evaluate(({ stamps4 }) => {
          const g = window.__game;
          const tower = g.getState().board.tower;
          g.setState({ trail: { turn: 0, phase: 'summit', pending: { cat: 'History' }, round: 11, players: [{ node: tower, stamps: stamps4 }] } });
          g.act('continue');
          g.act('answer', 'correct');
          g.act('continue');
        }, { stamps4 });
        await activateInFrame(hostA.frame, '#scene-win [data-act="share-score"]', mobile);
        await hostA.send({ channel: CHANNEL, game: GAME, type: 'closed' });
        const replayShare = (await hostA.msgs('share')).at(-1);
        assert.notEqual(replayShare.runId, winA.trail.runId, 'replay produces fresh runId');
        assert.equal(replayShare.dimensions.timer, '20', 'replay clears sticky mixed timer');
        assert.equal(replayShare.value, 11);
      } finally {
        await tabBPage.close();
      }

      // 2. 6-seat table where 2nd human wins (w6s6-opponent-count): [human, human(winner), hard, easy, medium, easy]
      await winTrailInFrame(hostA.frame, {
        players: [
          { kind: 'human', name: 'P1Secret' },
          { kind: 'human', name: 'P2Winner' },
          { kind: 'ai', level: 'hard' },
          { kind: 'ai', level: 'easy' },
          { kind: 'ai', level: 'medium' },
          { kind: 'ai', level: 'easy' },
        ],
        target: 6, qdiff: 'expert', timer: 10, round: 27, winner: 1,
      });
      await hostA.call('act', 'continue');
      await activateInFrame(hostA.frame, '#scene-win [data-act="share-score"]', mobile);
      await hostA.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      const sixShare = (await hostA.msgs('share')).at(-1);
      assert.deepEqual(sixShare.dimensions, { stamps: '6', difficulty: 'expert', table: 'human-easy-easy-medium-hard', timer: '10' });
      assert.equal(sixShare.value, 27);
      assert.equal(JSON.stringify(sixShare).includes('P2Winner'), false);

      // 3. Legacy resumed save (missing timerStart & timerMixed) -> timer 'mixed'
      await hostA.frame.evaluate(({ k, stamps4 }) => {
        const cur = JSON.parse(localStorage.getItem(k));
        cur.trail = {
          target: 4, qdiff: 'relaxed', round: 15, turn: 0, phase: 'roll', roll: null, rerolled: false, dests: [], sel: 0,
          players: [{ id: 0, name: 'Legacy', kind: 'human', level: 'medium', shape: 'circle', color: '#8E3622', node: 68, stamps: stamps4, tickets: 3, rerolls: 0, skill: 0.35, skip: false, correct: 4, answered: 4, catStats: {}, streak: 1 }],
          pending: null, log: [], winner: null, lastTurnAt: Date.now(),
        };
        localStorage.setItem(k, JSON.stringify(cur));
      }, { k: SAVE_KEY, stamps4 });
      const hostLeg = await mountHostedFrame(t.page, { id: 'portal-trail-legacy' });
      await hostLeg.send({ channel: CHANNEL, game: GAME, type: 'ready' });
      await hostLeg.frame.locator('[data-act="continue-trail"]').click();
      await hostLeg.frame.waitForFunction(() => window.__game.getState().scene === 'game', null, { timeout: 4000 });
      await hostLeg.frame.evaluate(({ stamps4 }) => {
        const g = window.__game;
        const tower = g.getState().board.tower;
        g.setState({ trail: { turn: 0, phase: 'summit', pending: { cat: 'History' }, round: 15, players: [{ node: tower, stamps: stamps4 }] } });
        g.act('continue');
        g.act('answer', 'correct');
        g.act('continue');
      }, { stamps4 });
      await activateInFrame(hostLeg.frame, '#scene-win [data-act="share-score"]', mobile);
      await hostLeg.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      const legShare = (await hostLeg.msgs('share')).at(-1);
      assert.deepEqual(legShare.dimensions, { stamps: '4', difficulty: 'relaxed', table: 'solo', timer: 'mixed' });
      assert.equal(legShare.value, 15);

      // 4. AI winner at human table -> NO Share Score
      const sharesBeforeAI = (await hostLeg.msgs('share')).length;
      await winTrailInFrame(hostLeg.frame, {
        players: [{ kind: 'human' }, { kind: 'ai', level: 'hard' }],
        target: 4, qdiff: 'adaptive', timer: 30, round: 18, winner: 1,
      });
      await hostLeg.call('act', 'continue');
      assert.equal((await hostLeg.call('getState')).scene, 'win');
      assert.equal(await hostLeg.frame.getByText('Share Score', { exact: true }).count(), 0, 'AI winner hides Share Score');
      assert.equal((await hostLeg.msgs('share')).length, sharesBeforeAI);
    },
  },
  {
    name: 'W2-B14 W1-B10 w5s2-safe & W1-B04 w3s2-postcard-actions: 320-430px portrait, safe insets, rotation, 4.5:1 text, 3:1 focus, 44x44 boxes',
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const host = await mountHostedFrame(t.page, { id: 'portal-layout' });
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });

      const measureControls = async (selectors, label, { android = false, sat = 0, sab = 0 } = {}) => {
        const res = await host.frame.evaluate(({ selectors, android, sat, sab }) => {
          const toRgb = (str) => {
            const c = document.createElement('canvas'); c.width = c.height = 1;
            const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = str; ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data];
          };
          const relLum = ([r, g, b]) => {
            const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const ratio = (a, b) => { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
          const solidBg = (el) => {
            let cur = el;
            while (cur) {
              const cs = getComputedStyle(cur);
              if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) {
                const m = cs.backgroundImage.match(/rgb\([^)]+\)/g);
                if (m && m.length) return toRgb(m[Math.floor(m.length / 2)]);
              }
              const bg = toRgb(cs.backgroundColor);
              if (bg[3] > 200) return bg;
              cur = cur.parentElement;
            }
            return toRgb(getComputedStyle(document.body).backgroundColor);
          };
          const vw = window.innerWidth, vh = window.innerHeight;
          const page = document.querySelector('.page:not([hidden])');
          const rootCs = getComputedStyle(document.body);
          const focusInk = toRgb(rootCs.getPropertyValue('--focus-ink').trim() || '#14203b');
          const focusPaper = toRgb(rootCs.getPropertyValue('--focus-paper').trim() || '#fffcf1');
          const out = [];
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            const scrollY = page ? page.scrollTop : 0;
            const cs = getComputedStyle(el);
            const textContrast = ratio(toRgb(cs.color), solidBg(el));
            const focusContrast = Math.min(ratio(focusInk, focusPaper), ratio(focusInk, solidBg(el.closest('.page-card') || document.body)));
            out.push({
              sel, text: el.textContent.trim(),
              w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
              left: Math.round(r.left * 10) / 10, rightGap: Math.round((vw - r.right) * 10) / 10,
              docTop: Math.round((r.top + scrollY) * 10) / 10, docBottom: Math.round((r.bottom + scrollY) * 10) / 10,
              textContrast: Math.round(textContrast * 100) / 100,
              focusContrast: Math.round(focusContrast * 100) / 100,
              clipped: el.scrollWidth > el.clientWidth + 1,
            });
          }
          let overlaps = 0;
          for (let i = 0; i < out.length; i++) {
            for (let j = i + 1; j < out.length; j++) {
              const a = out[i], b = out[j];
              const ax2 = a.left + a.w, bx2 = b.left + b.w;
              if (a.left < bx2 - 1 && ax2 > b.left + 1 && a.docTop < b.docBottom - 1 && a.docBottom > b.docTop + 1) overlaps++;
            }
          }
          return {
            controls: out, overlaps, vw, vh, android, sat, sab,
            pageOverflowX: page ? page.scrollWidth > page.clientWidth + 1 : false,
          };
        }, { selectors, android, sat, sab });

        assert.equal(res.pageOverflowX, false, `${label}: zero horizontal overflow`);
        assert.equal(res.overlaps, 0, `${label}: zero control overlap`);
        assert.equal(res.controls.length, selectors.length, `${label}: all expected controls present`);
        for (const c of res.controls) {
          assert.ok(c.w >= 43.99 && c.h >= 43.99, `${label} ${c.text}: ${c.w}x${c.h} < 44`);
          assert.ok(c.textContrast >= 4.5, `${label} ${c.text}: text contrast ${c.textContrast} < 4.5`);
          assert.ok(c.focusContrast >= 3.0, `${label} ${c.text}: focus contrast ${c.focusContrast} < 3.0`);
          assert.equal(c.clipped, false, `${label} ${c.text}: text not clipped`);
          if (android) assert.ok(c.left >= 24 && c.rightGap >= 24, `${label} ${c.text}: Android edge clearance left=${c.left} rightGap=${c.rightGap}`);
        }
        return res;
      };

      const configs = mobile
        ? [
          { w: 320, h: 568, theme: 'light', scale: 1.3, android: true, sat: 24, sab: 20, tag: '320-light-130-android', shot: true },
          { w: 360, h: 640, theme: 'light', scale: 1, android: true, sat: 24, sab: 20, tag: '360-light-android', shot: false },
          { w: 390, h: 844, theme: 'dark', scale: 1, android: false, sat: 24, sab: 20, tag: '390-dark', shot: true },
          { w: 412, h: 915, theme: 'light', scale: 1.15, android: true, sat: 24, sab: 20, tag: '412-light-115-android', shot: false },
          { w: 430, h: 932, theme: 'light', scale: 1.3, android: true, sat: 24, sab: 20, tag: '430-light-130-android', shot: true },
          { w: 568, h: 320, theme: 'light', scale: 1, android: false, sat: 0, sab: 0, tag: '568x320-landscape', shot: false },
        ]
        : [
          { w: 1280, h: 800, theme: 'light', scale: 1, android: false, sat: 0, sab: 0, tag: 'desktop-light', shot: true },
          { w: 1280, h: 800, theme: 'dark', scale: 1.3, android: false, sat: 0, sab: 0, tag: 'desktop-dark-130', shot: false },
        ];

      // Timed quiz rotation persistence check on mobile
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await host.call('setState', { settings: { timer: 30, motion: 'reduced', seenCoach: true } });
        await host.call('newGame', { mode: 'quick', seed: 501 });
        await host.call('act', 'answer', 'correct');
        await host.call('act', 'continue');
        const beforeRot = await host.call('getState');
        await t.page.setViewportSize({ width: 568, height: 320 });
        await t.page.waitForTimeout(80);
        const afterRot = await host.call('getState');
        assert.equal(afterRot.scene, 'quiz');
        assert.equal(afterRot.quiz.idx, beforeRot.quiz.idx, 'rotation preserves quiz question index');
        assert.equal(afterRot.quiz.score, beforeRot.quiz.score, 'rotation preserves quiz score');
        assert.ok(afterRot.question.timeLeft > 20, 'rotation preserves remaining time');
      }

      for (const cfg of configs) {
        await t.page.setViewportSize({ width: cfg.w, height: cfg.h });
        await host.frame.evaluate(({ theme, scale, android, sat, sab }) => {
          document.documentElement.classList.toggle('android', android);
          document.documentElement.style.setProperty('--edge-guard', android ? '24px' : '0px');
          document.documentElement.style.setProperty('--sat', sat + 'px');
          document.documentElement.style.setProperty('--sab', sab + 'px');
          window.__game.setState({ settings: { theme, textScale: scale, motion: 'reduced', timer: 0, seenCoach: true } });
        }, cfg);

        // 1. Trail Record (High Scores + Accuracy scope)
        await host.call('scene', 'record');
        const recMeas = await measureControls([
          '#scene-record [data-act="high-scores"]',
          '#scene-record [data-act="accuracy"][data-arg="all"]',
          '#scene-record [data-act="accuracy"][data-arg="trail"]',
        ], `${cfg.tag} Record`, cfg);
        t.log(`${cfg.tag} Record:`, JSON.stringify(recMeas.controls));
        if (cfg.shot) {
          await host.frame.locator('#scene-record').evaluate((el) => { el.scrollTop = 0; });
          await t.shot(`w2b14-record-${cfg.tag}`, { wait: false });
        }

        // 2. Quick 10 Results (Play again, Play Trail Game, Share Score, Title)
        await finishQuizInFrame(host.frame, 'quick', { timer: 0, seed: 510 });
        const resMeas = await measureControls([
          '#scene-results [data-act="quick"]',
          '#scene-results [data-act="goto"][data-arg="setup"]',
          '#scene-results [data-act="share-score"]',
          '#scene-results [data-act="goto"][data-arg="title"]',
        ], `${cfg.tag} Results`, cfg);
        t.log(`${cfg.tag} Results:`, JSON.stringify(resMeas.controls));
        if (cfg.shot) {
          await host.frame.locator('#scene-results').evaluate((el) => { el.scrollTop = 0; });
          await t.shot(`w2b14-results-${cfg.tag}`, { wait: false });
        }

        // 3. Human Trail Win (Open the Trail record, Title, Share Score, Play again)
        await winTrailInFrame(host.frame, { players: [{ kind: 'human' }], target: 4, qdiff: 'adaptive', timer: 0, round: 12, winner: 0 });
        await host.call('act', 'continue');
        const winMeas = await measureControls([
          '#scene-win [data-act="goto"][data-arg="record"]',
          '#scene-win [data-act="goto"][data-arg="title"]',
          '#scene-win [data-act="share-score"]',
          '#scene-win [data-act="restart"]',
        ], `${cfg.tag} Win`, cfg);
        t.log(`${cfg.tag} Win:`, JSON.stringify(winMeas.controls));
        if (cfg.shot) {
          await host.frame.locator('#scene-win [data-act="share-score"]').scrollIntoViewIfNeeded();
          await t.shot(`w2b14-win-${cfg.tag}`, { wait: false });
        }
      }
    },
  },
];
