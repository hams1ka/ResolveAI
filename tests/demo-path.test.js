const test = require('node:test')
const assert = require('node:assert/strict')
const {win32, posix} = require('node:path')
const {isDemoFile} = require('../demo-path')

test('accepts the generated checkout when VS Code changes drive letter case', () => {
  assert.ok(isDemoFile('c:/Temp/demo-A/checkout.js', 'C:/Temp/demo-A/checkout.js', win32))
})
test('rejects other temporary copies, siblings and uninitialized fixtures', () => {
  const fixture = 'C:/Temp/demo-A/checkout.js'
  assert.equal(isDemoFile('C:/Temp/demo-B/checkout.js', fixture, win32), false)
  assert.equal(isDemoFile('C:/Temp/demo-A/verify.js', fixture, win32), false)
  assert.equal(isDemoFile(fixture, undefined, win32), false)
  assert.equal(isDemoFile('/tmp/A.js', '/tmp/a.js', posix), false)
})
