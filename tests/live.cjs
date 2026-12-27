// Explicit, billable integration check. Never run as part of the offline suite.
const path=require('node:path')
const fs=require('node:fs/promises')
const assert=require('node:assert/strict')
const {investigate,collect}=require('../pipeline')
async function main(){
  const cwd=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'resolve-live-'))
  try{
    const names=['checkout.js','verify.js','incident.log','runbook.md']
    for(const name of names)await fs.copyFile(path.join(__dirname,'../demo',name),path.join(cwd,name))
    const files=await collect(cwd,names)
    const result=await investigate({cwd,file:names[0],source:files[names[0]],files,
      incident:'HTTP 500 on checkout without a coupon. Diagnose and propose the smallest change preserving discounts.',
      offline:false},console.log)
    assert.ok(result.citations.length,'No evidence citations returned')
    assert.ok(result.next,'Reviewer held the proposed change or no edit was found')
    console.log('Live model returned a reviewed candidate with '+result.citations.length+' evidence references. No generated code was executed.')
  }finally{await fs.rm(cwd,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
