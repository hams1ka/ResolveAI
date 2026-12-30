const test=require('node:test')
const assert=require('node:assert/strict')
const {scenarios,replay,report,materialize}=require('../lab')
const {collect,investigate}=require('../pipeline')
const fs=require('node:fs/promises')

scenarios.forEach((s,index)=>test(s.name+' reproduces a failure and passes all cases after review',async()=>{
  const cwd=await materialize(s)
  try{
    const files=await collect(cwd,['runbook.md','incident.log',s.file,'verify.js'])
    const r=await investigate({cwd,file:s.file,source:files[s.file],incident:s.incident,files,offline:true,scenario:s})
    assert.equal(r.next,s.source.replace(s.before,s.after))
    assert.ok(r.evidence.some(e=>e.file==='incident.log'))
    const rows=await replay(index)
    assert.equal(rows.length,s.cases.length)
    assert.equal(rows.filter(row=>!row.pass).length,s.failures??[1,2,2][index])
    assert.ok(rows.every(row=>row.passes))
    const draft=report({...r,rows,offline:true,events:['Reviewed'],file:s.file},'Proposed')
    assert.ok(draft.includes(s.cause)&&draft.includes('Reviewed')&&draft.includes('Proposed'))
    assert.ok(draft.includes('Candidate '+rows.length+'/'+rows.length))
    assert.ok(draft.includes('Regressions 0'))
    assert.ok(!draft.includes(s.source))
  }finally{await fs.rm(cwd,{recursive:true,force:true})}
}))
test('automatic replay rejects arbitrary payloads',async()=>{
  for(const id of [-1,'0',null,42,{source:'bad'}])await assert.rejects(replay(id),/Unknown scenario/)
})

test('verification rejects missing cases, wrong labels and false passes',()=>{
 const {parseChecks}=require('../lab')
 const fixture={cases:[['discount',null,12]]}
 const row={label:'discount',expected:12,actual:12,pass:true}
 for(const invalid of [[],[row,row],[{...row,label:'other'}],[{...row,actual:0}]]){
   assert.throws(()=>parseChecks(JSON.stringify(invalid),fixture),/inconsistent/)
 }
 assert.deepEqual(parseChecks(JSON.stringify([row]),fixture),[row])
})

test('verification requires a reproduced failure and rejects regressions',()=>{
 const {summarize}=require('../lab')
 const ok={pass:true,passes:true},fix={pass:false,passes:true},broken={pass:true,passes:false}
 assert.equal(summarize([]).verified,false)
 assert.equal(summarize([ok]).verified,false)
 assert.equal(summarize([ok,fix]).verified,true)
 const mixed=summarize([fix,broken])
 assert.equal(mixed.verified,false)
 assert.equal(mixed.regressions,1)
})
