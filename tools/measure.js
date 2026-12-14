#!/usr/bin/env node
/* Record only the two built-in examples. The application never launches an imported file.
 * The file markers are real. Delays are controlled workloads, not QNX board measurements.
 */
const {mkdtemp, readFile, access, writeFile, mkdir} = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {setTimeout:delay} = require('node:timers/promises');
const core = require('../docs/engine.js');
const root = path.join(__dirname,'..');
const bin = process.argv[2] && path.resolve(process.argv[2]);
const rounds = Number(process.argv[3]||10);
const allowed = ['panel','fonts','colour','locale'];
const portable = process.argv[2]==='--js';

async function ready(name,ms,folder) {
  if (!allowed.includes(name) || !Number.isInteger(ms) || ms>2000) throw Error('Fixture changed');
  if (portable) {
    await delay(ms);
    await writeFile(path.join(folder,'db-'+name),'',{flag:'wx'});
    return;
  }
  await new Promise((resolve,reject)=>{
    const p=spawn(bin,[name,String(ms)],{cwd:folder,windowsHide:true,stdio:'ignore'});
    p.on('error',reject);
    p.once('exit',code=>code===0?resolve():reject(Error('Readiness producer returned '+code)));
  });
}
async function record(raw) {
  const src=core.parseBuildfile(raw);
  const lines=src.lines.slice(src.open+1,src.close);
  const dir=await mkdtemp(path.join(os.tmpdir(),'downbeat-run-'));
  const clock=process.hrtime.bigint();
  const time=()=>Number(process.hrtime.bigint()-clock)/1e6;
  let log='',started=0;
  const tasks=[];
  const stamp=s=>{log+='TIMESTAMP: ('+src.prefix+s+') at '+(time()/1000).toFixed(6)+' seconds\n'};
  try {
    for (const [i,line] of lines.entries()) {
      const launch=/^\s*\/proc\/boot\/db-ready ([a-z]+) (\d+) &$/.exec(line);
      if (launch) {
        const p=ready(launch[1],Number(launch[2]),dir);
        p.catch(()=>{});
        tasks.push(p);
        started++;
        continue;
      }
      if (line.trim()==='display_msg Downbeat example complete') continue;
      const w=src.waits.find(z=>z.line===src.open+2+i);
      if (!w || !allowed.some(key=>w.path==='/dev/shmem/db-'+key)) throw Error('Unexpected sample directive');
      const target=path.join(dir,path.basename(w.path));
      stamp(w.tag+'_IN');
      const start=time();
      for (;;) {
        try { await access(target); break; } catch(e){ if(e.code!=='ENOENT') throw e; }
        if (time()-start>w.ms) throw Error('Producer failed to signal within budget.');
        await delay(100);
      }
      stamp(w.tag+'_OUT');
    }
    await Promise.all(tasks);
    if (started!==4) throw Error('Expected four launches.');
    return log;
  } finally {
    await Promise.allSettled(tasks);
    // Only the four markers and the empty directory created by this invocation.
    const {unlink,rmdir}=require('node:fs/promises');
    for (const id of allowed) {
      try {await unlink(path.join(dir,'db-'+id));} catch(e) {if(e.code!=='ENOENT') throw e;}
    }
    await rmdir(dir);
  }
}

async function main() {
  if (!bin || !Number.isInteger(rounds) || rounds<=0 || rounds>100)
    throw Error('Usage: node tools/measure.js <path-to-db-ready | --js> [1..100]');
  const report={kind:portable?'Host timers':'Host C fixture',platform:process.platform+' '+process.arch,
                rounds,intervalMs:100,version:core.VERSION,examples:{}};
  for (const name of ['serial','overlap']) {
    const source=await readFile(path.join(root,'examples',name+'.build'),'utf8');
    report.examples[name]={source,log:''};
  }
  // Alternate order to avoid measuring only one variant on a cold host.
  for (let i=0;i<rounds;i++) {
    for (const name of i%2?['overlap','serial']:['serial','overlap']) {
      const article=report.examples[name];
      article.log+=await record(article.source);
    }
    console.log('Paired measurements:',i+1);
  }
  for (const name of ['serial','overlap']) {
    const item=report.examples[name];
    const result=core.analyze(item.source,item.log);
    if (result.pairs.length!==rounds) throw Error('Incomplete measurement');
    console.log(name,result.blocked);
  }
  const folder=path.resolve(process.argv[4]||path.join(root,'capture'));
  await mkdir(folder,{recursive:true});
  // Never replace a previous measurement directory.
  for (const name of ['serial','overlap'])
    await writeFile(path.join(folder,name+'.log'),report.examples[name].log,{flag:'wx'});
  await writeFile(path.join(folder,'runs.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  await writeFile(path.join(folder,'session.js'),'window.DownbeatFixture='+JSON.stringify(report).replaceAll('<','\\u003c')+';\n',{flag:'wx'});
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
