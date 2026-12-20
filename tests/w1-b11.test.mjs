import { readFileSync } from 'node:fs';
import { soloGame, moveTo, phase } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const claim = bank.find(q => q.id === 'hs-0477');
const entry = ({ id, question: text, category, answer, wrong, explanation, source, confidence }) =>
  ({ id, text, category, choices: [wrong[0], answer, ...wrong.slice(1)], correctIndex: 1, explanation, source, confidence });

async function prepare(t, width, scale, tips = true) {
  if (t.viewport === 'mobile') {
    await t.page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await t.game('backGuard', { android: true });
    await t.page.evaluate(() => {
      document.documentElement.style.setProperty('--sat', '28px');
      document.documentElement.style.setProperty('--sab', '24px');
    });
  }
  await soloGame(t, { seed: 297, target: 4, settings: { seenCoach: !tips, timer: 30, textScale: scale, motion: 'reduced', sound: false } });
  await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
  await moveTo(t, 4, 1, 5);
  await step(t);
  return (await step(t, 250)).question;
}

async function view(t) {
  const reading = await t.page.evaluate(() => {
    const r = s => document.querySelector(s)?.getBoundingClientRect();
    const card = r('.qcard'), timer = r('.timer'), host = r('#modal:not([hidden]) .sheet') || r('#scene-quiz');
    const edge = Math.min(card.bottom, host.bottom, r('.qcard + .mfoot')?.top ?? Infinity);
    const inside = el => el.top >= Math.max(timer?.bottom ?? card.top, host.top) - 1 && el.bottom <= edge + 1;
    const rows = [...document.querySelectorAll('.ans:not(.gone)')].map(el => el.getBoundingClientRect());
    const focused = document.activeElement.getBoundingClientRect();
    return { visible: rows.map(r => inside(r) && r.height >= 44 && r.width >= 44),
      digits: timer && timer.top >= host.top - 1 && timer.bottom <= edge && timer.top >= card.top,
      focused: inside(focused), focus: document.activeElement.dataset.key, y: rows.map(r => r.top),
      top: card.top, edge, scroll: document.querySelector('.qcard').scrollTop,
      verdict: !!r('.verdict') && inside(r('.verdict')) && (!r('.ansline') || inside(r('.ansline'))) };
  });
  t.log(JSON.stringify(reading));
  return reading;
}

