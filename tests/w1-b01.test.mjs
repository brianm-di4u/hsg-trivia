// W1-S2-12. Use the shipped UI and audited bank, including after the last hard card.
import { readFileSync } from 'node:fs';
import { makeRng } from '../src/js/util.js';
import { soloGame, phase, moveTo, landOn, waitFor } from './helpers.mjs';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const categories = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment',
  'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const stamps = categories.slice(0, 4);
const hard = cat => bank.filter(q => q.difficulty === 'hard' && q.category === cat).map(q => q.id);
const press = (t, act, arg) => {
  const button = t.page.locator('[data-act="' + act + '"]' + (arg == null ? '' : '[data-arg="' + arg + '"]') + ':visible').first();
  return t.viewport === 'mobile' ? button.tap({ timeout: 4000 }) : button.click({ timeout: 4000 });
};
const guardClear = t => waitFor(t, s => s.ui.keyGuard === 0, 3000, 'a fresh press');
const shot = (t, name) => t.shot('w1b01-' + name, { wait: false });

function observer() {
  window.inputs = [];
  for (const ev of ['focusin', 'click', 'keydown', 'keyup', 'pointerdown']) {
    document.addEventListener(ev, e => {
      const s = window.__game?.getState();
      window.inputs.push([e.type, e.key || e.pointerType, !!e.repeat, s?.trail?.phase, s?.ui.focus]);
    }, true);
  }
  window.padButton = -1;
  navigator.getGamepads = () => {
    window.readButton = window.padButton;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.padButton })) }];
  };
}
async function pad(t, button) {
  for (const i of [button, -1]) {
    await t.page.evaluate(x => { window.padButton = x; }, i);
    await t.page.waitForFunction(x => window.readButton === x, i, { timeout: 4000 });
  }
}

async function inspect(t, step, expected) {
  const s = await t.state(), p = s.trail?.players[0];
  const trace = await t.page.evaluate(() => {
    const el = document.activeElement, r = el.getBoundingClientRect();
    const bounds = el.closest('.sheet, #panel')?.getBoundingClientRect();
    return { key: el.dataset.key, rect: [r.x, r.y, r.width, r.height].map(Math.round),
      visible: !el.disabled && r.width >= 44 && r.height >= 44 && r.top >= (bounds?.top || 0) - 1 &&
        r.bottom <= (bounds?.bottom || innerHeight) + 1 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === el,
      scroll: el.closest('.sheet, #panel')?.scrollTop, inputs: window.inputs.splice(0) };
  });
  t.log(JSON.stringify({ step, phase: s.trail?.phase, modal: s.ui.modal, round: s.trail?.round, actor: s.trail?.turn,
    node: p?.node, tickets: p?.tickets, stamps: p?.stamps.length, q: s.question?.id, removed: s.question?.removed,
    left: s.question?.timeLeft, cues: s.audio.log.slice(-4).map(x => x.name), ...trace }));
  if (expected) {
    t.expect(trace.visible, step + ' visible enabled control');
    t.expect(expected.test(trace.key), step + ' focused ' + trace.key);
  }
  return s;
}

// Choose a deterministic spin before the legal move, without injecting a question or changing a category.
function spinSeed(category, redraw) {
  for (let seed = 1; seed < 1000; seed++) {
    const rng = makeRng(seed), first = categories[rng.int(8)];
    if ((redraw ? categories.filter(c => c !== first)[rng.int(7)] : first) === category) return seed;
  }
  throw new Error('no seed for ' + category);
}
async function tower(t, tickets, asked = [], category = 'History', redraw = false, viaUI = false) {
  await t.game('setState', { asked, question: null, trail: { round: 2, turn: 0, phase: 'roll', pending: null,
    players: [{ node: 68, stamps, tickets }] } });
  await t.game('act', 'roll', 1);
  await t.seed(spinSeed(category, redraw));
  if (viaUI) await press(t, 'choose', 69);
  else { await t.game('act', 'choose', 69); await t.game('act', 'finishAnim'); }
  const s = await phase(t, 'summit');
  t.equal(s.trail.winner, null, 'arrival alone never wins');
  const warning = await t.page.locator('.summit').innerText();
  t.expect(/hard/i.test(warning) && /trailhead/i.test(warning) && /up to (one|1) ticket/i.test(warning), 'vane describes risk');
  if (redraw) {
    await press(t, 'summit-redraw');
    await t.page.keyboard.press('s');
    const current = (await t.state()).trail.pending;
    t.expect(current.redraws === 1 && current.cat !== s.trail.pending.cat, 'one different category');
    t.expect(/up to (one|1) ticket/i.test(await t.page.locator('.summit').innerText()), 'risk still visible after redraw');
  }
  t.equal((await t.state()).trail.pending.cat, category, 'chosen category');
}
async function verifyCard(t, cat, retained) {
  const s = await phase(t, 'question'), q = s.question;
  const row = bank.find(x => x.id === q.id);
  t.equal([q.category, q.difficulty, row.category, row.difficulty], [cat, 'hard', cat, 'hard'], 'hard ' + cat);
  t.equal(s.asked, [...retained, q.id], 'retain other histories, recycle only exhausted hard ' + cat);
  return q;
}
async function checkMiss(t, balance) {
  const s = await phase(t, 'feedback'), loss = Math.min(1, balance);
  const text = await t.page.locator('#modal .outcome').innerText();
  t.equal(s.trail.players[0].tickets, balance - loss, 'actual debit');
  t.expect((loss ? /−1 ticket/ : /no ticket lost/i).test(text) && s.trail.log[0].includes(text), 'ledger and receipt agree: ' + text);
  return text;
}
function account(t, s, balance = 5) {
  const p = s.trail.players[0];
  t.equal([s.trail.round, s.trail.turn, p.node, p.tickets, p.stamps], [3, 0, 6, balance, stamps], 'returned once with passport intact');
}

