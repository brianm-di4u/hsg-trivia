import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';

const date = '2026-12-12';
const intent = { kind: 'quick', score: 2825, right: 10, total: 10, timer: 30, today: date, cats: { History: [10, 10] } };
function fixture() {
  let raw = null, fail = false;
  const storage = { getItem: () => raw, setItem(k, v) { if (fail) throw Error('full'); raw = v; } };
  return {
    tab() { const s = createSaveStore({ storage: () => storage }); s.load(); return s; },
    block(value) { fail = value; },
    read() { return JSON.parse(raw); }
  };
}
export const tests = [
  { name: 'The whole quiz retries once with original award date and raw pairs', node: true, run() {
    const f = fixture(), a = f.tab();
    f.block(true);
    assert.equal(a.commitQuiz(intent).ok, false);
    f.block(false);
    const r = a.commitQuiz({ ...intent, today: '2026-12-13', right: 0, score: 0, cats: { History: [0, 10] } });
    const { best, bestMeta, quizCat, stats, ach } = f.read();
    assert.equal(ach['perfect-ten'], date);
    assert.deepEqual(r.earned, ['perfect-ten']);
    assert.equal(best.quick, 2825);
    assert.deepEqual(bestMeta.quick, { right: 10, total: 10, timer: 30 });
    assert.deepEqual(quizCat, { History: [10, 20] });
    assert.deepEqual(stats.cat, {});
    assert.equal(a.pending.quiz.length, 0);
    const b = f.tab();
    b.commitQuiz({ ...intent, kind: 'era', era: 'modern' });
    assert.deepEqual(f.read().quizCat, { History: [20, 30] });
    assert.equal(f.read().ach['perfect-ten'], date);
  } },
  { name: 'A counted Daily can retry only with its own reservation, never a later tab’s', node: true, run() {
    for (const failure of ['start', 'finish']) {
      const f = fixture(), a = f.tab(), b = f.tab();
      const daily = { ...intent, kind: 'daily', date, right: 7, total: 7, marks: '1111111', score: 1400, cats: { History: [7, 7] } };
      f.block(failure === 'start');
      a.commitDailyStart(date);
      f.block(false);
      const r = b.commitDailyStart(date);
      assert.equal(r.reserved, failure === 'start');
      assert.equal(a.commitDailyStart(date).reserved, false);
      f.block(true); a.commitQuiz(daily); f.block(false);
      if (r.reserved) b.commitQuiz({ ...daily, right: 0, marks: '0000000', score: 0, cats: { History: [0, 7] } });
      a.commitQuiz(intent);
      const data = f.read(), right = failure === 'start' ? 0 : 7;
      assert.equal(data.daily.results[date].right, right);
      assert.deepEqual(data.quizCat.History, [10 + right, 17]);
    }
  } },
  { name: 'After a write fault the Record scope shows both finished quizzes and no practice', async run(t) {
    const play = (kind, correct, fail = false) => t.page.evaluate(({ kind, correct, fail }) => {
      const g = window.__game;
      g.setState({ settings: { timer: 0 } });
      g.newGame({ mode: kind, seed: 297, date: '2026-12-12' });
      const total = g.getState().quiz.total;
      for (let i = 0; i < total; i++) {
        g.act('answer', correct ? 'correct' : 'wrong');
        if (fail && i === total - 1) {
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function(k, v) {
            if (k === 'hs-trivia-v1') { Storage.prototype.setItem = set; throw Error('quota'); }
            return set.call(this, k, v);
          };
        }
        g.act('continue');
      }
      return { quiz: g.getState().quiz, data: JSON.parse(localStorage.getItem('hs-trivia-v1')) };
    }, { kind, correct, fail });
    const first = await play('quick', true, true);
    assert.ok(!first.data.ach['perfect-ten']);
    const second = await play('quick', false);
    assert.ok(second.data.ach['perfect-ten']);
    assert.equal(second.data.best.quick, first.quiz.score);
    assert.equal(second.data.bestMeta.quick.right, 10);
    const counts = data => Object.values(data.quizCat).reduce(([r, n], a) => [r + a[0], n + a[1]], [0, 0]);
    assert.deepEqual(counts(second.data), [10, 20]);
    await play('daily', false);
    const { quiz, data } = await play('daily', true);
    assert.equal(quiz.practice, true);
    assert.deepEqual(counts(data), [10, 27]);
    await t.page.reload();
    await t.page.locator('[data-act=goto][data-arg=record]').click();
    const scope = t.page.locator('[data-act=accuracy][data-arg=all]');
    const pairs = () => t.page.locator('.rec-cats .cat-v small').allTextContents();
    assert.ok((await pairs()).every(x => x.includes('no answers')));
    await scope.scrollIntoViewIfNeeded();
    if (t.viewport === 'mobile') await scope.tap(); else await scope.press('Enter');
    assert.equal(await scope.getAttribute('aria-pressed'), 'true');
    for (const [cat, a] of Object.entries(data.quizCat)) {
      const row = t.page.locator('.rec-cats li').filter({ hasText: cat });
      assert.ok((await row.innerText()).includes(a.join('/')));
    }
    t.log(JSON.stringify({ first: first.quiz.results, second: second.quiz.results, quizCat: data.quizCat, best: data.best, award: data.ach }));
    await t.shot('quiz-accuracy', { wait: false });
  } }
];
