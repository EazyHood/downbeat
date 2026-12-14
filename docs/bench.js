/* A deliberately local workbench. Inputs are parsed by the same module as the CLI.
 * Imported text is rendered only with textContent. No session data persist. */
(() => {
  'use strict';
  const core=window.Downbeat, demo=window.DownbeatFixture;
  const by=id=>document.getElementById(id);
  const node=(name,cls='',text='')=>{
    const el=document.createElement(name);
    if(cls)el.className=cls;
    el.textContent=text;
    return el;
  };
  const desc={a:'Baseline',b:'Candidate'};
  const $format=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
  const ms=n=>n===undefined?'—':$format.format(n);
  const sign=n=>(n>0?'+':n<0?'−':'')+ms(Math.abs(n));
  const near=value=>value>0&&value<.1?'<0.1':ms(value);
  const safeName=s=>s.split(/[\\/]/).at(-1).replace(/[^a-zA-Z0-9._-]/g,'_').slice(-80);
  const state={kind:'fixture',a:null,b:null,view:'compare',focus:'b',selected:'',rows:[],comparison:null,heading:''};
  function parse(item,name) {
    return {...core.analyze(item.source,item.log),raw:item.source,log:item.log,name};
  }
  function session(a,b,kind) {
    state.kind=kind;state.a=a;state.b=b;
    original=normalized=by('input').value='';
    by('sourcePicker').value='';
    state.comparison=b?core.compare(a,b):null;
    state.view=b?'compare':'a';
    state.focus=b?'b':'a';
    state.heading=kind==='fixture'?'Display service startup':(b?'Capture comparison':'Boot capture');
    const s=b&&state.comparison.comparable?state.comparison.waits:[];
    const best=s.length?s.reduce((x,y)=>y.change<x.change?y:x):null;
    const longest=(b||a).waits.reduce((x,y)=>y.p95>x.p95?y:x);
    state.selected=best&&best.change<0?best.path+'\u0000'+best.nth:longest.key;
    by('kind').textContent=kind==='fixture'?'Example · Host C fixture':'Local files';
    by('profile').textContent=a.pairs.length+(b?' + '+b.pairs.length:'')+' recorded runs';
    by('name').textContent=state.heading;
    by('reset').hidden=kind==='fixture';
    by('provenance').textContent=kind==='fixture'?
      'These examples use four independent C processes with controlled delays. The host recorded real file readiness on '+demo.platform+
      ' at '+demo.intervalMs+' ms polling intervals. These timings illustrate a scheduling effect. They are not target board results.':
      'Showing your imported source and log files. All calculations run in this tab. Close the tab to clear the capture.';
    by('notes').open=false;
    paint();
  }
  function restore() {
    by('budget').value='550';
    session(parse(demo.examples.serial,'serial.build'),parse(demo.examples.overlap,'overlap.build'),'fixture');
  }
  function visible() {return state.view==='compare'?['a','b']:[state.view];}
  const active=()=>state[visible().at(-1)];
  function budget() {
    const field=by('budget');
    const ok=field.value.trim()!==''&&Number.isFinite(field.valueAsNumber)&&field.valueAsNumber>=0&&field.valueAsNumber<=99999999;
    field.setAttribute('aria-invalid',String(!ok));
    if(!ok) return null;
    return core.assess(active(),field.valueAsNumber);
  }
  function renderBudget() {
    const gate=budget();
    by('status').textContent=gate?(gate.pass?'PASS':'FAIL'):'CHECK';
    by('status').className=gate?.pass?'good':'bad';
    const exact=active().blocked.p95.toFixed(3)+' ms · '+(active()===state.a?'Baseline':'Candidate');
    by('status').title=!gate?'Use a nonnegative budget.':exact;
    by('precision').textContent=gate?exact:'Set a budget from 0 to 99,999,999 ms.';
    by('precision').hidden=!!gate&&Math.abs(gate.delta)>.1;
  }
  function totals() {
    by('totals').replaceChildren();
    const line=node('div','scoreLine');
    for(const [i,k] of visible().entries()) {
      if(i)line.append(node('span','arrow','→'));
      line.append(node('span','',ms(state[k].blocked.p95)));
    }
    line.append(node('small','','ms'));
    by('totals').append(line);
    const comparing=state.view==='compare';
    const v=comparing?state.comparison.totalChange:active().blocked.p50;
    by('changeTitle').textContent=comparing?'Change at P95':'Wait total · P50';
    const cls=comparing?(v===null?'flat':v<0?'good':v>0?'bad':'flat'):'';
    const d=node('div','scoreLine '+cls);
    const metric=node('span','',v===null?'N/A':comparing?sign(v):ms(v));
    d.append(metric);
    if(v!==null)d.append(node('small','','ms'));
    by('change').replaceChildren(d);
    renderBudget();
    const warn=[];
    if(comparing&&!state.comparison.comparable)warn.push('The path list or a timeout changed. Aggregate deltas are hidden. Review additions and removals.');
    for (const k of visible()) {
      const f=state[k];
      if(f.pairs.length<20)warn.push(desc[k]+' has fewer than 20 runs. P95 is the slowest observation.');
      if(f.waits.some(w=>w.nearCount))warn.push(desc[k]+' has a wait within 5% of its limit or longer. Verify readiness.');
      if(f.src.notes.length)warn.push(desc[k]+' has operations outside this measurement on line '+f.src.notes.map(x=>x.line).join(', ')+'.');
    }
    by('warnings').textContent=warn.join(' ');
    by('warnings').hidden=!warn.length;
  }
  const keyMark=(k,text)=>{
    const box=node('span','key');box.append(node('span','square '+k),node('span','',text));return box;
  };
  function scale(end) {
    const segments=window.innerWidth<670?3:6;
    const order=Math.pow(10,Math.floor(Math.log10(Math.max(.01,end)/segments)));
    const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(t=>t*order*segments>=end-1e-9)*order;
    return {step,count:segments,width:step*segments};
  }
  function grid(el,scale,labels) {
    for(let j=0;j<=scale.count;j++) {
      const t=node('i','tick');
      t.style.left=100*j/scale.count+'%';
      if(labels)t.append(node('i','',ms(j*scale.step)));
      el.append(t);
    }
  }
  function chart() {
    const shown=visible(),compare=shown.length===2;
    const labels=new Map();
    for(const k of shown) {
      const s=state[k],row=s.pairs[s.index];
      for(const w of row.windows) {
        if(!labels.has(w.key))labels.set(w.key,{id:w.key,path:w.path,nth:w.nth});
        labels.get(w.key)[k]=w;
      }
    }
    state.rows=[...labels.values()];
    if(!labels.has(state.selected))state.selected=state.rows[0].id;
    const bounds=scale(Math.max(...shown.map(k=>state[k].pairs[state[k].index].span)));
    const el=by('chart');el.replaceChildren();
    const head=node('div','axis'),ticks=node('div','ticks');
    grid(ticks,bounds,true);
    head.append(node('span','','Resource'),ticks,node('span','','Wait · ms'));el.append(head);
    for(const [i,r] of state.rows.entries()) {
      const btn=node('button','wait'+(compare?'':' sole'));
      const prefix=node('span','resource');
      const path=node('span','path');
      path.append(node('bdi','',r.path+(r.nth>1?' #'+r.nth:'')));
      path.title=r.path;
      prefix.append(node('small','',String(i+1).padStart(2,'0')),path);
      const rack=node('span','rack');grid(rack,bounds,false);
      const number=node('span','duration');
      const text=[];
      for(const k of shown) {
        const w=r[k];number.append(node('span',k,w?near(w.ms):'—'));
        if(!w)continue;
        const bar=node('i','bar '+k);
        bar.style.left='min(calc(100% - 2px), '+100*w.start/bounds.width+'%)';
        bar.style.width=100*w.ms/bounds.width+'%';
        bar.style.animationDelay=Math.min(210,45*i)+'ms';
        rack.append(bar);
        text.push(desc[k]+' · line '+w.line+' · '+w.ms.toFixed(3)+' ms');
      }
      btn.append(prefix,rack,number);
      btn.title=r.path+'\n'+text.join('\n');
      btn.setAttribute('aria-label',r.path+' occurrence '+r.nth+' · '+text.join(', '));
      btn.addEventListener('click',()=>choose(r.id));
      btn.addEventListener('keydown',e=>{
        if(!['ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();const j=(i+(e.key==='ArrowDown'?1:-1)+state.rows.length)%state.rows.length;
        choose(state.rows[j].id);state.rows[j].button.focus();
      });
      r.button=btn;el.append(btn);
    }
    by('legend').replaceChildren(...shown.map(k=>keyMark(k,desc[k]+' · '+state[k].name)));
    by('representative').textContent='Median runs · '+shown.map(k=>desc[k]+' #'+(state[k].index+1)).join(' and ');
    choose(state.selected);
  }
  function choose(id) {
    state.selected=id;
    for(const r of state.rows)r.button.setAttribute('aria-pressed',String(r.id===id));
    const row=state.rows.find(r=>r.id===id);
    const sources=visible().filter(k=>row[k]);
    if(!sources.includes(state.focus))state.focus=sources.at(-1);
    const revision=by('revision');
    for(const opt of revision.options)opt.disabled=!sources.includes(opt.value);
    revision.value=state.focus;
    revision.disabled=sources.length<2;
    const sel=state[state.focus], w=row[state.focus],line=w.line;
    by('source').replaceChildren();
    const lo=Math.max(0,Math.min(sel.src.lines.length-8,line-4));
    for(let i=lo;i<Math.min(lo+8,sel.src.lines.length);i++) {
      const raw=sel.src.lines[i];
      const tag=i+1===line?'here':raw.trim().startsWith('#')?'note':raw.trim().startsWith('waitfor ')?'cmd':'';
      const item=node('div',tag);
      item.append(node('span','',String(i+1)),document.createTextNode(raw||' '));by('source').append(item);
    }
    by('source').scrollTop=0;
    by('source').scrollLeft=0;
    by('location').textContent='Line '+line+' · '+ms(w.budget)+' ms limit';
    by('resource').textContent=row.path;
    const distributions=sources.map(k=>{
      const i=state[k].waits.findIndex(o=>o.key===id);
      return {k,values:state[k].pairs.map(p=>p.windows[i]),summary:state[k].waits[i]};
    });
    const max=Math.max(1,...distributions.map(d=>d.summary.max));
    by('dist').replaceChildren();
    for(const {k,values,summary} of distributions) {
      const bins=node('div','strip');bins.style.setProperty('--tone',k==='a'?'var(--orange)':'var(--teal)');
      const group=Math.ceil(values.length/52);
      for(let j=0;j<values.length;j+=group) {
        const part=values.slice(j,j+group);
        const z=Math.max(...part.map(v=>v.ms));
        const bar=node('span',part.some(s=>s.nearLimit)?'near':'');
        bar.style.setProperty('--h',100*z/max+'%');
        bar.title=(group===1?'Run '+(j+1):'Peak of runs '+(j+1)+'–'+(j+part.length))+' · '+z.toFixed(3)+' ms';bins.append(bar);
      }
      const strip=node('div','series');strip.append(keyMark(k,desc[k]),bins,node('code','',near(summary.p95)+' ms'));
      by('dist').append(strip);
    }
    by('sampleSize').textContent='P95 · ms';
    const text=[];
    if(distributions.length===2) {
      const diff=distributions[1].summary.p95-distributions[0].summary.p95;
      text.push('P95 '+(diff===0?'did not change.':(diff>0?'grew by ':'fell by ')+near(Math.abs(diff))+' ms.'));
      if(distributions[0].summary.budget!==distributions[1].summary.budget)text.push('The timeout was changed.');
    }
    const local=distributions.find(z=>z.k===state.focus).summary;
    text.push(desc[state.focus]+' median '+near(local.p50)+' ms. '+(local.nearCount?
      local.nearCount+' run(s) approached the timeout. Inspect the resource.':'No runs near the limit.'));
    if(distributions.some(s=>s.values.length>52))text.push('Bars show consecutive group maxima.');
    by('explain').textContent=text.join(' ');
  }
  function paint() {
    for(const b of document.querySelectorAll('[data-view]')){
      b.hidden=!state.b;
      b.setAttribute('aria-pressed',String(b.dataset.view===state.view));
    }
    by('mode').hidden=!state.b;
    totals();chart();
  }

  function save(name,text,type='text/plain') {
    const url=URL.createObjectURL(new Blob([text],{type}));
    const link=node('a');link.href=url;link.download=safeName(name);
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function exportReport() {
    const gate=budget();
    if(!gate){by('budget').focus();return;}
    const lines=['DOWNBEAT 1.0    QNX 8 BOOT REVIEW','',
      state.kind==='fixture'?'Controlled host C fixture. Real host timings. No board measurements.':'Locally imported capture.',
      'Units: ms. P50 and P95 use nearest ranks. Total = sum of intervals per run.',
      'Intervals include probe overhead. Near limit means >=95% of the configured wait.',
      'Check readiness independently. These measurements do not identify a timeout.',
      'Budget '+gate.budget+' ms on '+(active()===state.b?'candidate':'baseline')+': '+(gate.pass?'PASS':'FAIL')];
    if(state.view==='compare')lines.push(state.comparison.comparable?
      'Change in wait total P95: '+state.comparison.totalChange.toFixed(3)+' ms.':
      'Wait resources or configured timeouts differ. Do not compare aggregate durations.');
    if(!by('warnings').hidden)lines.push(by('warnings').textContent);
    for(const k of visible()) {
      const a=state[k];
      lines.push('',desc[k].toUpperCase()+'   '+a.name+'   '+a.src.prefix+'   '+a.pairs.length+' runs',
        'Total P50: '+a.blocked.p50.toFixed(3)+'    P95: '+a.blocked.p95.toFixed(3),
        'Line    P50(ms)     P95(ms)     Limit(ms)   Near   Path');
      for(const w of a.waits)lines.push([String(w.line).padEnd(7),w.p50.toFixed(3).padEnd(11),w.p95.toFixed(3).padEnd(11),
        String(w.budget).padEnd(11),String(w.nearCount).padEnd(6),w.path].join(' '));
    }
    save('downbeat-report.txt',lines.join('\n')+'\n');
  }

  async function fileText(id) {
    const f=by(id).files[0];
    if(!f||!f.size)throw Error('Choose a nonempty '+(id.endsWith('Log')?'log':'buildfile')+'.');
    if(f.size>12000000)throw Error('Select a file smaller than 12 MB.');
    const data=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer());
    return {name:safeName(f.name),data};
  }
  async function openRun(name) {
    const src=await fileText(name+'Src'),log=await fileText(name+'Log');
    return parse({source:src.data,log:log.data},src.name);
  }
  by('import').onclick=()=>{by('openError').textContent='';by('openPanel').showModal()};
  by('compareInput').onchange=e=>{by('candidate').hidden=!e.target.checked;};
  by('openPanel').addEventListener('change',()=>{by('openError').textContent='';});
  by('apply').onclick=async()=>{
    try {
      by('apply').disabled=true;
      const a=await openRun('base');
      const b=by('compareInput').checked?await openRun('new'):null;
      if(!by('openPanel').open)return;
      session(a,b,'local');
      by('openPanel').close();
    } catch(err){by('openError').textContent=err.message}
    finally {by('apply').disabled=false;}
  };
  let original='',normalized='';
  function currentSource(){
    const edited=by('input').value;
    return normalized===edited?original:edited;
  }
  let timer=0;
  function preview() {
    clearTimeout(timer);
    const show=by('preview'),alert=by('probeError');
    try{
      const info=core.instrument(currentSource());
      by('analysis').textContent=(info.markers.length/2)+' waits · '+info.markers.length+' foreground probes · '+
        (info.needsTimestamp?'Include timestamp in the image.':'Check /proc/boot/timestamp is available.')+' Save the original for matching.';
      const first=info.text.indexOf('/proc/boot/timestamp -f /dev/shmem/downbeat.log '+info.markers[0]);
      show.textContent=(first>250?'…\n':'')+info.text.slice(Math.max(0,first-250),first+1100)+(info.text.length>first+1100?'\n…':'');
      show.hidden=false;
      alert.textContent=info.notes.map(z=>'L'+z.line+' '+z.message).join(' ');
      by('probed').disabled=false;
    } catch(e){
      by('probed').disabled=true;
      by('analysis').textContent='';show.hidden=true;alert.textContent=e.message;
    }
  }
  function sourceInput(s) {
    original=s;by('input').value=s;normalized=by('input').value;preview();
  }
  by('input').oninput=()=>{by('probed').disabled=true;clearTimeout(timer);timer=setTimeout(preview,140)};
  by('sourcePicker').onchange=async()=>{
    try {sourceInput((await fileText('sourcePicker')).data);}
    catch(e){sourceInput('');by('probeError').textContent=e.message;}
  };
  by('probe').onclick=()=>{
    if(!by('input').value||by('input').value===normalized&&(original===state.a.raw||original===state.b?.raw))sourceInput(state[state.focus].raw);
    by('prepare').showModal();
  };
  by('probed').onclick=()=>{try{save('timed.build',core.instrument(currentSource()).text)}catch(e){preview()}};
  by('unprobed').onclick=()=>save('original.build',currentSource());
  by('downloadSource').onclick=()=>save(state[state.focus].name,state[state.focus].raw);
  by('downloadLog').onclick=()=>save(desc[state.focus].toLowerCase()+'.log',state[state.focus].log);
  by('export').onclick=exportReport;
  by('reset').onclick=()=>{
    for(const id of ['sourcePicker','baseSrc','baseLog','newSrc','newLog'])by(id).value='';
    original=normalized=by('input').value='';
    restore();
  };
  for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();
  for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>{
    state.view=b.dataset.view;
    if(state.view!=='compare')state.focus=state.view;
    paint();
  };
  by('revision').onchange=e=>{state.focus=e.target.value;choose(state.selected)};
  by('budget').oninput=renderBudget;
  const narrow=matchMedia('(max-width:669px)');
  narrow.addEventListener('change',chart);
  restore();
})();
