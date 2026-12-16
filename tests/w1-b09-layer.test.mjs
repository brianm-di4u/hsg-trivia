import assert from 'node:assert/strict';
export const tests=[{name:'Daily warning keeps priority over an immediate departure on rotation',async run(t){
  await t.page.setViewportSize({width:640,height:360});
  const result=await t.page.evaluate(()=>{
    const g=window.__game;
    g.setState({settings:{motion:'reduced',timer:10}});
    g.newGame({mode:'trail',seed:297});
    g.scene('title');
    document.querySelector('[data-act=daily]').click();
    document.querySelector('[data-act=quiz-quit]').click();
    const modal=document.querySelector('#modal'), toast=document.querySelector('#toast');
    return {sheet:+getComputedStyle(modal).zIndex,toast:+getComputedStyle(toast).zIndex,
      active:document.activeElement.dataset.act,terms:modal.innerText,held:g.getState().ui.held};
  });
  await t.shot('rotated-daily',{wait:false});
  t.log(JSON.stringify(result));
  assert.equal(result.active,'confirm-no');
  assert.match(result.terms,/practice only/);
  assert.ok(result.held);
  assert.ok(result.sheet>result.toast);
}}];
