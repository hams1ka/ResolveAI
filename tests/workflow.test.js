const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')

test('extension commands review, apply, verify, export and protect later edits',async()=>{
  let open,handle,doc,draft
  const messages=[]
  const webview={postMessage:m=>messages.push(m),onDidReceiveMessage:f=>{handle=f}}
  const api={
    Uri:{file:fsPath=>({fsPath,scheme:'file'})},ViewColumn:{One:1,Beside:2},
    Range:class {},WorkspaceEdit:class {replace(uri,range,value){this.value=value}},
    extensions:{getExtension:()=>undefined},
    window:{
      onDidChangeActiveTextEditor(){},registerWebviewViewProvider(){},
      createWebviewPanel:()=>({webview,onDidDispose(){}}),
      showWarningMessage:async(msg,opts,value)=>value,showTextDocument:async()=>{}
    },
    commands:{registerCommand:(id,fn)=>{open=fn},executeCommand:async()=>{}},
    workspace:{
      async openTextDocument(uri){
        if(uri.language==='markdown')draft=uri.content
        if(uri.content)return {uri,getText:()=>uri.content}
        const text=await fs.readFile(uri.fsPath,'utf8')
        doc={uri,fileName:uri.fsPath,text,getText:()=>doc.text,positionAt:i=>i}
        return doc
      },
      async applyEdit(edit){doc.text=edit.value;return true}
    }
  }
  const code=await fs.readFile(path.join(__dirname,'../extension.js'),'utf8')
  const extension={}
  const local=require('node:module').createRequire(path.resolve(__dirname,'../extension.js'))
  new Function('require','exports',code)(id=>id==='vscode'?api:local(id),extension)
  extension.activate({extensionPath:path.resolve(__dirname,'..'),subscriptions:[],
    workspaceState:{get:()=>[],update:async()=>{}}})
  open()
  const action=async name=>{messages.length=0;await handle({action:name,index:1});return Object.assign({},...messages)}
  try{
    const result=await action('offline')
    assert.equal(result.rows?.length,4,result.error)
    const original=doc.text
    assert.equal((await action('verify')).passed,false)
    assert.equal((await action('diff')).reviewed,true)
    assert.equal((await action('apply')).applied,true)
    const fixed=doc.text
    await fs.writeFile(doc.fileName,fixed)
    assert.equal((await action('verify')).passed,true)
    await action('export')
    assert.match(draft,/Fixture replay/)
    assert.match(draft,/Passed/)
    doc.text+='// manual edit'
    assert.match((await action('rollback')).error,/later edits/)
    doc.text=fixed
    assert.equal((await action('rollback')).restored,true)
    assert.equal(doc.text,original)
    assert.deepEqual((await action('clearHistory')).history,[])
  }finally{
    if(doc)await fs.rm(path.dirname(doc.fileName),{recursive:true,force:true})
  }
})
