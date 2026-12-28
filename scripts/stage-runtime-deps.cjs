/** Copy the complete production dependency closure required by Electron main. */
const fs = require('node:fs')
const path = require('node:path')

const appDir = process.argv[2]
if (!appDir) throw new Error('Usage: node scripts/stage-runtime-deps.cjs <resources/app>')
const projectRoot = path.resolve(__dirname, '..')
const sourceModules = path.join(projectRoot, 'node_modules')
const targetModules = path.join(path.resolve(appDir), 'node_modules')
const queue = ['electron-updater', 'jszip']
const seen = new Set()

while (queue.length) {
  const name = queue.shift()
  if (seen.has(name)) continue
  const source = path.join(sourceModules, ...name.split('/'))
  const manifestPath = path.join(source, 'package.json')
  if (!fs.existsSync(manifestPath)) throw new Error(`Missing runtime dependency: ${name}`)
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  seen.add(name)
  queue.push(...Object.keys(manifest.dependencies || {}))
  for (const optional of Object.keys(manifest.optionalDependencies || {})) {
    if (fs.existsSync(path.join(sourceModules, ...optional.split('/'), 'package.json'))) queue.push(optional)
  }
}

fs.mkdirSync(targetModules, { recursive: true })
for (const name of seen) {
  const segments = name.split('/')
  const source = path.join(sourceModules, ...segments)
  const target = path.join(targetModules, ...segments)
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.cpSync(source, target, { recursive: true, force: true })
}
fs.writeFileSync(
  path.join(path.resolve(appDir), 'runtime-dependencies.json'),
  JSON.stringify({ dependencies: [...seen].sort() }, null, 2)
)
console.log(`Staged ${seen.size} runtime packages: ${[...seen].sort().join(', ')}`)
