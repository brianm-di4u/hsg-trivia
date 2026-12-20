// W3-B01 / W5-P-N01: solo quiz launch confirmation guard, intentional focus moves,
// explicit letters, held keys, fresh encounter identity, Daily ownership, and pad parity.
import { soloGame, landOn, waitFor, phase } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const PROOF_SHOTS = 'screenshots/w3-b01';

const initObserver = () => {
  window.__w3b01 = { events: [], dailyStartWrites: 0 };
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function wrappedSetItem(k, v) {
    if (k === 'hs-trivia-v1') {
      try {
        const prev = JSON.parse(this.getItem(k) || 'null');
        const next = JSON.parse(v || 'null');
        const prevStarted = Object.keys(prev?.daily?.started || {});
        const nextStarted = Object.keys(next?.daily?.started || {});
        if (nextStarted.length > prevStarted.length) window.__w3b01.dailyStartWrites++;
      } catch {}
    }
    return origSet.call(this, k, v);
  };
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(type, (e) => {
      const s = window.__game?.getState?.();
      window.__w3b01.events.push({
        type,
        key: e.key,
        repeat: !!e.repeat,
        defaultPrevented: !!e.defaultPrevented,
        t: Math.round(performance.now() * 10) / 10,
        scene: s?.scene || null,
        focus: s?.ui?.focus || null,
        chosen: s?.question?.chosen ?? null,
        results: s?.quiz?.results?.length ?? null,
      });
    }, false);
  }
  window.__pad = {};
  navigator.getGamepads = () => [{
    connected: true,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad[i] })),
  }];
};

async function resetTrace(t, date = null) {
  await t.page.evaluate(({ d, saveKey }) => {
    window.__TEST_KEY_GUARD_MS = undefined;
    if (d) window.__TEST_DATE__ = d;
    localStorage.removeItem(saveKey);
    window.__w3b01.events.length = 0;
    window.__w3b01.dailyStartWrites = 0;
  }, { d: date, saveKey: SAVE_KEY });
  if (date) {
    await t.page.reload();
    await waitFor(t, (s) => s.scene === 'title', 5000, 'title after reload');
    await t.page.evaluate((d) => { window.__TEST_DATE__ = d; }, date);
  }
  await t.seed(297);
  await t.game('setState', { settings: { timer: 30, seenCoach: true, motion: 'reduced' } });
}

async function prepareLaunch(t, mode, date) {
  await resetTrace(t, mode === 'daily' ? date : null);
  if (mode === 'quick') {
    await t.game('scene', 'title');
    await waitFor(t, (s) => s.scene === 'title', 3000, 'title');
    const loc = t.page.locator('#scene-title [data-act="quick"]');
    await loc.focus();
    return { selector: '#scene-title [data-act="quick"]', date: null };
  }
  if (mode === 'era') {
    await t.game('scene', 'era');
    await waitFor(t, (s) => s.scene === 'era', 3000, 'era select');
    const loc = t.page.locator('#scene-era .era-card[data-era="roaring"]');
    await loc.focus();
    return { selector: '#scene-era .era-card[data-era="roaring"]', date: null };
  }
  if (mode === 'play-again') {
    await t.game('newGame', { mode: 'quick', seed: 297 });
    await waitFor(t, (s) => s.scene === 'quiz', 3000, 'quick quiz');
    for (let i = 0; i < 10; i++) {
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
    }
    await waitFor(t, (s) => s.scene === 'results', 4000, 'quick results');
    await t.page.evaluate(() => { window.__w3b01.events.length = 0; });
    const loc = t.page.locator('#scene-results [data-act="quick"]');
    await loc.focus();
    return { selector: '#scene-results [data-act="quick"]', date: null };
  }
  if (mode === 'daily') {
    await t.game('scene', 'title');
    await waitFor(t, (s) => s.scene === 'title', 3000, 'title for daily');
    const loc = t.page.locator('#scene-title [data-act="daily"]');
    await loc.focus();
    return { selector: '#scene-title [data-act="daily"]', date };
  }
  throw new Error('Unknown launch mode: ' + mode);
}

