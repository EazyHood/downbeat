#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const core=require('../docs/engine.js');
const help=[
  'DOWNBEAT  /  QNX 8 boot review',
  'node bin/downbeat.js instrument source.build new.build',
  'node bin/downbeat.js markers timestamp.log',
  'node bin/downbeat.js report source.build downbeat.log [--budget ms]',
  'node bin/downbeat.js compare base.build base.log new.build new.log [--budget ms]',
  '',
  'Status 0 OK, 1 invalid input, 2 over budget, 3 incomparable wait lists.',
  'Status checks use the p95 sum of observed wait intervals in each run.',
  'All durations are milliseconds. No input commands are executed.'
].join('\n');

function read(p) {
  if (!p || !fs.statSync(p).isFile() || fs.statSync(p).size>12e6)
    throw Error('Provide a text file below 12 MB.');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(p));
}
function summary(result) {
  const {src,skipped,blocked,span,waits,index,pairs}=result;
  return {version:core.VERSION,source:src.prefix,runs:pairs.length,unrelatedStamps:skipped,
    waitTotalMs:blocked,firstToLastMs:span,
    nearLimit:waits.some(w=>w.nearCount>0),notes:src.notes,waits:waits.map(w=>({
        line:w.line,path:w.path,occurrence:w.nth,timeoutMs:w.budget,
        p50:w.p50,p95:w.p95,min:w.min,max:w.max,nearCount:w.nearCount
    })),medianRun:index+1};
}
function main(argv) {
  let [mode,...args]=argv;
  if (!mode || mode==='--help' || mode==='help') {console.log(help);return 0;}
  let budget=null;
  if (args.includes('--budget')) {
    const i=args.indexOf('--budget');
    if (i!==args.length-2 || !/^\d+(?:\.\d+)?$/.test(args[i+1]) ||
        !['compare','report'].includes(mode)) throw Error('Use --budget ms after the filenames.');
    budget=Number(args.pop());args.pop();
  }
  const print=v=>console.log(JSON.stringify(v,null,2));
  if (mode==='instrument'&&args.length===2) {
    const result=core.instrument(read(args[0]));
    fs.writeFileSync(args[1],result.text,{flag:'wx'});
    print({source:result.prefix,probes:result.markers.length,output:args[1],notes:result.notes,
      checkTimestamp:result.needsTimestamp?'Include timestamp in /proc/boot on the target.':'Check timestamp resolves on the target.'});
    return 0;
  }
  if (mode==='markers' && args.length===1) {
    print(core.events(read(args[0])).map(e=>({line:e.line,label:e.label,us:e.us})));
    return 0;
  }
  if ((mode==='compare'&&args.length===4)||(mode==='report'&&args.length===2)) {
    const first=core.analyze(read(args[0]),read(args[1]));
    const second=mode==='compare'?core.analyze(read(args[2]),read(args[3])):null;
    const comparison=second?core.compare(first,second):null;
    const gate=budget===null?null:core.assess(second||first,budget);
    print({baseline:summary(first),candidate:second?summary(second):null,comparison,gate});
    if (comparison&&!comparison.comparable) return 3;
    return gate&&!gate.pass?2:0;
  }
  throw Error(help);
}
try {process.exitCode=main(process.argv.slice(2));}
catch(e) {console.error('downbeat · '+e.message);process.exitCode=1;}
