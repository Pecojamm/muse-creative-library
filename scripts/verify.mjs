/**
 * Node 端验证入口：`npm run verify`
 * 在 Node 环境注入 fake-indexeddb 作为 IndexedDB 实现，然后跑共用验证逻辑，
 * 把结果以清晰文字打印到终端。让你无需开浏览器即可看到跑通结果。
 */

import 'fake-indexeddb/auto'
import { _resetDBForTest } from '../src/services/db.js'
import { runVerification } from '../src/verify/runVerification.js'

_resetDBForTest()

const GREEN = '\x1b[32m'
const RED = '\x1b[31m'
const DIM = '\x1b[2m'
const BOLD = '\x1b[1m'
const RESET = '\x1b[0m'

const { passed, total, cases } = await runVerification()

console.log(`\n${BOLD}Muse 阶段1 · 数据层验证${RESET}\n`)
cases.forEach((c) => {
  const mark = c.ok ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`
  console.log(`${mark} ${c.name}`)
  if (c.detail) console.log(`   ${DIM}${c.detail}${RESET}`)
})
console.log(
  `\n${BOLD}结果：${passed}/${total} 通过${RESET}${passed === total ? `  ${GREEN}全部通过 ✅${RESET}` : `  ${RED}有失败 ❌${RESET}`}\n`
)

process.exit(passed === total ? 0 : 1)
