const { spawnSync } = require('node:child_process')

const repository = 'Pecojamm/muse-creative-library'
const git = 'C:\\Program Files\\Git\\cmd\\git.exe'
const worktree = 'G:\\WithProject\\github-initial-version'
const sourceBoundary = '本页用于保存历史开发记录。原始安装包未保留，因此不提供 Windows 安装附件。版本标签按开发日期归档；仓库未保存该版本的完整源码快照，请勿将自动生成的源码压缩包视为该历史版本的原始源码。'
const installBase = '- 本地素材库、素材快照与备份恢复。\n- 多维标签、搜索筛选、素材详情编辑。\n- 画廊、聚焦、看板和矩阵等浏览方式。'

const releases = [
  {
    version: '0.8.0', date: '2026-08-31', title: '首次联网解析抖音素材',
    diary: '这一阶段的目标是让 Muse 从“手工记录链接”向“自动理解链接内容”迈进一步。分享文案先离线提取，保证基本录入速度；抖音链接再通过桌面端隐藏窗口读取真实页面，补齐单靠文案无法获得的标题、封面和话题信息。联网失败时保留离线结果，不让增强能力影响基础入库。',
    added: '- 粘贴抖音链接后自动获取页面标题、话题标签、作者和封面。\n- 将短链转换为正式视频地址，封面保存到本地资产库。\n- 分享文案离线解析与联网解析串联，失败时保留已有信息。\n- 根据联网话题匹配游戏/IP，未命中时可补充新选项。\n- 自动将抖音素材识别为视频类型。',
    base: `${installBase}\n- 独立桌面资产目录和资产库快照恢复。\n- 素材批量管理、分享文案链接提取和外部链接打开。`
  },
  {
    version: '1.0.0', date: '2026-08-31', title: '桌面端自动化入库',
    diary: '联网解析之后，录入链路里还剩一个重复动作：复制链接后，需要手动粘贴到指定输入框。v1.0.0 把这个动作前置到“添加素材”打开时，由桌面端读取系统剪贴板，再由用户确认是否自动匹配，兼顾效率和操作控制权。',
    added: '- 打开“添加素材”时自动检测一次系统剪贴板。\n- 检测到链接后以非阻塞提示询问用户，不直接改写素材。\n- 确认后自动补齐链接、标题、游戏/IP、封面和话题信息。\n- 链接字段只保留清理后的有效地址。',
    base: `${installBase}\n- 抖音真实页面解析、完整链接转换和封面本地化。\n- 联网失败时保留离线解析内容。`
  },
  {
    version: '1.3.0', date: '2026-08-31', title: '多维标签与画廊缩放升级',
    diary: '素材逐渐增多后，单选标签不足以描述同一条视频的多重属性，固定大小的画廊也难以兼顾快速浏览和细节查看。这一版将标签从“单选归类”升级为“多维组合描述”，同时加入可记忆的画廊缩放。旧素材的单值会自动转换为兼容结构，避免升级后标签丢失。',
    added: '- 游戏/IP、己方/竞品、赛季口径、CTA、可复用度和效果分级等支持多选。\n- 历史单值标签自动归一化为多选数据；素材类型仍保持单选。\n- “游戏”统一调整为“游戏 / IP”，由 Schema 同步到各功能页面。\n- 画廊支持 40%～250% 缩放、Ctrl+滚轮和自适应列数。\n- 缩放档位自动记忆，点击百分比可恢复 100%。',
    base: `${installBase}\n- 系统剪贴板检测与抖音联网资料补齐。\n- 联网解析遇到验证码时不会覆盖离线结果。`
  },
  {
    version: '1.8.0', date: '2026-10-10', title: '本地视频导入与完整播放闭环',
    diary: '此前，Muse 更擅长整理链接和元数据；这一版开始把本地视频真正纳入日常使用流程。视频可以从主窗口直接拖入，进入素材库后不仅保存文件，还生成封面、预填标题，并能从详情页直接播放，让“导入、整理、查看、回看”形成完整闭环。',
    added: '- 本地视频直接拖入主窗口即可触发入库向导。\n- 视频复制到独立资产库，自动截取封面并用文件名预填标题。\n- 拖入未松手时显示遮罩和虚线框提示，拖出后自动消失。\n- 详情页封面出现播放入口，点击打开应用内全屏播放器。\n- 播放器支持进度、音量和全屏控制，关闭后返回素材详情。',
    base: `${installBase}\n- 多选标签、游戏/IP 字段和画廊缩放。\n- 本地文件资产读写与封面预览。`,
    boundary: '本版采用应用内全屏播放器；后续 v1.9 阶段才改为本地视频调用系统默认播放器、在线链接使用浏览器打开。'
  },
  {
    version: '2.0.0', date: '2026-10-12', title: '两级标签体系重构',
    diary: '标签数量继续增长后，平铺的分类结构开始限制素材库的扩展。v2.0.0 将分类重新组织为一级标题与二级字段，让用户不仅能整理标签，也能管理标签体系本身。分类定义进入资产库快照，自定义结构可以随素材一起恢复。',
    added: '- 建立一级大标题与二级小标题的层级结构。\n- 支持独立新增一级和二级分类，并为一级分类指定标签颜色。\n- 新分类即时同步到筛选栏、入库向导和素材详情，不逐项硬编码。\n- 自定义分类可删除，并同步清理素材引用、选项、默认标签和筛选残留。\n- 内置五维度提供锁定保护，自定义分类定义纳入快照与备份。',
    base: `${installBase}\n- 本地视频拖放入库、封面生成和详情播放。\n- 多选标签与画廊缩放，外部视频链接打开。`
  },
  {
    version: '2.3.0', date: '2026-12-09', title: '首次接入混元 AI 打标',
    diary: 'Muse 在这一版从“人工整理素材”进入“AI 辅助整理素材”。开发重点是完整的责任边界：模型负责阅读素材资料并提出建议，用户查看报告并确认后才正式入库，而不是让 AI 直接改写素材库。API 配置、模型选择、打标报告和确认入库因此组成一条完整流程。',
    added: '- 接入腾讯混元大模型，用户可自行配置 API 并选择模型。\n- AI 根据素材元数据和封面生成内容摘要、标签建议、打标依据及置信度。\n- 生成打标报告后由用户确认，再正式写入素材库。\n- API Key 本地加密保存，AI 能力通过受控桌面桥接调用。\n- 入库过程中展示 AI 分析阶段，减少等待时的不确定感。',
    base: `${installBase}\n- 两级自定义分类、分类颜色与 Schema 驱动标签管理。\n- 抖音资料解析、本地视频导入、画廊缩放和多视图浏览。\n- 保存视图、深浅主题、自动备份和 ZIP 迁移。`,
    boundary: '本版是 AI 能力首次接入，不包含后续 v2.4 的 B 站与本地视频综合理解、联网核验，也不包含 v2.6 的完整动态标签裁决逻辑。'
  }
]