async function inspectFocusedAnswer(t) {
  return t.page.evaluate(() => {
    const el = document.activeElement;
    const r = el ? el.getBoundingClientRect() : null;
    const cs = el ? getComputedStyle(el) : null;
    const s = window.__game.getState();
    const raw = localStorage.getItem('hs-trivia-v1');
    const save = raw ? JSON.parse(raw) : null;
    return {
      key: el?.dataset?.key || null,
      tag: el?.tagName || null,
      disabled: !!el?.disabled,
      autofocus: !!el?.hasAttribute?.('data-autofocus'),
      focusVisible: !!el?.matches?.(':focus-visible'),
      outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : '',
      boxShadow: cs?.boxShadow || '',
      rect: r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null,
      inViewport: !!(r && r.width >= 44 && r.height >= 44 && r.top >= -1 && r.bottom <= window.innerHeight + 1),
      now: Math.round(performance.now() * 10) / 10,
      revealAt: s.ui.revealAt ?? null,
      revealGuard: s.ui.revealGuard ?? null,
      keyGuard: s.ui.keyGuard,
      keyGuardMs: s.ui.keyGuardMs,
      scene: s.scene,
      questionId: s.question?.id ?? null,
      chosen: s.question?.chosen ?? null,
      resultCount: s.quiz?.results?.length ?? null,
      practice: s.quiz?.practice ?? null,
      dailyDate: s.quiz?.date ?? null,
      dailyStarted: save?.daily?.started || {},
      dailyResults: save?.daily?.results || {},
      dailyStartWrites: window.__w3b01.dailyStartWrites,
      events: window.__w3b01.events.slice(),
    };
  });
}

async function waitUntilRevealElapsed(t, minMs) {
  await t.page.waitForFunction((ms) => {
    const s = window.__game.getState();
    return s.scene === 'quiz' && typeof s.ui.revealAt === 'number' && (performance.now() - s.ui.revealAt) >= ms;
  }, minMs, { timeout: 3000 });
}

async function pressKey(t, key) {
  await t.page.keyboard.down(key);
  await t.page.keyboard.up(key);
}

const frames = (t, n) => t.page.evaluate((k) => new Promise((ok) => {
  let i = 0;
  const f = () => (++i >= k ? ok() : requestAnimationFrame(f));
  requestAnimationFrame(f);
}), n);
const pressPad = async (t, i) => {
  await t.page.evaluate((b) => { window.__pad[b] = true; }, i);
  await frames(t, 4);
  await t.page.evaluate((b) => { window.__pad[b] = false; }, i);
  await frames(t, 2);
};

