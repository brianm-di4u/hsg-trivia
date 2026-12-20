// W3-B02 (W5-P-N02 / w5p-daily-date-offer):
// An overnight practice offer on Title never consumes a fresh counted Daily date.
// Covers idle rollover (keyboard Enter/Space & mobile touch), hidden-tab return rollover,
// separate overnight counted Daily quiz (result, copy text, mock parent hsg-scores-v1 share),
// and storage-denied visit-lock preservation across midnight.
import assert from 'node:assert/strict';
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const DAY1 = '2026-12-12';
const DAY2 = '2026-12-13';
const DAY3 = '2026-12-14';
const CHANNEL = 'hsg-scores-v1';
const GAME = 'trivia';

const readSave = (page) => page.evaluate((k) => {
  const raw = localStorage.getItem(k);
  return raw ? JSON.parse(raw) : null;
}, SAVE_KEY);

const setDate = (frame, d) => frame.evaluate((day) => { window.__TEST_DATE__ = day; }, d);

async function setVisibility(page, state) {
  await page.evaluate((vis) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => vis === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

async function inspectDailyButton(frame) {
  return frame.evaluate(() => {
    const b = document.querySelector('#scene-title [data-act="daily"]');
    const ae = document.activeElement;
    const r = b ? b.getBoundingClientRect() : null;
    const st = window.__game.getState();
    return {
      scene: st.scene,
      dailyOffer: st.ui?.dailyOffer ?? null,
      text: b ? b.innerText.replace(/\s+/g, ' ').trim() : null,
      dataDate: b ? b.getAttribute('data-daily-date') : null,
      dataPractice: b ? b.getAttribute('data-daily-practice') : null,
      focused: !!b && ae === b,
      activeKey: ae?.dataset?.key || ae?.id || ae?.tagName || null,
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), inView: r.top >= 0 && r.bottom <= window.innerHeight + 1 } : null,
      live: document.querySelector('#live')?.textContent?.trim() || '',
    };
  });
}

async function activateDaily(t, key = 'Enter') {
  const loc = t.page.locator('#scene-title [data-act="daily"]');
  await loc.scrollIntoViewIfNeeded();
  if (t.viewport === 'mobile') {
    await loc.tap();
  } else {
    await loc.focus();
    await t.page.keyboard.press(key);
  }
}

async function mountHostedFrame(page, id = 'w3b02-portal') {
  const targetUrl = page.url();
  await page.evaluate(({ id, targetUrl }) => {
    window.__hostSent = window.__hostSent || {};
    window.__hostSent[id] = [];
    document.getElementById(id)?.remove();
    const iframe = document.createElement('iframe');
    iframe.id = id;
    iframe.dataset.hostSlot = '1';
    iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483640;background:#000';
    if (!window.__hostListenerAdded) {
      window.__hostListenerAdded = true;
      window.addEventListener('message', (e) => {
        for (const el of document.querySelectorAll('iframe[data-host-slot]')) {
          if (e.source === el.contentWindow) window.__hostSent[el.id].push(e.data);
        }
      });
    }
    iframe.src = targetUrl;
    document.body.appendChild(iframe);
  }, { id, targetUrl });
  const frame = await (await page.waitForSelector('#' + id)).contentFrame();
  await frame.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
  const send = async (data) => {
    await page.evaluate(({ id, data }) => {
      document.getElementById(id).contentWindow.postMessage(data, location.origin);
    }, { id, data });
    await page.waitForTimeout(80);
  };
  const msgs = (type = null) => page.evaluate(({ id, type }) => {
    const all = window.__hostSent[id] || [];
    return type ? all.filter((m) => m?.type === type) : all;
  }, { id, type });
  return { frame, send, msgs, id };
}

function seedSpentDay(day, mode = 'done') {
  const fn = () => {};
  const payload = mode === 'done'
    ? {
        v: 1,
        settings: { timer: 30, motion: 'reduced', seenCoach: true },
        daily: {
          last: day,
          streak: 1,
          started: { [day]: true },
          claims: { [day]: 'seed-claim-1' },
          results: { [day]: { score: 850, right: 5, marks: '1110110' } },
        },
      }
    : {
        v: 1,
        settings: { timer: 30, motion: 'reduced', seenCoach: true },
        daily: {
          last: null,
          streak: 0,
          started: { [day]: true },
          claims: { [day]: 'seed-claim-2' },
          results: {},
        },
      };
  fn.toString = () => `() => {
    window.__TEST_DATE__ = ${JSON.stringify(day)};
    if (!sessionStorage.getItem('w3b02_seeded')) {
      sessionStorage.setItem('w3b02_seeded', '1');
      localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify(payload))});
    }
  }`;
  return fn;
}

