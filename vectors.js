// Sparse domain concept embeddings plus corpus-learned word co-occurrence.
const concepts=[
 'retry retries duplicate duplication replay idempotent idempotency deduplication redelivery',
 'expiry expiration expired expires ttl stale freshness invalidation cache',
 'checkout billing invoice ledger order payment charges debit transaction',
 'slow latency timeout timedout deadline duration delay sluggish',
 'failure crash exception typeerror error throws panic 500',
 'missing absent undefined null optional empty unavailable',
 'coupon discount promo voucher reduction',
 'inventory stock sku warehouse quantity',
 'authentication signin login session identity unauthorized 401',
 'permission forbidden authorization denied access 403',
 'throttle quota ratelimit 429 throttling',
 'database postgres sql query pool connection db',
 'memory heap leak oom allocation exhaustion',
 'race concurrency deadlock lock mutex contention',
 'deployment release rollback regression deploy rollout',
 'webhook event delivery callback notification',
 'queue backlog consumer worker job processing',
 'network socket dns unreachable disconnect refused',
 'test verify assert validation checks regression',
 'config settings environment variable configuration'
].map(group=>new Set(group.split(' ')))
const lookup=new Map()
concepts.forEach((set,i)=>set.forEach(w=>lookup.set(w,i)))
function vector(words){
 const v=new Float32Array(concepts.length)
 for(const w of new Set(words)){
   const i=lookup.get(w)
   if(i!==undefined)v[i]++
 }
 return v
}
function cosine(a,b){
 let dot=0,x=0,y=0
 for(let i=0;i<a.length;i++){dot+=a[i]*b[i];x+=a[i]**2;y+=b[i]**2}
 return x&&y?dot/Math.sqrt(x*y):0
}
function rank(docs,query){
 // Learn associations between workspace terms and domain concepts.
 const contexts=new Map()
 for(const d of docs){
   d.v=vector(d.words)
   for(const word of new Set(d.words)){
     if(word.length<4||lookup.has(word))continue
     if(!contexts.has(word))contexts.set(word,{count:0,sum:new Float32Array(concepts.length)})
     const entry=contexts.get(word)
     entry.count++
     for(let i=0;i<d.v.length;i++)entry.sum[i]+=d.v[i]
   }
 }
 const q=vector(query)
 for(const word of new Set(query)){
   const c=contexts.get(word)
   if(c&&c.count>=2&&c.count<docs.length*.5)
     for(let i=0;i<q.length;i++)q[i]+=0.5*c.sum[i]/c.count
 }
 const top=docs.reduce((n,d)=>Math.max(n,d.score),0)||1
 return docs.map(d=>{
   const similarity=cosine(q,d.v)
   const lexical=d.score/top
   return {file:d.file,line:d.line,body:d.body,lexical,similarity,score:.65*lexical+.35*similarity}
 }).filter(d=>d.score>0).sort((a,b)=>b.score-a.score)
}
module.exports={rank,vector,cosine}