function credential() {
  const result = spawnSync(git, ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8'
  })
  if (result.status !== 0) throw new Error('GitHub credential unavailable')
  const fields = Object.fromEntries(result.stdout.trim().split(/\r?\n/).map((line) => {
    const index = line.indexOf('=')
    return [line.slice(0, index), line.slice(index + 1)]
  }))
  if (!fields.password) throw new Error('GitHub token unavailable')
  return fields.password
}

function runGit(args, env = {}) {
  const result = spawnSync(git, ['-C', worktree, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  if (result.status !== 0) throw new Error(result.stderr || 'Git command failed')
  return result.stdout.trim()
}

async function request(url, options) {
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok) throw new Error(`${response.status}: ${data.message || 'GitHub request failed'}`)
  return data
}

async function main() {
  const headers = {
    Authorization: `Bearer ${credential()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Muse-Release-Uploader'
  }
  const completed = []
  for (const item of releases) {
    const tag = `v${item.version}`
    const existing = await fetch(`https://api.github.com/repos/${repository}/releases/tags/${tag}`, { headers })
    if (existing.status === 200) throw new Error(`${tag} already exists; stopped without overwriting`)
    const remoteTag = runGit(['ls-remote', 'origin', `refs/tags/${tag}`])
    if (!remoteTag) {
      runGit(['tag', '-a', tag, 'origin/main', '-m', `Muse ${tag} 历史版本标签。开发日期：${item.date}。仅记录版本日期，不代表该版本完整源码快照。`], {
        GIT_COMMITTER_NAME: 'Pecojamm',
        GIT_COMMITTER_EMAIL: 'Pecojamm@users.noreply.github.com',
        GIT_COMMITTER_DATE: `${item.date}T00:00:00+08:00`
      })
      runGit(['push', 'origin', `refs/tags/${tag}`])
    }
    const notes = [
      `## Muse ${tag}`, '',
      `${item.title}。开发日期：**${item.date}**。`, '',
      '> **历史开发日记，无安装包附件。**', '',
      '### 开发日记', '', item.diary, '',
      '### 此版本新增', '', item.added, '',
      '### 当时已具备的基础能力', '', item.base, ''
    ]
    if (item.boundary) notes.push('### 版本边界', '', item.boundary, '')
    notes.push('### 归档说明', '', sourceBoundary)
    const release = await request(`https://api.github.com/repos/${repository}/releases`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        tag_name: tag, target_commitish: 'main',
        name: `Muse ${tag} - ${item.title}`,
        body: notes.join('\n'), draft: false, prerelease: false,
        generate_release_notes: false
      })
    })
    completed.push({ version: tag, releaseUrl: release.html_url, developmentDate: item.date, publishedAt: release.published_at, assets: 0 })
    console.log(`Published ${tag}`)
  }
  console.log(JSON.stringify(completed, null, 2))
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
