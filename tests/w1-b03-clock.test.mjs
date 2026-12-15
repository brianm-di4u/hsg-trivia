import { soloGame } from './helpers.mjs';
import { controlledFrames, press, step, shot } from './w1-b03-frames.mjs';

async function sample(t, solo = false) {
  const v = await t.page.evaluate(solo => {
    const q = __game.getState().question;
    const root = document.querySelector(solo ? '#scene-quiz' : '#modal');
    const timer = root.querySelector('.timer'), bar = timer.querySelector('.bar');
    const sheet = root.querySelector('.sheet');
    const ref = key => document.querySelectorAll('#' + sheet.getAttribute(key));
    const refs = key => [ref(key).length, ref(key)[0]?.textContent];
    return { q, count: document.querySelectorAll('.timer').length, digits: timer.querySelector('.tnum').textContent,
      label: timer.ariaLabel, low: bar.classList.contains('low'), bar: bar.getBoundingClientRect().width,
      track: bar.parentElement.getBoundingClientRect().width, name: sheet && refs('aria-labelledby'),
      prompt: sheet && refs('aria-describedby'), scroll: sheet?.scrollTop, warnings: window.warnings.slice() };
  }, solo);
  const { q, count, digits, label, low, bar, track, name, prompt, ...rest } = v;
  const sec = Math.ceil(q.timeLeft);
  t.log(JSON.stringify([q.id, q.timeLeft, count, digits, label, low, bar, track, name, prompt, rest]));
  t.equal([count, digits, label, low], [1, sec + ' s', 'Time left: ' + sec + ' seconds', q.timeLeft < 5], 'one visible synchronized clock');
  t.expect(track > 0 && Math.abs(bar - track * q.timeLeft / q.timeMax) < 1, 'bar drawn at active time');
  if (!solo) {
    t.equal(name, [1, q.category], 'unique name');
    t.equal(prompt, [1, q.text], 'unique description');
  }
  return q;
}

export const tests = ['quick', 'era'].map(kind => ({
  name: 'W1-B03 countdown after leaving ' + kind,
  initScript: controlledFrames,
  async run(t) {
    const settings = { timer: 10, seenCoach: true, sound: kind === 'quick', motion: kind === 'quick' ? 'full' : 'reduced' };
    await t.page.evaluate(() => {
      window.warnings = [];
      new MutationObserver(records => {
        for (const record of records) for (const n of record.addedNodes) if (/seconds left|Time is up/.test(n.textContent)) warnings.push(n.textContent);
      }).observe(document.querySelector('#live'), { childList: true });
      advance();
    });
    await t.game('setState', { settings });
    await t.game('newGame', { mode: kind, seed: 11, era: 'frontier' });
    if (kind === 'era') { await press(t, 'answer', 0); await press(t, 'quiz-next'); }
    await press(t, 'quiz-quit');
    if (kind === 'era') await press(t, 'confirm-yes');
    let id;
    for (const timer of [10, 10, 20]) {
      await soloGame(t, { seed: 297, settings: { ...settings, timer } });
      await t.game('setState', { asked: [], trail: { players: [{ node: 4, tickets: 5 }] } });
      await t.game('act', 'roll', 1);
      await press(t, 'choose', 5);
      await t.game('act', 'finishAnim');
      const q = await sample(t);
      id ??= q.id;
      t.equal(q.id, id, 'fresh draw of same entry');
      if (timer === 20) await t.game('setState', { question: { timeLeft: 10 } });
      const start = await t.page.evaluate(() => warnings.length);
      for (let sec = 10; sec; sec--) {
        await step(t, 250);
        const before = await sample(t);
        if (sec === 5) {
          await press(t, 'lifeline');
          await t.page.evaluate(() => { document.querySelector('.sheet').scrollTop = 90; });
          await t.game('act', 'ui', 'menu');
          await step(t, 500);
          await t.game('act', 'ui', 'goto', 'help');
          await step(t, 500);
          await t.game('act', 'ui', 'back');
          await step(t, 0); // release frame, before charging active time
          const after = await sample(t);
          t.equal(after.timeLeft, before.timeLeft, 'advice, menu and Help preserve allowance');
          t.equal(after.removed.length, 2, 'advice applied');
          t.equal(await t.page.locator('.qcard.reveal').count(), 0, 'no replay');
          if (timer === 20) {
            t.log(await t.page.locator('.sheet').ariaSnapshot());
            await shot(t, kind + '-low');
          }
          await t.page.waitForFunction(n => warnings.length >= n, start + (timer === 20 ? 2 : 1), { timeout: 2000 });
        }
        await step(t, 500); await step(t, 250);
      }
      const end = await step(t, 500);
      t.equal([end.trail.phase, end.trail.players[0].answered, end.question.chosen], ['feedback', 1, -1], 'one timeout');
      await t.page.waitForFunction(() => warnings.at(-1) === 'Time is up.', null, { timeout: 2000 });
      t.equal(await t.page.evaluate(n => warnings.slice(n), start),
        [...(timer === 20 ? ['10 seconds left.'] : []), '5 seconds left.', 'Time is up.'], 'one warning per threshold per encounter');
    }
    await t.game('scene', 'title');
    await press(t, 'quick');
    await step(t, 500);
    await sample(t, true);
  },
}));
