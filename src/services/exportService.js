import { filterSchema } from '../config/filterSchema.js'
import { createItem } from '../models/Item.js'

/**
 * 导出当前筛选后的素材列表为 Markdown 文档。
 *
 * 输出结构：
 * 1. 文档标题与统计
 * 2. 当前筛选条件（如果有）
 * 3. 每条素材的完整信息：标题、类型、来源、笔记、attributes
 * 4. 按 Schema 维度展开 attributes，空值统一显示为 "未标注"
 *
 * @param {Array<Item>} items 要导出的素材
 * @param {object} criteria 当前筛选条件
 * @returns {string} Markdown 文本
 */
export function exportItemsToMarkdown(items, criteria = {}) {
  const now = new Date()
  const dateStr = now.toLocaleString('zh-CN')

  const total = items.length
  let md = `# Muse 素材库导出文档\n\n`
  md += `> 生成时间：${dateStr}\n`
  md += `> 总素材数：${total} 条\n\n`

  // 筛选条件
  const usedDims = Object.entries(criteria).filter(([, fields]) => Object.keys(fields).length > 0)
  if (usedDims.length > 0) {
    md += `## 当前筛选条件\n\n`
    usedDims.forEach(([dimKey, fields]) => {
      const dim = filterSchema.dimensions.find((d) => d.key === dimKey)
      const dimLabel = dim?.label || dimKey
      const lines = []
      Object.entries(fields).forEach(([fieldKey, values]) => {
        if (!values || values.length === 0) return
        const field = dim?.fields.find((f) => f.key === fieldKey)
        lines.push(`- **${field?.label || fieldKey}**：${values.join('、')}`)
      })
      if (lines.length > 0) {
        md += `### ${dimLabel}\n\n${lines.join('\n')}\n\n`
      }
    })
  }

  md += `## 素材清单\n\n`

  if (total === 0) {
    md += `_当前筛选条件下没有素材。_\n\n`
    return md
  }

  items.forEach((item, index) => {
    md += `### ${index + 1}. ${item.title || '未命名素材'}\n\n`
    md += `- **ID**：\`${item.id}\`\n`
    md += `- **类型**：${typeLabel(item.type)}\n`
    if (item.source) md += `- **来源**：${item.source}\n`
    if (item.note) md += `- **备注**：${item.note}\n`
    md += `- **创建时间**：${formatDate(item.createdAt)}\n`
    md += `- **更新时间**：${formatDate(item.updatedAt)}\n\n`

    md += `#### 元数据\n\n`
    filterSchema.dimensions.forEach((dim) => {
      const fieldLines = dim.fields
        .map((field) => {
          const rawValue = item.attributes?.[dim.key]?.[field.key]
          const display = formatFieldValue(rawValue, field)
          return `- **${field.label}**：${display}`
        })
        .filter(Boolean)

      if (fieldLines.length > 0) {
        md += `**${dim.label}**\n\n${fieldLines.join('\n')}\n\n`
      }
    })

    // 追加预览图（图片/视频封面直接内嵌 base64，本地路径则输出相对路径链接）
    const previewUrl = item.type === 'image' ? item.content?.src : item.type === 'video' ? item.content?.poster : null
    if (previewUrl && typeof previewUrl === 'string' && previewUrl.startsWith('data:')) {
      md += `#### 预览图\n\n![${item.title || '预览'}](${previewUrl})\n\n`
    } else if (item.content?.localPath) {
      md += `#### 媒体文件路径\n\n\`${item.content.localPath}\`\n\n`
    }

    md += `---\n\n`
  })

  return md
}

function typeLabel(type) {
  const map = {
    image: '图片',
    video: '视频',
    link: '链接',
    text: '文字'
  }
  return map[type] || type
}

function formatDate(ts) {
  if (!ts) return '未标注'
  const d = new Date(ts)
  return isNaN(d.getTime()) ? String(ts) : d.toLocaleString('zh-CN')
}

function formatFieldValue(value, field) {
  if (value == null) return '未标注'

  if (field.widget === 'keyvalue' && typeof value === 'object' && !Array.isArray(value)) {
    const pairs = Object.entries(value)
    if (pairs.length === 0) return '未标注'
    return pairs.map(([k, v]) => `${k}：${v}`).join('；')
  }

  if (field.widget === 'textarea') {
    if (typeof value === 'string' && value.trim() === '') return '未标注'
    return value
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return '未标注'
    return value.join('、')
  }

  if (typeof value === 'object') {
    if (Object.keys(value).length === 0) return '未标注'
    return JSON.stringify(value)
  }

  if (typeof value === 'string' && value.trim() === '') return '未标注'
  return String(value)
}

/**
 * 触发浏览器下载 Markdown 文件。
 * @param {string} markdown Markdown 文本
 * @param {string} filename 下载文件名
 */
export function downloadMarkdown(markdown, filename = 'muse-export.md') {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/**
 * 将素材数组导出为可恢复的 JSON 文件。
 * 包含 items 和 collections，用于备份与迁移。
 */
export function exportBackupJSON(items, collections, defaultTags = {}) {
  const payload = {
    version: 1,
    exportedAt: Date.now(),
    schemaHash: '', // 预留：未来可校验 schema 兼容性
    items,
    collections,
    defaultTags: defaultTags && typeof defaultTags === 'object' ? defaultTags : {}
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `muse-backup-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/**
 * 读取用户选择的 JSON 备份文件。
 * @param {File} file
 * @returns {Promise<{ items: Array, collections: object }>}
 */
export function readBackupFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const payload = JSON.parse(String(reader.result))
        resolve({
          items: Array.isArray(payload.items) ? payload.items : [],
          collections: payload.collections && typeof payload.collections === 'object' ? payload.collections : {},
          defaultTags: payload.defaultTags && typeof payload.defaultTags === 'object' ? payload.defaultTags : {}
        })
      } catch (e) {
        reject(new Error('备份文件解析失败，请确认是有效的 JSON 文件'))
      }
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}

/**
 * 将备份数据恢复到 storage 中。
 * 会先清空现有数据，再写入备份内容。
 */
export async function restoreBackup(items, collections, storage, store, defaultTags = null) {
  await storage.resetAll()

  // 写回 collections
  for (const [name, options] of Object.entries(collections)) {
    await storage.setCollection(name, Array.isArray(options) ? options : [])
  }

  // 写回 items，统一走 createItem 规整结构
  for (const item of items) {
    await storage.saveItem(createItem(item))
  }

  // 写回默认标签配置（备份里带才恢复，避免旧备份清掉用户当前配置）
  if (defaultTags && typeof defaultTags === 'object') {
    await storage.setDefaultTags(defaultTags)
  }

  await store.reload()
}
