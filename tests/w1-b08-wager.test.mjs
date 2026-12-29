import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRng } from '../src/js/util.js';
import { soloGame, moveTo, phase } from './helpers.mjs';

const key = 'hs-trivia-v1';
async function resume(t) {
  await t.page.reload();
  await t.page.locator('[data-act=continue-trail]').click();
  return t.state();
}
const account = s => s.trail.players[0];
const saved = t => t.page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const button = (t, n) => t.page.locator('[data-act=wager][data-arg="' + n + '"]');
async function stake(t, n) {
  assert.ok(await button(t, n).isEnabled());
  if (t.viewport === 'mobile') await button(t, n).tap();
  else await t.page.keyboard.press(n > 5 ? 'a' : String(n));
  assert.equal((await phase(t, 'question')).question.wager, n);
}
async function attempt(t) {
  const hint = t.page.locator('[data-act=lifeline]:visible');
  await hint.scrollIntoViewIfNeeded();
  const box = await hint.boundingBox();
  if (t.viewport === 'mobile') await t.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await t.page.keyboard.press('f');
  for (const value of [true, false]) {
    await t.page.evaluate(v => { window.shoulder = v; }, value);
    await t.page.waitForFunction(v => window.sampled === v, value);
  }
  return t.state();
}
export const tests = [
  { name: 'Post Time settles funded hints, legacy debt and AI reserves', node: true, async run(t) {
    const globals = { window: {}, QUESTIONS: JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))),
      TIMELINE: JSON.parse(readFileSync(new URL('../data/timeline-lite.json', import.meta.url))) };
    const previous = Object.fromEntries(Object.keys(globals).map(k => [k, globalThis[k]]));
    Object.assign(globalThis, globals);
    try {
      const game = await import('../src/js/game.js');
      const { G } = game;
      const setup = (tickets, wager, difficulty, level) => {
        G.rng = makeRng(297);
        G.state = { scene: 'game', settings: { timer: 0 }, asked: [] };
        game.newTrail({ players: [{ kind: 'human' }] });
        Object.assign(game.cur(), { tickets, node: 23 });
        Object.assign(G.state.trail, { phase: 'wager', pending: {} });
        game.setWager(wager);
        G.state.question.difficulty = difficulty;
        if (level) Object.assign(game.cur(), { level, kind: 'ai' });
      };
      const rows = [];
      for (const [tickets, wager, difficulty, choice, expected] of [
        [3, 3, 'easy', 'wrong', 0], [5, 5, 'hard', 'timeout', 0], [5, 3, 'hard', 'correct', 9],
        [5, 3, 'easy', 'correct', 6], [5, 3, 'easy', 'wrong', 0], [3, 1, 'hard', 'correct', 3],
        [3, 1, 'easy', 'wrong', 0], [5, 0, 'easy', 'correct', 3], [5, 0, 'hard', 'timeout', 3]
      ]) {
        setup(tickets, wager, difficulty);
        const bought = game.lifeline();
        assert.equal(game.lifeline(), false);
        const removed = G.state.question.removed;
        assert.ok(!removed.includes(G.state.question.correctIndex));
        game.answer(choice); assert.equal(game.answer(choice), false);
        rows.push([tickets, wager, difficulty, choice, bought, removed.length, game.cur().tickets, expected]);
      }
      t.log(JSON.stringify(rows));
      for (const [tickets, wager, , , bought, removed, actual, expected] of rows) {
        assert.equal(bought, tickets - wager >= 2);
        assert.equal(removed, bought ? 2 : 0);
        assert.equal(actual, expected);
      }
      setup(3, 3, 'hard'); game.cur().tickets = 1; G.state.question.removed = [0, 1];
      game.answer('timeout'); assert.equal(game.cur().tickets, 0);
      for (const [level, tickets, buy] of [['medium', 6, false], ['medium', 9, true], ['hard', 3, false], ['hard', 5, false]]) {
        setup(tickets, 3, 'hard', level);
        game.aiMaybe(); game.skipBeat();
        const removed = G.state.question.removed.length;
        game.stopAI();
        t.log(JSON.stringify({ level, tickets, removed }));
        assert.equal(removed, buy ? 2 : 0);
        if (buy) assert.equal(game.cur().tickets - 3, 4);
      }
    } finally { for (const [k, v] of Object.entries(previous)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
  } },
  { name: 'Stake and advice across two Post Time stops, reload, controller and free Express',
    initScript: () => {
      window.shoulder = false;
      navigator.getGamepads = () => {
        window.sampled = window.shoulder;
        return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 4 && window.shoulder })) }];
      };
    },
    async run(t) {
      for (const [tickets, wager] of [[3, 3], [5, 3], [3, 1], [5, 5], [8, 8], [40, 40]]) {
        await soloGame(t, { target: tickets > 5 ? 8 : 4, seed: 297, settings: { motion: 'reduced', seenCoach: true } });
        await t.game('setState', { trail: { players: [{ tickets, stamps: ['History'], lap: 3 }] } });
        await moveTo(t, 22, 1, 23);
        await stake(t, wager);
        const free = tickets - wager, card = await t.page.locator('#modal').innerText();
        assert.ok(card.includes(free + ' free'), card);
        assert.equal(await t.page.locator('[data-act=lifeline]:visible').isEnabled(), free >= 2);
        const coins = s => s.audio.log.filter(c => c.name === 'coin').length;
        const before = coins(await t.state());
        const s = await attempt(t);
        if (!free) assert.equal(coins(s), before);
        assert.equal(account(s).tickets, wager);
        assert.equal(s.question.removed.length, free === 2 ? 2 : 0);
        if (tickets === 3) await t.shot('post-time-' + wager, { wait: false });
        const loaded = await resume(t);
        assert.equal(account(loaded).tickets, wager);
        assert.deepEqual(loaded.question.removed, s.question.removed);
        await t.game('act', 'answer', tickets > 5 ? 'timeout' : 'wrong');
        assert.equal(account(await t.state()).tickets, 0);
        assert.equal((await saved(t)).trail.players[0].tickets, 0);
        await t.game('act', 'continue');
        assert.equal(account(await resume(t)).tickets, 0);
        await moveTo(t, 23, 3, 26);
        const hp = await phase(t, 'question');
        assert.deepEqual([hp.question.purpose, hp.question.wager, hp.question.housePurse], ['wager', 0, true]);
        assert.equal(await button(t, 0).count(), 0);
        const hpReload = await resume(t);
        assert.deepEqual([hpReload.question.id, hpReload.question.wager, hpReload.question.housePurse, account(hpReload).tickets], [hp.question.id, 0, true, 0]);
        await t.game('act', 'answer', 'wrong');
        assert.equal(account(await t.state()).tickets, 0);
        await t.game('act', 'continue');
        const offers = [];
        for (let rides = 3; rides > 0; rides--) {
          const offer = t.page.locator('[data-act=express]:visible');
          const label = await offer.innerText();
          offers.push(label);
          assert.ok(label.includes(rides + ' left'));
          await offer.click();
          await t.game('act', 'finishAnim');
          const trip = await phase(t, 'question');
          assert.equal(trip.question.purpose, 'expressLandmark');
          assert.equal(account(trip).lap, rides - 1);
          assert.equal(account(trip).tickets, 0);
          await t.game('act', 'answer', 'wrong'); await t.game('act', 'continue');
        }
        assert.match(await t.page.locator('[data-act=express]:visible').innerText(), /6 tickets/);
        t.log(JSON.stringify({ tickets, wager, free, removed: s.question.removed, offers, balance: account(await t.state()).tickets }));
      }
    }
  },
  { name: 'Continue repairs negative tickets and limits a legacy hinted loss without losing stamps', async run(t) {
    for (const tickets of [-2, 1]) {
      await soloGame(t, { seed: 297, settings: { motion: 'reduced' } });
      if (tickets === 1) { await moveTo(t, 22, 1, 23); await stake(t, 3); }
      const v = await saved(t);
      Object.assign(v.trail.players[0], { stamps: ['History'], lap: 2, tickets });
      if (tickets === 1) v.trail.question.removed = [0, 1, 2, 3].filter(i => i !== v.trail.question.correctIndex).slice(0, 2);
      await t.page.evaluate(([k, x]) => localStorage.setItem(k, JSON.stringify(x)), [key, v]);
      await t.page.reload();
      if (tickets < 0) assert.match(await t.page.locator('#scene-title .save-warn').innerText(), /ticket/);
      await t.page.locator('[data-act=continue-trail]').click();
      if (tickets === 1) { await t.game('act', 'answer', 'wrong'); await t.game('act', 'continue'); }
      const p = account(await t.state());
      assert.deepEqual([p.tickets, p.stamps, p.lap], [0, ['History'], 2]);
      await moveTo(t, 23, 3, 26);
      const hp = await phase(t, 'question');
      assert.deepEqual([hp.question.purpose, hp.question.wager, hp.question.housePurse], ['wager', 0, true]);
      const hpReload = await resume(t);
      assert.deepEqual([hpReload.question.id, hpReload.question.wager, hpReload.question.housePurse], [hp.question.id, 0, true]);
      assert.equal((await saved(t)).trail.players[0].tickets, 0);
      t.log(JSON.stringify({ tickets, p, stake: hpReload.question.wager, housePurse: hpReload.question.housePurse }));
    }
  } }
];
