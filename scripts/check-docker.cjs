const {spawnSync}=require('node:child_process')
const path=require('node:path')
const cwd=path.resolve(__dirname,'..')
function docker(args,quiet=false){
 const result=spawnSync('docker',args,{cwd,timeout:args[0]==='pull'?240000:15000,
   encoding:'utf8',windowsHide:true,stdio:quiet?'pipe':'inherit'})
 if(result.error?.code==='ENOENT')throw Error('Install Docker Desktop and reopen the terminal.')
 return result.status===0?(quiet?result.stdout.trim():true):false
}
async function main(){
 const endpoint=docker(['context','inspect','--format','{{.Endpoints.docker.Host}}'],true)
 if(!endpoint||process.env.DOCKER_HOST||! /^(npipe|unix):/.test(endpoint))
   throw Error('Select a local Docker Desktop context with no DOCKER_HOST override. No remote Docker action was taken.')
 const version=()=>docker(['version','--format','{{.Server.Os}}'],true)
 if(!version()){
   console.log('Starting Docker Desktop. Complete any first-run prompts in Docker Desktop.')
   docker(['desktop','start','--detach'])
   for(let i=0;i<20&&!version();i++)await new Promise(resolve=>setTimeout(resolve,3000))
 }
 const server=version()
 if(!server)throw Error('Docker engine unavailable. Check the Docker Desktop status and WSL access under your Windows account.')
 if(server!=='linux')throw Error('This check requires Linux containers.')
 if(docker(['image','inspect','node:22-alpine','--format','{{.Id}}'],true)===false&&
    !docker(['pull','node:22-alpine']))throw Error('Could not download node:22-alpine.')
 const run=spawnSync(process.execPath,['--test','--test-name-pattern=Docker runs a temporary Node repository','tests/delivery.test.js'],
    {cwd,env:{...process.env,RESOLVE_DOCKER:'1'},encoding:'utf8',timeout:120000})
 console.log(run.stdout||run.stderr||run.error?.message)
 if(run.status!==0||!/(?:pass|passed) 1\b/.test(run.stdout))throw Error('Container verification did not pass.')
 console.log('Verified: ResolveAI ran a Node test in a restricted Linux container.')
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
