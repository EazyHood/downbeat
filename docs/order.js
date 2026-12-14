/* Two deliberately different sources of evidence. The exercise uses a simple
 * polling model. The review tool uses only the supplied measured timestamps. */
(function(root,build) {
  const api=build();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DownbeatOrder=api;
})(globalThis,function() {
  'use strict';
  const jobs=[
    {key:'panel',ms:173},
    {key:'fonts',ms:326},
    {key:'colour',ms:84},
    {key:'locale',ms:142}
  ];
  function plan(waves,depend=false) {
    if(waves.length!==4||!waves.every(n=>Number.isInteger(n)&&n>=1&&n<=4))
      throw Error('Choose a launch group from 1 to 4 for each producer.');
    const issue=depend&&waves[1]<=waves[3]?'Fonts must start in a later group than locale. The locale marker must already exist.':'';
    const spans=[],steps=[];
    let now=0;
    for(let g=1;g<=4;g++){
      const group=jobs.filter((j,i)=>waves[i]===g);
      for(const j of group){
        steps.push('    /proc/boot/db-ready '+j.key+' '+j.ms+' &');
        spans.push({key:j.key,start:now,end:now+j.ms,group:g});
      }
      for(const j of group){
        steps.push('    waitfor /dev/shmem/db-'+j.key+' 1.5');
        const row=spans.find(s=>s.key===j.key);
        row.enter=now;
        now+=Math.max(0,Math.ceil((row.end-now)/100))*100;
        row.exit=now;
      }
    }
    return {total:now,spans,issue,script:['[+script] downbeat.script = {',...steps,
         '    display_msg Downbeat example complete','}'].join('\n')};
  }
  return {plan,jobs};
});