export const tests = [
  {
    name: 'W1-B01 Summit hard decks and a single redraw retain unrelated IDs',
    async run(t) {
      await soloGame(t, { target: 4, settings: { motion: 'reduced', seenCoach: true } });
      for (const cat of categories) for (const redraw of [false, true]) {
        const unrelated = [bank.find(q => q.category !== cat).id, bank.find(q => q.category === cat && q.difficulty === 'easy').id];
        const levels = cat === 'History' ? ['fresh', 'hard', 'both'] : ['hard'];
        for (const level of levels) {
          const retained = level === 'both' ? unrelated.concat(bank.filter(q => q.category === cat && q.difficulty === 'medium').map(q => q.id)) : unrelated;
          const seen = level === 'fresh' ? retained : retained.concat(hard(cat));
          await tower(t, 4, seen, cat, redraw);
          if (cat === 'History' && redraw && level === 'both') await shot(t, 'redraw');
          await t.game('act', 'continue');
          const q = await verifyCard(t, cat, retained);
          t.expect(await t.game('act', 'lifeline'), 'four tickets buy the hint');
          await t.game('act', 'answer', 'wrong');
          const receipt = await checkMiss(t, 0);
          await t.game('act', 'continue');
          await t.game('act', 'finishAnim');
          account(t, await phase(t, 'roll'), 0);
          t.log(JSON.stringify({ cat, redraw, level, count: seen.length, retained: retained.length, id: q.id, tier: q.difficulty, receipt }));
        }
      }
    },
  },
  {
    name: 'W1-B01 Summit warning, missed or expired card and trailhead receipt',
    initScript: observer,
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      await soloGame(t, { target: 4, settings: { motion: 'reduced', timer: 30, seenCoach: true } });
      for (const [tickets, used, hint, timeout] of [[0, false], [0, true], [1, false], [4, true, true, true], [6, true], [6, false, true]]) {
        await tower(t, tickets, used ? hard('History') : [], 'History', false, true);
        const sample = (tickets === 0 || tickets === 6) && used || tickets === 1;
        if (sample) await shot(t, 'vane-' + tickets);
        await press(t, 'proceed');
        const q = await verifyCard(t, 'History', []);
        if (hint) await press(t, 'lifeline');
        const wrong = (await t.state()).question;
        if (timeout) await t.game('act', 'answer', 'timeout');
        else await press(t, 'answer', wrong.choices.findIndex((_, i) => i !== q.correctIndex && !wrong.removed.includes(i)));
        const balance = tickets - (hint ? 4 : 0);
        await checkMiss(t, balance);
        t.expect(await t.page.evaluate(() => {
          const r = document.querySelector('#modal .ansline').getBoundingClientRect();
          return document.querySelector('#modal .outcome').getBoundingClientRect().top >= document.querySelector('.sheet').getBoundingClientRect().top - 1 &&
            r.bottom <= document.querySelector('#modal .mfoot').getBoundingClientRect().top + 1;
        }), 'actual charge and correction visible together before scrolling');
        await inspect(t, 'miss from ' + tickets + ' hint ' + !!hint, /^proceed:/);
        if (sample) await shot(t, 'miss-' + tickets);
        await press(t, 'proceed');
        account(t, await phase(t, 'roll'), Math.max(0, balance - 1));
        t.expect(/8 (movement )?points/.test(await t.page.locator('#panel .objective').innerText()), 'eight points from trailhead');
        await press(t, 'roll');
        account(t, await phase(t, 'choose'), Math.max(0, balance - 1));
      }
    },
  },
  ...['full', 'reduced'].map(motion => ({
    name: 'W1-B01 Summit automatic and deliberate controls, ' + motion,
    initScript: observer,
    async run(t) {
      await soloGame(t, { target: 4, settings: { motion, seenCoach: true, sound: true } });
      const mobile = t.viewport === 'mobile';
      for (const input of ['Space', 'roll', 'r', 'pad', 'Tab', 'during']) {
        await tower(t, 6, [], 'History', false, true);
        await press(t, 'proceed');
        const q = await verifyCard(t, 'History', []);
        await press(t, 'answer', q.correctIndex === 2 ? 1 : 2);
        await checkMiss(t, 6);
        if (input === 'Tab') await t.waitForStable();
        if (input === 'during') {
          // Select the tool deliberately before traversal can settle, even under heavy load.
          await t.page.evaluate(() => {
            document.querySelector('#modal [data-act=proceed]').click();
            document.querySelector('#panel [data-act=passport]').focus();
          });
        } else if (input === 'r') {
          await guardClear(t);
          await t.page.keyboard.down('Enter');
        } else await press(t, 'proceed');
        await inspect(t, input + ' after Continue');
        await phase(t, 'roll');
        if (input === 'r') {
          await guardClear(t);
          await t.page.keyboard.down('Enter');
          await t.page.keyboard.up('Enter');
          t.equal((await t.state()).trail.phase, 'roll', 'held Continue cannot roll');
        }
        const before = await inspect(t, input + ' landed', input === 'during' ? /^passport:/ : /^roll:/);
        account(t, before);
        if (input === 'Space') await shot(t, 'roll-' + motion);
        const gauges = s => s.audio.log.filter(c => c.name === 'gauge').length;
        const count = gauges(before);
        await guardClear(t);
        if (input === 'Tab' || input === 'during') {
          if (input === 'Tab') {
            if (mobile) await pad(t, 13);
            else await t.page.keyboard.press('Tab');
          }
          await inspect(t, 'deliberate tool', /^passport:/);
          await t.page.keyboard.press('Space');
          const open = await inspect(t, 'inspection', /^close-modal:/);
          t.equal(open.ui.modal, 'passport', 'Passport still opens');
          account(t, open);
          t.equal(open.audio.log.at(-1)?.name, 'page', 'page cue');
          if (input === 'Tab') await shot(t, 'inspection-' + motion);
          if (open.ui.modal !== 'passport') continue;
          await press(t, 'close-modal');
          account(t, await inspect(t, 'return to caller', /^passport:/));
          await t.page.keyboard.press('Shift+Tab');
          await inspect(t, 'deliberate Roll', /^roll:/);
          await guardClear(t);
        }
        if (input === 'roll') await press(t, 'roll');
        else if (input === 'pad') await pad(t, 0);
        else {
          const key = input === 'r' ? 'r' : 'Space';
          await t.page.keyboard.down(key);
          await t.page.keyboard.down(key);
          await t.page.keyboard.up(key);
        }
        const s = await inspect(t, input + ' action', /^dest\d+$/);
        t.expect(s.trail.phase === 'choose' && s.trail.dests.length > 0 && !s.trail.rerolled && !s.ui.modal, input + ' rolls once without selecting');
        account(t, s);
        // The sound log is bounded, compare its tail when the oldest events have been trimmed.
        t.equal(s.audio.log.at(-1)?.name, 'gauge', 'roll cue');
        if (s.audio.log.length < 40) t.equal(gauges(s), count + 1, 'one gauge');
        if (input === 'Space') await shot(t, 'choices-' + motion);
        if (s.ui.modal) await t.page.keyboard.press('Escape');
      }
    },
  })),
  {
    name: 'W1-B01 Quapaw advice hands focus to an enabled answer and inspection restores the caller',
    initScript: observer,
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      for (const how of ['button', 'f', 'pad', 'direct']) {
        await soloGame(t, { seed: 297, target: 4, settings: { timer: 30, seenCoach: true, motion: how === 'button' ? 'full' : 'reduced' } });
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
        const before = await moveTo(t, 4, 1, 5);
        t.equal([before.question.id, before.question.correctIndex], ['hs-0069', 1], 'landmark fixture');
        if (how !== 'direct') {
          if (how === 'button') await press(t, 'lifeline');
          if (how === 'f') await t.page.keyboard.press('f');
          if (how === 'pad') await pad(t, 4);
          const s = await inspect(t, how + ' hint', /^ans[13]$/);
          t.equal([s.question.removed, s.trail.players[0].tickets], [[0, 2], 3], 'one purchase');
          t.expect(s.question.timeMax === 30 && s.question.timeLeft > 0 && s.question.timeLeft <= before.question.timeLeft, 'same running allowance');
          if (how === 'button') await shot(t, 'advice');
          if (how === 'pad') { await pad(t, 15); await inspect(t, 'D-pad to next answer', /^ans3$/); }
        }
        await t.page.keyboard.press('b');
        await phase(t, 'feedback');
        await press(t, 'proceed');
        const after = await phase(t, 'roll'), p = after.trail.players[0];
        t.equal([after.trail.round, p.node, p.tickets, p.stamps.length], [2, 5, how === 'direct' ? 7 : 5, 1], 'Quapaw result');
        await press(t, 'passport');
        await inspect(t, 'passport', /^close-modal:/);
        if (how === 'button') await shot(t, 'passport');
        await press(t, 'close-modal');
        const back = await inspect(t, 'closed', /^passport:/);
        t.equal(back.trail, after.trail, 'inspection preserves trip');
      }
    },
  },
  {
    name: 'W1-B01 route preview, visible focus and commitment agree',
    initScript: observer,
    async run(t) {
      await soloGame(t, { settings: { motion: 'reduced', seenCoach: true } });
      for (const how of ['keys', 'pad', 'button', 'last']) {
        await t.game('setState', { question: null, trail: { phase: 'roll', players: [{ node: 0 }] } });
        await t.game('act', 'roll', how === 'last' ? 6 : 1);
        const choices = (await t.state()).trail.dests;
        if (how !== 'last') t.equal(choices.slice(0, 2), [57, 21], 'Arlington Lawn');
        const id = how === 'last' ? choices.at(-1) : 21;
        if (how === 'button') await press(t, 'choose', id);
        else {
          if (how === 'pad') await pad(t, 15);
          else {
            await t.page.locator('.dest').first().focus();
            for (let i = 0; i < choices.indexOf(id); i++) await t.page.keyboard.press('ArrowRight');
          }
          const s = await inspect(t, how + ' route', new RegExp('^dest' + id + '$'));
          t.equal(choices[s.trail.sel], id, 'preview');
          t.equal(await t.page.locator('.dest.sel[aria-current=true]').getAttribute('data-arg'), String(id), 'current row');
          if (how === 'keys') await shot(t, 'route');
          await guardClear(t);
          if (how === 'pad') await pad(t, 0); else await t.page.keyboard.press('Enter');
        }
        await t.game('act', 'finishAnim');
        t.equal((await t.state()).trail.players[0].node, id, 'arrival ' + how);
      }
    },
  },
  {
    name: 'W1-B01 solo launch cannot confirm Q1 and all wager chips are traversable',
    initScript: observer,
    async run(t) {
      await t.seed(297);
      await t.page.locator('[data-act=quick]').focus();
      await t.page.keyboard.press('Enter');
      await t.page.keyboard.press('Enter');
      t.equal((await t.state()).question.chosen, null, 'second launch key cannot answer');
      await t.page.keyboard.press('b');
      t.equal((await t.state()).question.chosen, 1, 'intentional letter works');
      await soloGame(t, { target: 8, settings: { motion: 'reduced', seenCoach: true } });
      await t.game('setState', { trail: { players: [{ tickets: 44 }] } });
      await landOn(t, (await t.state()).board.types.indexOf('wager'));
      const keys = await t.page.locator('[data-act=wager]:enabled').evaluateAll(xs => xs.map(x => x.dataset.key));
      for (const method of ['arrow', 'pad']) {
        const seen = new Set();
        for (let i = 0; i < keys.length; i++) {
          if (method === 'pad') await pad(t, 15); else await t.page.keyboard.press('ArrowRight');
          const s = await inspect(t, method + ' chip', /^wager:/);
          seen.add(s.ui.focus);
        }
        t.equal([...seen].sort(), keys.sort(), method + ' visits every wager');
      }
      await pad(t, 0);
      t.equal((await t.state()).question?.wager, 2, 'pad commits highlighted wager');
    },
  },
];
