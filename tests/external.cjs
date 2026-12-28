const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict')
const {investigate,retrieve}=require('../pipeline')
const {propose}=require('../engine')
const examples=[
 ['ms','var m = s * 60;','var m = s * 6;','Parsing 2 minutes returns 12000 milliseconds instead of 120000. Seconds still work.', ['tests.js','readme.md'],['1s','2m','1h','1d'],[1000,120000,3600000,86400000]],
 ['bytes','kb: 1 << 10','kb: 1 << 9','Parsing 2KB returns 1024 bytes instead of 2048. MB works.', ['test/byte-parse.js','Readme.md'],['1KB','2KB','1MB','512B'],[1024,2048,1048576,512]]
]
async function check([name,before,after,incident,docs,inputs,expected]){
 const read=n=>fs.readFileSync(path.resolve(process.argv[2],name,n),'utf8').replace(/\r\n/g,'\n')
 const baseline=read('index.js'),source=propose(baseline,{before,after}),file='index.js'
 const files={[file]:source,...Object.fromEntries(docs.map(d=>[d,read(d)]))}
 function probe(code){
  const ctx=vm.createContext({module:{exports:{}}},{codeGeneration:{strings:false,wasm:false}})
  vm.runInContext(code,ctx,{timeout:2000})
  return inputs.map(value=>vm.runInContext('module.exports('+JSON.stringify(value)+')',ctx,{timeout:1000}))
 }
 const hashes={ms:'e5f0b6a946a9b2b356a28557728410717df54ea2f599edb619f9839df6b7b0e9',bytes:'893fcbbbe962dc00e40dc2e4b20e76e92d874dd257345003c6575d940e91a37f'}
 assert.equal(require('crypto').createHash('sha256').update(baseline).digest('hex'),hashes[name],'Unexpected library source')
 assert.deepEqual(probe(baseline),expected)
 const broken=probe(source)
 assert.notDeepEqual(broken,expected)
 const recovery=propose(source,{before:after,after:before})
 assert.equal(recovery,baseline)
 const result={name,inputs,expected,broken,matched:retrieve(files,incident+' '+source.slice(0,450)).map(e=>e.file+':'+e.line),restored:probe(recovery)}
 if(process.argv.includes('--live')){
  const cwd=fs.mkdtempSync(path.join(require('os').tmpdir(),'resolve-benchmark-'))
  try{
   const r=await investigate({cwd,file,source,incident,files,offline:false},step=>console.log(name,step))
   result.cited=r.citations
   result.match=r.next===baseline
   result.approved=!!r.next
   result.explanation=r.cause
   if(result.match)result.verified=probe(r.next)
  }finally{fs.rmSync(cwd,{recursive:true,force:true})}
 }
 console.log(result)
 assert.ok(result.matched.length > 0)
 assert.deepEqual(result.restored,expected)
 if(process.argv.includes('--live')) assert.equal(result.match,true,'Candidate was not an exact restoration. Inspect manually.')
}
Promise.allSettled(examples.map(check)).then(rs=>rs.forEach(r=>{if(r.reason){console.error(r.reason.message);process.exitCode=1}}))
