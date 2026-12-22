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
    assert.equal(rows.length,4)
    assert.equal(rows.filter(row=>!row.pass).length,[1,2,2][index])
    assert.ok(rows.every(row=>row.passes))
    const draft=report({...r,rows,offline:true,events:['Reviewed'],file:s.file},'Proposed')
    assert.ok(draft.includes(s.cause)&&draft.includes('Reviewed')&&draft.includes('Proposed'))
    assert.ok(!draft.includes(s.source))
  }finally{await fs.rm(cwd,{recursive:true,force:true})}
}))
test('automatic replay rejects arbitrary payloads',async()=>{
  for(const id of [-1,'0',null,42,{source:'bad'}])await assert.rejects(replay(id),/Unknown scenario/)
})
