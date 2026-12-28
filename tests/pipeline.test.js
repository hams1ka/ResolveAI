const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs/promises')
const {retrieve,collect,investigate,github}=require('../pipeline')
const cwd=path.resolve(__dirname,'../demo')
const file='checkout.js'

test('retrieval locates a matching passage and skips irrelevant files',()=>{
 const hits=retrieve({'a.md':'noise','b.log':'x\n'.repeat(12)+'checkout failed'},'checkout')
 assert.equal(hits.length,1)
 assert.equal(hits[0].line,13)
 assert.equal(hits[0].file,'b.log')
})
test('collection ignores outside files and sensitive names',async()=>{
 const docs=await collect(cwd,['../engine.js','incident.log','.env','secret.md'])
 assert.deepEqual(Object.keys(docs),['incident.log'])
})
test('demo retrieves evidence and produces a working repair without model calls',async()=>{
 const files=await collect(cwd,[file,'incident.log','runbook.md','verify.js'])
 const stages=[]
 const r=await investigate({cwd,file,source:files[file],incident:'500 checkout coupon',files,offline:true},
   s=>stages.push(s),()=>assert.fail('unexpected model call'))
 assert.equal(stages.length,4)
 assert.ok(r.evidence.some(e=>e.file==='runbook.md'))
 const target=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'resolve-test-'))
 try{
  await fs.writeFile(path.join(target,file),r.next)
  await fs.copyFile(path.join(cwd,'verify.js'),path.join(target,'verify.js'))
  const result=require('node:child_process').execFileSync(process.execPath,['verify.js'],{cwd:target,encoding:'utf8'})
  assert.match(result,/Both checkout cases passed/)
 }finally{await fs.rm(target,{recursive:true,force:true})}
})
test('three agents share retrieved context and reviewer veto blocks edits',async()=>{
 const calls=[]
 const replies=[{cause:'Missing coupon',citations:[1,100,1,-1,'2']},{before:'bad',after:'good'},{approved:false,reason:'Needs tests'}]
 const result=await investigate({cwd,file,source:'bad',files:{'a.md':'coupon'},incident:'coupon'},undefined,
  async (_,task,data)=>{calls.push(data);return replies.shift()})
 assert.equal(calls.length,3)
 assert.deepEqual(calls[1].diagnosis.citations,[1])
 assert.equal(calls[1].diagnosis.cause,'Missing coupon')
 assert.equal(calls[2].candidate,'good')
 assert.equal(result.next,null)
 assert.deepEqual(result.citations,[1])
})
test('GitHub uses the origin repository and current branch',async()=>{
 const out=['git@github.com:hams1ka/ResolveAI.git','feature/x','[{"number":1,"title":"Checks"}]']
 const repo=await github(cwd,async()=>({stdout:out.shift()}))
 assert.equal(repo.repo,'hams1ka/ResolveAI')
 assert.equal(repo.pulls[0].number,1)
 await assert.rejects(github(cwd,async()=>({stdout:'https://example.org/foo/bar'})),/GitHub origin/)
})
test('dashboard script parses and all static element references exist',async()=>{
 const html=await fs.readFile(path.resolve(__dirname,'../dashboard.html'),'utf8')
 const script=html.match(/<script nonce="NONCE">([\s\S]*?)<\/script>/)[1]
 new Function(script)
 for(const [,id] of script.matchAll(/\$\('([^']+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id)
})

test('lookup matches natural language inside source identifiers',()=>{
 const files={'a.js':'fetchInvoiceRecord', 'b.py':'fetch_invoice_record'}
 assert.equal(retrieve(files,'invoice').filter(d=>d.lexical>0).length,2)
 assert.equal(retrieve(files,'fetch_invoice_record')[0].file,'b.py')
})

test('collect includes TSX, JSX and JS modules without minified files',async t=>{
 const dir=await fs.mkdtemp(path.join(require('os').tmpdir(),'resolve-modules-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const names=['App.tsx','view.jsx','test.cjs','server.mjs','lib.min.js']
 for(const n of names)await fs.writeFile(path.join(dir,n),'sample')
 assert.deepEqual(Object.keys(await collect(dir,names)),names.slice(0,4))
})

test('skip binary data even under an accepted text extension',async t=>{
 const dir=await fs.mkdtemp(path.join(require('os').tmpdir(),'resolve-binary-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 await fs.writeFile(path.join(dir,'data.log'),'binary\\0data'.replace('\\0','\0'))
 assert.deepEqual(Object.keys(await collect(dir,['data.log'])),[])
})

test('redact credentials from log excerpts while preserving line numbers',async t=>{
 const dir=await fs.mkdtemp(path.join(require('os').tmpdir(),'resolve-redact-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 await fs.writeFile(path.join(dir,'server.log'),'access_token=sample\n{"client_secret":"sample"}\nfailed')
 const files=await collect(dir,['server.log'])
 assert.equal(files['server.log'],'[redacted]\n[redacted]\nfailed')
})

test('uncited live diagnoses stop before repair',async()=>{
 let calls=0
 const result=await investigate({cwd,file,source:'bad',files:{'a.md':'coupon'},incident:'coupon'},undefined,
  async()=>{calls++;return {cause:'Theory',citations:[0,999]}})
 assert.equal(calls,1)
 assert.equal(result.next,null)
 assert.match(result.reason,/citations/)
})

test('review must explain approval and include a verification plan',async()=>{
 for(const [reason,verification,expected] of [['','test',null],['ok',' ',null],['ok','test','good']]){
  const replies=[{cause:'failure',citations:[1]},{before:'bad',after:'good',verification},{approved:true,reason}]
  const result=await investigate({cwd,file,source:'bad',files:{'a.md':'coupon'},incident:'coupon'},undefined,async()=>replies.shift())
  assert.equal(result.next,expected)
 }
})
