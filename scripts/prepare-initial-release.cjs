const fs = require('fs')
const path = require('path')
const JSZip = require('jszip')

const root = 'G:/WithProject'
const zipPath = path.join(root, 'muse-current.zip')
const outDir = path.join(root, 'github-initial-version')
const outZip = path.join(root, 'muse-initial-v0.1.0-source.zip')

const versionDoc = `# Muse 最初版本 · 开发起点说明

这是 Muse 创意素材库的**最初版本**源码存档，作为项目版本历史的起点上传。

- **最初开发日期：2026-07-20**（源码文件最早时间戳）
- **第一版源码存档：2026-07-21**（\`muse-current.zip\`，本仓库最初版本即由此提取）
- **版本号**：0.1.0（阶段1：数据层与配置）
- **制作者**：PecoXu
- **技术栈**：Vue 3 + Vite + Pinia + IndexedDB（纯前端，无后端服务）

## 本版包含

- Schema 驱动的数据底座：\`src/config/filterSchema.js\`（5 维度 18 字段），筛选栏、素材护照、入库问卷三处 UI 全部动态生成
- 极简黑白灰设计系统：\`src/config/designTokens.js\`
- 数据层与筛选服务：\`src/services/db.js\`、\`filterService.js\`、\`storageService.js\`
- 画廊视图与入库向导雏形、数据层自动验证 \`src/verify\`

## 本版尚无

Electron 桌面打包、AI 自动打标、抖音/B 站链接解析、本地视频入库、备份迁移等均为后续版本迭代加入。

---

Muse 是一款本地优先的桌面创意素材库，帮助游戏营销与内容创作者收集、理解和整理视频灵感。素材与标签数据保存在本机，让每一份创意都能被快速找到。

Muse is a local-first desktop library that helps game marketers and content creators collect, understand, and organize video inspiration. Your assets and tags stay on your computer, so every idea remains organized and easy to find.
`

async function main() {
  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath))
  const entries = Object.values(zip.files)
    .filter((e) => !e.dir)
    .map((e) => ({ src: e, name: e.name.replace(/\\/g, '/'), date: e.date }))
    .filter((e) => !e.name.startsWith('node_modules/'))

  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  const out = new JSZip()
  let earliest = null
  let latest = null
  for (const e of entries) {
    const data = await e.src.async('nodebuffer')
    const dest = path.join(outDir, e.name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, data)
    out.file(e.name, data, { date: e.date })
    if (e.date && (!earliest || e.date < earliest)) earliest = e.date
    if (e.date && (!latest || e.date > latest)) latest = e.date
    console.log(e.date ? e.date.toISOString() : 'no-date', e.name)
  }

  fs.writeFileSync(path.join(outDir, 'INITIAL-VERSION.md'), versionDoc, 'utf-8')
  out.file('INITIAL-VERSION.md', versionDoc)

  const buf = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  fs.writeFileSync(outZip, buf)

  console.log('=== SUMMARY ===')
  console.log('EARLIEST:', earliest ? earliest.toISOString() : 'unknown')
  console.log('LATEST:', latest ? latest.toISOString() : 'unknown')
  console.log('FILES:', entries.length + 1)
  console.log('OUTDIR:', outDir)
  console.log('OUTZIP:', outZip, buf.length, 'bytes')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
