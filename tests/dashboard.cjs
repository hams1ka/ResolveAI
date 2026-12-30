// Optional browser checks. The VS Code message bridge is simulated.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {chromium}=require('playwright-core')

test('dashboard interactions at sidebar width',async t=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:420,height:780}})
 page.setDefaultTimeout(4000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8')
 await page.setContent(html.replaceAll('NONCE','test1234')
   .replace('acquireVsCodeApi()','({postMessage:m=>window.lastMessage=m})'))
 const event=data=>page.evaluate(data=>window.onmessage({data}),data)
 const last=()=>page.evaluate(()=>window.lastMessage)
 assert.equal((await last()).action,'ready')
 const {scenarios}=require('../lab')
 await event({catalog:scenarios.map(s=>({name:s.name,incident:s.incident,count:s.cases.length}))})
 for(const [index,s] of scenarios.entries()){
  await page.selectOption('#scenario',{index})
  assert.equal(await page.innerText('#brief'),s.incident)
  assert.equal(await page.innerText('#size'),s.cases.length+' checks')
  await page.click('#offline')
  assert.equal((await last()).index,index)
 }
 await page.fill('#report','failed')
 assert.match(await page.innerText('#reportCount'),/^6 /)
 await page.press('#report','Control+Enter')
 assert.equal((await last()).text,'failed')
 await page.click('#clearReport')
 assert.equal(await page.inputValue('#report'),'')
 await event({history:[
   {file:'cache.js',time:100,status:'Failed',offline:false},
   {file:'checkout.js',time:200,status:'Passed',offline:true}
 ]})
 await page.press('[data-tab=case]','ArrowRight')
 assert.equal(await page.getAttribute('[data-tab=recent]','aria-current'),'page')
 await page.fill('#findRun','FAILED')
 assert.equal(await page.locator('.entry').count(),1)
 await page.selectOption('#runMode','Demo')
 assert.match(await page.innerText('#list'),/No matching/)
 await page.press('[data-tab=recent]','Home')
 await event({start:true,file:'cart.js',offline:true})
 await event({demo:true,rows:[
   {label:'retry',expected:1,actual:2,fixed:1,pass:false,passes:true},
   {label:'new',expected:1,actual:1,fixed:1,pass:true,passes:true}
 ],result:{cause:'Retry',reason:'OK',verification:'Test',next:true,citations:[2],
   evidence:['first','second'].map(file=>({file,line:1,body:file,lexical:1,similarity:0}))}})
 await page.selectOption('#caseFilter','fixed')
 assert.equal(await page.locator('#matrix tr:visible').count(),1)
 await page.selectOption('#caseFilter','after')
 assert.equal(await page.locator('#matrix tr:visible').count(),0)
 await page.check('#onlyCited')
 await page.fill('#findEvidence','SECOND')
 await page.click('#evidence button:visible')
 assert.equal((await last()).index,1)
 await event({error:'File changed'})
 assert.equal(await page.innerText('#error'),'File changed')
 await page.click('#dismiss')
 assert.equal(await page.isVisible('#notice'),false)
 assert.deepEqual(errors,[])
})
