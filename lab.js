const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const run=require('node:util').promisify(require('node:child_process').execFile)
const {propose}=require('./engine')

const scenarios=[
  {
    name:'Checkout',file:'checkout.js',fn:'charge',
    incident:'HTTP 500 POST checkout without coupon percent TypeError',
    log:'POST /checkout 500 TypeError reading percent in charge (checkout.js:2)',
    rule:'Coupons are optional. Without a coupon, charge the full price in cents.',
    source:'exports.charge = function charge(order) {\n  const discount = order.coupon.percent\n  return Math.round(order.cents * (100 - discount) / 100)\n}\n',
    cause:'The checkout handler reads percent from a missing coupon before computing the total.',
    before:'order.coupon.percent',after:'order.coupon?.percent ?? 0',
    reason:'Only missing discounts default to zero. A valid percentage is preserved.',
    cases:[['No coupon',{cents:500},500],['20% discount',{cents:500,coupon:{percent:20}},400],['Free order',{cents:500,coupon:{percent:100}},0],['Round cents',{cents:105,coupon:{percent:10}},95]]
  },
  {
    name:'Webhooks',file:'webhooks.js',fn:'total',
    incident:'Duplicate payment after webhook retry for the same event ID',
    log:'event=evt1 amount=400 delivered twice after HTTP timeout. Ledger recorded 800.',
    rule:'Count each payment event ID once per batch. Equal amounts can be separate payments.',
    source:'exports.total = function total(events) {\n  let cents = 0\n  for (const e of events) {\n    cents += e.amount\n  }\n  return cents\n}\n',
    cause:'The batch total includes every delivery. A retried event therefore credits the ledger twice.',
    before:'  for (const e of events) {',after:'  const seen = new Set()\n  for (const e of events) {\n    if (seen.has(e.id)) continue\n    seen.add(e.id)',
    reason:'The ID set handles retries within one batch. Cross-batch deduplication still needs durable storage.',
    cases:[['Retry',[{id:1,amount:400},{id:1,amount:400}],400],['Equal amounts',[{id:1,amount:50},{id:2,amount:50}],100],['Empty batch',[],0],['Delayed retry',[{id:1,amount:20},{id:2,amount:30},{id:1,amount:20}],50]]
  },
  {
    name:'Cache expiry',file:'cache.js',fn:'fresh',
    incident:'Cache returns stale inventory after expiry at the TTL boundary',
    log:'GET /stock cache=HIT ageMs=30000 ttlSeconds=30 expected=MISS',
    rule:'Cache entries expire at age >= TTL. Zero disables caching. Age is in milliseconds.',
    source:'exports.fresh = function fresh(entry) {\n  return entry.ageMs <= entry.ttlSeconds * 1000\n}\n',
    cause:'The inclusive comparison keeps an entry fresh at the exact expiry time, even with a zero TTL.',
    before:'entry.ageMs <=',after:'entry.ageMs <',
    reason:'A strict boundary expires the entry at the deadline while preserving earlier hits.',
    cases:[['Before deadline',{ageMs:29999,ttlSeconds:30},true],['At deadline',{ageMs:30000,ttlSeconds:30},false],['Expired',{ageMs:30001,ttlSeconds:30},false],['Disabled',{ageMs:0,ttlSeconds:0},false]]
  },
  {
    name:'Pagination',file:'pages.js',fn:'pages',failures:2,
    incident:'A final page is missing when a search returns 21 items at 10 per page.',
    log:'GET /search total=21 size=10 pages=2 expected=3',
    rule:'Every nonempty partial page must be reachable. Empty results have zero pages.',
    source:'exports.pages = ({total,size}) => Math.floor(total / size)\n',
    cause:'Rounding down discards a partially filled page.',
    before:'Math.floor',after:'Math.ceil',
    reason:'Round up for partial pages. This assumes a positive page size.',
    cases:[['No results',{total:0,size:10},0],['One item',{total:1,size:10},1],
      ['Exact page',{total:10,size:10},1],['Remainder',{total:21,size:10},3],['Full pages',{total:30,size:10},3]]
  },
  {
    name:'Retry policy',file:'retry.js',fn:'delay',failures:2,
    incident:'Retry delay exceeds the configured 30 second ceiling after repeated timeouts.',
    log:'worker retry=6 delay=64000ms max=30000ms',
    rule:'Start with one second, double after each failure and cap at 30 seconds.',
    source:'exports.delay = attempt => 1000 * 2 ** attempt\n',
    cause:'The retry calculation doubles on every attempt without a ceiling.',
    before:'1000 * 2 ** attempt',after:'Math.min(30000, 1000 * 2 ** attempt)',
    reason:'The cap leaves early retries unchanged and bounds later delays.',
    cases:[['First',0,1000],['Second',1,2000],['Below ceiling',4,16000],['First capped',5,30000],['Late retry',10,30000]]
  },
  {
    name:'Inventory',file:'stock.js',fn:'available',failures:2,
    incident:'Inventory shows items for sale when the warehouse explicitly reports zero units.',
    log:'stock=0 default=12 displayed=12 expected=0',
    rule:'Preserve zero stock. Only missing and null inventory values fall back to the default.',
    source:'exports.available = item => item.stock || item.fallback\n',
    cause:'A logical OR treats an explicit zero as a missing quantity.',
    before:'item.stock || item.fallback',after:'item.stock ?? item.fallback',
    reason:'Nullish coalescing preserves valid zero inventory and still handles absent data.',
    cases:[['Sold out',{stock:0,fallback:12},0],['One reserved',{stock:0,fallback:1},0],
      ['Stocked',{stock:7,fallback:3},7],['Unknown',{stock:null,fallback:8},8],['Missing',{fallback:2},2]]
  }
]
function parseChecks(stdout,s){
  const rows=JSON.parse(stdout)
  if(!Array.isArray(rows)||!rows.length||rows.length!==s.cases.length||
    rows.some((r,i)=>!r||r.label!==s.cases[i][0]||r.expected!==s.cases[i][2]||
      !Object.hasOwn(r,'actual')||r.pass!==(r.expected===r.actual))){
    throw Error('Incomplete or inconsistent test output. Start a fresh simulation.')
  }
  return rows
}
function harness(s){
  return [
    'const check = require("./'+s.file+'").'+s.fn,
    'const cases = '+JSON.stringify(s.cases,null,2),
    'const results = cases.map(([label,input,expected])=>{',
    '  let actual',
    '  try { actual=check(input) } catch(e) { actual=e.name }',
    '  return {label,expected,actual,pass:actual===expected}',
    '})',
    'console.log(JSON.stringify(results))',
    'if(results.some(r=>!r.pass))process.exitCode=1'
  ].join('\n')
}
async function materialize(s,source=s.source){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'resolve-demo-'))
  for(const [file,data] of Object.entries({[s.file]:source,'incident.log':s.log,'runbook.md':s.rule,'verify.js':harness(s)}))
    await fs.writeFile(path.join(dir,file),data)
  return dir
}
// Only the fixed fixtures are executed automatically. Never accept model output here.
async function replay(index){
  const s=scenarios[index]
  if(!Number.isInteger(index)||!s)throw Error('Unknown scenario')
  async function execute(source){
    const dir=await materialize(s,source)
    try{
      const result=await run('node',['verify.js'],{cwd:dir,timeout:8000,windowsHide:true})
        .catch(e=>{if(e.code===1&&e.stdout)return e;throw e})
      return parseChecks(result.stdout,s)
    }finally{await fs.rm(dir,{recursive:true,force:true})}
  }
  const [before,after]=await Promise.all([execute(s.source),execute(propose(s.source,s))])
  return before.map((b,i)=>({...b,fixed:after[i].actual,passes:after[i].pass}))
}
function summarize(rows){
 const before=rows.filter(r=>r.pass).length
 const after=rows.filter(r=>r.passes).length
 return {total:rows.length,before,after,repaired:rows.filter(r=>!r.pass&&r.passes).length,
   regressions:rows.filter(r=>r.pass&&!r.passes).length,verified:before<rows.length&&after===rows.length}
}
function report(p,status){
  const lines=['# Incident review · '+p.file,'',new Date().toISOString(),'',
    p.offline?'Offline simulation · predefined repair':'Codex investigation · model-generated assessment',
    '','## Diagnosis',p.cause,'','## Review',p.reason,'','## Evidence']
  p.evidence.forEach((e,i)=>lines.push('- '+(i+1)+'. '+e.file+':'+e.line+(p.citations.includes(i+1)?' (cited)':'')))
  if(p.rows){
    const s=summarize(p.rows)
    lines.push('','## Fixture replay','',
      'Original '+s.before+'/'+s.total+' · Candidate '+s.after+'/'+s.total+' · Repaired '+s.repaired+' · Regressions '+s.regressions,
      '','| Check | Expected | Original | Candidate |','|---|---|---|---|',
    ...p.rows.map(r=>'| '+[r.label,r.expected,r.actual,r.fixed].join(' | ')+' |'))
  }
  return lines.concat('','## Verification',p.verification,'','Last recorded status · '+status,'',
    '## Activity',...p.events.map(e=>'- '+e)).join('\n')
}
module.exports={summarize,parseChecks,scenarios,materialize,replay,report}
