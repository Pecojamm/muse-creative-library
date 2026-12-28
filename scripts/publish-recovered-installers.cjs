const fs = require('fs')
const crypto = require('crypto')
const { spawnSync } = require('child_process')

const repository = 'Pecojamm/muse-creative-library'
const git = 'C:\\Program Files\\Git\\cmd\\git.exe'
const worktree = 'G:\\WithProject\\github-initial-version'
const items = [
  {
    version: '1.0.0',
    date: '2026-08-31',
    title: '剪贴板检测与自动化入库',
    file: 'X:\\AI\\Muse\\Muse Setup1.0.exe',
    hash: '4C0269985B69A40C3E4F85957A66FCDCF3145961AEC43570E73DC8A7FF192ECB',
    existing: true
  },
  {
    version: '2.2.0',
    date: '2026-10-12',
    title: '标签管理与本地素材库完善',
    file: 'X:\\AI\\Muse\\Muse Setup 2.2.0.exe',
    hash: '312AB5054BF801B97C0BABE9E931758D2D132B6C4DE2A977E32B7295AA26037F',
    diary: '这一阶段的重点从“增加标签能力”转向“让标签体系长期可用、易于维护”。在完成两级分类、分类排序和交互动效后，v2.2.0 进一步精简标签管理页面的信息展示，并保留 Schema 驱动的数据联动，让素材收集、分类、筛选和本地资产保护形成稳定工作流。',
    added: '- 精简标签管理页的二级标题展示，不再显示集合名或“固定枚举”等技术字段。\n- 仅调整管理界面的展示层，保留 Schema key、分类集合及筛选数据结构。\n- 延续两级分类、自定义分类、分类排序和全局交互动效。\n- 保持筛选栏、入库向导、素材详情和标签管理使用同一份 Schema。',
    base: '- 自定义标签与多维组合筛选，以及保存视图。\n- 画廊缩放、聚焦、看板、矩阵等浏览方式，支持浅色与深色主题。\n- 本地素材和封面资产管理，支持立即备份、JSON 恢复与 ZIP 迁移。\n- 抖音链接解析、本地视频导入、视频封面生成和详情播放。',
    boundary: '本版不包含后续 v2.3 首次接入的混元 AI 打标，也不包含 v2.4 的本地视频综合理解与联网核验。'
  },
  {
    version: '2.4.0',
    date: '2026-12-10',
    title: '多来源内容理解与联网核验',
    file: 'X:\\AI\\Muse\\Muse Setup 2.4.0.exe',
    hash: '8BBAA88D0A2F81F348326D314E2FD1AA3A6D002CA0BD5B8B86F813BC6EBB2BB2',
    diary: 'v2.4.0 将 AI 的使用范围从链接素材扩展到本地视频。开发重点是让模型综合理解标题、文件名、视频参数和封面，并在无法匹配已有游戏或 IP 时寻找公开资料作为依据。报告展示联网来源，最终是否入库仍由用户决定。',
    added: '- 支持抖音、B 站和本地视频的 AI 内容理解与标签匹配。\n- 本地视频综合标题、文件名、时长、分辨率、文件大小和中点封面进行分析。\n- 无法直接匹配已有游戏或 IP 标签时，可自动联网核验并在报告中展示来源。\n- 保留 AI 打标报告与用户确认入库流程，用户确认后才写入素材库。\n- 联网失败时明确提示，并继续使用已有资料进行分析。',
    base: '- 混元 AI 内容摘要、标签建议、打标依据和置信度。\n- 两级自定义分类、多维筛选、保存视图和多种素材浏览方式。\n- 本地视频导入、封面生成、素材详情编辑和本地资产管理。\n- 深浅主题、自动备份、JSON 恢复与 ZIP 迁移。',
    boundary: '不会上传完整视频或本地路径。本版不包含后续 v2.6 的动态标签治理、歧义标签人工裁决和“忽略”选项。'
  }
]

function credential() {
  const result = spawnSync(git, ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8'
  })
  if (result.status !== 0) throw new Error('GitHub credential unavailable')
  const fields = Object.fromEntries(result.stdout.trim().split(/\r?\n/).map(line => {
    const index = line.indexOf('=')
    return [line.slice(0, index), line.slice(index + 1)]
  }))
  if (!fields.password) throw new Error('GitHub token unavailable')
  return fields.password
}

function runGit(args, env = {}) {
  const result = spawnSync(git, ['-C', worktree, ...args], {
    encoding: 'utf8', env: { ...process.env, ...env }
  })
  if (result.status !== 0) throw new Error(result.stderr || 'Git command failed')
  return result.stdout.trim()
}

