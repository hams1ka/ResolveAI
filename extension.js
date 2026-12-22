const v=require('vscode')
const path=require('node:path')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const {promisify}=require('node:util')
const run=promisify(require('node:child_process').execFile)
const {investigate,collect,github}=require('./pipeline')

exports.activate=context=>{
  const root=path.join(context.extensionPath,'demo')
  let demoDir,fixture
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
    const list=[session,...history().filter(x=>x.id!==session.id)].slice(0,12)
    await context.workspaceState.update('recent',list)
    send({history:list})
  }
  async function handle({action,text,index}){
    if(busy)return
    busy=true
    send({busy:true,error:''})
    try{
      if(action==='ready')return send({history:history()})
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
        pending.preview=null
        pending.next=null
        await v.window.showTextDocument(doc,v.ViewColumn.One)
        await remember('Applied')
        return send({applied:true,demo:pending.demo})
      }
      if(action==='verify'&&pending?.demo){
        if(pending.doc.isDirty)throw Error('Save checkout.js before testing.')
        if(await v.window.showWarningMessage('Run node verify.js in the temporary demo folder?',{modal:true},'Run tests')!=='Run tests')return
        try{
          const {stdout}=await run('node',['verify.js'],{cwd:pending.cwd,timeout:10000,windowsHide:true})
          await remember('Passed')
          return send({test:stdout.trim(),passed:true})
        }catch(e){
          await remember('Failed')
          return send({test:String(e.stderr||e.message).slice(0,700),passed:false})
        }
      }
      if(!['offline','live'].includes(action))return
      const offline=action==='offline'
      let doc=active
      if(offline){
        demoDir=await fs.promises.mkdtemp(path.join(require('node:os').tmpdir(),'resolve-demo-'))
        for(const name of ['checkout.js','verify.js','runbook.md','incident.log'])
          await fs.promises.copyFile(path.join(root,name),path.join(demoDir,name))
        fixture=path.join(demoDir,'checkout.js')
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
      const incident=offline?'HTTP 500 POST checkout without coupon percent TypeError':text.trim()
      if(!offline&&await v.window.showWarningMessage('Send '+file+', your report and up to six workspace excerpts to Codex? Only continue with non-sensitive data.',{modal:true},'Investigate')!=='Investigate')return
      pending=null
      session={id:randomUUID(),file,offline,time:Date.now()}
      send({start:true,file,offline})
      const names=demo?['incident.log','runbook.md','verify.js','checkout.js']:
        (await v.workspace.findFiles(new v.RelativePattern(cwd,'**/*.{md,log,txt,js,ts,py,go,java}'),
        '**/{node_modules,dist,build,vendor,coverage,.git}/**',120)).map(u=>path.relative(cwd,u.fsPath))
      const files=await collect(cwd,names)
      const installed=v.extensions.getExtension('openai.chatgpt')
      const bin=installed&&path.join(installed.extensionPath,'bin','windows-x86_64','codex.exe')
      const executable=process.platform==='win32'&&bin&&fs.existsSync(bin)?bin:'codex'
      const result=await investigate({cwd,file,source,incident,files,offline,executable},stage=>send({stage}))
      pending={doc,source,cwd,demo,...result}
      await remember(result.next?'Proposed':'Held')
      send({result:{...result,next:!!result.next},demo})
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
