import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { soloGame, phase, waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const BAD_KEY = 'hs-trivia-v1.bad';
const rawOf = page => page.evaluate(k => localStorage.getItem(k), KEY);
const badOf = page => page.evaluate(k => localStorage.getItem(k), BAD_KEY);
const parsedOf = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);

async function activate(t, selector, keyActivate = false) {
  const el = t.page.locator(selector);
  await el.waitFor({ state: 'visible', timeout: 5000 });
  if (t.viewport === 'mobile') {
    await el.scrollIntoViewIfNeeded();
    await el.tap();
  } else if (keyActivate) {
    await el.focus();
    await t.page.keyboard.press('Enter');
  } else {
    await el.click();
  }
}

async function triggerCrash(t) {
  await t.page.evaluate(() => {
    try { window.__game.setState({ trail: { turn: 99 } }); } catch (e) { /* frame loop handles crash */ }
  });
  await t.page.locator('#modal [data-act="crash-quit"]').waitFor({ state: 'visible', timeout: 5000 });
}

async function setupScout(page) {
  await page.evaluate(() => {
    const g = window.__game;
    g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Scout' }], target: 6, seed: 101 });
    g.setState({ trail: { round: 2, players: [{ node: 4, tickets: 4, stamps: [] }] } });
    // Commit Scout checkpoint via a real roll decision checkpoint
    g.act('roll', 1);
  });
  await page.waitForFunction(() => window.__game.getState().trail?.phase === 'choose', null, { timeout: 3000 });
  await page.evaluate(() => {
    // Return to clean roll checkpoint for Scout by landing on Start or saving via setState + pagehide
    const g = window.__game;
    g.setState({ trail: { phase: 'roll', roll: null, dests: [], pending: null, players: [{ node: 4, tickets: 4 }] } });
  });
}

async function replaceWithBeth(page, { round = 4, target = 4, node = 12, tickets = 7, openCard = false } = {}) {
  await page.evaluate(({ round, target, node, tickets, openCard }) => {
    const g = window.__game;
    g.setState({ settings: { timer: openCard ? 30 : 0, motion: 'reduced', seenCoach: true } });
    g.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Beth' }], target, seed: 297 });
    if (openCard) {
      const lm = g.getState().board.types.indexOf('landmark');
      g.setState({ trail: { round, players: [{ node: lm - 1, tickets: 5, stamps: [] }] } });
      g.act('roll', 1);
      g.act('choose', lm);
      g.act('finishAnim');
      g.act('lifeline');
      g.setState({ question: { timeLeft: 22 } });
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pageshow'));
    } else {
      g.setState({ trail: { round, players: [{ node, tickets, stamps: [] }] } });
      // Save Beth at a clean roll checkpoint via decision save or postcard finish -> instead use end of turn checkpoint
      // Move Beth from node-1 onto a cat/roll? Cleanest: roll + choose? Wait: test wants Beth at a clean roll checkpoint too!
      // A clean checkpoint on Beth's current node is saved by pagehide while in choose, or by committing via roll/choose/answer.
      // Let's advance to roll at round by triggering a postcard at node and continuing? Better: roll 1 to choose, or set up at roll and trigger save via newGame + setState + save?
      // Wait: newGame already saved round 1 node 0! Let's land Beth on a postcard? No, postcard moves node.
      // Use a real roll (phase=choose) so Beth's checkpoint has round, target, node, tickets cleanly saved!
      g.act('roll', 1);
    }
  }, { round, target, node, tickets, openCard });
}

