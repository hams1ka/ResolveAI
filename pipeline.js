const {ask,propose}=require('./engine')
const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)

function terms(text){
  const tokens=text.match(/[a-zA-Z0-9_]{2,}/g)||[]
  return tokens.flatMap(token=>{
    const parts=token.replace(/([a-z0-9])([A-Z])/g,'$1 $2').split(/[_ ]+/)
    return (parts.length>1?[token,...parts]:[token]).filter(x=>x.length>1).map(x=>x.toLowerCase())
  })
}

// BM25 over bounded passages. Retain source coordinates for every citation.
function retrieve(files, query, limit=6){
  const docs=[]
  for(const [file,text] of Object.entries(files)){
    const lines=text.split(/\r?\n/)
    for(let i=0;i<lines.length;i+=12){
      const body=lines.slice(i,i+12).join('\n').slice(0,1400)
      if(docs.length>=2500)break
      if(body.trim())docs.push({file,line:i+1,body,words:terms(file+' '+body)})
    }
  }
  if(!docs.length)return []
  const avg=docs.reduce((n,d)=>n+d.words.length,0)/docs.length||1
  for(const d of docs)d.score=0
  for(const word of new Set(terms(query).slice(0,80))){
    const freq=docs.map(d=>d.words.filter(w=>w===word).length)
    const count=freq.filter(Boolean).length
    const idf=Math.log(1+(docs.length-count+.5)/(count+.5))
    docs.forEach((d,i)=>d.score+=idf*freq[i]*2.2/(freq[i]+1.2*(.25+.75*d.words.length/avg)))
  }
  return require('./vectors').rank(docs,terms(query)).slice(0,limit)
}

async function collect(root,names){
  const files=Object.create(null)
  for(const name of names.slice(0,120)){
    if(!/\.(md|log|txt|js|jsx|ts|tsx|mjs|cjs|py|go|java)$/i.test(name) ||
      /(^|[\\/])\.|secret|credential|password|token|private|\.min\./i.test(name)) continue
    try{
      const candidate=path.resolve(root,name)
      const file=await fs.realpath(candidate)
      if(path.relative(candidate,file)!=='')continue
      const rel=path.relative(root,file)
      if(rel.startsWith('..')||path.isAbsolute(rel))continue
      const stat=await fs.stat(file)
      if(!stat.isFile()||stat.size>64000)continue
      const body=await fs.readFile(file,'utf8')
      if(body.includes('\0'))continue
      files[name]=body
        .replace(/^.*(?:api[_-]?key|authorization\s*:|bearer |github_pat_|(?:access[_-]?token|client[_-]?secret|refresh[_-]?token)["']?\s*[:=]|password\s*[:=]|gh[pousr]_|sk-).*/gim,'[redacted]')
    }catch{/* A deleted or unreadable file is not evidence. */}
  }
  return files
}

async function investigate({cwd,file,source,incident,files,offline,scenario,executable},emit=()=>{},model=ask){
  emit('Retrieving evidence')
  const evidence=retrieve(files,incident+' '+file+' '+source.slice(0,450))
  const context={incident,file,source,evidence}
  const call=(task,data)=>model(cwd,task,data,executable)
  emit('Diagnosing failure')
  const diagnosis=offline&&scenario?{cause:scenario.cause,citations:evidence.map((_,i)=>i+1)}:offline?{
    cause:'An order without a coupon reaches charge(). Reading percent on the missing coupon throws before a total can be returned.',
    citations:evidence.map((_,i)=>i+1)
  }:await call('Act as incident analyst. Return {cause:string,citations:number[]} citing relevant 1-based evidence indexes. State uncertainty.',context)
  if(typeof diagnosis?.cause!=='string'||!diagnosis.cause.trim()||!Array.isArray(diagnosis.citations))throw Error('Incomplete diagnosis. Retry.')
  const citations=[...new Set(diagnosis.citations.filter(n=>Number.isInteger(n)&&evidence[n-1]))]
  diagnosis.citations=citations
  if(!offline&&!citations.length){
    return {cause:diagnosis.cause,citations,evidence,next:null,
      reason:'No valid evidence citations. Repair withheld.',verification:'Add a relevant log or runbook and retry.'}
  }
  emit('Designing repair')
  const patch=offline&&scenario?{...scenario,verification:"Save the applied edit and run all four cases against the demo file."}:offline?{before:'order.coupon.percent',after:'order.coupon?.percent ?? 0',verification:'Run node verify.js with and without a coupon.'}:
    await call('Act as repair engineer. Return {before:string,after:string,verification:string}. Replace one exact unique source substring. Empty before if uncertain.',{...context,diagnosis})
  const next=propose(source,patch)
  emit('Reviewing change')
  const review=!next?{approved:false,reason:'No supported repair.'}:offline?
    {approved:true,reason:scenario?.reason||'The fallback is zero. Existing numeric discounts still apply.'}:
    await call('Act as independent reviewer. Check correctness, regressions, data leaks and unrelated changes. Reject if uncertain. Return {approved:boolean,reason:string}.',{...context,candidate:next})
  const verification=typeof patch.verification==='string'?patch.verification.trim():''
  const reason=typeof review?.reason==='string'?review.reason.trim():''
  if(review?.approved===true&&(!reason||!verification)){
    return {cause:diagnosis.cause,citations,evidence,verification,next:null,
      reason:'Review incomplete. A rationale and verification plan are required.'}
  }
  return {cause:diagnosis.cause,citations,evidence,verification,
    reason:reason||'Review incomplete.',next:review?.approved===true&&next?next:null}
}

async function github(cwd,command=run){
  const git=async args=>(await command('git',args,{cwd,timeout:10000,windowsHide:true})).stdout.trim()
  const remote=await git(['remote','get-url','origin'])
  const match=remote.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/i)
  if(!match)throw Error('A GitHub origin is required.')
  const repo=match[1]
  const branch=await git(['branch','--show-current'])
  const {stdout}=await command('gh',['pr','list','--repo',repo,'--limit','5','--json','number,title'],{cwd,timeout:15000,windowsHide:true})
  return {repo,branch,pulls:JSON.parse(stdout)}
}

module.exports={retrieve,collect,investigate,github}
