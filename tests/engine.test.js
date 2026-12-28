const test=require('node:test')
const assert=require('node:assert/strict')
const {propose}=require('../engine')
const fs=require('node:fs')
test('declines unsupported diagnoses',()=>assert.equal(propose('abc',{before:''}),null))
test('rejects ambiguous, missing and unchanged edits',()=>{
  for(const before of ['aa','zz','x']) assert.throws(()=>propose('aaax',{before,after:'x'}))
})
test('preserves replacement tokens literally',()=>{
  assert.equal(propose('abc',{before:'b',after:'$&'}),'a$&c')
})
test('checkout fixture fails then recovers without losing discounts',()=>{
  const source=fs.readFileSync(require.resolve('../demo/checkout'),'utf8')
  assert.throws(()=>require('../demo/checkout').charge({cents:500}), TypeError)
  const fixed=propose(source,{before:'order.coupon.percent',after:'order.coupon?.percent ?? 0'})
  const mod={}
  // Only execute the local fixture and the hard-coded test edit.
  require('node:vm').runInNewContext(fixed,{exports:mod})
  assert.equal(mod.charge({cents:500}),500)
  assert.equal(mod.charge({cents:500,coupon:{percent:20}}),400)
})

test('multiline model edits preserve local line endings',()=>{
 assert.equal(propose('a\r\nb\r\nc',{before:'a\nb',after:'x\ny'}),'x\r\ny\r\nc')
 assert.equal(propose('a\nb',{before:'a\r\nb',after:'x\r\ny'}),'x\ny')
 assert.throws(()=>propose('a\r\nb',{before:'a\nb',after:'a\r\nb'}))
})
