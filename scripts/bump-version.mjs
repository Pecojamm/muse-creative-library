// 版本号自增脚本 —— 每次打包前自动执行
//
// 递增规则（用户约定，不是标准 semver）：
//   0.1 → 0.2 → … → 0.9 → 1.0 → 1.1 → … → 1.9 → 2.0 → …
// 即"主版本.次版本"两段式，次版本到 9 后进位到下一个主版本、次版本归 0。
// package.json 里仍保留三段式 x.y.0 以兼容 npm / electron-builder 的版本号格式要求。

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pkgPath = path.join(__dirname, '..', 'package.json')

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
const [major, minor] = pkg.version.split('.').map(Number)

let nextMajor = major
let nextMinor = minor + 1
if (nextMinor > 9) {
  nextMajor += 1
  nextMinor = 0
}

const nextVersion = `${nextMajor}.${nextMinor}.0`
pkg.version = nextVersion
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8')

console.log(`版本号已更新：${major}.${minor}.0 → ${nextVersion}`)
