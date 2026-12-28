const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {spawn,execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const git=async(cwd,...args)=>(await run('git',args,{cwd,windowsHide:true,timeout:15000,maxBuffer:4e6})).stdout.trimEnd()
const allowed=name=>/^[\w./ -]+\.(?:js|cjs|mjs|json|ts|jsx|tsx|css|html|md|txt|py|go|java|rb|rs)$/i.test(name)&&
 !/(^|\/)(\.|node_modules\/)|secret|credential|password|private|token|\.env/i.test(name)
function relative(file){
 const name=file.replaceAll('\\','/')
 if(!allowed(name)||name.startsWith('/')||name.split('/').includes('..'))throw Error('Select a tracked, non-sensitive source file.')
 return name
}
async function validate(p){
 if(!p?.applied||p.demo||p.doc.isDirty||p.doc.isClosed||p.doc.getText()!==p.applied)
   throw Error('Apply and save a reviewed workspace edit first.')
 const file=relative(p.file)
 const disk=path.join(p.cwd,file)
 const real=await fs.realpath(disk)
 if(path.relative(p.cwd,real)!==path.normalize(file)||await fs.readFile(real,'utf8')!==p.applied)
   throw Error('Saved source differs from the reviewed edit.')
 if(await git(p.cwd,'rev-parse','--show-prefix'))throw Error('Open the repository root as your workspace.')
 return file
}
function dockerArgs(dir,name){
 return ['run','--rm','--name',name,'--pull=never','--network=none','--read-only','--cap-drop=ALL',
   '--security-opt=no-new-privileges','--pids-limit=96','--memory=512m','--cpus=1','--user=1000:1000',
   '--tmpfs','/tmp:rw,nosuid,nodev,size=64m','--mount','type=bind,source='+dir+',target=/src,readonly',
   '-w','/src','node:22-alpine','node','--test']
}
async function sandbox(p,execute=run){
 const file=await validate(p)
 const list=(await git(p.cwd,'ls-files','-z')).split('\0').filter(allowed)
 if(!list.includes(file)||list.length>1000)throw Error('Requires a tracked source and at most 1,000 eligible files.')
 const temp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'resolve-check-'))
 const dir=path.join(temp,'src')
 const name='resolve-'+randomUUID()
 try{
   await fs.mkdir(dir,{mode:0o755})
   let size=0
   for(const item of list){
     const from=path.join(p.cwd,relative(item))
     if(path.relative(p.cwd,await fs.realpath(from))!==path.normalize(item))throw Error('Linked files are excluded.')
     const stat=await fs.lstat(from)
     if(!stat.isFile()||(size+=stat.size)>20000000)throw Error('Snapshot exceeds the 20 MB regular-file limit.')
     const to=path.join(dir,item)
     await fs.mkdir(path.dirname(to),{recursive:true})
     if(item===file)await fs.writeFile(to,p.applied)
     else await fs.copyFile(from,to)
   }
   const {stdout}=await execute('docker',dockerArgs(dir,name),{windowsHide:true,timeout:60000,maxBuffer:500000})
   if(!/^# pass [1-9]\d*\s*$/m.test(stdout))throw Error('No passing Node tests detected.')
   return stdout.slice(-1200)
 }catch(e){
   if(e.killed||e.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
     await run('docker',['rm','-f',name],{timeout:10000,windowsHide:true}).catch(()=>{})
   throw Error('Sandbox not verified. '+(e.stderr||e.stdout||e.message).slice(-600))
 }finally{await fs.rm(temp,{recursive:true,force:true})}
}
function api(cwd,url,body){
 return new Promise((resolve,reject)=>{
   const args=['api',url,...(body?['--method',body.content?'PUT':'POST','--input','-']:[])]
   const proc=spawn('gh',args,{cwd,windowsHide:true,timeout:30000})
   let out='',err=''
   proc.stdout.on('data',s=>out+=s)
   proc.stderr.on('data',s=>err+=s)
   proc.on('error',reject)
   proc.stdin.on('error',reject)
   proc.on('close',code=>{
     if(code!==0)return reject(Error(err.slice(-400)||'GitHub request failed'))
     try{resolve(JSON.parse(out))}catch{reject(Error('Invalid GitHub response'))}
   })
   proc.stdin.end(body?JSON.stringify(body):'')
 })
}
async function prepare(p,request=api){
 const file=await validate(p)
 const remote=await git(p.cwd,'remote','get-url','origin')
 const repo=remote.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/i)?.[1]
 if(!repo)throw Error('GitHub origin required.')
 const root='repos/'+repo
 const base=(await request(p.cwd,root)).default_branch
 const sha=await git(p.cwd,'rev-parse','HEAD')
 const tip=await request(p.cwd,root+'/commits/'+encodeURIComponent(base))
 if(tip.sha!==sha)throw Error('Sync the default branch before opening a repair PR.')
 const url=root+'/contents/'+file.split('/').map(encodeURIComponent).join('/')
 const original=await request(p.cwd,url+'?ref='+sha)
 const normalize=s=>s.replace(/\r\n/g,'\n')
 const remoteText=original.encoding==='base64'?Buffer.from(original.content,'base64').toString('utf8'):null
 if(original.type!=='file'||remoteText===null||normalize(remoteText)!==normalize(p.source))
   throw Error('Original file differs from GitHub. Local changes will not be published.')
 // Keep the repository convention even when git autocrlf changed the checkout.
 const crlf=remoteText.includes('\r\n')
 if(crlf&&/(^|[^\r])\n/.test(remoteText))throw Error('Mixed line endings on GitHub. Review manually.')
 const eol=crlf?'\r\n':'\n'
 if(normalize(p.applied)===normalize(remoteText))throw Error('No content changes to publish.')
 return {repo,root,file,url,base,sha,blob:original.sha,branch:'resolveai/'+randomUUID(),content:p.applied,eol}
}
async function publish(p,plan,request=api){
 if(await validate(p)!==plan.file||p.applied!==plan.content)throw Error('Review changed. Retry.')
 const {root,file,url,base,sha,branch,blob}=plan
 const title='Repair '+file
 const content=plan.content.replace(/\r?\n/g,plan.eol)
 const tip=await request(p.cwd,root+'/commits/'+encodeURIComponent(base))
 if(tip.sha!==sha)throw Error('Remote branch changed during review. Sync and retry.')
 await request(p.cwd,root+'/git/refs',{ref:'refs/heads/'+branch,sha})
 try{
   await request(p.cwd,url,{message:title,sha:blob,branch,content:Buffer.from(content).toString('base64')})
   return (await request(p.cwd,root+'/pulls',{title,head:branch,base,draft:true,
     body:'Single-file change reviewed in ResolveAI. Verify the patch against repository CI before merging.'})).html_url
 }catch(e){throw Error('Remote branch '+branch+' created. '+e.message)}
}
module.exports={prepare,publish,sandbox,dockerArgs,relative}