export const tests = [
  {
    name: 'W5-P-N01 rapid Enter and Space ~100 ms after Quick 10, Era, Play again, and counted Daily leave Q1 unanswered with visible focus and single Daily ownership',
    initScript: initObserver,
    async run(t) {
      let dayNum = 10;
      for (const mode of ['quick', 'era', 'play-again', 'daily']) {
        for (const key of ['Enter', 'Space']) {
          const date = `2026-12-${String(dayNum++).padStart(2, '0')}`;
          await prepareLaunch(t, mode, date);
          const beforeState = await t.state();
          t.equal(beforeState.ui.keyGuardMs, 250, `${mode}/${key} retains normal 250 ms guard`);

          await pressKey(t, key);
          await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `${mode}/${key} quiz launch`);

          const launched = await inspectFocusedAnswer(t);
          t.equal(launched.key, 'ans0', `${mode}/${key} autofocuses Answer A`);
          t.expect(!launched.disabled && launched.inViewport, `${mode}/${key} Answer A visible and enabled: ${JSON.stringify(launched.rect)}`);
          t.expect(typeof launched.revealAt === 'number' && launched.revealAt > 0, `${mode}/${key} records reveal timestamp`);

          await waitUntilRevealElapsed(t, 100);
          const preElapsed = await t.page.evaluate(() => performance.now() - window.__game.getState().ui.revealAt);
          t.expect(preElapsed >= 95 && preElapsed < 245, `${mode}/${key} second press fires inside 250 ms guard (${preElapsed.toFixed(1)} ms)`);

          await pressKey(t, key);
          const afterRapid = await inspectFocusedAnswer(t);
          const quizKeydowns = afterRapid.events.filter((ev) => ev.type === 'keydown' && ev.scene === 'quiz' && (ev.key === 'Enter' || ev.key === ' '));
          t.expect(quizKeydowns.length >= 1 && quizKeydowns.at(-1).defaultPrevented, `${mode}/${key} rapid second confirmation prevented on keydown`);
          t.equal(afterRapid.chosen, null, `${mode}/${key} rapid confirmation leaves Q1 unanswered`);
          t.equal(afterRapid.resultCount, 0, `${mode}/${key} result count stays 0`);
          t.equal(afterRapid.key, 'ans0', `${mode}/${key} visible focus stays on Answer A`);
          t.expect(!afterRapid.disabled && afterRapid.inViewport, `${mode}/${key} focused Answer A stays visible`);
          t.equal(afterRapid.keyGuard, 0, `${mode}/${key} rejected rapid key does not stamp lastActKey/keyGuard`);

          if (mode === 'daily') {
            t.equal(afterRapid.practice, false, `daily/${key} remains counted`);
            t.equal(afterRapid.dailyStarted[date], true, `daily/${key} reserves date`);
            t.equal(afterRapid.dailyResults[date], undefined, `daily/${key} has no finished result`);
            t.equal(afterRapid.dailyStartWrites, 1, `daily/${key} reserves Daily exactly once`);
            if (key === 'Enter') {
              await t.shot('w3b01-daily-guarded', { wait: false });
            }
          }

          t.log(JSON.stringify({
            case: 'rapid-100ms',
            mode,
            key,
            elapsedMs: Math.round(preElapsed),
            revealAt: afterRapid.revealAt,
            revealGuard: afterRapid.revealGuard,
            keyGuard: afterRapid.keyGuard,
            focus: afterRapid.key,
            focusVisible: afterRapid.focusVisible,
            chosen: afterRapid.chosen,
            resultCount: afterRapid.resultCount,
            daily: mode === 'daily' ? { date, practice: afterRapid.practice, started: afterRapid.dailyStarted[date], writes: afterRapid.dailyStartWrites } : null,
            events: afterRapid.events,
          }));
        }
      }
    },
  },
  {
    name: 'W5-P-N01 held Enter and Space on launch and during guard never answer Q1',
    initScript: initObserver,
    async run(t) {
      let dayNum = 20;
      for (const mode of ['quick', 'era', 'play-again', 'daily']) {
        // Held Enter on launch (keydown launches immediately; auto-repeat fires while held)
        const enterDate = `2026-12-${String(dayNum++).padStart(2, '0')}`;
        await prepareLaunch(t, mode, enterDate);
        await t.page.keyboard.down('Enter');
        await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `${mode} held-Enter launch`);
        // Real repeated keydown while still held, inside guard and after guard
        await t.page.keyboard.down('Enter');
        await waitUntilRevealElapsed(t, 265);
        await t.page.keyboard.down('Enter');
        await t.page.keyboard.up('Enter');

        const afterEnterHold = await inspectFocusedAnswer(t);
        const repeatDowns = afterEnterHold.events.filter((ev) => ev.type === 'keydown' && ev.key === 'Enter' && ev.repeat);
        t.expect(repeatDowns.length >= 2 && repeatDowns.every((ev) => ev.defaultPrevented), `${mode}/held-Enter prevented all repeat keydowns`);
        t.equal(afterEnterHold.chosen, null, `${mode}/held-Enter leaves Q1 unanswered`);
        t.equal(afterEnterHold.resultCount, 0, `${mode}/held-Enter result count stays 0`);
        t.equal(afterEnterHold.key, 'ans0', `${mode}/held-Enter retains Answer A focus`);
        if (mode === 'daily') {
          t.equal(afterEnterHold.practice, false, 'daily/held-Enter counted');
          t.equal(afterEnterHold.dailyStarted[enterDate], true, 'daily/held-Enter reserved');
          t.equal(afterEnterHold.dailyStartWrites, 1, 'daily/held-Enter reserved once');
        }

        // Held Space on launch (activates on keyup) followed by held Space at ~100 ms past 250 ms
        const spaceDate = `2026-12-${String(dayNum++).padStart(2, '0')}`;
        await prepareLaunch(t, mode, spaceDate);
        await t.page.keyboard.down('Space');
        await t.page.keyboard.down('Space');
        await t.page.keyboard.up('Space');
        await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `${mode} held-Space launch`);
        await waitUntilRevealElapsed(t, 100);
        await t.page.keyboard.down('Space');
        await waitUntilRevealElapsed(t, 265);
        await t.page.keyboard.down('Space');
        await t.page.keyboard.up('Space');

        const afterSpaceHold = await inspectFocusedAnswer(t);
        t.equal(afterSpaceHold.chosen, null, `${mode}/held-Space leaves Q1 unanswered`);
        t.equal(afterSpaceHold.resultCount, 0, `${mode}/held-Space result count stays 0`);
        t.equal(afterSpaceHold.key, 'ans0', `${mode}/held-Space retains Answer A focus`);
        if (mode === 'daily') {
          t.equal(afterSpaceHold.practice, false, 'daily/held-Space counted');
          t.equal(afterSpaceHold.dailyStarted[spaceDate], true, 'daily/held-Space reserved');
          t.equal(afterSpaceHold.dailyStartWrites, 1, 'daily/held-Space reserved once');
        }

        t.log(JSON.stringify({
          case: 'held-keys',
          mode,
          enterHoldEvents: afterEnterHold.events,
          spaceHoldEvents: afterSpaceHold.events,
        }));
      }
    },
  },
  {
    name: 'W5-P-N01 deliberate later confirmation right after 250 ms guard and explicit answer letters answer once',
    initScript: initObserver,
    async run(t) {
      // 1) Deliberate later confirmation right after 250 ms reveal guard (including after a rejected 100 ms press)
      let dayNum = 1;
      for (const [mode, key] of [['quick', 'Enter'], ['era', 'Enter'], ['play-again', 'Enter'], ['daily', 'Enter'], ['quick', 'Space'], ['daily', 'Space']]) {
        const date = `2026-11-${String(dayNum++).padStart(2, '0')}`;
        await prepareLaunch(t, mode, date);
        await pressKey(t, key);
        await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `${mode}/${key} launch`);

        // First: rapid press at ~100 ms must be blocked WITHOUT poisoning lastActKey
        await waitUntilRevealElapsed(t, 100);
        await pressKey(t, key);
        const mid = await inspectFocusedAnswer(t);
        t.equal(mid.chosen, null, `${mode}/${key} blocked at 100 ms`);
        t.equal(mid.keyGuard, 0, `${mode}/${key} rejected key left keyGuard at 0`);

        // Now wait only until revealGuard === 0 (right after 250 ms from reveal, well before 100 + 250 = 350 ms!)
        await waitFor(t, (s) => s.ui.revealGuard === 0, 3000, `${mode}/${key} revealGuard clear`);
        const ready = await inspectFocusedAnswer(t);
        t.equal(ready.keyGuard, 0, `${mode}/${key} keyGuard clear immediately when revealGuard expires`);

        await pressKey(t, key);
        const answered = await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, `${mode}/${key} deliberate answer`);
        t.equal(answered.question.chosen, 0, `${mode}/${key} deliberate confirmation answers focused Answer A`);
        t.equal(answered.quiz.results.length, 1, `${mode}/${key} answers exactly once`);
        if (mode === 'daily') {
          t.equal(answered.quiz.practice, false, `daily/${key} stays counted`);
        }
      }

      // 2) Explicit answer letter works immediately inside the 250 ms guard
      for (const [mode, launchKey, letter, idx] of [
        ['quick', 'Enter', 'b', 1],
        ['era', 'Space', 'c', 2],
        ['play-again', 'Enter', 'd', 3],
        ['daily', 'Enter', 'b', 1],
      ]) {
        const date = `2026-11-${String(dayNum++).padStart(2, '0')}`;
        await prepareLaunch(t, mode, date);
        await pressKey(t, launchKey);
        await waitFor(t, (s) => s.scene === 'quiz' && s.question && s.question.chosen === null, 3000, `${mode} letter launch`);
        await t.page.keyboard.press(letter);
        const answered = await waitFor(t, (s) => s.question && s.question.chosen !== null, 3000, `${mode} letter ${letter}`);
        t.equal(answered.question.chosen, idx, `${mode} explicit letter ${letter} answers index ${idx} immediately`);
        t.equal(answered.quiz.results.length, 1, `${mode} explicit letter answers once`);
        if (mode === 'daily') {
          const snap = await inspectFocusedAnswer(t);
          t.equal(snap.dailyStartWrites, 1, 'daily explicit letter reserves once');
          t.equal(snap.practice, false, 'daily explicit letter stays counted');
        }
      }
    },
  },
  {
    name: 'W5-P-N01 intentional focus moves lift fresh-answer guard on solo quiz and Trail while preserving fresh identity and pad guard',
    initScript: initObserver,
    async run(t) {
      // 1) Solo intentional Tab -> ans1 -> Enter (with widened 8 s guard to prove Tab lifts it deterministically)
      await prepareLaunch(t, 'quick', null);
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await pressKey(t, 'Enter');
      await waitFor(t, (s) => s.scene === 'quiz' && s.ui.focus === 'ans0', 3000, 'quick ans0 focused');
      await t.page.keyboard.press('Tab');
      await waitFor(t, (s) => s.ui.focus === 'ans1', 3000, 'Tab moved focus to ans1');
      await t.shot('w3b01-tab-ans1', { wait: false });
      await pressKey(t, 'Enter');
      let s = await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, 'Enter on intentionally focused ans1');
      t.equal(s.question.chosen, 1, 'intentional Tab + Enter answers B immediately');
      t.equal(s.quiz.results.length, 1, 'answers once');

      // 2) Counted Daily intentional Tab -> ans1 -> Space
      await prepareLaunch(t, 'daily', '2026-10-15');
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await pressKey(t, 'Space');
      await waitFor(t, (x) => x.scene === 'quiz' && x.ui.focus === 'ans0', 3000, 'daily ans0 focused');
      await t.page.keyboard.press('Tab');
      await waitFor(t, (x) => x.ui.focus === 'ans1', 3000, 'daily Tab moved to ans1');
      await pressKey(t, 'Space');
      s = await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, 'Space on intentionally focused ans1');
      t.equal(s.question.chosen, 1, 'daily intentional Tab + Space answers B immediately');
      t.equal(s.quiz.practice, false, 'daily stays counted');

      // 3) Era intentional Tab -> Shift+Tab back to ans0 -> Enter
      await prepareLaunch(t, 'era', null);
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await pressKey(t, 'Enter');
      await waitFor(t, (x) => x.scene === 'quiz' && x.ui.focus === 'ans0', 3000, 'era ans0 focused');
      await t.page.keyboard.press('Tab');
      await waitFor(t, (x) => x.ui.focus === 'ans1', 3000, 'era Tab to ans1');
      await t.page.keyboard.press('Shift+Tab');
      await waitFor(t, (x) => x.ui.focus === 'ans0', 3000, 'era Shift+Tab back to ans0');
      await pressKey(t, 'Enter');
      s = await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, 'Enter after deliberate return to ans0');
      t.equal(s.question.chosen, 0, 'deliberate Shift+Tab back to ans0 + Enter answers A');

      // 4) Daily replay draws the exact same Q1 bank ID and still gets a fresh encounter guard
      await prepareLaunch(t, 'daily', '2026-10-16');
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await pressKey(t, 'Enter');
      const firstDaily = await waitFor(t, (x) => x.scene === 'quiz' && x.question && x.ui.focus === 'ans0', 3000, 'first daily Q1');
      const firstId = firstDaily.question.id;
      const firstReveal = firstDaily.ui.revealAt;
      await t.game('act', 'ui', 'quiz-quit');
      await t.page.locator('[data-act="confirm-yes"]').click();
      await waitFor(t, (x) => x.scene === 'title', 3000, 'back to title');
      await t.page.locator('#scene-title [data-act="daily"]').focus();
      await pressKey(t, 'Enter');
      const replayDaily = await waitFor(t, (x) => x.scene === 'quiz' && x.question && x.ui.focus === 'ans0', 3000, 'replay daily Q1');
      t.equal(replayDaily.question.id, firstId, 'replay drew the exact same Q1 bank ID');
      t.expect(replayDaily.ui.revealAt > firstReveal, 'replay stamped a new revealAt for the new encounter');
      t.equal(replayDaily.quiz.practice, true, 'replay is practice');
      await pressKey(t, 'Enter');
      t.equal((await t.state()).question.chosen, null, 'same-ID replay still guards rapid second confirmation');

      // 5) Trail question intentional Tab -> ans1 -> Enter while guard is widened
      await soloGame(t, { settings: { seenCoach: true, motion: 'reduced' } });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await waitFor(t, (x) => x.ui.focus === 'ans0', 3000, 'Trail ans0 focused');
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await t.page.keyboard.press('Tab');
      await waitFor(t, (x) => x.ui.focus === 'ans1', 3000, 'Trail Tab to ans1');
      await pressKey(t, 'Enter');
      s = await phase(t, 'feedback');
      t.equal(s.question.chosen, 1, 'Trail intentional Tab + Enter answers B immediately');

      // 6) Gamepad A launching Quick 10 still guards a rapid second A and accepts a later A
      await prepareLaunch(t, 'quick', null);
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 8000; });
      await pressPad(t, 0);
      await waitFor(t, (x) => x.scene === 'quiz' && x.question && x.question.chosen === null, 3000, 'pad launched Quick 10');
      await pressPad(t, 0);
      t.equal((await t.state()).question.chosen, null, 'rapid pad A within guard does not answer Q1');
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 0; });
      await pressPad(t, 0);
      s = await waitFor(t, (x) => x.question && x.question.chosen !== null, 3000, 'later pad A answers');
      t.equal(s.question.chosen, 0, 'later pad A answers A');
      t.equal(s.quiz.results.length, 1, 'pad answers once');
    },
  },
];
