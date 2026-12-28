const fs = require('node:fs')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const repository = 'Pecojamm/muse-creative-library'
const files = [
  { path: 'G:\\WithProject\\release\\Muse Setup 2.8.0.exe', name: 'Muse Setup 2.8.0.exe', label: 'Windows' },
  { path: 'G:\\WithProject\\release\\Muse-2.8.0-universal.dmg', name: 'Muse-2.8.0-universal.dmg', label: 'macOS' }
]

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
  const summaries = files.map((file) => ({
    ...file,
    size: fs.statSync(file.path).size,
    hash: crypto.createHash('sha256').update(fs.readFileSync(file.path)).digest('hex')
  }))
  const notes = [
    '## Muse v2.8.0',
    '',
    '统一搜索与稳定性优化版。Windows 与 macOS（通用版，支持 Intel 与 Apple Silicon）双平台安装包。',
    '',
    '### 此版本更新',
    '',
    '- 修复顶栏深色 / 浅色模式切换失效的问题，新增从点击位置展开的整页过渡动画，不支持该动画的环境自动降级为柔和渐变。',
    '- 设置页布局对齐：API 设置与右侧「外观」「本地资产目录」「备份与迁移」上下对齐，右侧三张卡片均匀分配间距，窄窗口自动切换单列。',
    '- 素材详情页「保存」与「删除」不再重合：编辑态仅显示保存 / 取消，窄窗口自动换行，保存增加防重复提交。',
    '- 标签搜索统一使用最顶部搜索框：标签页实时过滤并深色高亮匹配标签，画廊左侧标签同步高亮，清空搜索恢复完整列表。',
    '- 支持多标签搜索：用中英文分号分隔（如「三角洲行动；无畏契约」），标签页任一命中即显示并高亮，画廊素材按多关键词组合过滤。',
    '- 后台挂机恢复优化：长时间不用后重新打开窗口的白屏与操作卡顿得到改善，页面过渡与虚拟列表在恢复后及时复位。',
    '- macOS 抖音链接解析适配：使用 Mac 浏览器标识、支持新版分享页数据解析与异步加载重试；macOS 默认素材目录为「文稿/MuseLibrary」。',
    '',
    '### 使用说明',
    '',
    '- Windows：运行 `Muse Setup 2.8.0.exe`，可覆盖安装旧版，本地素材库和 AI 配置不会因覆盖安装而清除。',
    '- macOS：打开 `Muse-2.8.0-universal.dmg` 并将 Muse 拖入「应用程序」。安装包未配置 Apple 签名与公证，首次打开如遇安全提示，可右键应用选择「打开」。',
    '- AI 功能需要自行配置有效的 API Key，并按所选服务计费。',
    '',
    '### 文件校验',
    '',
    ...summaries.map((file) => `- ${file.label}：${file.size.toLocaleString('en-US')} 字节，SHA-256 \`${file.hash}\``)
  ].join('\n')
  const headers = {
    Authorization: `Bearer ${githubCredential()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Muse-Release-Uploader'
  }
  const existing = await fetch(`https://api.github.com/repos/${repository}/releases/tags/v2.8.0`, { headers })
  if (existing.status === 200) throw new Error('v2.8.0 already exists; no changes made')
  const release = await request(`https://api.github.com/repos/${repository}/releases`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      tag_name: 'v2.8.0',
      target_commitish: 'main',
      name: 'Muse v2.8.0 - 统一搜索与稳定性优化',
      body: notes,
      draft: false,
      prerelease: false,
      generate_release_notes: false
    })
  })
  const results = []
  for (const file of summaries) {
    const uploadUrl = release.upload_url.replace('{?name,label}', '') + '?name=' + encodeURIComponent(file.name)
    const asset = await request(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(file.size) },
      body: fs.readFileSync(file.path)
    })
    results.push({ assetName: asset.name, assetSize: asset.size, assetState: asset.state, sha256: file.hash })
  }
  console.log(JSON.stringify({ releaseUrl: release.html_url, publishedAt: release.published_at, assets: results }, null, 2))
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
