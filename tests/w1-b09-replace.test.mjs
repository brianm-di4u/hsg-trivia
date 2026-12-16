import assert from 'node:assert/strict';
import { createSaveStore } from '../src/js/save.js';
import { soloGame, moveTo } from './helpers.mjs';

const key='hs-trivia-v1';
const bytes=p=>p.evaluate(k=>localStorage.getItem(k),key);
const btn=act=>'[data-act='+act+']:visible';
async function press(t,act){
  const el=t.page.locator(btn(act));
  if(t.viewport==='mobile'){await el.scrollIntoViewIfNeeded();await el.tap();}
  else await el.click();
}
const make=async (p,name,round)=>{
  await p.evaluate(({name,round})=>{
    const g=window.__game;
    g.setState({settings:{timer:0,motion:'reduced',seenCoach:true}});
    g.newGame({mode:'trail',players:[{kind:'human',name}],target:4,seed:297});
    const stop=g.getState().board.types.indexOf('landmark');
    g.setState({trail:{round,players:[{node:stop-1,stamps:['History'],tickets:5}]}});
    g.act('roll',1);g.act('choose',stop);g.act('finishAnim');
  },{name,round});
};
const prompt=async (t,name,round)=>{
  const text=await t.page.locator('#modal').textContent();
  assert.ok(text.includes(name)&&text.includes('round '+round),text);
  assert.equal(await t.page.evaluate(()=>document.activeElement.dataset.act),'confirm-no');
  const d=JSON.parse(await bytes(t.page));
  t.log(JSON.stringify({text,generation:d.trailGeneration,turn:d.trail.turn,question:d.trail.question?.id,stamps:d.trail.players[0].stamps}));
};
export const tests=[
  {name:'Consent does not follow a newly occupied slot or an edit within a generation',node:true,run(){
    let raw=null;
    const memory={getItem:()=>raw,setItem(k,v){raw=v;}};
    const s=createSaveStore({storage:()=>memory});s.load();
    const token=s.inspectTrail();
    raw=JSON.stringify({v:1,trail:{round:2},trailGeneration:'b'});
    assert.equal(s.reserveTrail(token).reason,'changed-trip');
    const read=s.inspectTrail();
    const edited=raw=JSON.stringify({v:1,trail:{round:2,turn:1},trailGeneration:'b'});
    assert.equal(s.reserveTrail(read).reason,'changed-trip');
    assert.equal(raw,edited);
    assert.equal(s.pending.reservation,null);
    const current=s.inspectTrail();
    s.updateSettings({timer:20});
    assert.ok(s.reserveTrail(current).ok);
    assert.notEqual(JSON.parse(raw).trailGeneration,'b');
  }},
  {name:'Setup checks a fresh trip again at confirmation, including the same round',async run(t){
    const a=t.page,b=await a.context().newPage();
    try{
      await b.goto(a.url());
      await a.locator('[data-act=goto][data-arg=setup]:visible').click();
      await make(b,'Beth',2);
      const two=await bytes(b);
      await press(t,'start-trail');
      await prompt(t,'Beth',2);
      await press(t,'confirm-no');
      assert.equal(await bytes(b),two);
      await press(t,'start-trail');
      await b.evaluate(()=>__game.act('answer','correct'));
      const three=await bytes(b);
      await press(t,'confirm-yes');
      assert.equal(await bytes(a),three);
      await prompt(t,'Beth',3);
      await make(b,'Scout',3);
      const scout=await bytes(b);
      await press(t,'confirm-yes');
      assert.equal(await bytes(a),scout);
      await prompt(t,'Scout',3);
      await t.shot('changed-trip',{wait:false});
      await press(t,'confirm-yes');
      assert.equal((await t.state()).scene,'game');
      assert.equal(JSON.parse(await bytes(b)).trail.round,1);
      assert.notEqual(JSON.parse(await bytes(b)).trailGeneration,JSON.parse(scout).trailGeneration);
      assert.equal(JSON.parse(await bytes(b)).settings.timer,0);
    }finally{await b.close();}
  }},
  {name:'Restart and Play again protect a later trip, its hint, and a future save',async run(t){
    const a=t.page,b=await a.context().newPage();
    try{
      await b.goto(a.url());
      for(const winner of [false,true]){
        await soloGame(t,{seed:297,target:4,settings:{motion:'reduced'}});
        if(winner){
          await t.game('setState',{trail:{players:[{stamps:['History','Entertainment','Sports','People']}]}});
          await moveTo(t,68,1,69);
          for(const op of ['continue','answer','continue'])await t.game('act',op,'correct');
          assert.equal((await t.state()).scene,'win');
        }else await a.keyboard.press('Escape');
        await make(b,'Beth',4);
        await press(t,'restart');
        await prompt(t,'Beth',4);
        await b.evaluate(()=>{__game.act('lifeline');window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));});
        const newer=await bytes(b);
        await press(t,'confirm-yes');
        assert.equal(await bytes(b),newer);
        await prompt(t,'Beth',4);
        await press(t,'confirm-no');
        assert.equal(await bytes(a),newer);
      }
      await press(t,'restart');
      await b.evaluate(k=>{localStorage.setItem(k,'{"v":7}');localStorage.setItem(k+'.bad','safe');},key);
      await press(t,'confirm-yes');
      assert.equal(await bytes(b),'{"v":7}');
      assert.equal(await b.evaluate(k=>localStorage.getItem(k+'.bad'),key),'safe');
    }finally{await b.close();}
  }}
];
