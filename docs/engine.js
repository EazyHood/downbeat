/* Downbeat · boot script timing for QNX SDP 8. Runs offline in Node or a browser. */
(function (root, build) {
  'use strict';
  const api = build();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Downbeat = api;
})(globalThis, function () {
  'use strict';

  const VERSION = '1.0.0';
  class InputError extends Error {
    constructor(code, message, line) {
      super((line ? 'Line '+line+' · ' : '')+message);
      this.code = code;
      this.line = line;
      this.name = 'InputError';
    }
  }
  function check(ok, code, reason, line) {
    if (!ok) throw new InputError(code,reason,line);
  }
  function readText(value, cap, name) {
    check(typeof value==='string' && value.trim(), 'EMPTY', 'Choose a nonempty '+name+'.');
    check(value.length<=cap && !value.includes('\0'), 'SIZE', 'Expected a small text '+name+'.');
    return value.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  }
  // This is a source identity check, not a cryptographic signature. LF and CRLF match.
  function stamp(s) {
    let h=2166136261;
    for (const b of new TextEncoder().encode(s)) h=Math.imul(h^b,16777619);
    return (h>>>0).toString(16).toUpperCase().padStart(8,'0');
  }

  function parseBuildfile(raw) {
    const source=readText(raw, 1500000,'buildfile');
    check(!/DB8_[0-9A-F]{8}_/.test(source),'REPEAT',
      'This file already contains probes. Choose the original buildfile.');
    const lines=source.split('\n');
    const hasScript=/^\s*\[[^\]\n]*\+script\b/m.test(source);
    let open=-1,close=-1;
    const waits=[], notes=[], occurrence=new Map();
    const prefix='DB8_'+stamp(source)+'_';
    for (let i=0;i<lines.length;i++) {
      const n=i+1, text=lines[i].trim();
      if (!text || text.startsWith('#')) continue;
      if (/^\[[^\]]*\+script\b/.test(text)) {
        check(open<0, 'MULTIPLE', 'Review one inline [+script] block at a time.',n);
        check(/^\[[^\]]+\]\s*(?:\[[^\]]+\]\s*)*(?:[^\s={}]+\s*)?=\s*\{\s*(?:#.*)?$/.test(text),
              'EXTERNAL', 'Paste the contents of an external script as a standalone source.',n);
        open=i;
        continue;
      }
      if (hasScript && (open<0 || close>=0)) continue;
      if (hasScript && /^}\s*(?:#.*)?$/.test(text)) {close=i;continue;}
      if (!hasScript && (/^(\[.*?\]\s*)?[^\s=]*\s*=\s*{/.test(text)||/^}$/.test(text)))
        throw new InputError('NO_SCRIPT','Use a [+script] block or a standalone boot script.',n);
      if (/\\\s*$/.test(text)) throw new InputError('CONTINUATION',
        'Split continued commands before instrumentation. The source has not been changed.',n);
      if (/^(?:\[[^\]]+\]\s*)+(?:waitfor\b|$)/.test(text)) {
        throw new InputError('MODIFIED','A modifier changes the scope or semantics of waitfor. Review it manually.',n);
      }
      if (/^(?:\/\S+\/waitfor|reopen)\b/.test(text)) {
        notes.push({line:n,message:'This operation can block, but is outside the internal waitfor measurement.'});
      }
      if (!/^waitfor(?:\s|$)/.test(text)) continue;
      const match=/^waitfor\s+(?:"(\/[^"\r\n]+)"|(\/[^\s#]+))(?:\s+(\d+(?:\.\d)?))?\s*(?:#.*)?$/.exec(text);
      check(match,'WAIT','Expected waitfor /absolute/path plus an optional timeout in tenths of a second.',n);
      const path=match[1]||match[2],limit=match[3]===undefined?5:Number(match[3]);
      check(!/[\\\x00-\x1f&|;$*<>{}]/.test(path)&&path.length<=512,'PATH','Use a literal resource path.',n);
      check(Number.isFinite(limit) && limit<=86400,'TIME','Review the timeout before recording.',n);
      const nth=(occurrence.get(path)||0)+1;
      occurrence.set(path,nth);
      waits.push({line:n,path,nth,key:path+'\u0000'+nth,ms:Math.round(limit*1000),tag:'L'+n});
      check(waits.length<=160,'COUNT','Review up to 160 waits in one pass.',n);
    }
    check(!hasScript||close>open,'BLOCK','Close the inline [+script] block before recording.');
    check(waits.length>0,'NONE','No internal waitfor commands were found.');
    const inline=hasScript;
    if (!inline) {
      open=-1;
      close=lines.length-(lines.at(-1)===''?1:0);
    }
    const crlf=raw.includes('\r\n');
    check(!crlf||!/\n/.test(raw.replace(/\r\n/g,'')),'EOL','Normalize mixed line endings before recording.');
    check(!/\r(?!\n)/.test(raw),'EOL','Use LF or CRLF line endings.');
    return {source,prefix,lines,open,close,inline,crlf,bom:raw.startsWith('\uFEFF'),waits,notes};
  }

  // Bracket waits with foreground probes. End the interval at the final return,
  // so an intentionally long-running foreground shell later on cannot mask it.
  function instrument(raw) {
    const src=parseBuildfile(raw),dest=[],markers=[];
    let last=0;
    for (const w of src.waits) {
      const line=src.lines[w.line-1], indent=/^\s*/.exec(line)[0];
      const mark=end=>{
        const name=src.prefix+w.tag+'_'+end;
        markers.push(name);
        return indent+'/proc/boot/timestamp -f /dev/shmem/downbeat.log '+name;
      };
      for(let j=last;j<w.line-1;j++) dest.push(src.lines[j]);
      dest.push(mark('IN'),line,mark('OUT'));
      last=w.line;
    }
    const text=(src.bom?'\uFEFF':'')+dest.join(src.crlf?'\r\n':'\n')+(src.lines.length>last?
       (src.crlf?'\r\n':'\n')+src.lines.slice(last).join(src.crlf?'\r\n':'\n'):'');
    return {text,markers,prefix:src.prefix,notes:src.notes,
      needsTimestamp:!src.lines.some((s,i)=>(!src.inline||i<src.open||i>src.close)&&
          /^(?:\[[^\]]+\]\s*)?(?:\/proc\/boot\/timestamp\s*=\s*)?(?:\S*\/)?timestamp(?:\s*#.*)?$/.test(s.trim()))};
  }

  function events(log) {
    const text=readText(log,8000000,'timestamp log');
    const out=[];
    const pattern=/TIMESTAMP:\s*\((.*?)\)\s+at\s+(\d+(?:\.\d+)?)\s+seconds\b/;
    let line=0;
    for (const row of text.split('\n')) {
      line++;
      if (!row.includes('TIMESTAMP:')) {
        check(!row.includes('DB8_'),'DAMAGED','A probe is missing its timestamp header.',line);
        continue;
      }
      if (row.includes('DB8_')) {
        check(row.indexOf('TIMESTAMP:')===row.lastIndexOf('TIMESTAMP:')&&row.indexOf('DB8_')===row.lastIndexOf('DB8_'),
              'DAMAGED','Keep exactly one probe per log line.',line);
      }
      const m=pattern.exec(row);
      if (!m) {
        check(!row.includes('DB8_'),'DAMAGED','Malformed probe in the timestamp log.',line);
        continue;
      }
      check(!row.includes('DB8_')||m[1].startsWith('DB8_'),'DAMAGED','Malformed probe name.',line);
      const ticks=Math.round(Number(m[2])*1e6);
      check(Number.isSafeInteger(ticks)&&ticks>=0,'RANGE','Invalid timestamp.',line);
      check(m[1].length<=2048 && out.length<100000,'COUNT','Split this log before reviewing.',line);
      out.push({label:m[1],us:ticks,line});
    }
    check(out.length,'FORMAT','Expected TIMESTAMP: (label) at 0.123456 seconds.');
    return out;
  }

  function measure(src,log) {
    const rows=events(log), count=src.waits.length*2;
    let pairs=[], stamps=[], expected=0, skipped=0;
    for (const event of rows) {
      if (!event.label.startsWith('DB8_')) {skipped++;continue;}
      check(event.label.startsWith(src.prefix),'SOURCE',
        'Log and source disagree. Restore the original buildfile for this run.',event.line);
      const wait=src.waits[expected>>1],suffix=expected%2?'OUT':'IN';
      check(event.label===src.prefix+wait.tag+'_'+suffix,'ORDER',
        'An entry or exit marker is missing, duplicated or out of order. Expected '+wait.tag+'_'+suffix+'.',event.line);
      check(!stamps.length||event.us>=stamps.at(-1),'CLOCK','Time goes backwards inside one run.',event.line);
      stamps.push(event.us);
      if (++expected===count) {
        check(pairs.length<2000,'MANY','Split logs longer than 2,000 runs.');
        const origin=stamps[0];
        const windows=src.waits.map((w,i)=>{
          const start=(stamps[2*i]-origin)/1000;
          const end=(stamps[2*i+1]-origin)/1000;
          const ms=(stamps[2*i+1]-stamps[2*i])/1000;
          return {...w,start,end,ms,budget:w.ms,nearLimit:w.ms>0 && ms>=0.95*w.ms};
        });
        const span=(stamps.at(-1)-origin)/1000;
        const blocked=windows.reduce((s,w)=>s+Math.round(w.ms*1000),0)/1000;
        const longest=windows.reduce((best,w)=>w.ms>best.ms?w:best,windows[0]);
        pairs.push({span,blocked,origin,windows,longest});
        expected=0;stamps=[];
      }
    }
    check(!expected,'TRUNCATED','Capture ended mid-run. The incomplete run has not been discarded.');
    check(pairs.length,'NO_PROBES','No matching Downbeat stamps. Record with the instrumented script first.');
    return {pairs,skipped};
  }
  function quantile(values,p) {
    return [...values].sort((a,b)=>a-b)[Math.max(0,Math.ceil(p*values.length)-1)];
  }
  function statistics(values) {
    return {p50:quantile(values,.5),p95:quantile(values,.95),min:Math.min(...values),max:Math.max(...values)};
  }
  function analyze(raw,log) {
    const src=parseBuildfile(raw);
    const {pairs,skipped}=measure(src,log);
    const blocked=statistics(pairs.map(r=>r.blocked));
    const span=statistics(pairs.map(r=>r.span));
    // Use a real run whose total is the nearest-ranked median, without mixing
    // marginal quantiles together into an impossible timeline.
    const index=pairs.findIndex(r=>r.blocked===blocked.p50);
    const waits=src.waits.map((w,i)=>({
      ...w,budget:w.ms,...statistics(pairs.map(row=>row.windows[i].ms)),
      nearCount:pairs.filter(r=>r.windows[i].nearLimit).length
    }));
    return {src,skipped,pairs,blocked,span,index,waits};
  }
  function compare(before,after) {
    const index=new Map(before.waits.map(w=>[w.key,w]));
    const used=new Set(after.waits.map(w=>w.key));
    const waits=after.waits.map(w=>{
      const b=index.get(w.key);
      return {path:w.path,nth:w.nth,line:w.line,previousLine:b?.line??null,
              p50:w.p50,p95:w.p95,priorP95:b?.p95??null,change:b?Math.round((w.p95-b.p95)*1000)/1000:null,
              timeoutChanged:!!b && b.budget!==w.budget,nearCount:w.nearCount};
    });
    const added=waits.filter(w=>w.change===null);
    const removed=before.waits.filter(w=>!used.has(w.key)).map(w=>({path:w.path,nth:w.nth,line:w.line}));
    const changed=waits.filter(w=>w.timeoutChanged);
    const comparable=!added.length&&!removed.length&&!changed.length;
    return {waits,added,removed,changed,comparable,
       totalChange:comparable?Math.round((after.blocked.p95-before.blocked.p95)*1000)/1000:null,
       spanChange:comparable?Math.round((after.span.p95-before.span.p95)*1000)/1000:null};
  }
  function assess(result,budget) {
    check(Number.isFinite(budget)&&budget>=0,'BUDGET','Set a nonnegative millisecond budget.');
    return {pass:result.blocked.p95<=budget,delta:result.blocked.p95-budget,budget};
  }
  return {VERSION,InputError,parseBuildfile,instrument,events,measure,analyze,compare,assess,statistics};
});
