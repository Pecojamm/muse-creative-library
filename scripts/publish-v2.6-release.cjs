const fs = require('node:fs')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const repository = 'Pecojamm/muse-creative-library'
const file = 'G:\\WithProject\\release\\Muse Setup 2.6.0.exe'

function githubCredential() {
  const result = spawnSync('C:\\Program Files\\Git\\cmd\\git.exe', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8'
  })
  if (result.status !== 0) throw new Error('GitHub credential unavailable')
  const fields = Object.fromEntries(result.stdout.trim().split(/\r?\n/).map((line) => {
    const index = line.indexOf('=')
    return [line.slice(0, index), line.slice(index + 1)]
  }))
  if (!fields.password) throw new Error('GitHub token unavailable')
  return fields.password
}

async function request(url, options) {
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok) throw new Error(`${response.status}: ${data.message || 'GitHub request failed'}`)
  return data
}

async function main() {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const notes = [
    '## Muse v2.6.0',
    '',
    '动态标签理解与人工裁决版。原始安装包构建于 **2026-12-10 20:56:46**。',
    '',
    '### 开发日记',
    '',
    '这一版重点解决“AI 能不能真正理解素材，再按我自己的分类体系整理”的问题。此前，AI 对分享文案中的栏目名、角色名、活动话题和抖音口令噪声区分不足，新标签也缺少完整的人工处理选择。v2.6.0 将内容理解、最新标签匹配和人工确认串成完整工作流，同时让实际模型严格服从设置页选择。',
    '',
    '### 此版本新增',
    '',
    '- AI 完整理解分享原文、标题、简介、台词和话题后，再逐一匹配标签。',
    '- 自动剥离抖音口令、时间、链接和“复制此链接”等无关噪声。',
    '- 动态读取数据库中最新的分类和标签，新建分类无需修改程序。',
    '- 明确匹配的已有标签自动填入；新标签提供接受、拒绝和忽略选项，并可指定归入已有分类。',
    '- 严格使用设置中选择的 HY4 或 HY4-flash，报告展示实际调用的模型。',
    '- 链接分析输出上限和等待时间调整，避免完整理解结果被截断。',
    '',
    '### 本版具备的完整能力',
    '',
    '- 图片、视频、链接、文本入库，以及抖音、B 站和本地视频内容解析。',
    '- AI 内容摘要、标签建议、打标依据和置信度，用户确认后入库。',
    '- 本地视频结合文件名、标题、媒体元数据和中点封面进行分析。',
    '- 未知游戏/IP 可联网核验，并在报告中展示来源。',
    '- 两级自定义分类、标签颜色、多维筛选、组合搜索和标签管理。',
    '- 画廊、聚焦、看板、矩阵视图，画廊缩放与批量管理。',
    '- 本地资产库、自动快照、备份恢复和 ZIP 迁移。',
    '- 深浅主题，以及首屏加载和布局稳定性优化。',
    '',
    '### 使用说明',
    '',
    '下载下方 Windows 安装包后运行，可覆盖安装旧版。本地素材库和 AI 配置不会因覆盖安装而清除。AI 功能需要自行配置有效的 API Key，并按所选服务计费。',
    '',
    '### 版本边界',
    '',
    '本安装包不包含 2026-12-11 后续修改的设置页双列布局和“关于 Muse”区域。历史源码未逐版本归档，Release 附件为本版原始 Windows 安装包。',
    '',
    '### 文件校验',
    '',
    '- 文件大小：100,336,166 字节',
    `- SHA-256：\`${hash}\``
  ].join('\n')
  const headers = {
    Authorization: `Bearer ${githubCredential()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Muse-Release-Uploader'
  }
  const existing = await fetch(`https://api.github.com/repos/${repository}/releases/tags/v2.6.0`, { headers })
  if (existing.status === 200) throw new Error('v2.6.0 already exists; no changes made')
  const release = await request(`https://api.github.com/repos/${repository}/releases`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      tag_name: 'v2.6.0',
      target_commitish: 'main',
      name: 'Muse v2.6.0 - 动态标签理解与人工裁决',
      body: notes,
      draft: false,
      prerelease: false,
      generate_release_notes: false
    })
  })
  const uploadUrl = release.upload_url.replace('{?name,label}', '') + '?name=' + encodeURIComponent('Muse Setup 2.6.0.exe')
  const asset = await request(uploadUrl, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(fs.statSync(file).size) },
    body: fs.readFileSync(file)
  })
  console.log(JSON.stringify({
    releaseUrl: release.html_url,
    publishedAt: release.published_at,
    assetName: asset.name,
    assetSize: asset.size,
    assetState: asset.state,
    sha256: hash
  }, null, 2))
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
