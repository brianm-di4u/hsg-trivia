import assert from 'node:assert/strict';
import {validOpenQuestion, validTrail} from '../src/js/save.js';
import {soloGame,moveTo} from './helpers.mjs';
const key='hs-trivia-v1';
const read=t=>t.page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
const stamps=['History','Entertainment','Sports','People'];
const owner=trail=>trail.players[trail.turn];
const action=(name,arg='')=>'[data-act="'+name+'"]'+(arg?'[data-arg="'+arg+'"]':'')+':visible';
async function press(t,name,arg){
  const button=t.page.locator(name.startsWith('#')?name:action(name,arg));
  if(t.viewport==='mobile'){await button.scrollIntoViewIfNeeded();await button.tap();}
  else await button.click();
}
function offer({trail:t,question:q}){
  return {turn:t.turn,player:owner(t).id,roll:t.roll,phase:t.phase,round:t.round,dests:t.dests,paths:t.destPaths,sel:t.sel,paid:t.rerolled,
    count:owner(t).rerolls,wallet:owner(t).tickets,pending:t.pending,
    card:q&&[q.id,q.choices,q.removed,q.text,q.explanation,q.source,q.purpose,q.wager,q.timeMax]};
}
async function leave(t,route){
  const hide=route.startsWith('hide');
  if(route.includes('help')) await press(t,'#btn-help');
  if(route.includes('settings')) await press(t,'#btn-settings');
  if(hide) await t.page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  else {
    await press(t,'#btn-home');
    if(route==='quit')await press(t,'goto','title');
  }
  const saved=await read(t);
  if(hide) await t.page.reload();
  await press(t,'continue-trail');
  return saved;
}
async function check(t,kind){
  await soloGame(t,{seed:297,target:4,settings:{timer:30,motion:'reduced',seenCoach:true}});
  if(kind==='roll'||kind==='reroll'){
    await press(t,'roll');
    if(kind==='reroll') await press(t,'reroll');
    await t.page.keyboard.press('ArrowRight');
  }else{
    const vane=kind==='redraw'||kind==='vane';
    await t.game('setState',{trail:{players:[{tickets:5,stamps:vane?stamps:[]}]}});
    if(vane){
      await moveTo(t,68,1,69);
      if(kind==='redraw') await press(t,'summit-redraw');
    }else{
      if(kind==='hint') await moveTo(t,4,1,5);
      else {await moveTo(t,22,1,23);await press(t,'wager','3');}
      await t.game('setState',{question:{timeLeft:23}});
      await press(t,'lifeline');
    }
  }
  const initial=await t.state(), first=offer(initial);
  assert.equal((await read(t)).trail.phase,first.phase);
  if(kind==='reroll') assert.deepEqual([first.paid,first.count,first.wallet],[true,1,2]);
  if(kind==='hint'||kind==='stake'){
    assert.equal(first.wallet,3);
    assert.deepEqual((await read(t)).trail.question.removed,initial.question.removed);
    if(kind==='hint'){
      assert.equal(initial.question.id,'hs-0069');
      assert.deepEqual(initial.question.removed.slice().sort(),[0,2]);
    }
  }
  const log=[];
  for(const route of ['quit','quit','help','settings','hide','hide-help','hide-settings']){
    const before=await t.state();
    const saved=await leave(t,route);
    const next=await t.state();
    assert.equal(next.scene,'game');
    t.log(JSON.stringify({kind,route,first,restored:offer(next),savedSel:saved.trail.sel,focus:next.ui.focus}));
    assert.deepEqual(offer(next),first);
    if (first.phase==='choose') assert.equal(next.ui.focus,'dest'+first.dests[first.sel]);
    assert.equal(owner(saved.trail).tickets,first.wallet);
    if(initial.question){
      assert.ok(next.question.timeLeft<=saved.trail.question.timeLeft&&saved.trail.question.timeLeft<=before.question.timeLeft);
      assert.equal(await t.page.locator('#modal .ans:enabled').count(),2);
      assert.equal(await t.game('act','lifeline'),false);
    }
    if(kind==='reroll')assert.equal(await t.game('act','reroll'),false);
    if(kind==='redraw') assert.equal(await t.page.locator(action('summit-redraw')+':enabled').count(),0);
    log.push([route,saved.trail.phase,saved.trail.question?.timeLeft,next.question?.timeLeft]);
  }
  t.log(JSON.stringify({kind,first,log}));
  if(['hint','reroll','redraw'].includes(kind)) await t.shot('continued-'+kind,{wait:false});
  if(initial.question){
    await press(t,'answer',String(initial.question.correctIndex));
    const after=await read(t);
    assert.equal(after.trail.round,2);
    assert.equal(owner(after.trail).answered,1);
    for(let i=0;i<2;i++){
      await leave(t,'quit');
      const s=await t.state();
      assert.equal(s.trail.round,2);
      assert.equal(owner(s.trail).answered,1);
      assert.equal(owner(s.trail).tickets,owner(after.trail).tickets);
    }
  }else if(kind==='roll') {await press(t,'reroll');assert.equal(owner((await t.state()).trail).tickets,2);}
  else if(kind==='reroll'){await t.page.locator('#panel .dest.sel').click();assert.notEqual((await t.state()).trail.phase,'choose');}
  else {await press(t,'proceed');assert.equal((await t.state()).question.category,first.pending.cat);}
}
export const tests=[
  {name:'An open Trail card cannot hide its answer or borrow extra time',node:true,run(){
    const q={id:'a',category:'History',text:'q',difficulty:'easy',choices:['a','b','c','d'],correctIndex:1,removed:[0,3],timeLeft:6,timeMax:10,chosen:null};
    assert.ok(validOpenQuestion(q));
    for(const patch of [{removed:[1,2]},{removed:[0,0]},{removed:[3]},{removed:[0,4]},{timeLeft:11},{timeLeft:-1},{timeMax:99}])assert.ok(!validOpenQuestion({...q,...patch}));
    const player={id:0,kind:'human',name:'A',shape:'circle',color:'red',stamps:['History'],tickets:5,skill:0,node:0,streak:0,correct:0,answered:0,catStats:{}};
    const trip={target:4,round:1,phase:'roll',turn:0,players:[player],log:[],pending:null,dests:[]};
    assert.ok(validTrail(trip));
    for(const patch of [{id:4},{stamps:['History','History']},{stamps:['x']}])assert.ok(!validTrail({...trip,players:[{...player,...patch}]}));
  }},
  ...['roll','reroll','hint','vane','redraw','stake'].map(kind=>({name:'Continue preserves '+kind+' across quit, detours and hide',run:t=>check(t,kind)})),
  {name:'Continue rebuilds trusted card fields and never restores an illegal Summit',async run(t){
    await soloGame(t,{seed:297,target:4,settings:{motion:'reduced'}});
    await moveTo(t,4,1,5);
    const before=await read(t), q=before.trail.question;
    for(const patch of [{text:'false',source:'fake',explanation:'altered'},{purpose:'summit'},{choices:['a','b','c','d']},{removed:[q.correctIndex,0]}]){
      const d=structuredClone(before);
      Object.assign(d.trail.question,patch);
      await t.page.evaluate(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[key,d]);
      await t.page.reload();await press(t,'continue-trail');
      const s=await t.state();
      if(patch.text)assert.deepEqual([s.question.text,s.question.source,s.question.explanation],[q.text,q.source,q.explanation]);
      else assert.equal(s.trail.phase,'roll');
      assert.equal((await read(t)).stats.wins,0);
    }
  }}
];
