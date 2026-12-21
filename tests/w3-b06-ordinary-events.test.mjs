import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { JOURNAL_KEYS } from '../src/js/record.js';
import { soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const rawOf = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const storedOf = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const stateOf = (page) => page.evaluate(() => window.__game.getState());

// Set up the exact seed 297 Quapaw Baths (Places & Landmarks, node 5) assisted question:
// no stamp, empty journal, B (index 1, correct) and D (index 3, wrong) retained, 3 tickets left.
async function setupSeed297RowQuestion(page, { date = '2026-12-20', seedSave = null } = {}) {
  await page.evaluate(({ k, date: d, seedSave: sv }) => {
    window.__TEST_DATE__ = d;
    if (sv) localStorage.setItem(k, JSON.stringify(sv));
    else localStorage.removeItem(k);
  }, { k: KEY, date, seedSave });
  await page.reload();
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate((d) => {
    window.__TEST_DATE__ = d;
    const g = window.__game;
    g.setState({ settings: { timer: 30, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' } });
    g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 297 });
    g.setState({ trail: { players: [{ node: 4, tickets: 5, stamps: [] }] } });
    g.act('roll', 1);
    g.act('choose', 5);
    g.act('finishAnim');
    g.act('lifeline');
  }, date);
  await page.waitForFunction(() => {
    const s = window.__game.getState();
    return s.trail?.phase === 'question' && s.question?.removed?.length === 2;
  }, null, { timeout: 5000 });
  const st = await stateOf(page);
  assert.equal(st.question.category, 'Places & Landmarks');
  assert.equal(st.question.correctIndex, 1, 'seed 297 Row correct choice is B (index 1)');
  assert.deepEqual(st.question.removed, [0, 2], 'seed 297 50/50 removes A & C, retaining B & D');
  assert.equal(st.trail.players[0].tickets, 3, '5 tickets minus 2-ticket hint = 3 tickets');
  assert.deepEqual(st.trail.players[0].stamps, [], 'no stamp before answer');
  return st;
}

async function openAndContinueInTab(page, url, date) {
  await page.goto(url);
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate((d) => { window.__TEST_DATE__ = d; }, date);
  const cont = page.locator('[data-act="continue-trail"]');
  await cont.waitFor({ state: 'visible', timeout: 5000 });
  await cont.click();
  await page.waitForFunction(() => {
    const s = window.__game.getState();
    return s.scene === 'game' && s.trail?.phase === 'question' && s.question?.removed?.length === 2;
  }, null, { timeout: 5000 });
}

async function recordSummary(page) {
  await page.evaluate(() => window.__game.scene('record'));
  await page.locator('#scene-record .rec-tiles').waitFor({ state: 'visible', timeout: 5000 });
  return page.evaluate(() => {
    const tiles = Object.fromEntries([...document.querySelectorAll('#scene-record .rec-tiles li')].map((li) => [
      li.querySelector('span')?.textContent?.trim(),
      li.querySelector('strong')?.textContent?.trim(),
    ]));
    const pages = [...document.querySelectorAll('#scene-record .jpage.got')].map((li) => li.textContent.replace(/\s+/g, ' ').trim());
    const done = document.querySelector('#scene-record .journal-done');
    return {
      tiles,
      opened: pages.length,
      pages,
      doneText: done ? done.textContent.trim() : null,
      doneCeremony: !!document.querySelector('#scene-record .journal-done.ceremony'),
    };
  });
}

export const tests = [
  {
    name: 'W6-P-N02 node store: ordinary Trail events commit atomically with checkpoint, isolate profile updates, and validate retries',
    node: true,
    run() {
      const makeFixture = (initial = null) => {
        let raw = initial === null ? null : JSON.stringify(initial);
        let failCount = 0;
        let serial = 0;
        const storage = {
          getItem() { return raw; },
          setItem(k, v) {
            if (failCount > 0) { failCount--; throw Error('quota'); }
            if (!k.endsWith('.bad')) raw = v;
          },
        };
        return {
          raw: () => raw,
          read: () => (raw === null ? null : JSON.parse(raw)),
          fail: (n = 1) => { failCount = n; },
          tab(hooks = {}) {
            const s = createSaveStore({ storage: () => storage, newGeneration: () => 'gen-' + (++serial), ...hooks });
            s.load();
            return s;
          },
        };
      };

      const qTrail = (extra = {}) => ({
        target: 4, round: 1, turn: 0, phase: 'question', roll: 1, rerolled: false, dests: [], sel: 0,
        players: [{ id: 0, name: 'Ada', kind: 'human', level: 'medium', node: 5, stamps: [], tickets: 3, rerolls: 0, skill: 0.35, skip: false, correct: 0, answered: 0, catStats: {}, streak: 0 }],
        pending: null, log: [], winner: null, ...extra,
      });
      const wonTrail = () => qTrail({
        round: 2, phase: 'roll',
        players: [{ id: 0, name: 'Ada', kind: 'human', level: 'medium', node: 5, stamps: ['Places & Landmarks'], tickets: 5, rerolls: 0, skill: 0.45, skip: false, correct: 1, answered: 1, catStats: { 'Places & Landmarks': [1, 1] }, streak: 1 }],
      });
      const missTrail = () => qTrail({
        round: 2, phase: 'roll',
        players: [{ id: 0, name: 'Ada', kind: 'human', level: 'medium', node: 5, stamps: [], tickets: 3, rerolls: 0, skill: 0.25, skip: false, correct: 0, answered: 1, catStats: { 'Places & Landmarks': [0, 1] }, streak: 0 }],
      });
      const rowEvent = (actionId, today = '2026-12-20') => ({ kind: 'event', ev: 'stamp', count: 1, d: 'row', today, actionId });

      // 1. Two tabs answer the same Row checkpoint: one stamp, one Stamps earned, one journal date; stale tab gets trail-conflict
      {
        const f = makeFixture(null);
        let bConflicts = 0;
        const a = f.tab();
        a.reserveTrail();
        assert.equal(a.commitTrail({ trail: qTrail(), asked: ['hs-0069'], rng: 11 }).ok, true);
        const b = f.tab({ onConflict: () => bConflicts++ });
        assert.ok(b.adoptTrail());

        const ra = a.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12, events: [rowEvent('a-1', '2026-12-20')] });
        assert.equal(ra.ok, true);
        assert.deepEqual(ra.earned, ['first-stamp']);
        const afterA = f.raw();

        const rb = b.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12, events: [rowEvent('b-1', '2026-12-21')] });
        assert.equal(rb.ok, false);
        assert.equal(rb.reason, 'trail-conflict');
        assert.equal(bConflicts, 1);
        assert.equal(f.raw(), afterA, 'stale tab writes nothing');
        const saved = f.read();
        assert.equal(saved.stats.stamps, 1);
        assert.equal(saved.journal.row, '2026-12-20');
        assert.equal(saved.ach['first-stamp'], '2026-12-20');

        // Direct commitProgress with a stale event also fails with trail-conflict
        const rDirect = b.commitProgress(rowEvent('b-direct', '2026-12-21'));
        assert.equal(rDirect.ok, false);
        assert.equal(rDirect.reason, 'trail-conflict');
        assert.equal(f.raw(), afterA);
      }

      // 2. Owner misses, stale tab succeeds: awards nothing and preserves owner's trip
      {
        const f = makeFixture(null);
        const a = f.tab();
        a.reserveTrail();
        a.commitTrail({ trail: qTrail(), asked: ['hs-0069'], rng: 11 });
        const b = f.tab();
        b.adoptTrail();

        assert.equal(a.commitTrail({ trail: missTrail(), asked: ['hs-0069'], rng: 12 }).ok, true);
        const afterMiss = f.raw();
        const rb = b.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12, events: [rowEvent('b-2', '2026-12-20')] });
        assert.equal(rb.ok, false);
        assert.equal(rb.reason, 'trail-conflict');
        assert.equal(f.raw(), afterMiss);
        assert.equal(f.read().stats.stamps, 0);
        assert.deepEqual(f.read().journal, {});
        assert.deepEqual(f.read().ach, {});
      }

      // 3. Single refusal -> profile + settings updates -> unchanged owner retry recovers ONCE without duplicate on follow-up save
      {
        const f = makeFixture({ v: 1, settings: { sound: true }, best: { quick: 0, era: {} }, daily: { last: null, streak: 0, results: {} }, trail: null, ach: { 'first-summit': '2026-11-01' } });
        const a = f.tab();
        a.reserveTrail();
        a.commitTrail({ trail: qTrail(), asked: ['hs-0069'], rng: 11 });
        const beforeFail = f.read();

        f.fail(1);
        const failed = a.commitTrail({
          trail: wonTrail(), asked: ['hs-0069'], rng: 12,
          events: [rowEvent('a-retry', '2026-12-20'), { kind: 'event', ev: 'streak', n: 5, today: '2026-12-20', actionId: 'a-streak-5' }],
        });
        assert.equal(failed.ok, false);
        assert.equal(failed.reason, 'storage-unavailable');
        assert.equal(f.read().stats.stamps, 0);
        assert.deepEqual(f.read().journal, {});

        // Unrelated setting, profile, and quiz commits succeed WITHOUT leaking or dropping the pending Trail event
        assert.equal(a.updateSettings({ sound: false }).ok, true);
        assert.equal(a.commitProgress({ kind: 'profile', title: 'first-summit', cover: 'copper' }).ok, true);
        assert.equal(a.commitQuiz({ kind: 'quick', score: 1200, right: 8, total: 10, timer: 30, cats: { History: [2, 2] }, today: '2026-12-20' }).ok, true);
        assert.equal(f.read().settings.sound, false);
        assert.equal(f.read().profile.title, 'first-summit');
        assert.equal(f.read().profile.cover, 'copper');
        assert.equal(f.read().best.quick, 1200);
        assert.equal(f.read().stats.stamps, 0, 'profile/settings/quiz never flush pending Trail events');
        assert.deepEqual(f.read().journal, {});
        assert.equal(f.read().trailGeneration, beforeFail.trailGeneration);

        // Retry via a follow-up turn save carrying no new events recovers the pending events atomically once
        const retried = a.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12 });
        assert.equal(retried.ok, true);
        assert.deepEqual(retried.earned.sort(), ['first-stamp', 'streak5']);
        assert.equal(f.read().stats.stamps, 1);
        assert.equal(f.read().stats.bestStreak, 5);
        assert.equal(f.read().journal.row, '2026-12-20');
        assert.equal(f.read().settings.sound, false);
        assert.equal(f.read().profile.title, 'first-summit');
        assert.equal(f.read().profile.cover, 'copper');
        assert.equal(f.read().best.quick, 1200);

        // Next ordinary checkpoint save never replays the event
        const nextTurn = a.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 13 });
        assert.equal(nextTurn.ok, true);
        assert.deepEqual(nextTurn.earned, []);
        assert.equal(f.read().stats.stamps, 1);
      }

      // 4. Single refusal -> B deliberately replaces trip -> A changes profile & retries -> replaced event NEVER leaks; B earns legitimately once
      {
        const f = makeFixture({ v: 1, settings: { sound: true }, best: { quick: 0, era: {} }, daily: { last: null, streak: 0, results: {} }, trail: null, ach: { 'first-summit': '2026-11-01' } });
        const a = f.tab(), b = f.tab();
        a.reserveTrail();
        a.commitTrail({ trail: qTrail(), asked: ['hs-0069'], rng: 11 });

        f.fail(1);
        assert.equal(a.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12, events: [rowEvent('a-replaced', '2026-12-20')] }).reason, 'storage-unavailable');
        // Direct commitProgress event also queued under refusal
        f.fail(1);
        assert.equal(a.commitProgress({ kind: 'event', ev: 'summit', today: '2026-12-20', actionId: 'a-summit' }).reason, 'storage-unavailable');

        // B deliberately replaces the trip
        assert.equal(b.reserveTrail().ok, true);
        assert.equal(b.commitTrail({ trail: qTrail({ round: 1 }), asked: ['hs-0069'], rng: 99 }).ok, true);

        // A writes profile & settings updates: must succeed without leaking A's replaced events
        assert.equal(a.updateSettings({ sound: false }).ok, true);
        assert.equal(a.commitProgress({ kind: 'profile', title: 'first-summit', cover: 'copper' }).ok, true);
        assert.equal(f.read().stats.stamps, 0);
        assert.equal(f.read().stats.summits, 0);
        assert.deepEqual(f.read().journal, {});

        // A retries turn -> rejected as trail-conflict; pending events dropped
        const retryA = a.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 12 });
        assert.equal(retryA.ok, false);
        assert.equal(retryA.reason, 'trail-conflict');
        assert.equal(f.read().stats.stamps, 0);
        assert.equal(f.read().stats.summits, 0);
        assert.deepEqual(f.read().journal, {});

        // B legitimately earns Row stamp once, preserving A's profile & settings updates
        const earnB = b.commitTrail({ trail: wonTrail(), asked: ['hs-0069'], rng: 100, events: [rowEvent('b-legit', '2026-12-21')] });
        assert.equal(earnB.ok, true);
        assert.deepEqual(earnB.earned, ['first-stamp']);
        assert.equal(f.read().stats.stamps, 1);
        assert.equal(f.read().stats.summits, 0);
        assert.equal(f.read().journal.row, '2026-12-21');
        assert.equal(f.read().settings.sound, false);
        assert.equal(f.read().profile.title, 'first-summit');
        assert.equal(f.read().profile.cover, 'copper');
      }
    },
  },
  {
    name: 'W6-P-N02 w6p-one-row-stamp: two tabs on seed 297 Row produce one stamp on dual success and zero on owner miss + stale success',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      try {
        // --- Part 1: Both tabs answer B (correct) on the exact same seed 297 Row checkpoint ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20' });
        const before = await storedOf(a);
        assert.equal(before.stats.stamps, 0);
        assert.deepEqual(before.journal, {});
        assert.equal(before.trail.players[0].tickets, 3);

        // Tab B continues the exact same checkpoint (using a later date to prove original date is preserved)
        await openAndContinueInTab(b, a.url(), '2026-12-21');

        // Tab A (owner) answers B (index 1)
        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        await a.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        const afterA = await storedOf(a);
        const rawAfterA = await rawOf(a);
        assert.equal(afterA.stats.stamps, 1, 'owner counted 1 stamp');
        assert.deepEqual(afterA.journal, { row: '2026-12-20' }, 'Row page opened with original date');
        assert.equal(afterA.ach['first-stamp'], '2026-12-20');
        assert.deepEqual(afterA.trail.players[0].stamps, ['Places & Landmarks']);
        assert.equal(afterA.trail.players[0].tickets, 5);
        assert.equal(afterA.trail.round, 2);

        // Tab B (stale) answers B (index 1)
        await b.locator('[data-act="answer"][data-arg="1"]').click();
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        const conflictText = await b.locator('#modal').textContent();
        assert.match(conflictText, /Saved trip changed/);
        assert.equal(await b.evaluate(() => document.querySelector('#toast.on')?.textContent || ''), '', 'stale tab emits no achievement toast');
        assert.equal(await rawOf(b), rawAfterA, 'stale tab never mutates durable trip or record');

        // Dismiss conflict on B, continue and pagehide: still never touches owner's trip or record
        await b.locator('#modal [data-act="save-conflict-dismiss"]').click();
        await b.evaluate(() => {
          window.__game.act('continue');
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        assert.equal(await rawOf(b), rawAfterA, 'dismissed stale play still never alters owner trip or record');

        // Inspect Trail Record UI on A
        const rec1 = await recordSummary(a);
        assert.equal(rec1.tiles['Stamps earned'], '1');
        assert.equal(rec1.opened, 1);
        assert.match(rec1.pages[0], /Bathhouse Row.*won 2026-12-20/);
        await t.shot('w3-b06-record-one-stamp', { wait: false });

        // --- Part 2: Owner misses (D, index 3), stale tab answers B (correct, index 1) ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20' });
        await openAndContinueInTab(b, a.url(), '2026-12-21');

        // Owner misses (D = index 3)
        await a.locator('[data-act="answer"][data-arg="3"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        const afterMiss = await storedOf(a);
        const rawAfterMiss = await rawOf(a);
        assert.equal(afterMiss.stats.stamps, 0);
        assert.deepEqual(afterMiss.journal, {});
        assert.deepEqual(afterMiss.ach, {});
        assert.deepEqual(afterMiss.trail.players[0].stamps, []);
        assert.equal(afterMiss.trail.players[0].tickets, 3);
        assert.equal(afterMiss.trail.round, 2);

        // Stale tab answers B (index 1) -> conflict, awards nothing, owner trip untouched
        await b.locator('[data-act="answer"][data-arg="1"]').click();
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        assert.equal(await b.evaluate(() => document.querySelector('#toast.on')?.textContent || ''), '', 'stale success after owner miss shows no achievement toast');
        assert.equal(await rawOf(b), rawAfterMiss, 'stale success after owner miss changes nothing in storage');
        const afterStaleMiss = await storedOf(a);
        assert.equal(afterStaleMiss.stats.stamps, 0);
        assert.deepEqual(afterStaleMiss.journal, {});
        assert.deepEqual(afterStaleMiss.ach, {});

        const rec2 = await recordSummary(a);
        assert.equal(rec2.tiles['Stamps earned'], '0');
        assert.equal(rec2.opened, 0);
        t.log(JSON.stringify({ dualStamps: rec1.tiles['Stamps earned'], dualDate: afterA.journal.row, missStamps: rec2.tiles['Stamps earned'] }));
      } finally {
        await b.close();
      }
    },
  },
  {
    name: 'W6-P-N02 w6p-pending-event-authority: single storage refusal recovers once for unchanged owner, blocks leak on replacement, and lets B earn once',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      const baseWithUnlock = () => ({
        v: 1,
        settings: { sound: true, effects: true, music: false, ambience: false, timer: 30, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' },
        best: { quick: 0, era: {} },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 0, summits: 0, fastest: {}, stars: {} },
        ach: { 'first-summit': '2026-11-01' },
        profile: { title: null, cover: null },
        journal: {},
      });
      const installToastCounter = (page) => page.evaluate(() => {
        window.__toastLog = [];
        const el = document.querySelector('#toast');
        if (window.__toastObs) window.__toastObs.disconnect();
        window.__toastObs = new MutationObserver(() => {
          if (el.classList.contains('on') && el.dataset.kind === 'achievement') {
            window.__toastLog.push(el.textContent.replace(/\s+/g, ' ').trim());
          }
        });
        window.__toastObs.observe(el, { attributes: true, childList: true, subtree: true });
      });

      try {
        // --- Control: uninterrupted Row stamp ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20', seedSave: baseWithUnlock() });
        await installToastCounter(a);
        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        await a.locator('[data-act="proceed"]').click();
        await phase(t, 'roll');
        const controlSaved = await storedOf(a);
        const controlToasts = await a.evaluate(() => window.__toastLog.slice());
        assert.equal(controlSaved.stats.stamps, 1);
        assert.deepEqual(controlSaved.journal, { row: '2026-12-20' });
        assert.equal(controlSaved.ach['first-stamp'], '2026-12-20');
        assert.equal(controlSaved.trail.players[0].tickets, 5);
        assert.equal(controlToasts.filter((x) => x.includes('Ink on the Passport')).length, 1);

        // --- Branch 1: Single storage refusal -> restore -> change profile & preference -> retry turn -> reload (unchanged owner) ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20', seedSave: baseWithUnlock() });
        await installToastCounter(a);
        const beforeFail = await storedOf(a);
        await a.evaluate(() => {
          const orig = Storage.prototype.setItem;
          window.__origSetItem = orig;
          let remaining = 1;
          Storage.prototype.setItem = function (k, v) {
            if (k === 'hs-trivia-v1' && remaining > 0) {
              remaining--;
              Storage.prototype.setItem = orig;
              throw Error('quota');
            }
            return orig.call(this, k, v);
          };
        });

        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        assert.equal((await stateOf(a)).storage, false, 'write refusal flagged');
        const afterRefusal = await storedOf(a);
        assert.equal(afterRefusal.stats.stamps, 0, 'stamp not persisted during refusal');
        assert.deepEqual(afterRefusal.journal, {});
        assert.equal(afterRefusal.ach['first-stamp'], undefined);
        assert.equal(afterRefusal.trail.phase, 'question', 'checkpoint still at open Row question');
        assert.equal((await a.evaluate(() => window.__toastLog.length)), 0, 'no premature achievement toast while unsaved');

        // Writes are restored; change a setting AND a profile preference (title/cover)
        await a.evaluate(() => {
          window.__game.setState({ settings: { sound: false } });
          window.__game.act('ui', 'wear', 'title:first-summit');
          window.__game.act('ui', 'wear', 'cover:copper');
        });
        const afterPrefs = await storedOf(a);
        assert.equal(afterPrefs.settings.sound, false, 'setting preference persisted');
        assert.equal(afterPrefs.profile.title, 'first-summit', 'profile title persisted');
        assert.equal(afterPrefs.profile.cover, 'copper', 'profile cover persisted');
        assert.equal(afterPrefs.stats.stamps, 0, 'profile preference write does not prematurely flush pending Trail event');
        assert.deepEqual(afterPrefs.journal, {});
        assert.equal(afterPrefs.trailGeneration, beforeFail.trailGeneration);

        // Retry the turn via Continue (endTurn -> saveTrail), then verify pagehide does not duplicate
        await a.locator('[data-act="proceed"]').click();
        await phase(t, 'roll');
        await a.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        const recovered = await storedOf(a);
        const recoveredToasts = await a.evaluate(() => window.__toastLog.slice());
        assert.equal(recovered.stats.stamps, controlSaved.stats.stamps, 'recovered stamps match uninterrupted control');
        assert.deepEqual(recovered.journal, controlSaved.journal, 'recovered journal matches uninterrupted control');
        assert.equal(recovered.ach['first-stamp'], controlSaved.ach['first-stamp'], 'recovered achievement matches control');
        assert.deepEqual(recovered.trail.players[0].stamps, ['Places & Landmarks']);
        assert.equal(recovered.trail.players[0].tickets, 5);
        assert.equal(recovered.trail.round, 2);
        assert.equal(recovered.settings.sound, false, 'setting preserved across recovery');
        assert.equal(recovered.profile.title, 'first-summit', 'profile title preserved across recovery');
        assert.equal(recovered.profile.cover, 'copper', 'profile cover preserved across recovery');
        assert.equal(recoveredToasts.filter((x) => x.includes('Ink on the Passport')).length, 1, 'earned notice announced exactly once');

        // Reload and verify durable recovery
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        const postReload = await storedOf(a);
        assert.equal(postReload.stats.stamps, 1);
        assert.deepEqual(postReload.journal, { row: '2026-12-20' });
        assert.equal(postReload.profile.title, 'first-summit');
        assert.equal(postReload.profile.cover, 'copper');
        assert.equal(postReload.settings.sound, false);

        // --- Branch 1b: Single refusal -> restore -> change profile -> retry via pagehide FIRST -> then Continue (still counts once) ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20', seedSave: baseWithUnlock() });
        await installToastCounter(a);
        await a.evaluate(() => {
          const orig = Storage.prototype.setItem;
          let remaining = 1;
          Storage.prototype.setItem = function (k, v) {
            if (k === 'hs-trivia-v1' && remaining > 0) {
              remaining--;
              Storage.prototype.setItem = orig;
              throw Error('quota');
            }
            return orig.call(this, k, v);
          };
        });
        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        assert.equal((await storedOf(a)).stats.stamps, 0);
        await a.evaluate(() => {
          window.__game.act('ui', 'wear', 'cover:copper');
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        await a.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        await a.locator('[data-act="proceed"]').click();
        await phase(t, 'roll');
        const afterHideRetry = await storedOf(a);
        const hideToasts = await a.evaluate(() => window.__toastLog.slice());
        assert.equal(afterHideRetry.stats.stamps, 1, 'pagehide-first retry + Continue counts once');
        assert.deepEqual(afterHideRetry.journal, { row: '2026-12-20' });
        assert.equal(afterHideRetry.profile.cover, 'copper');
        assert.equal(hideToasts.filter((x) => x.includes('Ink on the Passport')).length, 1, 'pagehide-first retry announces once');

        // --- Branch 2: Single refusal on A -> deliberate replacement by B -> restore writes -> A changes profile & retries -> B legitimately earns Row ---
        await setupSeed297RowQuestion(a, { date: '2026-12-20', seedSave: baseWithUnlock() });
        await installToastCounter(a);
        await a.evaluate(() => {
          window.__origSetItem = Storage.prototype.setItem;
          window.__refuseWrites = true;
          Storage.prototype.setItem = function (k, v) {
            if (k === 'hs-trivia-v1' && window.__refuseWrites) throw Error('quota');
            return window.__origSetItem.call(this, k, v);
          };
        });

        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        assert.equal((await storedOf(a)).stats.stamps, 0);

        // B deliberately replaces the trip via real Setup -> Start -> Confirm
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);
        await b.evaluate(() => { window.__TEST_DATE__ = '2026-12-21'; });
        await b.locator('[data-act="goto"][data-arg="setup"]:visible').click();
        await b.locator('#seat-name-0').fill('Beth');
        await b.locator('[data-act="seat-remove"][data-arg="1"]').click();
        await b.locator('[data-act="target"][data-arg="4"]').click();
        await b.locator('[data-act="start-trail"]').click();
        await b.locator('#modal [data-act="confirm-yes"]').waitFor({ state: 'visible', timeout: 5000 });
        await b.locator('#modal [data-act="confirm-yes"]').click();
        await b.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().trail?.players[0]?.name === 'Beth', null, { timeout: 5000 });
        const bGen = (await storedOf(b)).trailGeneration;

        // Restore writes in A, then change setting & profile preference in A
        await a.evaluate(() => {
          window.__refuseWrites = false;
          Storage.prototype.setItem = window.__origSetItem;
          window.__game.setState({ settings: { sound: false } });
          window.__game.act('ui', 'wear', 'title:first-summit');
          window.__game.act('ui', 'wear', 'cover:copper');
        });
        const afterAPrefOnB = await storedOf(a);
        assert.equal(afterAPrefOnB.trailGeneration, bGen, 'B trip preserved across A profile write');
        assert.equal(afterAPrefOnB.settings.sound, false);
        assert.equal(afterAPrefOnB.profile.title, 'first-summit');
        assert.equal(afterAPrefOnB.profile.cover, 'copper');
        assert.equal(afterAPrefOnB.stats.stamps, 0, 'replaced event NEVER leaked through profile write');
        assert.deepEqual(afterAPrefOnB.journal, {}, 'replaced Row page NEVER opened through profile write');
        assert.equal(afterAPrefOnB.ach['first-stamp'], undefined);

        // A retries turn (Continue + pagehide) -> rejected with visible conflict, zero leaked awards
        await a.locator('[data-act="proceed"]').click();
        await a.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        await t.shot('w3-b06-conflict-modal', { wait: false });
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        const afterARetry = await storedOf(a);
        assert.equal(afterARetry.trailGeneration, bGen);
        assert.equal(afterARetry.stats.stamps, 0);
        assert.deepEqual(afterARetry.journal, {});
        assert.equal(afterARetry.ach['first-stamp'], undefined);
        assert.equal((await a.evaluate(() => window.__toastLog.length)), 0, 'A never announces replaced achievement');

        // B earns a legitimate new Row stamp in B's own trip
        await installToastCounter(b);
        await b.evaluate(() => {
          const g = window.__game;
          g.seed(297);
          g.setState({ trail: { players: [{ node: 4, tickets: 5, stamps: [] }] } });
          g.act('roll', 1);
          g.act('choose', 5);
          g.act('finishAnim');
        });
        await b.waitForFunction(() => window.__game.getState().trail?.phase === 'question', null, { timeout: 5000 });
        await b.evaluate(() => window.__game.act('answer', 'correct'));
        await b.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        const afterB = await storedOf(b);
        const bToasts = await b.evaluate(() => window.__toastLog.slice());
        assert.equal(afterB.stats.stamps, 1, 'B independent Row stamp counted once');
        assert.deepEqual(afterB.journal, { row: '2026-12-21' }, 'B Row journal page carries B date');
        assert.equal(afterB.ach['first-stamp'], '2026-12-21');
        assert.deepEqual(afterB.trail.players[0].stamps, ['Places & Landmarks']);
        assert.equal(afterB.settings.sound, false, 'unrelated preference preserved');
        assert.equal(afterB.profile.title, 'first-summit', 'unrelated profile title preserved');
        assert.equal(afterB.profile.cover, 'copper', 'unrelated profile cover preserved');
        assert.equal(bToasts.filter((x) => x.includes('Ink on the Passport')).length, 1, 'B announces earned achievement once');

        t.log(JSON.stringify({
          controlStamps: controlSaved.stats.stamps,
          recoveredStamps: recovered.stats.stamps,
          replacedLeak: afterARetry.stats.stamps,
          bLegitStamps: afterB.stats.stamps,
          bDate: afterB.journal.row,
        }));
      } finally {
        await b.close();
      }
    },
  },
  {
    name: 'W6-P-N02 journal ceremony: stale tab or replaced write never triggers 8th-page ceremony, while legitimate owner plays exact ceremony once',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      const sevenJournal = Object.fromEntries(JOURNAL_KEYS.filter((k) => k !== 'row').map((k) => [k, '2026-12-01']));
      const sevenSave = {
        v: 1,
        settings: { sound: true, effects: true, music: false, ambience: false, timer: 30, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' },
        best: { quick: 0, era: {} },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        stats: { games: 0, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 0, stamps: 7, summits: 0, fastest: {}, stars: {} },
        ach: { 'first-stamp': '2026-12-01' },
        profile: { title: null, cover: null },
        journal: sevenJournal,
      };
      try {
        await setupSeed297RowQuestion(a, { date: '2026-12-20', seedSave: sevenSave });
        await openAndContinueInTab(b, a.url(), '2026-12-21');

        // Owner A answers B -> opens 8th page, sets ceremony flag once
        await a.locator('[data-act="answer"][data-arg="1"]').click();
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'feedback', null, { timeout: 5000 });
        assert.equal((await stateOf(a)).ui.ceremony, true, 'owner armed 8th-page ceremony');
        const afterA = await storedOf(a);
        assert.equal(afterA.stats.stamps, 8);
        assert.equal(Object.keys(afterA.journal).length, 8);
        assert.equal(afterA.ach['journal-full'], '2026-12-20');

        // Stale tab B answers B -> conflict, zero extra stamp, ceremony NOT armed on B
        await b.locator('[data-act="answer"][data-arg="1"]').click();
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        assert.equal((await stateOf(b)).ui.ceremony, false, 'stale tab never arms ceremony');
        assert.equal((await storedOf(b)).stats.stamps, 8);

        // Owner opens Record -> plays exact ceremony once
        const rec1 = await recordSummary(a);
        assert.equal(rec1.opened, 8);
        assert.equal(rec1.doneText, 'All eight pages are open. Your passport journal is complete.');
        assert.equal(rec1.doneCeremony, true, 'ceremony played once');
        assert.equal((await stateOf(a)).ui.ceremony, false, 'ceremony cleared after first view');
        await a.locator('#scene-record .journal-done').scrollIntoViewIfNeeded();
        await t.shot('w3-b06-journal-ceremony', { wait: false });

        // Re-opening Record does not replay ceremony
        await a.evaluate(() => window.__game.scene('title'));
        const rec2 = await recordSummary(a);
        assert.equal(rec2.doneCeremony, false, 'ceremony never replays');
      } finally {
        await b.close();
      }
    },
  },
  {
    name: 'W6-P-N02 other ordinary Trail events (summit arrival, Express, Time Warp) commit atomically once and reject stale tabs',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      try {
        // 1. Two tabs race to Tower arrival from same saved roll checkpoint -> stats.summits increments once (1, not 2)
        await a.evaluate((k) => { localStorage.removeItem(k); window.__TEST_DATE__ = '2026-12-20'; }, KEY);
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await a.evaluate(() => {
          window.__TEST_DATE__ = '2026-12-20';
          const g = window.__game;
          g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' } });
          g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 297 });
          g.setState({ trail: { players: [{ node: 68, tickets: 6, stamps: ['History', 'Sports', 'People', 'Entertainment'] }] } });
          g.act('roll', 1);
        });
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 5000 });
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);
        await b.locator('[data-act="continue-trail"]').click();
        await b.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 5000 });

        await a.evaluate(() => { window.__game.act('choose', 69); window.__game.act('finishAnim'); });
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'summit', null, { timeout: 5000 });
        const rawTower = await rawOf(a);
        assert.equal((await storedOf(a)).stats.summits, 1, 'owner counted 1 summit arrival');

        await b.evaluate(() => { window.__game.act('choose', 69); window.__game.act('finishAnim'); });
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        assert.equal(await rawOf(b), rawTower, 'stale Tower arrival rejected without extra summit increment');
        assert.equal((await storedOf(a)).stats.summits, 1);

        // 2. Two tabs race Express ride from same roll checkpoint -> express achievement counts once for owner, rejected for stale tab
        await a.evaluate((k) => { localStorage.removeItem(k); window.__TEST_DATE__ = '2026-12-20'; }, KEY);
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await a.evaluate(() => {
          window.__TEST_DATE__ = '2026-12-20';
          const g = window.__game;
          g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' } });
          g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 297 });
          // Save a clean roll checkpoint with 7 tickets via postcard -> continue
          const pc = g.getState().board.types.indexOf('postcard');
          g.setState({ trail: { players: [{ node: pc - 1, tickets: 6, stamps: [] }] } });
          g.act('roll', 1);
          g.act('choose', pc);
          g.act('finishAnim');
          g.act('continue');
        });
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'roll' && window.__game.getState().trail?.players[0]?.tickets === 7, null, { timeout: 5000 });
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);
        await b.locator('[data-act="continue-trail"]').click();
        await b.waitForFunction(() => window.__game.getState().trail?.phase === 'roll', null, { timeout: 5000 });

        // Owner A takes ordinary roll instead of Express (advancing checkpoint); stale B attempts Express
        await a.evaluate(() => window.__game.act('roll', 1));
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 5000 });
        const snapAfterRoll = await storedOf(a);
        assert.equal(snapAfterRoll.ach.express, undefined);

        await b.evaluate(() => { window.__game.act('express'); window.__game.act('finishAnim'); });
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        const snapAfterStaleExpress = await storedOf(b);
        for (const k of ['trail', 'trailGeneration', 'asked', 'rng', 'stats', 'journal', 'ach']) {
          assert.deepEqual(snapAfterStaleExpress[k], snapAfterRoll[k], `stale Express never alters ${k}`);
        }
        assert.equal(snapAfterStaleExpress.ach.express, undefined);

        // 3. Stale Time Warp ordering never awards time-warp achievement
        await a.evaluate((k) => { localStorage.removeItem(k); window.__TEST_DATE__ = '2026-12-20'; }, KEY);
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await a.evaluate(() => {
          window.__TEST_DATE__ = '2026-12-20';
          const g = window.__game;
          g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true, passScreen: false, aiSpeed: 'fast' } });
          g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 297 });
          const wp = g.getState().board.types.indexOf('warp');
          const nb = g.act('adj', wp)[0];
          g.setState({ trail: { players: [{ node: nb, tickets: 4, stamps: [] }] } });
          g.act('roll', 1);
        });
        await a.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 5000 });
        const warpNode = (await stateOf(a)).board.types.indexOf('warp');
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);
        await b.locator('[data-act="continue-trail"]').click();
        await b.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 5000 });

        // Owner A moves to a non-warp neighbor and completes checkpoint; stale B lands on warp and orders correctly
        const altDest = (await stateOf(a)).trail.dests.find((id) => id !== warpNode);
        await a.evaluate((dest) => { window.__game.act('choose', dest); window.__game.act('finishAnim'); }, altDest);
        await a.waitForFunction(() => window.__game.getState().trail?.phase !== 'choose' && window.__game.getState().trail?.phase !== 'moving', null, { timeout: 5000 });
        await a.evaluate(() => {
          const s = window.__game.getState();
          if (s.trail.phase === 'question') window.__game.act('answer', 'wrong');
          else window.__game.act('continue');
        });
        const rawOwnerWarp = await rawOf(a);
        assert.equal((await storedOf(a)).ach['time-warp'], undefined);

        await b.evaluate((wp) => {
          window.__game.act('choose', wp);
          window.__game.act('finishAnim');
          window.__game.act('orderCorrect');
        }, warpNode);
        await b.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        assert.equal(await rawOf(b), rawOwnerWarp, 'stale Time Warp order never earns time-warp achievement');
        assert.equal((await storedOf(a)).ach['time-warp'], undefined);
      } finally {
        await b.close();
      }
    },
  },
];

