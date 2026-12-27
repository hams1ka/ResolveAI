const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {prepare,publish,sandbox,relative}=require('../delivery')
const {retrieve}=require('../pipeline')
test('concept search links terms with no exact overlap',()=>{
 const [hit]=retrieve({'a.md':'idempotency replay','b.md':'database'},'duplicate')
 assert.equal(hit.file,'a.md')
 assert.equal(hit.lexical,0)
 assert.ok(hit.similarity>0)
})
test('refuse hidden and sensitive paths',()=>{
 for(const f of ['../file.js','.env.json','foo/secret.js','node_modules/p.js','/root.js'])
   assert.throws(()=>relative(f))
})
async function fixture(t){
 const cwd=await fs.mkdtemp(path.join(require('os').tmpdir(),'resolve-project-'))
 t.after(()=>fs.rm(cwd,{recursive:true,force:true}))
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
 git('init','-q')
 git('remote','add','origin','https://github.com/example/demo.git')
 const file='index.test.js',source='throw Error("sample")',applied='require("node:test")("ok",()=>{})'
 await fs.writeFile(path.join(cwd,file),source)
 await fs.writeFile(path.join(cwd,'.env'),'example')
 git('add','.')
 git('-c','user.name=Tester','-c','user.email=test@example.org','commit','-qm','fixture')
 await fs.writeFile(path.join(cwd,file),applied)
 return {file,cwd,source,applied,doc:{getText:()=>applied},head:git('rev-parse','HEAD')}
}
test('draft publishes exactly one reviewed file and rejects drift',async t=>{
 const p=await fixture(t),writes=[]
 const request=async(cwd,url,body)=>{
  if(body){writes.push(body);return {html_url:'https://github.com/example/demo/pull/1'}}
  if(url.includes('contents/'))return {type:'file',encoding:'base64',sha:'blob',content:Buffer.from(p.source).toString('base64')}
  return url.includes('commits/')?{sha:p.head}:{default_branch:'main'}
 }
 const plan=await prepare(p,request)
 assert.equal(writes.length,0)
 await publish(p,plan,request)
 assert.equal(writes.length,3)
 assert.equal(writes[2].draft,true)
 assert.equal(Buffer.from(writes[1].content,'base64').toString(),p.applied)
 await fs.writeFile(path.join(p.cwd,p.file),'later')
 await assert.rejects(publish(p,plan,request),/differs/)
 assert.equal(writes.length,3)
})
test('preserve remote line endings and stop if the default branch advances',async t=>{
 const p=await fixture(t)
 let tip=p.head,remote,writes=[]
 const request=async(cwd,url,body)=>{
  if(body){writes.push(body);return {html_url:'draft'}}
  if(url.includes('contents/'))return {type:'file',encoding:'base64',sha:'blob',content:Buffer.from(remote).toString('base64')}
  return url.includes('commits/')?{sha:tip}:{default_branch:'main'}
 }
 for(const [server,local] of [['\n','\r\n'],['\r\n','\n']]){
  remote='first'+server+'old'+server
  p.source='first'+local+'old'+local
  p.applied='first'+local+'new'+local
  p.doc.getText=()=>p.applied
  await fs.writeFile(path.join(p.cwd,p.file),p.applied)
  writes=[]
  const plan=await prepare(p,request)
  await publish(p,plan,request)
  assert.equal(Buffer.from(writes[1].content,'base64').toString(),remote.replace('old','new'))
  tip='new-head'
  await assert.rejects(publish(p,plan,request),/changed during review/)
  assert.equal(writes.length,3)
  tip=p.head
 }
 remote='first\r\nold\n'
 await assert.rejects(prepare(p,request),/Mixed line endings/)
 remote=p.applied
 p.source=p.applied
 await assert.rejects(prepare(p,request),/No content changes/)
})
test('sandbox isolates a filtered snapshot and rejects zero checks',async t=>{
 const p=await fixture(t)
 const docker=async(cmd,args)=>{
  assert.equal(cmd,'docker')
  for(const flag of ['--network=none','--cap-drop=ALL','--read-only','--pull=never'])assert.ok(args.includes(flag))
  const dir=args[args.indexOf('--mount')+1].split('source=')[1].split(',target=')[0]
  assert.deepEqual(await fs.readdir(dir),[p.file])
  return {stdout:'# pass 1\n'}
 }
 await sandbox(p,docker)
 await assert.rejects(sandbox(p,async()=>({stdout:'# pass 0\n'})),/No passing/)
 await assert.rejects(sandbox(p,async()=>{throw Error('daemon offline')}),/daemon offline/)
})
const hosted=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_OS==='Linux' && process.env.RUNNER_ENVIRONMENT==='github-hosted'
test('Docker runs a temporary Node repository',{skip:!hosted&&process.env.RESOLVE_DOCKER!=='1'},async t=>{
 if(hosted)execFileSync('docker',['pull','node:22-alpine'],{timeout:120000})
 assert.match(await sandbox(await fixture(t)),/# pass 1/)
})
