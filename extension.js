const v=require('vscode')
const path=require('node:path')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const {promisify}=require('node:util')
const run=promisify(require('node:child_process').execFile)
const {investigate,collect,github}=require('./pipeline')

exports.activate=context=>{
  const {summarize,parseChecks,scenarios,materialize,replay,report}=require('./lab')
  let demoDir,fixture,current
  const register=d=>context.subscriptions.push(d)
  let panel,active,pending,repo,session,busy=false
  const {isDemoFile}=require('./demo-path')
  const track=editor=>{
    const d=editor?.document
    if(d?.uri.scheme==='file')active=d
  }
  track(v.window.activeTextEditor)
  register(v.window.onDidChangeActiveTextEditor(track))
  const send=data=>panel?.webview.postMessage(data)
  const history=()=>context.workspaceState.get('recent',[])
  const remember=async status=>{
    if(!session)return
    session.status=status
    if(pending)pending.events.push(new Date().toISOString()+" · "+status)
    const list=[session,...history().filter(x=>x.id!==session.id)].slice(0,12)
    await context.workspaceState.update('recent',list)
    send({history:list})
  }
  async function handle({action,text,index}){
    if(busy)return
    busy=true
    send({busy:true,error:''})
    try{
      if(action==='clearHistory'){
        if(await v.window.showWarningMessage('Clear recent investigations for this workspace?',{modal:true},'Clear history')==='Clear history'){
          await context.workspaceState.update('recent',[])
          send({history:[]})
        }
        return
      }
      if(action==='ready')return send({history:history(),catalog:scenarios.map(s=>({name:s.name,incident:s.incident,count:s.cases.length}))})
      if(action==='sandbox'||action==='publish'){
        const {sandbox,prepare,publish}=require('./delivery')
        if(!pending?.applied||pending.demo)throw Error('Apply a workspace repair first.')
        const target=pending
        if(action==='sandbox'){
          if(await v.window.showWarningMessage('Run node --test against a filtered copy of tracked files in local Docker? Requires node:22-alpine.',{modal:true},'Test in Docker')!=='Test in Docker')return
          try{
            const output=await sandbox(target)
            await remember('Docker checks passed')
            return send({test:output,passed:true})
          }catch(e){
            await remember('Docker not verified')
            return send({test:e.message,passed:false})
          }
        }
        const plan=await prepare(target)
        if(await v.window.showWarningMessage('Publish the reviewed file '+plan.file+' to '+plan.repo+' on a new branch and open a draft PR against '+plan.base+'? The full file will be uploaded. Test status: '+session.status,{modal:true},'Create draft PR')!=='Create draft PR')return
        const link=await publish(target,plan)
        await remember('Draft PR opened')
        return send({published:link})
      }
      if(action==='export'&&pending){
        const draft=await v.workspace.openTextDocument({language:'markdown',content:report(pending,session.status)})
        return v.window.showTextDocument(draft,v.ViewColumn.One)
      }
      if(action==='rollback'&&pending?.applied){
        const {doc,source,applied}=pending
        if(doc.isClosed||doc.getText()!==applied)throw Error('Cannot restore over later edits. Use editor undo.')
        if(await v.window.showWarningMessage('Restore the original source in the editor?',{modal:true},'Restore')!=='Restore')return
        if(doc.isClosed||doc.getText()!==applied)throw Error('The file changed during confirmation.')
        const edit=new v.WorkspaceEdit()
        edit.replace(doc.uri,new v.Range(doc.positionAt(0),doc.positionAt(applied.length)),source)
        if(!await v.workspace.applyEdit(edit))throw Error('Restore declined.')
        pending.next=applied
        pending.applied=null
        await remember('Restored')
        await v.window.showTextDocument(doc,v.ViewColumn.One)
        return send({restored:true})
      }
      if(action==='github'){
        const cwd=v.workspace.workspaceFolders?.[0]?.uri.fsPath
        if(!cwd)throw Error('Open a repository first.')
        repo=await github(cwd)
        return send({repo})
      }
      if(action==='pull'&&repo){
        const n=repo.pulls[index]?.number
        if(!Number.isInteger(n))return
        return v.env.openExternal(v.Uri.parse('https://github.com/'+repo.repo+'/pull/'+n))
      }
      if(action==='compare'&&repo){
        if(!repo.branch)throw Error('Check out a branch first.')
        return v.env.openExternal(v.Uri.parse('https://github.com/'+repo.repo+'/compare/'+encodeURIComponent(repo.branch)+'?expand=1'))
      }
      if(action==='source'){
        const item=pending?.evidence[index]
        if(!item)return
        const editor=await v.window.showTextDocument(v.Uri.file(path.join(pending.cwd,item.file)),v.ViewColumn.One)
        const pos=new v.Position(item.line-1,0)
        editor.selection=new v.Selection(pos,pos)
        editor.revealRange(editor.selection)
        return
      }
      if(action==='diff'&&pending?.next){
        const {doc,next}=pending
        if(doc.isClosed||doc.getText()!==pending.source)throw Error('Source changed. Investigate again.')
        const preview=await v.workspace.openTextDocument({language:doc.languageId,content:next})
        await v.commands.executeCommand('vscode.diff',doc.uri,preview.uri,'ResolveAI • Review repair',{viewColumn:v.ViewColumn.One})
        pending.preview=preview
        return send({reviewed:true})
      }
      if(action==='apply'&&pending?.preview){
        const {doc,source,next,preview}=pending
        if(doc.isClosed||doc.getText()!==source||preview.isClosed||preview.getText()!==next)
          throw Error('Source or preview changed. Investigate again.')
        const edit=new v.WorkspaceEdit()
        edit.replace(doc.uri,new v.Range(doc.positionAt(0),doc.positionAt(source.length)),next)
        if(!await v.workspace.applyEdit(edit))throw Error('Edit declined.')
        pending.applied=next
        pending.preview=null
        pending.next=null
        await v.window.showTextDocument(doc,v.ViewColumn.One)
        await remember('Applied')
        return send({applied:true,demo:pending.demo})
      }
      if(action==='verify'&&pending?.demo){
        if(pending.doc.isDirty)throw Error('Save the demo source before testing.')
        if(await v.window.showWarningMessage('Run node verify.js in the temporary demo folder?',{modal:true},'Run tests')!=='Run tests')return
        try{
          const {stdout}=await run('node',['verify.js'],{cwd:pending.cwd,timeout:10000,windowsHide:true})
          const checked=parseChecks(stdout,pending.fixture)
          if(checked.some(r=>!r.pass))throw Error('Saved file failed verification.')
          await remember('Passed')
          return send({test:checked.length+' / '+pending.fixture.cases.length+' checks passed on saved source',passed:true})
        }catch(e){
          await remember('Failed')
          let message=e.stderr||e.message
          try{message=JSON.parse(e.stdout).filter(r=>!r.pass).map(r=>r.label+' · expected '+r.expected+', got '+r.actual).join('\n')}catch{}
          return send({test:String(message).slice(0,700),passed:false})
        }
      }
      if(!['offline','live'].includes(action))return
      const offline=action==='offline'
      let doc=active
      if(offline){
        if(!Number.isInteger(index)||!scenarios[index])throw Error('Choose a scenario.')
        current=scenarios[index]
        demoDir=await materialize(current)
        fixture=path.join(demoDir,current.file)
        doc=await v.workspace.openTextDocument(v.Uri.file(fixture))
        await v.window.showTextDocument(doc,v.ViewColumn.One)
      }
      if(!doc||doc.isClosed)throw Error('Open a workspace source file first.')
      const demo=isDemoFile(doc.fileName,fixture)
      const cwd=demo?demoDir:v.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath
      if(!cwd)throw Error('Open a file from the workspace Explorer, or choose Run checkout demo.')
      const source=doc.getText()
      const file=path.relative(cwd,doc.fileName)

      if(!offline&&(!text.trim()||source.length>60000||/secret|credential|password|\.env|\.pem|id_rsa/i.test(file)))
        throw Error('Describe the incident and open a non-sensitive file under 60,000 characters.')
      const incident=offline?current.incident:text.trim()
      if(!offline&&await v.window.showWarningMessage('Send '+file+', your report and up to six workspace excerpts to Codex? Only continue with non-sensitive data.',{modal:true},'Investigate')!=='Investigate')return
      pending=null
      session={id:randomUUID(),file,offline,time:Date.now()}
      const events=[]
      send({start:true,file,offline})
      const names=demo?['incident.log','runbook.md','verify.js',file]:
        (await v.workspace.findFiles(new v.RelativePattern(cwd,'**/*.{md,log,txt,js,jsx,ts,tsx,mjs,cjs,py,go,java}'),
        '**/{node_modules,dist,build,vendor,coverage,.git}/**',120)).map(u=>path.relative(cwd,u.fsPath))
      const files=await collect(cwd,names)
      const installed=v.extensions.getExtension('openai.chatgpt')
      const bin=installed&&path.join(installed.extensionPath,'bin','windows-x86_64','codex.exe')
      const executable=process.platform==='win32'&&bin&&fs.existsSync(bin)?bin:'codex'
      const result=await investigate({cwd,file,source,incident,files,offline,scenario:offline?current:null,executable},stage=>{events.push(new Date().toISOString()+" · "+stage);send({stage})})
      let rows,commits=[]
      if(offline){
        send({stage:'Running original and candidate in separate temporary folders'})
        rows=await replay(index)
        if(!summarize(rows).verified){
          result.next=null
          result.reason='Replay must reproduce a failure and pass every candidate check.'
        }
        events.push(new Date().toISOString()+' · Replayed '+rows.length+' checks')
      }else if(!demo){
        try{
          const log=await run('git',['log','-4','--format=%h %cs %s','--',file],{cwd,windowsHide:true,timeout:5000})
          commits=log.stdout.trim().split(/\r?\n/).filter(Boolean)
        }catch{}
      }
      pending={doc,source,cwd,demo,fixture:demo?current:null,file,events,offline,rows,...result}
      await remember(result.next?'Proposed':'Held')
      send({result:{...result,next:!!result.next},demo,rows,commits})
    }catch(e){send({error:e.message.slice(0,600)})}
    finally{busy=false;send({busy:false})}
  }
  function open(){
    if(panel)return panel.reveal()
    panel=v.window.createWebviewPanel('resolve.dashboard','ResolveAI',v.ViewColumn.Beside,
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]})
    panel.onDidDispose(()=>{panel=null;pending=null})
    panel.webview.onDidReceiveMessage(handle)
    panel.webview.html=fs.readFileSync(path.join(context.extensionPath,'dashboard.html'),'utf8').replaceAll('NONCE',randomUUID())
  }
  register(v.commands.registerCommand('resolve.open',open))
  register(v.window.registerWebviewViewProvider('resolve.incident',{
    resolveWebviewView(view){
      const w=view.webview,n=randomUUID()
      w.options={enableScripts:true,localResourceRoots:[]}
      w.onDidReceiveMessage(open)
      w.html='<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';script-src \'nonce-'+n+'\'"><p>Trace a failure from evidence to a reviewed fix.</p><button style="width:100%;padding:9px;border:0;color:var(--vscode-button-foreground);background:var(--vscode-button-background);cursor:pointer">Open dashboard →</button><script nonce="'+n+'">const api=acquireVsCodeApi();document.querySelector("button").onclick=()=>api.postMessage("open")</script>'
    }
  }))
}
