const {scenarios,replay,summarize}=require('../lab')
async function main(){
  const results=[]
  for(const [index,scenario] of scenarios.entries()){
    const rows=await replay(index)
    results.push({scenario:scenario.name,...summarize(rows)})
  }
  if(process.argv.includes('--json'))console.log(JSON.stringify(results,null,2))
  else console.table(results)
  if(results.some(r=>!r.verified))process.exitCode=1
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
