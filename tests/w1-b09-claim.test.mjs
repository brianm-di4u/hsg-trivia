import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';

const day='2026-12-16', tomorrow='2026-12-17', key='hs-trivia-v1';
const counts = data => Object.values(data.quizCat || {}).reduce((n,p)=>n+p[1],0);
const result = {kind:'daily',date:day,right:7,total:7,timer:0,marks:'1111111',score:1200,today:day,cats:{History:[7,7]}};
const get = p => p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
const start = p => p.locator('[data-act=daily]').click();
const finish = (p,right) => p.evaluate(right=>{
  const g=window.__game;
  for(let i=0;i<7;i++){g.act('answer',right?'correct':'wrong');g.act('continue');}
  return g.getState().quiz;
},right);
const setDate = (p,d) => p.evaluate(d=>{ window.__TEST_DATE__=d; },d);
const state = p => p.evaluate(()=>window.__game.getState().quiz);
const initScript = () => {
  window.__TEST_DATE__='2026-12-16';
  window.scoreEvents=[];
  addEventListener('message', e=>{if(e.data?.channel==='hsg-scores-v1') scoreEvents.push(e.data.type);});
};
export const tests=[
  {name:'Daily claim outcome distinguishes a visit lock from a durable first starter',node:true,run(){
    let raw=null;
    const memory={getItem:()=>raw,setItem(k,v){raw=v;}};
    const tab=()=>{const s=createSaveStore({storage:()=>memory});s.load();return s;};
    const a=tab(), b=tab();
    assert.equal(a.commitDailyStart(day).status,'reserved');
    assert.equal(b.commitDailyStart(day).status,'practice');
    assert.equal(b.commitQuiz(result).dailyConflict,true);
    assert.equal(counts(JSON.parse(raw)),0);
    assert.equal(a.commitQuiz(result).dailyConflict,false);
    assert.equal(counts(JSON.parse(raw)),7);
    const set=memory.setItem;
    memory.setItem=()=>{throw Error('quota')};
    assert.equal(a.commitDailyStart(tomorrow).status,'visit');
    memory.setItem=set;
    a.updateSettings({timer:0});
    assert.ok(a.dailyUsed(tomorrow));
    assert.equal(a.commitDailyStart(tomorrow).status,'practice');
    assert.equal(JSON.parse(raw).daily.started[tomorrow],undefined);
    raw=JSON.stringify({v:1,daily:{started:{[tomorrow]:true}}});
    assert.equal(tab().commitDailyStart(tomorrow).status,'practice');
  }},
  {name:'Two titles, a practice finish first and a counted finish after midnight',initScript,async run(t){
    const a=t.page, b=await a.context().newPage();
    try{
      await b.goto(a.url());
      for(const p of [a,b]) assert.match(await p.locator('[data-act=daily]').innerText(),/first try/i);
      await start(a); await start(b);
      assert.equal((await state(a)).practice,false);
      assert.equal((await state(b)).practice,true);
      assert.ok(await b.locator('.practice').isVisible());
      const first=await get(a);
      assert.equal((await finish(b,false)).practice,true);
      assert.equal(await b.locator('#share,[data-act=share-score]').count(),0);
      assert.deepEqual(await get(b),first);
      await setDate(a,tomorrow);
      const own=await finish(a,true);
      assert.equal(own.date,day);
      const data=await get(a);
      assert.equal(data.daily.results[day].right,7);
      assert.equal(data.daily.streak,1);
      assert.equal(counts(data),7);
      await t.shot('daily-first-owner',{wait:false});
      await b.reload(); await start(b);
      assert.ok((await state(b)).practice);
      await b.locator('[data-act=quiz-quit]').click();
      await setDate(b,tomorrow);
      await start(b);
      assert.equal(await b.evaluate(()=>__game.getState().scene),'title','refresh stale practice terms');
      assert.deepEqual(await get(b),data);
      await start(b);
      assert.equal((await state(b)).practice,false);
      await a.locator('[data-act=goto][data-arg=title]:visible').click();
      await start(a);
      assert.ok((await state(a)).practice);
      await finish(a,false);
      await b.keyboard.press('Escape');
      await b.locator('[data-act=confirm-yes]').click();
      assert.equal((await get(b)).daily.results[tomorrow],undefined);
      assert.equal(counts(await get(a)),7);
      await t.shot('daily-stale-practice',{wait:false});
      t.log(JSON.stringify({first:first.daily,done:data.daily,abandoned:(await get(a)).daily,events:await Promise.all([a,b].map(p=>p.evaluate(()=>window.scoreEvents)))}));
    } finally {await b.close();}
  }},
  {name:'Denied reads, transient quota and newer data keep replays local and locked',initScript,async run(t){
    for(const mode of ['read','quota','newer']){
      const p=t.page;
      await p.evaluate(({mode,key})=>{
        localStorage.setItem(key,mode==='newer'?'{"v":9,"future":true}':'{"v":1}');
        localStorage.setItem(key+'.bad','prior');
      },{mode,key});
      await p.reload();
      await p.evaluate(mode=>{
        const k=mode==='read'?'getItem':'setItem', orig=Storage.prototype[k];
        window.restore=()=>{ Storage.prototype[k]=orig; };
        if(mode!=='newer') Storage.prototype[k]=()=>{ throw Error('denied'); };
      },mode);
      await start(p);
      assert.equal((await state(p)).practice,false);
      assert.ok(await p.locator('#scene-quiz .save-warn').isVisible());
      await p.keyboard.press('Escape');
      await p.locator('[data-act=confirm-yes]').click();
      await p.evaluate(()=>{window.restore();window.__game.setState({settings:{timer:0}});window.__game.scene('title');});
      const before=await get(p);
      assert.match(await p.locator('[data-act=daily]').innerText(),/practice/i);
      await start(p);
      assert.equal((await state(p)).practice,true);
      await finish(p,true);
      assert.equal(await p.locator('#share,[data-act=share-score]').count(),0);
      assert.deepEqual(await get(p),before);
      if(mode==='newer') assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),'{"v":9,"future":true}');
      assert.equal(await p.evaluate(k=>localStorage.getItem(k+'.bad'),key),'prior');
      t.log(JSON.stringify({mode,before:before.daily,events:await p.evaluate(()=>window.scoreEvents)}));
    }
  }}
];