async function request(url, options = {}) {
  const response = await fetch(url, options)
  const text = await response.text()
  let data = null
  if (text) {
    try { data = JSON.parse(text) } catch { data = text }
  }
  if (!response.ok) throw new Error(`${response.status}: ${data?.message || text || 'GitHub request failed'}`)
  return data
}

function notes(item, size) {
  return [
    `## Muse v${item.version}`, '',
    `${item.title}。开发日期：**${item.date}**。`, '',
    '### 开发日记', '', item.diary, '',
    '### 此版本新增', '', item.added, '',
    '### 当时已具备的基础能力', '', item.base, '',
    '### 版本边界', '', item.boundary, '',
    '### Windows 安装包', '',
    `- 文件名：\`Muse Setup ${item.version}.exe\``,
    `- 大小：${size.toLocaleString('en-US')} 字节`,
    `- SHA-256：\`${item.hash}\``,
    '- 下载后运行安装程序；覆盖安装不会清除独立保存的本地素材库。', '',
    '### 归档说明', '',
    '安装包为对应历史版本的原始构建产物。标签日期用于记录版本开发日期，不代表该提交包含对应版本的完整源码快照。GitHub 的实际上传时间由平台记录，无法回溯修改。'
  ].join('\n')
}

async function main() {
  const headers = {
    Authorization: `Bearer ${credential()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Muse-Release-Uploader'
  }
  const results = []
  for (const item of items) {
    const stat = fs.statSync(item.file)
    const actualHash = crypto.createHash('sha256').update(fs.readFileSync(item.file)).digest('hex').toUpperCase()
    if (actualHash !== item.hash) throw new Error(`${item.version}: SHA-256 mismatch`)
    const tag = `v${item.version}`
    const base = `https://api.github.com/repos/${repository}`
    const existingResponse = await fetch(`${base}/releases/tags/${tag}`, { headers })
    let release
    if (existingResponse.status === 200) {
      release = await existingResponse.json()
      let body = release.body.replace('> **历史开发日记，无安装包附件。**', '> **原始 Windows 安装包已归档。**')
      if (!body.includes('### Windows 安装包')) {
        body += [
          '', '### Windows 安装包', '',
          `- 文件名：\`Muse Setup ${item.version}.exe\``,
          `- 大小：${stat.size.toLocaleString('en-US')} 字节`,
          `- SHA-256：\`${item.hash}\``,
          '- 下载后运行安装程序；覆盖安装不会清除独立保存的本地素材库。', '',
          '安装包为对应历史版本的原始构建产物。GitHub 的实际上传时间由平台记录，无法回溯修改。'
        ].join('\n')
      }
      release = await request(`${base}/releases/${release.id}`, {
        method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ body })
      })
    } else if (existingResponse.status === 404 && !item.existing) {
      if (!runGit(['ls-remote', 'origin', `refs/tags/${tag}`])) {
        runGit(['tag', '-a', tag, 'origin/main', '-m', `Muse ${tag} 历史版本标签。开发日期：${item.date}。仅记录版本日期，不代表该版本完整源码快照。`], {
          GIT_COMMITTER_NAME: 'Pecojamm',
          GIT_COMMITTER_EMAIL: 'Pecojamm@users.noreply.github.com',
          GIT_COMMITTER_DATE: `${item.date}T00:00:00+08:00`
        })
        runGit(['push', 'origin', `refs/tags/${tag}`])
      }
      release = await request(`${base}/releases`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          tag_name: tag, target_commitish: 'main',
          name: `Muse ${tag} - ${item.title}`,
          body: notes(item, stat.size), draft: false, prerelease: false,
          generate_release_notes: false
        })
      })
    } else {
      throw new Error(`${tag}: release lookup failed (${existingResponse.status})`)
    }
    const assetName = `Muse Setup ${item.version}.exe`
    const uploaded = release.assets.find(asset => asset.name === assetName && asset.size === stat.size && asset.state === 'uploaded')
    if (!uploaded) {
      if (release.assets.some(asset => asset.name === assetName)) throw new Error(`${tag}: conflicting asset already exists`)
      await request(`https://uploads.github.com/repos/${repository}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream' },
        body: fs.readFileSync(item.file)
      })
    }
    console.log(`Ready ${tag}: ${release.html_url}`)
    results.push({ version: tag, url: release.html_url, size: stat.size, sha256: item.hash })
  }
  console.log(JSON.stringify(results, null, 2))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
