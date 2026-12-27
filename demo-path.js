const path = require('node:path')

// VS Code can lowercase the Windows drive letter in a file URI.
function isDemoFile(file, fixture, paths = path) {
  return Boolean(fixture && file && paths.relative(fixture, file) === '')
}
module.exports = {isDemoFile}
