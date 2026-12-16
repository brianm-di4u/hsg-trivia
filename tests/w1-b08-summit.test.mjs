import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { soloGame, moveTo, phase } from './helpers.mjs';

const key = 'hs-trivia-v1';
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const stamps = ['History', 'Entertainment', 'Sports', 'People'];
const win = async t => {
  await soloGame(t, { target: 4, seed: 297, settings: { motion: 'reduced' } });
  await t.game('setState', { trail: { round: 13, players: [{ stamps, tickets: 6 }] } });
  await moveTo(t, 68, 1, (await t.state()).board.tower);
  await t.game('act', 'continue');
  await phase(t, 'question');
  assert.equal((await stored(t.page)).trail.question.purpose, 'summit');
};
export const tests = [
  { name: 'A failed terminal retry cannot earn or clear across a different generation', node: true, run() {
    let raw = JSON.stringify({ v: 1, trailGeneration: 'old', trail: { turn: 0 } }), fail = true;
    const storage = { getItem: () => raw, setItem(k, v) { if (fail) throw Error('quota'); raw = v; } };
    const s = createSaveStore({ storage: () => storage });
    s.load();
    const end = { trail: null, asked: [], rng: 1, finish: { kind: 'trail', won: true, rounds: 13, target: 4, cats: { History: [1, 1] }, streak: 5 } };
    assert.equal(s.commitTrail(end).ok, false);
    fail = false;
    assert.equal(s.commitTrail(s.pending.trail.payload).ok, true);
    assert.equal(s.data.stats.games, 1);
    assert.equal(s.data.stats.fastest[4], 13);
    assert.ok(s.data.ach.streak5);
    assert.equal(s.data.trail, null);
    const before = raw;
    s.commitTrail(end);
    assert.equal(raw, before);
    s.reserveTrail(); s.commitTrail({ trail: { turn: 0 }, asked: [], rng: 1 });
    fail = true; s.commitTrail(end); fail = false;
    const other = createSaveStore({ storage: () => storage }); other.load(); other.reserveTrail();
    const next = raw;
    assert.equal(s.commitTrail(s.pending.trail.payload).reason, 'trail-conflict');
    assert.equal(raw, next);
  } },
  { name: 'Feedback already holds one finish through reload and a second Summit tab', async run(t) {
    await win(t);
    const b = await t.page.context().newPage();
    try {
      await b.goto(t.page.url());
      await b.locator('[data-act=continue-trail]').click();
      const before = await stored(t.page);
      await t.game('act', 'answer', 'correct');
      const done = await stored(t.page);
      assert.equal(done.stats.wins, 1);
      assert.equal(done.trail, null);
      assert.notEqual(done.trailGeneration, before.trailGeneration);
      assert.deepEqual(done.stats.cat[before.trail.question.category], [1, 1]);
      assert.equal(done.stats.fastest[4], 13);
      assert.ok(done.ach['first-summit']);
      const state = await t.state();
      assert.equal(state.trail.phase, 'feedback');
      assert.ok(state.trail.runId && state.trail.runId !== done.trailGeneration);
      assert.equal(JSON.stringify(done).includes(state.trail.runId), false);
      t.log(JSON.stringify({ before: before.trailGeneration, done, runId: state.trail.runId }));
      await t.shot('summit-paid', { wait: false });
      await t.page.reload();
      assert.equal(await t.page.locator('[data-act=continue-trail]').count(), 0);
      assert.deepEqual(await stored(t.page), done);
      await b.evaluate(() => window.__game.act('answer', 'correct'));
      assert.deepEqual(await stored(b), done);
      assert.ok(!await b.evaluate(() => window.__game.getState().trail.runId));
    } finally { await b.close(); }
  } },
  { name: 'An AI win and memory-only Summit visits cannot supply a human score', async run(t) {
    for (const mode of ['ai', 'newer', 'denied']) {
      await win(t);
      if (mode === 'ai') {
        // Keep a human at the table while the second traveler wins.
        await soloGame(t, { players: [{ kind: 'human' }, { kind: 'ai', level: 'hard' }], target: 4, settings: { motion: 'reduced' } });
        await t.game('setState', { trail: { players: [{ stamps }] } });
        await moveTo(t, 68, 1, (await t.state()).board.tower);
        await t.game('act', 'continue');
        await t.game('setState', { trail: { turn: 1, players: [{}, { stamps, node: 69 }] } });
      } else if (mode === 'newer') {
        await t.page.evaluate(k => { localStorage.setItem(k, '{"v":9}'); localStorage.setItem(k + '.bad', 'keep'); }, key);
      } else {
        await t.page.evaluate(() => { Storage.prototype.setItem = () => { throw Error('denied'); }; });
      }
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      const s = await t.state();
      assert.equal(s.scene, 'win');
      assert.ok(!s.trail.runId);
      const data = await stored(t.page);
      if (mode === 'ai') {
        assert.equal(data.stats.games, 1);
        assert.equal(data.stats.wins, 0);
        assert.equal(data.trail, null);
      } else {
        assert.match(await t.page.locator('#scene-win .save-warn').innerText(), /not being saved/);
        if (mode === 'newer') {
          assert.deepEqual(data, { v: 9 });
          assert.equal(await t.page.evaluate(k => localStorage.getItem(k + '.bad'), key), 'keep');
          await t.page.evaluate(() => localStorage.clear());
          await t.page.reload();
        }
      }
      t.log(JSON.stringify({ mode, wins: data.stats?.wins, phase: s.trail.phase, storage: s.storage }));
    }
  } },
  { name: 'A failed Summit write retries on page hide and Celebrate never counts again', async run(t) {
    await win(t);
    await t.page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k, v) {
        if (k === 'hs-trivia-v1') { Storage.prototype.setItem = set; throw Error('quota'); }
        return set.call(this, k, v);
      };
    });
    await t.game('act', 'answer', 'correct');
    assert.equal((await t.state()).storage, false);
    assert.equal((await stored(t.page)).stats.games, 0);
    await t.page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new Event('pageshow')); });
    const done = await stored(t.page);
    assert.equal(done.stats.wins, 1);
    assert.equal(done.stats.games, 1);
    assert.equal(done.trail, null);
    const id = (await t.state()).trail.runId;
    assert.ok(id);
    for (let n = 0; n < 2; n++) await t.game('act', 'continue');
    assert.equal((await t.state()).scene, 'win');
    assert.equal((await t.state()).trail.runId, id);
    assert.deepEqual(await stored(t.page), done);
    t.log(JSON.stringify({ id, stats: done.stats }));
  } }
];
