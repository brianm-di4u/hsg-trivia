import assert from 'node:assert/strict';

const pick = name => '[data-act=' + name + ']';
async function press(t, selector) {
  const el = t.page.locator(selector);
  if (t.viewport === 'mobile') { await el.scrollIntoViewIfNeeded(); await el.tap(); }
  else if (selector === pick('confirm-no') || selector.startsWith('#btn-')) await el.click();
  else { await t.page.waitForFunction(() => __game.getState().ui.keyGuard === 0); await el.focus(); await el.press('Enter'); }
}
const card = ({ quiz, question }) => [quiz.date, quiz.idx, quiz.results, quiz.score, question.id, question.choices, question.chosen];
const key = 'hs-trivia-v1';
const read = t => t.page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const active = t => t.page.evaluate(() => document.activeElement.dataset.act || document.activeElement.id);
async function challenge(t, action) {
  assert.equal(await active(t), action);
  for (const key of ['Tab', 'Shift+Tab', 'm', '?', 'p', 'a']) {
    await t.page.keyboard.press(key);
    assert.ok(await t.page.evaluate(() => !!document.activeElement.closest('#modal')));
  }
  const { x, y } = await t.page.locator('#btn-home').boundingBox();
  if (t.viewport === 'mobile') await t.page.touchscreen.tap(x + 18, y + 18);
  else await t.page.mouse.click(x + 18, y + 18);
  await t.page.evaluate(() => {
    for (const selector of ['#btn-help', '#btn-sound', '#panel button', '#btn-home']) document.querySelector(selector)?.click();
  });
  assert.ok(await t.page.evaluate(() => ['stage','topbar','panel','scenes'].every(id => document.getElementById(id).inert)));
  assert.ok(await t.page.locator('#modal ' + pick(action)).isVisible());
}
async function play(t, denied, timer) {
  const p = t.page;
  await p.evaluate(({denied, timer}) => {
    window.__TEST_DATE__ = '2026-12-15';
    window.events = [];
    addEventListener('message', e => { if (e.data?.channel === 'hsg-scores-v1') events.push(e.data.type); });
    const g = window.__game;
    g.setState({settings:{timer:0}});
    g.newGame({mode:'daily'});
    for (let i=0;i<7;i++) { g.act('answer','correct'); g.act('continue'); }
    g.setState({settings:{timer,sound:false,motion:'reduced'}});
    g.newGame({mode:'trail',players:[{kind:'human'}],seed:297});
    window.__TEST_DATE__ = '2026-12-16';
    g.scene('title');
    if (denied) Storage.prototype.setItem = () => { throw Error('denied'); };
  }, {denied, timer});
  const prior = await read(t);
  assert.equal(prior.daily.streak, 1);
  const offer = await p.locator(pick('daily')).innerText();
  assert.match(offer, /first try counts/i);
  if (timer && !denied) {
    await t.shot('daily-entry',{wait:false});
    await p.setViewportSize({width:844,height:390});
    assert.ok(await p.locator('[data-act=daily] small').isVisible());
    await p.setViewportSize({width:t.vp.width,height:t.vp.height});
  }
  await press(t,pick('daily'));
  const saved = await read(t);
  assert.equal(!!saved.daily.started['2026-12-16'], !denied);
  assert.equal((await t.state()).quiz.practice, false);
  const trace = [];
  for (const stage of ['first','feedback','second','last']) {
    if (stage !== 'first') await p.evaluate(stage => {
      const g = window.__game;
      if (stage === 'feedback') g.act('answer','correct');
      if (stage === 'second') g.act('continue');
      if (stage === 'last') for (let i=1;i<7;i++) { g.act('answer','correct'); if (i<6) g.act('continue'); }
    },stage);
    const initial = await t.state();
    for (const route of ['escape','home','help','settings',...(initial.question.chosen === null ? ['quit']:[])]) {
      const detour = ['help','settings'].includes(route);
      if (detour) await press(t,'#btn-' + route);
      if (route === 'escape') await p.locator('#scene-quiz [data-autofocus]:enabled').first().focus();
      const caller = route === 'escape' ? await active(t) : route === 'quit' ? 'quiz-quit' : 'btn-home';
      if (route === 'escape') await p.keyboard.press('Escape');
      else if (t.viewport === 'mobile') await press(t,route === 'quit' ? pick('quiz-quit') : '#btn-home');
      else await p.locator(route === 'quit' ? pick('quiz-quit') : '#btn-home').click();
      const held = await t.state();
      assert.ok(held.ui.held);
      assert.equal(await active(t), 'confirm-no');
      assert.match(await p.locator('#modal').innerText(),/practice only/i);
      if (route === 'escape' && stage === 'first') {
        await challenge(t,'confirm-no');
        if (timer && !denied) {
          await t.shot('daily-warning',{wait:false});
          if (t.viewport === 'mobile') {
            await p.setViewportSize({width:640,height:360});
            await t.shot('daily-turn',{wait:false});
            await p.setViewportSize({width:t.vp.width,height:t.vp.height});
          }
        }
      }
      assert.equal((await t.state()).question.timeLeft,held.question.timeLeft);
      await press(t,pick('confirm-no'));
      const resumed = await t.state();
      assert.equal(await active(t), caller);
      assert.equal(resumed.scene,detour ? route : 'quiz');
      if (detour) await p.keyboard.press('Escape');
      const after = await t.state();
      assert.deepEqual(card(after),card(initial));
      assert.ok(after.question.timeLeft <= held.question.timeLeft);
      trace.push([stage, route, caller, held.question.timeLeft, after.question.timeLeft]);
    }
    if (stage === 'first' || stage === 'last') {
      await t.game('backGuard',{android:true,arm:true});
      await p.evaluate(() => history.back());
      await p.waitForSelector(pick('confirm-no'),{timeout:3000});
      await p.keyboard.press('Escape');
      assert.deepEqual(card(await t.state()),card(initial));
      await t.game('backGuard',{android:false});
    }
    t.log(JSON.stringify({stage,card:card(initial)}));
    if (!timer && stage === 'first') break;
  }
  if (timer && !denied) {
    await press(t,pick('quiz-next'));
    assert.equal((await read(t)).daily.streak,2);
    assert.equal((await read(t)).daily.results['2026-12-16'].right,7);
  } else {
    await p.keyboard.press('Escape');
    await press(t,pick('confirm-yes'));
    assert.equal((await t.state()).scene,'title');
    await press(t,pick('daily'));
    assert.equal((await t.state()).quiz.practice,true);
    await p.evaluate(() => { for(let i=0;i<7;i++){__game.act('answer','correct');__game.act('continue');} });
    assert.equal(await p.locator('#share,[data-act=share-score]').count(),0);
    assert.deepEqual(await read(t), saved);
    if (!denied) await t.shot('daily-replay',{wait:false});
  }
  assert.deepEqual((await read(t)).trail,prior.trail);
  t.log(JSON.stringify({timer,denied,trace,daily:(await read(t)).daily,events:await p.evaluate(()=>window.events)}));
}
export const tests = [
  ...[false,true].flatMap(denied=>[0,10].map(timer=>({
    name:'Daily cancellation and settlement · '+timer+'s · '+(denied?'write denied':'saved'),
    run:t=>play(t,denied,timer)
  }))),
  {name:'Pass, conflict and emergency sheets accept only their own controls',async run(t){
    await t.game('newGame',{players:[{kind:'human'},{kind:'human'}]});
    await challenge(t,'pass');
    await press(t,pick('pass'));
    await t.page.evaluate(()=>{const k='hs-trivia-v1', s=JSON.parse(localStorage.getItem(k)); s.trailGeneration='foreign'; localStorage.setItem(k,JSON.stringify(s));});
    const stop = (await t.state()).board.types.indexOf('landmark');
    await t.game('setState',{trail:{players:[{node:stop-1}]}});
    await t.game('act','roll',1);
    if (!(await t.page.locator(pick('save-conflict-title')).count())) {
      await t.game('act','choose',stop); await t.game('act','finishAnim');
      if (!(await t.page.locator(pick('save-conflict-title')).count())) await t.game('act','continue');
    }
    await challenge(t,'save-conflict-title');
    await press(t,pick('save-conflict-title'));
    await t.page.evaluate(()=>window.dispatchEvent(new Event('error')));
    await challenge(t,'crash-reload');
  }}
];
