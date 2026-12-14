const test=require('node:test');
const assert=require('node:assert/strict');
const {plan}=require('../docs/order.js');
const {parseBuildfile,analyze,compare}=require('../docs/engine.js');
const fs=require('node:fs');
const path=require('node:path');
const samples=n=>fs.readFileSync(path.join(__dirname,'..','examples',n),'utf8');
test('the 256 launch orders retain every wait and the final consumer',()=>{
  const deltas=new Set();
  let minimum=Infinity;
  for(let i=0;i<256;i++){
    const phases=Array.from({length:4},(_,j)=>((i>>(j*2))&3)+1);
    const schedule=plan(phases,true);
    const parsed=parseBuildfile(schedule.script);
    assert.equal(parsed.waits.length,4);
    assert.equal(new Set(parsed.waits.map(v=>v.path)).size,4);
    assert.ok(parsed.waits.every(w=>w.ms===1500));
    assert.equal(!!schedule.issue,phases[1]<=phases[3]);
    if(!schedule.issue) minimum=Math.min(minimum,schedule.total);
    assert.ok(schedule.script.endsWith('display_msg Downbeat example complete\n}'));
    for(const j of schedule.spans){
      assert.ok(j.start<=j.enter&&j.exit>=j.end&&j.exit<=schedule.total);
    }
    deltas.add(schedule.total);
  }
  assert.equal(Math.min(...deltas),400);
  assert.equal(Math.max(...deltas),900);
  assert.equal(minimum,600);
});
test('both reproduced schedules agree with the measured source fragments',()=>{
  for(const [n,g] of [['serial',[1,2,3,4]],['overlap',[1,1,1,1]]]){
    const input=samples(n+'.build').replaceAll('\r\n','\n');
    assert.equal(input.slice(input.indexOf('[+script]')).trim(),plan(g).script);
  }
});
test('the public lab and CLI use the same measured records',()=>{
  global.window={};
  require('../docs/session.js');
  const all=[];
  for(const name of ['serial','overlap']){
    const {source,log}=window.DownbeatFixture.examples[name];
    const original=analyze(samples(name+'.build'),samples(name+'.log'));
    const embedded=analyze(source,log);
    assert.equal(embedded.pairs.length,24);
    assert.deepEqual(embedded.pairs,original.pairs);
    all.push(original);
  }
  assert.equal(all[0].blocked.p95,1254.314);
  assert.equal(all[1].blocked.p95,449.015);
  assert.equal(compare(...all).totalChange,-805.299);
});