export const tests = [
  {
    name: 'W6-P-N01 save store requires original expected group on recovery and retry, preserving newer saves and backups',
    node: true,
    run() {
      const makeFixture = (initial) => {
        let raw = initial === null ? null : JSON.stringify(initial);
        let bad = 'known-backup-v1';
        let blocked = false;
        let serial = 0;
        const storage = {
          getItem(k) {
            if (blocked) throw Error('blocked');
            return k === BAD_KEY ? bad : raw;
          },
          setItem(k, v) {
            if (blocked) throw Error('blocked');
            if (k === BAD_KEY) bad = v;
            else raw = v;
          },
        };
        return {
          raw: () => raw,
          bad: () => bad,
          read: () => (raw === null ? null : JSON.parse(raw)),
          setRaw: v => { raw = v; },
          block: v => { blocked = v; },
          tab(hooks = {}) {
            const s = createSaveStore({ storage: () => storage, newGeneration: () => 'gen-' + (++serial), ...hooks });
            s.load();
            return s;
          },
        };
      };

      const scout = { round: 2, target: 6, turn: 0, phase: 'roll', players: [{ id: 0, name: 'Scout', node: 4, tickets: 4, stamps: [] }] };
      const beth1 = { round: 1, target: 4, turn: 0, phase: 'roll', players: [{ id: 0, name: 'Beth', node: 12, tickets: 7, stamps: [] }] };
      const beth2 = { round: 2, target: 4, turn: 0, phase: 'roll', players: [{ id: 0, name: 'Beth', node: 15, tickets: 9, stamps: ['History'] }] };

      // 1. Recovery without expected group is refused as uncertain
      {
        const f = makeFixture(null);
        const a = f.tab();
        a.reserveTrail();
        a.commitTrail({ trail: beth1, asked: ['hs-0001'], rng: 11 });
        const before = f.raw();
        const r1 = a.commitTrail({ trail: scout, asked: [], rng: 1, recovery: true });
        assert.equal(r1.ok, false);
        assert.equal(r1.reason, 'uncertain-recovery');
        assert.equal(f.raw(), before);
        const r2 = a.commitTrail({ trail: scout, asked: [], rng: 1, expected: null, recovery: true });
        assert.equal(r2.ok, false);
        assert.equal(r2.reason, 'uncertain-recovery');
        assert.equal(f.raw(), before);
      }

      // 2. Old Scout snapshot with Scout's expected group cannot overwrite Beth after adoption
      {
        const f = makeFixture(null);
        const a = f.tab(), b = f.tab();
        a.reserveTrail();
        a.commitTrail({ trail: scout, asked: ['hs-0001'], rng: 5 });
        const scoutExpected = a.trailGroup();
        b.reserveTrail();
        b.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9 });
        const bethRaw = f.raw();
        const adopted = a.adoptTrail();
        assert.equal(adopted.trail.players[0].name, 'Beth');
        const res = a.commitTrail({ trail: scout, asked: ['hs-0001'], rng: 5, expected: scoutExpected, recovery: true });
        assert.equal(res.ok, false);
        assert.equal(res.reason, 'trail-conflict');
        assert.equal(f.raw(), bethRaw);
      }

      // 3. Adopted Beth recovery rejects when B advances Beth before confirmation
      {
        const f = makeFixture(null);
        let conflicts = 0;
        const a = f.tab({ onConflict: () => conflicts++ }), b = f.tab();
        b.reserveTrail();
        b.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9 });
        const adopted = a.adoptTrail();
        b.commitTrail({ trail: beth2, asked: ['hs-0002', 'hs-0003'], rng: 15 });
        const latestRaw = f.raw();
        const res = a.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9, expected: adopted, recovery: true });
        assert.equal(res.ok, false);
        assert.equal(res.reason, 'trail-conflict');
        assert.equal(conflicts, 1);
        assert.equal(f.raw(), latestRaw);
        assert.equal(a.pending.trail, null);
      }

      // 4. Failed recovery retry keeps original expected group and rejects foreign advance
      {
        const f = makeFixture(null);
        let conflicts = 0;
        const a = f.tab({ onConflict: () => conflicts++ }), b = f.tab();
        b.reserveTrail();
        b.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9 });
        const adopted = a.adoptTrail();
        f.block(true);
        const fail = a.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9, expected: adopted, recovery: true });
        assert.equal(fail.ok, false);
        assert.equal(fail.reason, 'storage-unavailable');
        assert.ok(a.pending.trail);
        f.block(false);
        b.commitTrail({ trail: beth2, asked: ['hs-0002', 'hs-0003'], rng: 15 });
        const latestRaw = f.raw();
        const retry = a.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9, expected: adopted, recovery: true });
        assert.equal(retry.ok, false);
        assert.equal(retry.reason, 'trail-conflict');
        assert.equal(conflicts, 1);
        assert.equal(f.raw(), latestRaw);
        assert.equal(a.pending.trail, null);
      }

      // 5. Recovery against a newer-version save preserves both main and .bad bytes and allows in-memory play
      {
        const f = makeFixture(null);
        let newerCalls = 0;
        const a = f.tab({ onNewer: () => newerCalls++ }), b = f.tab();
        b.reserveTrail();
        b.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9 });
        const adopted = a.adoptTrail();
        const futureRaw = ' {"v":2,"future":{"trip":"newer-v2"}} ';
        f.setRaw(futureRaw);
        const res = a.commitTrail({ trail: beth1, asked: ['hs-0002'], rng: 9, expected: adopted, recovery: true });
        assert.equal(res.ok, false);
        assert.equal(res.reason, 'newer-save');
        assert.equal(a.newer, true);
        assert.equal(newerCalls, 1);
        assert.equal(f.raw(), futureRaw);
        assert.equal(f.bad(), 'known-backup-v1');
        assert.equal(a.pending.trail, null);
        // Play still works in memory without touching storage
        assert.equal(a.updateSettings({ sound: false }).ok, true);
        assert.equal(a.reserveTrail().ok, true);
        assert.equal(a.commitTrail({ trail: beth2, asked: ['hs-0009'], rng: 3 }).ok, true);
        assert.equal(a.data.trail.round, 2);
        assert.equal(f.raw(), futureRaw);
        assert.equal(f.bad(), 'known-backup-v1');
      }
    },
  },
  {
    name: 'W6-P-N01 w6p-adopt-crash-save: adopting Beth then crashing before next checkpoint restores Beth on roll and on unanswered card',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      try {
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);

        // --- Part 1: Beth at a different round, target, position (not on a question) ---
        await setupScout(a);
        const scoutBefore = await parsedOf(a);
        assert.equal(scoutBefore.trail.players[0].name, 'Scout');

        // B deliberately replaces Scout via Setup UI -> confirmation -> Beth
        await b.locator('[data-act="goto"][data-arg="setup"]:visible').click();
        await b.locator('#seat-name-0').fill('Beth');
        await b.locator('[data-act="seat-remove"][data-arg="1"]').click();
        await b.locator('[data-act="target"][data-arg="4"]').click();
        await b.locator('[data-act="start-trail"]').click();
        await b.locator('#modal [data-act="confirm-yes"]').waitFor({ state: 'visible', timeout: 5000 });
        const confirmText = await b.locator('#modal').textContent();
        assert.ok(confirmText.includes('Scout'), 'replacement confirmation names Scout: ' + confirmText);
        if (process.env.W1_B13_CONFIRM_SHOT) {
          await b.waitForTimeout(300);
          await b.screenshot({ path: process.env.W1_B13_CONFIRM_SHOT.replace('{vp}', t.viewport) });
        }
        await b.locator('#modal [data-act="confirm-yes"]').click();
        await b.waitForFunction(() => window.__game.getState().scene === 'game', null, { timeout: 5000 });
        // Place Beth at round 4, node 12, tickets 7 and save a real roll checkpoint via postcard -> continue
        await b.evaluate(() => {
          const g = window.__game;
          g.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true } });
          const pc = g.getState().board.types.indexOf('postcard');
          g.setState({ trail: { round: 3, players: [{ node: pc - 1, tickets: 6, stamps: [] }] } });
          g.act('roll', 1);
          g.act('choose', pc);
          g.act('finishAnim');
          g.act('continue');
        });
        await b.waitForFunction(() => window.__game.getState().trail?.phase === 'roll' && window.__game.getState().trail?.round === 4, null, { timeout: 3000 });
        const bethSaved1 = await parsedOf(b);
        assert.equal(bethSaved1.trail.players[0].name, 'Beth');
        assert.equal(bethSaved1.trail.phase, 'roll');
        assert.equal(bethSaved1.trail.round, 4);
        assert.equal(bethSaved1.trail.target, 4);
        assert.equal(bethSaved1.trail.players[0].tickets, 7);
        assert.notEqual(bethSaved1.trailGeneration, scoutBefore.trailGeneration);
        const bethNode1 = bethSaved1.trail.players[0].node;

        // A returns to Title and continues Beth
        await a.evaluate(() => window.__game.scene('title'));
        await activate(t, '[data-act="continue-trail"]', true);
        await waitFor(t, s => s.scene === 'game' && s.trail?.players[0]?.name === 'Beth', 4000, 'A continues Beth');

        // Before another turn checkpoint, trigger controlled frame error and select Save & quit
        await triggerCrash(t);
        await t.shot('w1-b13-crash-sheet-adopt', { wait: false });
        await activate(t, '#modal [data-act="crash-quit"]', true);
        await waitFor(t, s => s.scene === 'title', 4000, 'A returns to title after crash-quit');

        const afterCrash1 = await parsedOf(a);
        assert.equal(afterCrash1.trailGeneration, bethSaved1.trailGeneration, 'generation preserved');
        assert.equal(afterCrash1.trail.players[0].name, 'Beth', 'Scout never returns');
        assert.equal(afterCrash1.trail.round, 4);
        assert.equal(afterCrash1.trail.target, 4);
        assert.equal(afterCrash1.trail.players[0].node, bethNode1);
        assert.deepEqual(afterCrash1.ach, bethSaved1.ach, 'no new achievement recorded');
        assert.deepEqual(afterCrash1.stats, bethSaved1.stats, 'no new completion recorded');

        // Reload A and verify Continue returns Beth
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await activate(t, '[data-act="continue-trail"]', true);
        const post1 = await waitFor(t, s => s.scene === 'game' && s.trail, 4000, 'post-reload Beth');
        assert.equal(post1.trail.players[0].name, 'Beth');
        assert.equal(post1.trail.round, 4);
        assert.equal(post1.trail.target, 4);
        assert.equal(post1.trail.players[0].node, bethNode1);
        assert.equal(post1.trail.players[0].tickets, 7);

        // --- Part 2: Repeat with Beth on an unanswered timed card with 50/50 charge ---
        await setupScout(a);
        await replaceWithBeth(b, { round: 3, target: 4, openCard: true });
        const bethCardSaved = await parsedOf(b);
        assert.equal(bethCardSaved.trail.players[0].name, 'Beth');
        assert.equal(bethCardSaved.trail.phase, 'question');
        assert.equal(bethCardSaved.trail.players[0].tickets, 3, '50/50 charge reflected');
        assert.equal(bethCardSaved.trail.question.removed.length, 2, 'two choices removed by hint');
        assert.equal(bethCardSaved.trail.question.timeMax, 30);
        assert.ok(bethCardSaved.trail.question.timeLeft >= 18 && bethCardSaved.trail.question.timeLeft <= 23);

        // A returns to Title and continues Beth's unanswered card
        await a.evaluate(() => window.__game.scene('title'));
        await activate(t, '[data-act="continue-trail"]', true);
        await waitFor(t, s => s.scene === 'game' && s.trail?.phase === 'question' && s.trail?.players[0]?.name === 'Beth', 4000, 'A continues Beth unanswered card');

        // Immediately trigger frame error before another checkpoint, then Save & quit
        await triggerCrash(t);
        await activate(t, '#modal [data-act="crash-quit"]', true);
        await waitFor(t, s => s.scene === 'title', 4000, 'A returns to title from open-card crash');

        const afterCardCrash = await parsedOf(a);
        assert.equal(afterCardCrash.trailGeneration, bethCardSaved.trailGeneration, 'open-card generation preserved');
        assert.equal(afterCardCrash.trail.players[0].name, 'Beth');
        assert.equal(afterCardCrash.trail.round, 3);
        assert.equal(afterCardCrash.trail.target, 4);
        assert.equal(afterCardCrash.trail.players[0].node, bethCardSaved.trail.players[0].node);
        assert.equal(afterCardCrash.trail.players[0].tickets, 3);
        assert.equal(afterCardCrash.trail.question.id, bethCardSaved.trail.question.id);
        assert.deepEqual(afterCardCrash.trail.question.removed, bethCardSaved.trail.question.removed);
        assert.equal(afterCardCrash.trail.question.timeMax, 30);
        assert.ok(afterCardCrash.trail.question.timeLeft >= 18 && afterCardCrash.trail.question.timeLeft <= 23);
        assert.deepEqual(afterCardCrash.ach, bethCardSaved.ach);
        assert.deepEqual(afterCardCrash.stats, bethCardSaved.stats);

        // Reload A and continue Beth on the unanswered card
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await activate(t, '[data-act="continue-trail"]', true);
        const post2 = await waitFor(t, s => s.scene === 'game' && s.trail?.phase === 'question', 4000, 'post-reload Beth open card');
        await t.shot('w1-b13-post-reload-open-card', { wait: false });
        assert.equal(post2.trail.players[0].name, 'Beth');
        assert.equal(post2.trail.round, 3);
        assert.equal(post2.trail.target, 4);
        assert.equal(post2.trail.players[0].node, bethCardSaved.trail.players[0].node);
        assert.equal(post2.trail.players[0].tickets, 3);
        assert.equal(post2.question.id, bethCardSaved.trail.question.id);
        assert.deepEqual(post2.question.removed, bethCardSaved.trail.question.removed);
        assert.equal(post2.question.timeMax, 30);
        assert.ok(post2.question.timeLeft >= 17 && post2.question.timeLeft <= 23);
        t.log(JSON.stringify({
          part1Gen: afterCrash1.trailGeneration,
          part2Gen: afterCardCrash.trailGeneration,
          part2Q: post2.question.id,
          part2TimeLeft: Math.round(post2.question.timeLeft * 10) / 10,
          part2Tickets: post2.trail.players[0].tickets,
        }));
      } finally {
        await b.close();
      }
    },
  },
  {
    name: 'W6-P-N01 w6p-crash-recheck-owner: crash recovery rechecks owner on conflict, storage retry, and newer-version save with backup',
    async run(t) {
      const a = t.page;
      const b = await a.context().newPage();
      try {
        await b.goto(a.url());
        await b.waitForFunction(() => !!window.__game);

        // --- Part 1: B advances Beth before A confirms Save & quit, then A hides page ---
        await replaceWithBeth(b, { round: 2, target: 4, node: 10, tickets: 6 });
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await activate(t, '[data-act="continue-trail"]', true);
        await waitFor(t, s => s.scene === 'game' && s.trail?.players[0]?.name === 'Beth', 4000, 'A adopts Beth r2');

        await triggerCrash(t);

        // Before A confirms, B advances stored trip to round 3
        await b.evaluate(() => {
          const g = window.__game;
          g.setState({ trail: { phase: 'roll', roll: null, dests: [], round: 3, players: [{ node: 14, tickets: 9, stamps: ['History'] }] } });
          g.act('roll', 1);
        });
        await b.waitForFunction(() => window.__game.getState().trail?.round === 3 && window.__game.getState().trail?.phase === 'choose', null, { timeout: 3000 });
        const latestBefore = await rawOf(b);
        const latestGroup = await parsedOf(b);
        assert.equal(latestGroup.trail.round, 3);

        await activate(t, '#modal [data-act="crash-quit"]', true);
        await a.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 5000 });
        const conflictText = await a.locator('#modal').textContent();
        assert.ok(/Saved trip changed/.test(conflictText) && /could not save/i.test(conflictText), 'conflict notice shown: ' + conflictText);
        await t.shot('w1-b13-crash-conflict', { wait: false });
        assert.equal(await rawOf(a), latestBefore, 'latest trip survives crash-quit conflict');

        // Hide page to exercise retry
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        assert.equal(await rawOf(a), latestBefore, 'latest trip survives pagehide retry');

        // Dismiss conflict dialog -> back on Title with visible recovery note
        await activate(t, '#modal [data-act="save-conflict-title"]', true);
        await a.locator('#modal').waitFor({ state: 'hidden', timeout: 5000 });
        const titleWarn = await a.locator('#scene-title .save-warn').textContent();
        assert.match(titleWarn, /could not save/i);

        // Reopen from same storage -> round 3 Beth survives
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await activate(t, '[data-act="continue-trail"]', true);
        const reopened = await waitFor(t, s => s.scene === 'game' && s.trail, 4000, 'reopened round 3 Beth');
        assert.equal(reopened.trail.round, 3);
        assert.equal(reopened.trail.players[0].node, 14);
        assert.equal(reopened.trail.players[0].tickets, 9);

        // --- Part 2: Storage unavailable on Save & quit, then B advances before pagehide retry ---
        await triggerCrash(t);
        await a.evaluate(() => {
          window.__origSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function(k, v) {
            if (k === 'hs-trivia-v1') throw Error('quota');
            return window.__origSetItem.call(this, k, v);
          };
        });
        await activate(t, '#modal [data-act="crash-quit"]', true);
        await waitFor(t, s => s.scene === 'title', 4000, 'title after unavailable crash-quit');
        const unavailWarn = await a.locator('#scene-title .save-warn').allTextContents();
        assert.ok(unavailWarn.some(x => /not being saved|unavailable|could not save/i.test(x)), 'unavailable notice: ' + JSON.stringify(unavailWarn));

        // Restore storage in A, advance B to round 5, then hide A to exercise retry
        await a.evaluate(() => {
          if (window.__origSetItem) Storage.prototype.setItem = window.__origSetItem;
        });
        await b.evaluate(() => {
          const g = window.__game;
          g.setState({ trail: { phase: 'roll', roll: null, dests: [], round: 5, players: [{ node: 16, tickets: 11 }] } });
          g.act('roll', 1);
        });
        const round5Raw = await rawOf(b);
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        assert.equal(await rawOf(a), round5Raw, 'pagehide retry respects original expected group and preserves round 5');

        // --- Part 3: Newer-version save + known backup before Save & quit ---
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        await activate(t, '[data-act="continue-trail"]', true);
        await waitFor(t, s => s.scene === 'game' && s.trail?.round === 5, 4000, 'A adopts round 5 Beth');
        await triggerCrash(t);

        const futureBytes = ' {"v":2,"future":{"trip":"newer-v2","round":9}} ';
        const backupBytes = 'known-backup-sentinel-v1';
        await b.evaluate(([k, bk, fv, bv]) => {
          localStorage.setItem(bk, bv);
          localStorage.setItem(k, fv);
        }, [KEY, BAD_KEY, futureBytes, backupBytes]);

        await activate(t, '#modal [data-act="crash-quit"]', true);
        await waitFor(t, s => s.scene === 'title', 4000, 'title after newer-save crash-quit');
        const newerWarns = await a.locator('#scene-title .save-warn').allTextContents();
        assert.ok(newerWarns.some(x => /newer version/i.test(x)), 'newer-version notice visible: ' + JSON.stringify(newerWarns));
        assert.ok(newerWarns.some(x => /could not save/i.test(x)), 'recovery failure notice visible: ' + JSON.stringify(newerWarns));
        await t.shot('w1-b13-crash-newer', { wait: false });

        // Hide page to exercise retry -> both keys remain byte-identical
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        assert.equal(await rawOf(a), futureBytes, 'newer main key byte-identical after crash-quit and pagehide');
        assert.equal(await badOf(a), backupBytes, 'backup key byte-identical after crash-quit and pagehide');

        // Play still works in memory (start Quick 10 and answer a question)
        await activate(t, '[data-act="quick"]', true);
        await waitFor(t, s => s.scene === 'quiz' && s.question, 4000, 'Quick 10 works in memory');
        await a.evaluate(() => window.__game.act('answer', 0));
        await a.evaluate(() => {
          window.dispatchEvent(new Event('pagehide'));
          window.dispatchEvent(new Event('pageshow'));
        });
        assert.equal(await rawOf(a), futureBytes, 'newer main key byte-identical after in-memory play');
        assert.equal(await badOf(a), backupBytes, 'backup key byte-identical after in-memory play');

        // Reopen from same storage -> both keys still byte-identical and newer notice shown
        await a.reload();
        await a.waitForFunction(() => !!window.__game);
        assert.equal(await rawOf(a), futureBytes, 'newer main key byte-identical on reload');
        assert.equal(await badOf(a), backupBytes, 'backup key byte-identical on reload');
        assert.match(await a.locator('#scene-title .save-warn').textContent(), /newer version/i);
        t.log(JSON.stringify({
          conflictPreservedRound: reopened.trail.round,
          newerBytesIntact: true,
          backupBytesIntact: true,
        }));
      } finally {
        await b.close();
      }
    },
  },
];
