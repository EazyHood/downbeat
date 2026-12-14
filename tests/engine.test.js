const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync}=require('node:fs');
const path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const db=require('../docs/engine.js');
const a='waitfor /dev/one\nwaitfor /dev/two 1.5\n';
const setup='[+script] project.script = {\n    '+a.replace('\n','\n    ')+'}\n';
function sample(src,ms,offset=14) {
  const ids=db.instrument(src).markers;
  return ids.map((id,i)=>{
    if(i%2)offset+=ms[(i-1)/2];else offset+=1;
    return 'TIMESTAMP: ('+id+') at '+(offset/1000).toFixed(6)+' seconds\n';
  }).join('');
}
const bad=code=>e=>e.code===code;

test('inline script with the original source line numbers and timeout defaults',()=>{
  const x=db.parseBuildfile('timestamp\n'+setup+'some-file\n');
  assert.deepEqual(x.waits.map(w=>[w.path,w.line,w.ms]),[['/dev/one',3,5000],['/dev/two',4,1500]]);
  assert.equal(x.inline,true);
  assert.equal(db.instrument('timestamp\n'+setup).needsTimestamp,false);
  assert.equal(db.instrument(setup).needsTimestamp,true);
});
test('standalone, inline, final newline, CRLF and BOM round trips',()=>{
  for(const raw of [a,a.trim(),'\uFEFF'+setup,setup.replaceAll('\n','\r\n'),a.replaceAll('\n','\r\n')]) {
    const {text,markers}=db.instrument(raw);
    assert.equal(markers.length,4);
    assert.equal(text.replace(/^[ \t]*\/proc\/boot\/timestamp -f [^\r\n]+(?:\r?\n)?/gm,'').trimEnd(),raw.trimEnd());
    assert.throws(()=>db.instrument(text),bad('REPEAT'));
  }
  assert.equal(db.parseBuildfile(a).prefix,db.parseBuildfile(a.replaceAll('\n','\r\n')).prefix);
  assert.throws(()=>db.instrument(a.replace('\n','\r\n')),bad('EOL'));
});
test('comments, outside commands, absolute external waits and reopen never enter the wait total',()=>{
  const s='waitfor /outside\n'+setup.replace('    waitfor /dev/one','  # waitfor /comment\n  /proc/boot/waitfor /dev/x 5 9\n  reopen /dev/con1\n  waitfor /dev/one');
  const p=db.parseBuildfile(s);
  assert.equal(p.waits.length,2);assert.equal(p.notes.length,2);
});
test('several binary script blocks and external inclusion require a deliberate split',()=>{
  assert.throws(()=>db.instrument(setup+setup),bad('MULTIPLE'));
  assert.throws(()=>db.instrument('[+script] x=external.sh'),bad('EXTERNAL'));
  assert.throws(()=>db.instrument('[+script] = {\n'+a),bad('BLOCK'));
  assert.throws(()=>db.instrument('[+boot] boot={\n'+a+'}'),bad('NO_SCRIPT'));
});
test('decline ambiguous source',()=>{
  for (const [t,code] of [['','EMPTY'],['abc','NONE'],['waitfor myfile','WAIT'],
    ['waitfor /dev/x 1.55','WAIT'],['waitfor /dev/x &','WAIT'],
    ['waitfor /dev/$VAR','PATH'],['[+external] waitfor /dev/x','MODIFIED'],
    ['[+external]\n'+a,'MODIFIED'],['waitfor /dev/x\\\n','CONTINUATION'],
    ['waitfor /dev/x 86401','TIME'],['\0','SIZE']]) {
    assert.throws(()=>db.instrument(t),bad(code));
  }
});
test('quotes and repeated path are distinguishable',()=>{
  const x=db.parseBuildfile('waitfor "/dev/one x" 0.2  # record\nwaitfor "/dev/one x"');
  assert.deepEqual(x.waits.map(w=>[w.nth,w.ms]),[[1,200],[2,5000]]);
});
test('clock deltas use integer microseconds and ignore unrelated messages',()=>{
  const log='console output\r\nTIMESTAMP: (Before Application) at 0.1250 seconds\r\n'+sample(a,[14.283,555.555],32000);
  const r=db.analyze(a,log);
  assert.equal(r.skipped,1);
  assert.equal(r.pairs[0].windows[1].start,15.283);
  assert.equal(r.pairs[0].windows[1].ms,555.555);
  assert.ok(Math.abs(r.blocked.p95-569.838)<1e-9);
  assert.equal(r.span.p95,570.838);
});
test('multiple reboots may reset timestamps only at a complete run boundary',()=>{
  const real=sample(a,[201,9],8900)+sample(a,[8,321],9);
  const s=db.analyze(a,real);
  assert.equal(s.pairs.length,2);assert.equal(s.index,0);
  assert.equal(s.blocked.p50,210);assert.equal(s.blocked.p95,329);
  assert.equal(s.pairs[1].longest.path,'/dev/two');
});
test('do not sum wait percentiles for a run-level budget',()=>{
  const s=db.analyze(a,sample(a,[45,0])+sample(a,[0,40])+sample(a,[25,5]));
  assert.equal(s.waits[0].p95+s.waits[1].p95,85);
  assert.equal(s.blocked.p95,45);assert.equal(s.blocked.p50,40);
  assert.equal(db.assess(s,45).pass,true);assert.equal(db.assess(s,44.9).pass,false);
  assert.throws(()=>db.assess(s,NaN),bad('BUDGET'));
});
test('reject mixed, truncated, reversed, empty and damaged probes',()=>{
  const good=sample(a,[10,20]);
  const lines=good.trim().split('\n');
  for(const [log,code] of [
    [good+lines[0],'TRUNCATED'],[lines.slice(1).join('\n'),'ORDER'],
    [good.replace(/L1_IN/,'L1_OUT'),'ORDER'],[good.replace('0.025000','0.001000'),'CLOCK'],
    [good.replace('seconds','cycles'),'DAMAGED'],['blank','FORMAT'],
    [sample(a+'\n',[10,20]),'SOURCE'],['TIMESTAMP: (other) at 4 seconds','NO_PROBES']])
    assert.throws(()=>db.analyze(a,log),bad(code));
});
test('a near limit is evidence for review, never a definite timeout',()=>{
  const r=db.analyze(a,sample(a,[4790,1499]));
  assert.deepEqual(r.waits.map(w=>w.nearCount),[1,1]);
});
test('align by path and occurrence across changed lines',()=>{
  const b='waitfor /dev/two 1.5\nwaitfor /dev/one\n';
  const c=db.compare(db.analyze(a,sample(a,[25,60])),db.analyze(b,sample(b,[38,50])));
  assert.equal(c.comparable,true);
  assert.deepEqual(c.waits.map(w=>w.change),[-22,25]);
  assert.equal(c.totalChange,3);
});
test('incomparable budgets or missing resources suppress the aggregate delta',()=>{
  for(const b of [a.replace('two','z'),a.replace('1.5','1.6')]) {
    const c=db.compare(db.analyze(a,sample(a,[25,60])),db.analyze(b,sample(b,[38,50])));
    assert.equal(c.comparable,false);
    assert.equal(c.totalChange,null);
  }
});
test('p95 follows nearest rank, even with repeated totals',()=>{
  const arr=Array.from({length:20},(_,i)=>i+1);
  assert.deepEqual(db.statistics(arr),{p50:10,p95:19,min:1,max:20});
});
test('CLI no overwrite, budget, error and comparison exit codes',()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'db-check-'));
  const cli=path.resolve(__dirname,'../bin/downbeat.js');
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',windowsHide:true});
  const b=a.replace('/dev/one','/dev/third');
  const f={'a':a,'b':b,'log':sample(a,[19,21]),'newlog':sample(b,[5,21])};
  try {
    for(const [file,s] of Object.entries(f))writeFileSync(path.join(dir,file),s);
    assert.equal(run('instrument','a','probed').status,0);
    assert.equal(run('instrument','a','probed').status,1);
    assert.equal(run('instrument','a','a').status,1);
    assert.equal(readFileSync(path.join(dir,'a'),'utf8'),a);
    assert.equal(run('report','a','log','--budget','40').status,0);
    assert.equal(run('report','a','log','--budget','39').status,2);
    assert.equal(run('report','b','log').status,1);
    assert.equal(run('compare','a','log','b','newlog','--budget','22').status,3);
    assert.equal(JSON.parse(run('markers','log').stdout).length,4);
  } finally {
    for (const name of [...Object.keys(f),'probed']) {
      try {unlinkSync(path.join(dir,name))}catch(e){if(e.code!=='ENOENT')throw e}
    }
    rmdirSync(dir);
  }
});
test('preserve the first standalone command, BOM and no final newline',()=>{
  const source='\uFEFFwaitfor /dev/one';
  const added=db.instrument(source);
  assert.ok(added.text.startsWith('\uFEFF/proc/boot/'));
  assert.equal(added.text.split('\n')[1],source.slice(1));
  assert.ok(added.text.endsWith('_OUT'));
  assert.equal(db.analyze(source,sample(source,[449.015])).blocked.p95,449.015);
});
test('a merged or orphaned tagged record invalidates the batch',()=>{
  const log=sample(a,[3,4]);
  assert.throws(()=>db.analyze(a,log+log.replaceAll('TIMESTAMP:','')),bad('DAMAGED'));
  assert.throws(()=>db.analyze(a,log.replace('\n',' ')),bad('DAMAGED'));
  assert.throws(()=>db.analyze(a,log.replace('(DB8_','(extra DB8_')),bad('DAMAGED'));
});
test('an exact budget is inclusive at microsecond resolution',()=>{
  const captured=db.analyze(a,sample(a,[20.005,429.01]));
  assert.equal(db.assess(captured,449).pass,false);
  assert.equal(db.assess(captured,449.015).pass,true);
});