export const tests = [
  {
    name: 'W5-P-N02 idle Title rollover: practice offer refreshes before starting counted next Daily (key & touch)',
    initScript: seedSpentDay(DAY1, 'done'),
    async run(t) {
      const before = await inspectDailyButton(t.page);
      assert.equal(before.scene, 'title');
      assert.match(before.text, /done today.*replay is practice/i, 'initial Title shows done/practice: ' + before.text);
      assert.equal(before.dataDate, DAY1, 'button binds displayed challenge date');
      assert.equal(before.dataPractice, '1', 'button binds practice eligibility');
      assert.deepEqual(before.dailyOffer, { date: DAY1, practice: true }, 'state binds dailyOffer date and practice');

      const saveBefore = await readSave(t.page);

      // Roll local clock past midnight while Title stays open and idle
      await setDate(t.page, DAY2);
      await activateDaily(t, 'Enter');

      // First activation of stale practice offer MUST NOT start quiz or reserve DAY2
      const afterStale = await inspectDailyButton(t.page);
      const saveAfterStale = await readSave(t.page);
      assert.equal(afterStale.scene, 'title', 'stays on Title after activating stale practice offer');
      assert.match(afterStale.text, /7 questions for today.*Only your first try counts/i, 'button refreshes to counted terms: ' + afterStale.text);
      assert.equal(afterStale.dataDate, DAY2, 'refreshed button binds DAY2');
      assert.equal(afterStale.dataPractice, '0', 'refreshed button binds counted eligibility');
      assert.deepEqual(afterStale.dailyOffer, { date: DAY2, practice: false }, 'dailyOffer refreshed to DAY2 counted');
      assert.equal(afterStale.focused, true, 'active focus lands visibly on refreshed Daily button');
      assert.ok(afterStale.rect && afterStale.rect.h >= 44 && afterStale.rect.inView, 'refreshed Daily button visible & >=44px: ' + JSON.stringify(afterStale.rect));
      assert.deepEqual(saveAfterStale.daily, saveBefore.daily, 'stale practice activation writes zero reservation for DAY2');
      assert.equal(saveAfterStale.daily.started?.[DAY2], undefined, 'DAY2 unreserved');

      await t.shot('w3b02-refreshed-offer', { wait: false });

      // Deliberate second activation accepts the refreshed counted offer
      await activateDaily(t, ' ');
      const started = await waitFor(t, (s) => s.scene === 'quiz', 3000, 'quiz started on deliberate accept');
      assert.equal(started.quiz.kind, 'daily');
      assert.equal(started.quiz.date, DAY2, 'started quiz date agrees with refreshed offer');
      assert.equal(started.quiz.practice, false, 'started quiz is counted');
      const saveAfterStart = await readSave(t.page);
      assert.equal(saveAfterStart.daily.started?.[DAY2], true, 'DAY2 reserved only after deliberate accept');
      assert.ok(typeof saveAfterStart.daily.claims?.[DAY2] === 'string', 'DAY2 claim recorded');

      t.log(JSON.stringify({ viewport: t.viewport, before, afterStale, startedDate: started.quiz.date, startedPractice: started.quiz.practice }));
    },
  },
  {
    name: 'W5-P-N02 hidden-tab return refreshes Title offer on return without consuming new date',
    initScript: seedSpentDay(DAY1, 'started'),
    async run(t) {
      const before = await inspectDailyButton(t.page);
      assert.match(before.text, /started today.*replay is practice/i, 'initial Title shows started/practice: ' + before.text);
      assert.equal(before.dataDate, DAY1);
      assert.equal(before.dataPractice, '1');
      assert.deepEqual(before.dailyOffer, { date: DAY1, practice: true });

      // Put focus on Daily button before hiding the tab
      await t.page.locator('#scene-title [data-act="daily"]').focus();
      const saveBefore = await readSave(t.page);

      // Hide tab -> roll past midnight -> return to tab
      await setVisibility(t.page, 'hidden');
      await setDate(t.page, DAY2);
      await setVisibility(t.page, 'visible');

      const afterReturn = await inspectDailyButton(t.page);
      const saveAfterReturn = await readSave(t.page);
      assert.equal(afterReturn.scene, 'title', 'still on Title after hidden-tab return');
      assert.match(afterReturn.text, /7 questions for today.*Only your first try counts/i, 'Title refreshed automatically on return: ' + afterReturn.text);
      assert.equal(afterReturn.dataDate, DAY2, 'data-daily-date refreshed on return');
      assert.equal(afterReturn.dataPractice, '0', 'data-daily-practice refreshed on return');
      assert.deepEqual(afterReturn.dailyOffer, { date: DAY2, practice: false }, 'ui.dailyOffer refreshed on return');
      assert.equal(afterReturn.focused, true, 'focus preserved on Daily button across refresh');
      assert.deepEqual(saveAfterReturn.daily, saveBefore.daily, 'hidden-tab return reserves nothing');

      // Also verify pagehide -> rollover -> pageshow path
      await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await setDate(t.page, DAY3);
      await t.page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      const afterPageshow = await inspectDailyButton(t.page);
      assert.equal(afterPageshow.dataDate, DAY3, 'pageshow refreshes offer to DAY3');
      assert.equal(afterPageshow.dataPractice, '0');
      assert.equal((await readSave(t.page)).daily.started?.[DAY3], undefined, 'DAY3 still unreserved');

      // Deliberate activation starts DAY3 counted
      await activateDaily(t, 'Enter');
      const started = await waitFor(t, (s) => s.scene === 'quiz', 3000, 'DAY3 quiz started');
      assert.equal(started.quiz.date, DAY3);
      assert.equal(started.quiz.practice, false);
      assert.equal((await readSave(t.page)).daily.started?.[DAY3], true);

      t.log(JSON.stringify({ viewport: t.viewport, before, afterReturn, afterPageshow, startedDate: started.quiz.date }));
    },
  },
  {
    name: 'W5-P-N02 active counted Daily spanning midnight keeps original date in result, copy and mock parent share',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const host = await mountHostedFrame(t.page, 'w3b02-overnight');
      await setDate(host.frame, DAY1);
      await host.frame.evaluate(() => {
        localStorage.removeItem('hs-trivia-v1');
        window.__game.setState({ settings: { timer: 30, motion: 'reduced', seenCoach: true } });
        window.__game.scene('title');
      });
      await host.send({ channel: CHANNEL, game: GAME, type: 'ready' });

      // Start counted Daily on DAY1 via the Title button
      const dailyBtn = host.frame.locator('#scene-title [data-act="daily"]');
      const offerBefore = await inspectDailyButton(host.frame);
      assert.equal(offerBefore.dataDate, DAY1);
      assert.equal(offerBefore.dataPractice, '0');
      await dailyBtn.scrollIntoViewIfNeeded();
      if (mobile) await dailyBtn.tap(); else await dailyBtn.click();

      await host.frame.waitForFunction(() => window.__game.getState().scene === 'quiz', null, { timeout: 3000 });
      const s0 = await host.frame.evaluate(() => window.__game.getState());
      assert.equal(s0.quiz.date, DAY1);
      assert.equal(s0.quiz.practice, false);

      // Answer Q1..Q3 on DAY1
      await host.frame.evaluate(() => {
        const g = window.__game;
        for (let i = 0; i < 3; i++) {
          g.act('answer', 'correct');
          g.act('continue');
        }
      });

      // Cross midnight to DAY2 AND cycle hidden-tab return mid-quiz
      await host.frame.evaluate((nextDay) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        window.__TEST_DATE__ = nextDay;
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      }, DAY2);

      const mid = await host.frame.evaluate(() => ({
        st: window.__game.getState(),
        header: document.querySelector('#scene-quiz .qt-title')?.textContent?.trim() || '',
      }));
      assert.equal(mid.st.scene, 'quiz');
      assert.equal(mid.st.quiz.date, DAY1, 'overnight quiz keeps original DAY1 date after midnight & return');
      assert.equal(mid.st.quiz.practice, false, 'overnight quiz stays counted');
      assert.match(mid.header, /Dec 12/, 'quiz header keeps original date: ' + mid.header);

      // Finish Q4..Q7 on DAY2
      await host.frame.evaluate(() => {
        const g = window.__game;
        for (let i = 0; i < 4; i++) {
          g.act('answer', i % 2 === 0 ? 'correct' : 'wrong');
          g.act('continue');
        }
      });
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'results', null, { timeout: 4000 });

      const res = await host.frame.evaluate((k) => {
        const st = window.__game.getState();
        return {
          scene: st.scene,
          quiz: st.quiz,
          eyebrow: document.querySelector('#scene-results .eyebrow')?.textContent?.trim() || '',
          copyText: document.querySelector('#share')?.value || '',
          save: JSON.parse(localStorage.getItem(k)),
          hasShareBtn: !!document.querySelector('#scene-results [data-act="share-score"]'),
        };
      }, SAVE_KEY);

      assert.equal(res.quiz.date, DAY1, 'finished overnight quiz retains DAY1');
      assert.equal(res.quiz.practice, false, 'finished overnight quiz stays counted');
      assert.match(res.eyebrow, /Dec 12/, 'results eyebrow shows original date: ' + res.eyebrow);
      assert.match(res.copyText, new RegExp(`Daily ${DAY1}`), 'copy textarea uses original date: ' + res.copyText);
      assert.ok(res.save.daily.results[DAY1], 'DAY1 result saved');
      assert.equal(res.save.daily.results[DAY1].score, res.quiz.score);
      assert.equal(res.save.daily.started?.[DAY2], undefined, 'DAY2 NOT reserved by DAY1 overnight quiz');
      assert.equal(res.save.daily.results?.[DAY2], undefined, 'DAY2 NOT written by DAY1 overnight quiz');
      assert.equal(res.hasShareBtn, true, 'Share Score visible for eligible overnight counted Daily');

      // Deliberately share score -> verify mock parent payload carries original DAY1 date & stable runId
      const shareBtn = host.frame.locator('#scene-results [data-act="share-score"]');
      await shareBtn.scrollIntoViewIfNeeded();
      if (mobile) await shareBtn.tap(); else await shareBtn.click();
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });
      if (mobile) await shareBtn.tap(); else await shareBtn.click();
      await host.send({ channel: CHANNEL, game: GAME, type: 'closed' });

      const shares = await host.msgs('share');
      assert.equal(shares.length, 2, 'two deliberate shares emitted');
      assert.equal(shares[0].board, 'daily');
      assert.deepEqual(shares[0].dimensions, { timer: '30', date: DAY1 }, 'share payload carries original DAY1 date');
      assert.equal(shares[0].value, res.quiz.score);
      assert.ok(typeof shares[0].runId === 'string' && shares[0].runId.length >= 8);
      assert.equal(shares[1].runId, shares[0].runId, 'repeat tap reuses same runId');

      await t.shot('w3b02-overnight-results', { wait: false });

      // Return to Title on DAY2 -> DAY2 must be fresh and counted!
      const titleBtn = host.frame.locator('#scene-results [data-act="goto"][data-arg="title"]');
      await titleBtn.scrollIntoViewIfNeeded();
      if (mobile) await titleBtn.tap(); else await titleBtn.click();
      await host.frame.waitForFunction(() => window.__game.getState().scene === 'title', null, { timeout: 3000 });
      const titleAfter = await inspectDailyButton(host.frame);
      assert.equal(titleAfter.dataDate, DAY2, 'Title on DAY2 offers fresh DAY2');
      assert.equal(titleAfter.dataPractice, '0', 'DAY2 is unused counted Daily');
      assert.match(titleAfter.text, /7 questions for today.*Only your first try counts/i);

      t.log(JSON.stringify({ viewport: t.viewport, score: res.quiz.score, copyText: res.copyText, share: shares[0], titleAfter }));
    },
  },
  {
    name: 'W5-P-N02 storage-denied visit lock preserves per-date lock across midnight rollover',
    initScript: () => { window.__TEST_DATE__ = '2026-12-12'; },
    async run(t) {
      await t.page.evaluate(() => {
        const origSet = Storage.prototype.setItem;
        window.__restoreSet = () => { Storage.prototype.setItem = origSet; };
        Storage.prototype.setItem = () => { throw new Error('quota denied'); };
      });
      // Start DAY1 under denied storage -> visit-locked
      await activateDaily(t, 'Enter');
      const s1 = await waitFor(t, (s) => s.scene === 'quiz', 3000, 'DAY1 visit-locked quiz');
      assert.equal(s1.quiz.date, DAY1);
      assert.equal(s1.quiz.practice, false);
      assert.equal(s1.quiz.visitOnly, true);

      // Quit and confirm forfeiture -> Title shows practice on DAY1
      await t.page.keyboard.press('Escape');
      await t.page.locator('#modal [data-act="confirm-yes"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'returned to Title');

      const onDay1 = await inspectDailyButton(t.page);
      assert.equal(onDay1.dataDate, DAY1);
      assert.equal(onDay1.dataPractice, '1');
      assert.match(onDay1.text, /started today.*replay is practice/i);

      // Roll to DAY2 without hiding tab -> activating stale practice refreshes without locking DAY2
      await setDate(t.page, DAY2);
      await activateDaily(t, 'Enter');
      const refreshed = await inspectDailyButton(t.page);
      assert.equal(refreshed.scene, 'title', 'stale visit-locked practice offer refreshes first');
      assert.equal(refreshed.dataDate, DAY2);
      assert.equal(refreshed.dataPractice, '0');
      assert.equal(refreshed.focused, true);

      // Confirm DAY1 is STILL visit-locked if date were checked, and DAY2 starts fresh counted visit-locked on deliberate accept
      await activateDaily(t, 'Enter');
      const s2 = await waitFor(t, (s) => s.scene === 'quiz', 3000, 'DAY2 quiz started');
      assert.equal(s2.quiz.date, DAY2);
      assert.equal(s2.quiz.practice, false);
      assert.equal(s2.quiz.visitOnly, true);

      await t.page.evaluate(() => window.__restoreSet?.());
      t.log(JSON.stringify({ viewport: t.viewport, onDay1, refreshed, s2Date: s2.quiz.date, s2Practice: s2.quiz.practice }));
    },
  },
];