export const tests = [
  {
    name: 'W1-B11 compare coached labels and keep the clock with the hint',
    initScript: controlledFrames,
    async run(t) {
      let before;
      for (const tips of [true, false]) {
        const q = await prepare(t, 390, 1, tips);
        t.equal([q.id, q.correctIndex], ['hs-0069', 1], 'natural short draw');
        const frame = await view(t);
        t.equal(await t.page.locator('.qcard .coach').count(), Number(tips), 'coaching state');
        t.expect(frame.scroll === 0 && frame.digits && frame.visible.length === 4 && frame.visible.every(Boolean), 'all four initially in view');
        t.equal(frame.y[0], frame.y[1], 'short pair');
        if (before) t.equal(frame.y, before, 'tips take no answer space');
        before = frame.y;
        for (let i = 0; i < 4; i++) await t.page.keyboard.press('Tab');
        const hint = await view(t);
        t.expect(hint.digits && hint.focused && hint.focus === 'lifeline:', 'focused bellhop and clock');
        await t.page.keyboard.press('f');
        const after = await view(t), s = await t.state();
        t.expect(after.digits && after.focused && /^ans[13]$/.test(after.focus), 'enabled letter in view');
        t.equal([s.question.timeLeft, s.question.removed, s.trail.players[0].tickets], [q.timeLeft, [0, 2], 3], 'one paid hint');
        await t.page.keyboard.press('b');
        await phase(t, 'feedback');
        const result = await view(t);
        t.expect(result.scroll === 0 && result.verdict, 'first receipt includes reward');
        const removed = await t.page.locator('.retired').innerText();
        t.expect([0, 2].every(i => removed.includes(q.choices[i])), 'both discarded choices available for review');
        await press(t, 'proceed');
        await phase(t, 'roll');
      }
    },
  },
  {
    name: 'W1-B11 enlarged claim leads with correction and keeps the source',
    initScript: controlledFrames,
    async run(t) {
      await prepare(t, 320, 1.3);
      await t.game('setState', { question: entry(claim) });
      const p = t.page;
      await p.locator('[data-act="lifeline"]').evaluate(b => b.scrollIntoView({ block: 'end' }));
      t.expect((await view(t)).digits, 'clock remains visible at the end');
      await p.keyboard.press('d');
      await phase(t, 'feedback');
      const result = await view(t);
      t.expect(result.verdict && result.scroll === 0 && /^proceed:/.test(result.focus), 'visible verdict, correction and focused exit');
      t.equal(await p.locator('.ansline strong').textContent(), claim.answer, 'correction');
      t.equal(await p.locator('.fb .expl').textContent(), claim.explanation, 'unabridged lesson');
      t.equal(await p.locator('.fb .claim').innerText(), 'Local claim', 'qualification with source');
      t.expect((await p.locator('.fb .src').textContent()).includes(claim.source), 'source');
      await p.keyboard.press('Shift+Tab');
      t.expect(await p.locator('.qcard').evaluate(el => el === document.activeElement), 'keyboard reaches the review');
    },
  },
  {
    name: 'W1-B11 one clear spin and a visible draw after a rapid stamp',
    initScript: controlledFrames,
    async run(t) {
      const p = t.page;
      await prepare(t, 320, 1.3);
      await press(t, 'answer', 1);
      await press(t, 'proceed');
      await phase(t, 'roll');
      await t.game('setState', { trail: { players: [{ stamps: ['History', 'Sports', 'People', 'Places & Landmarks'] }] } });
      await moveTo(t, 68, 1, 69);
      await phase(t, 'summit');
      const inspect = async count => {
        const result = await p.evaluate(() => {
          const root = document.querySelector('.summit'), warn = root.querySelector('.hint');
          const buttons = [...root.querySelectorAll('button')];
          const rect = b => b.getBoundingClientRect();
          const clear = buttons.every(el => {
            const r = rect(el);
            return r.width >= 44 && r.height >= 44 && [r.left + 7, r.right - 7].every(x =>
              [r.top + 7, r.bottom - 7].every(y => el.contains(document.elementFromPoint(x, y))));
          });
          const toast = document.querySelector('#toast.on .toast-k');
          return { clear, count: buttons.length, warning: warn.innerText, boxes: buttons.map(b => rect(b).toJSON()),
            quiet: !toast || getComputedStyle(toast).visibility === 'hidden', focus: document.activeElement.dataset.key };
        });
        t.log(JSON.stringify(result));
        t.expect(result.clear && result.quiet, 'separate action boxes and an uncovered warning');
        t.equal([result.count, result.focus], [count, 'proceed:'], 'draw has focus');
        t.expect(/up to one ticket/.test(result.warning), 'risk retained on redraw');
      };
      await inspect(2);
      const cat = (await t.state()).trail.pending.cat;
      await press(t, 'summit-redraw');
      await p.keyboard.press('s');
      await inspect(1);
      const q = (await t.state()).trail.pending;
      t.expect(cat !== q.cat && q.redraws === 1, 'exactly one change');
      await press(t, 'proceed');
      await phase(t, 'question');
      await p.setViewportSize({ width: 568, height: 320 });
      const clear = await p.evaluate(() => {
        const toast = document.querySelector('#toast.on');
        return !toast || getComputedStyle(toast).visibility === 'hidden' ||
          toast.getBoundingClientRect().right <= document.querySelector('.qcard').getBoundingClientRect().left;
      });
      t.expect(clear && (await view(t)).digits, 'clock and card clear after rotation');
    },
  },
  ...['quick', 'daily', 'era'].map(mode => ({
    name: 'W1-B11 scroll and review a long card in ' + mode,
    initScript: controlledFrames,
    async run(t) {
      await prepare(t, 320, 1.3);
      await t.game('newGame', { mode, seed: 243, era: 'gilded-spa', date: '2026-12-13' });
      const row = bank.find(q => q.id === 'hs-0564');
      await t.game('setState', { question: entry(row) });
      await t.page.locator('.ans').last().evaluate(b => b.scrollIntoView({ block: 'end' }));
      const frame = await view(t);
      t.expect(frame.digits && frame.visible[3], 'D fits with clock');
      await press(t, 'answer', 3);
      const review = await view(t);
      t.expect(review.verdict && review.focus === 'quiz-next:', 'first settled correction');
      t.equal(await t.page.locator('.fb .expl').textContent(), row.explanation, 'lesson');
      await press(t, 'quiz-next');
      t.equal((await t.state()).quiz.idx, 1, 'one advance');
    },
  })),
  {
    name: 'W1-B11 category badge clears timer, card top and feedback source on Trail cards',
    initScript: controlledFrames,
    async run(t) {
      const measure = () => t.page.evaluate(() => {
        const card = document.querySelector('#modal.dock .qcard');
        const r = s => card?.querySelector(s)?.getBoundingClientRect()?.toJSON() || null;
        const icoEl = card?.querySelector('.qhead .ico');
        const cs = icoEl ? getComputedStyle(icoEl) : null;
        return {
          hasArt: !!card?.classList.contains('has-art'),
          card: card?.getBoundingClientRect().toJSON() || null,
          timer: r('.timer'),
          fb: r('.fb'),
          src: r('.fb .src'),
          ico: icoEl?.getBoundingClientRect().toJSON() || null,
          icoMarginTop: cs ? parseFloat(cs.marginTop) : null,
          icoWidth: cs ? parseFloat(cs.width) : null,
        };
      });

      const q = await prepare(t, 390, 1, false);
      t.equal([q.id, q.correctIndex], ['hs-0069', 1], 'timed landmark draw');
      const open = await measure();
      t.log('open: ' + JSON.stringify(open));
      t.expect(open.hasArt && open.timer && open.ico, 'timed Trail card renders art, timer and badge');
      t.expect(open.icoMarginTop === 0, 'open badge has zero top margin');
      t.expect(open.ico.top >= open.card.top - 1, 'open badge stays inside card top');
      t.expect(open.ico.top >= open.timer.bottom - 1, 'open badge clears sticky timer');
      if (t.viewport === 'desktop') t.expect(open.icoWidth <= 28, 'desktop badge uses compact 26px size');

      await t.page.keyboard.press('f');
      const advised = await measure();
      t.log('advised: ' + JSON.stringify(advised));
      t.expect(advised.ico.top >= advised.timer.bottom - 1 && advised.ico.top >= advised.card.top - 1, 'badge clears timer after bellhop advice');
      await t.shot('w1-b16-open-timed', { wait: false });

      await t.page.keyboard.press('b');
      await phase(t, 'feedback');
      const award = await measure();
      t.log('award: ' + JSON.stringify(award));
      t.expect(award.hasArt && award.fb && award.src && award.ico, 'award feedback renders source and badge');
      t.expect(award.icoMarginTop === 0, 'award badge has zero top margin');
      t.expect(award.ico.top >= award.card.top - 1, 'award badge stays inside card top');
      t.expect(award.ico.top >= award.fb.bottom - 1, 'award badge sits below feedback box');
      t.expect(award.ico.top >= award.src.bottom - 1, 'award badge clears Source citation');
      await t.shot('w1-b16-settled-award', { wait: false });

      await press(t, 'proceed');
      await phase(t, 'roll');

      await soloGame(t, { seed: 297, target: 4, settings: { seenCoach: true, timer: 0, textScale: 1, motion: 'reduced', sound: false } });
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await step(t);
      await step(t, 250);
      await t.game('setState', { question: entry(claim) });
      const untimed = await measure();
      t.log('untimed: ' + JSON.stringify(untimed));
      t.expect(untimed.hasArt && !untimed.timer && untimed.ico, 'untimed Trail card renders art and badge');
      t.expect(untimed.icoMarginTop === 0 && untimed.ico.top >= untimed.card.top - 1, 'untimed badge stays inside card top');

      await t.page.keyboard.press('d');
      await phase(t, 'feedback');
      const miss = await measure();
      t.log('miss: ' + JSON.stringify(miss));
      t.expect(miss.hasArt && miss.fb && miss.src && miss.ico, 'miss feedback renders source and badge');
      t.expect(miss.ico.top >= miss.fb.bottom - 1 && miss.ico.top >= miss.src.bottom - 1, 'miss badge clears feedback and Source citation');
      await t.shot('w1-b16-settled-miss', { wait: false });
    },
  },
];

