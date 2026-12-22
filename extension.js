const v = require('vscode')
const {investigate,propose} = require('./engine')
const {randomUUID}=require('crypto')
const path=require('path')

exports.activate = context=>{
  const register = d=>context.subscriptions.push(d)
  register(v.commands.registerCommand('resolve.open',()=>v.commands.executeCommand('resolve.incident.focus')))
  register(v.window.registerWebviewViewProvider('resolve.incident',{
    resolveWebviewView(view){
      const web=view.webview
      web.options={enableScripts:true,localResourceRoots:[]}
      const nonce=randomUUID()
      web.html=`<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
      <style>
      body{padding:12px;line-height:1.5}small{color:var(--vscode-descriptionForeground);letter-spacing:1px}
      textarea,button{width:100%;box-sizing:border-box;font:inherit;padding:9px;border:0;border-radius:4px;margin:6px 0}
      textarea{background:var(--vscode-input-background);color:var(--vscode-input-foreground);resize:vertical}
      button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);cursor:pointer}
      button:disabled{opacity:.55}article{white-space:pre-wrap;overflow-wrap:anywhere}
      </style><small>01 / INCIDENT</small>
      <textarea rows="5" placeholder="Open the failing file, then describe the failure or paste redacted logs."></textarea>
      Codex can read workspace files and send context to your model.
      <button id="go">Investigate active file</button>
      <article aria-live="polite"></article>
      <button hidden id="apply">Apply reviewed change</button>
      <button hidden id="check">Run demo checks</button>
      <script nonce="${nonce}">
      const api=acquireVsCodeApi(), q=s=>document.querySelector(s)
      q('textarea').value=api.getState()||''
      q('textarea').oninput=e=>api.setState(e.target.value)
      for(const b of document.querySelectorAll('button')) b.onclick=()=>{
        document.querySelectorAll('button').forEach(x=>x.disabled=true)
        api.postMessage({action:b.id,text:q('textarea').value})
      }
      onmessage=({data})=>{
        document.querySelectorAll('button').forEach(x=>x.disabled=false)
        q('article').textContent=data.message
        q('#apply').hidden=!data.apply
        q('#check').hidden=!data.check
      }
      </script>`
      let pending, demo, busy=false
      const show=(message,apply=false,check=false)=>web.postMessage({message,apply,check})
      web.onDidReceiveMessage(async ({action,text})=>{
        if(busy)return
        busy=true
        try{
          if(action==='check' && demo){
            const term=v.window.createTerminal({name:'ResolveAI checks',cwd:demo})
            term.show()
            term.sendText('node verify.js')
            return show('See terminal for verification results.',false,true)
          }
          if(action==='apply' && pending){
            const {doc,source,next,preview}=pending
            pending=null
            if(doc.isClosed || doc.getText()!==source || preview.isClosed || preview.getText()!==next)
              throw Error('File or preview changed. Investigate again.')
            const edit=new v.WorkspaceEdit()
            edit.replace(doc.uri,new v.Range(doc.positionAt(0),doc.positionAt(source.length)),next)
            if(!await v.workspace.applyEdit(edit)) throw Error('Edit declined.')
            await v.window.showTextDocument(doc)
            return show('Applied. Save the file before running checks.',false,!!demo)
          }
          pending=null
          const doc=v.window.activeTextEditor?.document
          const root=doc && v.workspace.getWorkspaceFolder(doc.uri)
          if(!root || doc.uri.scheme!=='file' || !text.trim()) throw Error('Open a workspace file and describe the incident.')
          const source=doc.getText()
          if(source.length>60000) throw Error('Choose a smaller file (60,000 characters maximum).')
          const cwd=root.uri.fsPath
          demo=path.basename(cwd)==='demo' && path.basename(doc.fileName)==='checkout.js'?cwd:null
          show('Reviewing '+path.basename(doc.fileName)+' and workspace evidence…')
          const installed=v.extensions.getExtension('openai.chatgpt')
          const binary=installed && path.join(installed.extensionPath,'bin','windows-x86_64','codex.exe')
          const executable=process.platform==='win32' && binary && require('fs').existsSync(binary)
            ? binary : 'codex'
          const r=await investigate(cwd,path.relative(cwd,doc.fileName),source,text,executable)
          const next=propose(source,r)
          const report=['02 / DIAGNOSIS',r.diagnosis,'EVIDENCE',r.evidence,'VERIFY',r.verification].join('\\n\\n')
          if(next===null)return show(report)
          if(doc.getText()!==source)throw Error('Source changed during investigation.')
          const preview=await v.workspace.openTextDocument({language:doc.languageId,content:next})
          await v.commands.executeCommand('vscode.diff',doc.uri,preview.uri,'ResolveAI • Proposed change')
          pending={doc,source,next,preview}
          show(report,true)
        }catch(e){show(e.message)}
        finally{busy=false}
      })
    }
  }))
}
