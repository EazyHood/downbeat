(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const {plan,jobs}=window.DownbeatOrder;
  const nodes=[],bars=[];
  const create=(type,text,cls)=>{
    const node=document.createElement(type);
    if(text)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  for(const item of jobs){
    const row=create('div','','job');
    const id='schedule-'+item.key;
    const label=create('label',item.key);
    label.htmlFor=id;
    const group=create('select');
    for(let g=1;g<=4;g++)group.add(new Option('Group '+g,g));
    group.id=id;
    group.onchange=show;
    nodes.push(group);
    const track=create('div','','track');
    const run=create('i','','run'),wait=create('i','','stall'),value=create('code',item.ms+' ms');
    track.append(run,wait);
    row.append(label,group,track,value);
    $('waves').append(row);
    bars.push({run,wait,track});
  }
  function show(){
    const waves=nodes.map(n=>Number(n.value));
    const requires=$('depends').checked;
    const result=plan(waves,requires);
    const ok=!result.issue&&result.total<=550;
    $('amount').textContent=result.issue?'Invalid order':result.total+' ms';
    $('amount').className=ok?'good':'bad';
    $('note').textContent=result.issue||(ok?requires?
        'Within budget. Locale has finished before fonts start. Verify that ordering on the target.':
        'Within budget. Follow each producer to its marker and check the consumer still comes last.':
        'Over 550 ms. Each new group has to wait for all the markers of the previous one.');
    $('snippet').textContent=result.issue?'Resolve the dependency before generating a script.':result.script;
    for(const [i,job] of jobs.entries()){
      const bar=bars[i];
      const {start,end,enter,exit}=result.spans.find(s=>s.key===job.key);
      bar.run.style.left=start/9+'%';bar.run.style.width=(end-start)/9+'%';
      bar.wait.style.left=enter/9+'%';bar.wait.style.width=(exit-enter)/9+'%';
      const description=job.key+' runs '+start+' to '+end+' ms. Wait '+enter+' to '+exit+' ms.';
      bar.track.setAttribute('aria-label',description);
      bar.track.setAttribute('role','img');
      bar.track.title=description;
    }
  }
  function reset(parallel=false){
    nodes.forEach((n,i)=>{n.value=String(parallel?1:i+1)});
    $('depends').checked=false;
    show();
  }
  $('undo').onclick=()=>reset();
  $('solve').onclick=()=>reset(true);
  $('depends').onchange=show;
  reset();
  const {examples}=window.DownbeatFixture;
  const inspect=name=>window.Downbeat.analyze(examples[name].source,examples[name].log);
  const a=inspect('serial'),b=inspect('overlap');
  $('actualA').textContent=a.blocked.p95.toFixed(3);
  $('actualB').textContent=b.blocked.p95.toFixed(3);
  $('saved').textContent=(-window.Downbeat.compare(a,b).totalChange).toFixed(3);
  $('sample').textContent=window.Downbeat.instrument(examples.serial.source).text.split('\n').slice(5,9).join('\n');
  for(const button of document.querySelectorAll('[data-sample]')){
    button.onclick=()=>{
      const name=button.dataset.sample;
      const log=name.endsWith('.log');
      const data=examples[name.split('.')[0]][log?'log':'source'];
      const link=create('a');link.download=name;
      link.href=URL.createObjectURL(new Blob([data],{type:'text/plain'}));
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    };
  }
  for(const radio of document.querySelectorAll('input[name=answer]')){
    radio.onchange=()=>{
      const ans=$('feedback');
      ans.textContent=[
        'Try again. Removing a check lets the consumer run with missing resources.',
        'Correct. Readiness must still be checked. The measured difference only covers the four instrumented intervals on the host.',
        'Try again. Work between probes and time before the first marker are outside this total.'
      ][Number(radio.value)];
      ans.className=radio.value==='1'?'good':'bad';
    };
  }
})();
