// 默认沿用项目的两段式 minor 版本递增；传入 patch 时生成紧急修复版本。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const pkgPath = path.join(root, 'package.json')
const lockPath = path.join(root, 'package-lock.json')
const releaseType = process.argv[2] || 'minor'
if (!['minor', 'patch'].includes(releaseType)) throw new Error('Release type must be minor or patch')

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const [major, minor, patch] = pkg.version.split('.').map(Number)
let nextVersion
if (releaseType === 'patch') {
  nextVersion = `${major}.${minor}.${patch + 1}`
} else {
  const nextMinor = minor + 1
  nextVersion = nextMinor > 9 ? `${major + 1}.0.0` : `${major}.${nextMinor}.0`
}
pkg.version = nextVersion
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')

if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  lock.version = nextVersion
  if (lock.packages?.['']) lock.packages[''].version = nextVersion
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8')
}
console.log(`版本号已更新：${major}.${minor}.${patch} → ${nextVersion}`)
