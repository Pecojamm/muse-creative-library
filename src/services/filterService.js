/**
 * filterService —— 多维度交叉筛选（功能设计文档 §3.4）
 *
 * 红线呼应：
 *  - Schema 驱动：筛选完全按 [维度key, 字段key] 索引 attributes，不写死任何维度。
 *  - 实时交集：对全量数据求交集，不预烘焙分组；任意维度组合即时出结果。
 *  - 未标注可筛：每个字段支持 '__UNLABELED__' 特殊值，筛出该字段未打标的素材（§1.4-D）。
 *
 * 纯函数、无副作用，便于测试与阶段2界面复用。
 */

import { flattenFields } from '../config/filterSchema.js'
import { getAttrValue, isUnlabeled } from '../models/Item.js'

// "未标注"哨兵值：筛选条件里出现它表示筛该字段未打标的素材
export const UNLABELED = '__UNLABELED__'

/**
 * 读取素材字段的可用标签值。
 * 兼容早期 AI 入库可能产生的嵌套数组、空值及数字/布尔值，保证展示层始终拿到字符串。
 */
export function getItemTagValues(item, dimensionKey, fieldKey, unlabeled = '未标注') {
  const flatten = (value) => {
    if (Array.isArray(value)) return value.flatMap(flatten)
    if (typeof value === 'string') return value.trim() ? [value.trim()] : []
    if (typeof value === 'number' || typeof value === 'boolean') return [String(value)]
    return []
  }
  const values = flatten(getAttrValue(item, dimensionKey, fieldKey))
  return values.length ? values : [unlabeled]
}

/**
 * 筛选条件结构（criteria）：
 * {
 *   [dimensionKey]: {
 *     [fieldKey]: [值1, 值2, ... ] | [UNLABELED]
 *   }
 * }
 * 同一字段内多值取"命中任一"（OR）；不同字段/维度之间取交集（AND）。
 */

/** 判断单条 item 是否满足某字段的选中值集合 */
function matchField(item, dimensionKey, fieldKey, selectedValues) {
  if (!selectedValues || selectedValues.length === 0) return true
  const value = getAttrValue(item, dimensionKey, fieldKey)

  return selectedValues.some((sel) => {
    if (sel === UNLABELED) return isUnlabeled(value)
    if (Array.isArray(value)) return value.includes(sel)
    return value === sel
  })
}

/**
 * 对全量素材应用筛选条件，返回命中的素材数组（交集）。
 * @param {Array} items 全量素材
 * @param {object} criteria 筛选条件
 */
export function filterItems(items, criteria = {}) {
  const activeFields = []
  Object.entries(criteria).forEach(([dimKey, fields]) => {
    Object.entries(fields || {}).forEach(([fieldKey, values]) => {
      if (values && values.length) activeFields.push({ dimKey, fieldKey, values })
    })
  })
  if (activeFields.length === 0) return [...items]

  // 不同字段之间 AND：每个 activeField 都必须命中
  return items.filter((item) =>
    activeFields.every((f) => matchField(item, f.dimKey, f.fieldKey, f.values))
  )
}

/**
 * 计算某字段每个选项在"当前结果集"中的命中数量（§1.4-A 数量角标）。
 * 返回 { 选项值: 数量, __UNLABELED__: 数量 }。
 * @param {Array} items 用于计数的素材集合（通常是已应用其他条件后的结果）
 */
export function countOptions(items, dimensionKey, fieldKey) {
  const counts = {}
  let unlabeled = 0
  items.forEach((item) => {
    const value = getAttrValue(item, dimensionKey, fieldKey)
    if (isUnlabeled(value)) {
      unlabeled += 1
      return
    }
    const vals = Array.isArray(value) ? value : [value]
    vals.forEach((v) => {
      if (v == null || v === '') return
      counts[v] = (counts[v] || 0) + 1
    })
  })
  counts[UNLABELED] = unlabeled
  return counts
}

/** 一次性算出所有 Schema 字段的选项计数，供筛选栏整体渲染 */
export function countAllFields(items, schema) {
  const result = {}
  flattenFields(schema).forEach((f) => {
    const key = `${f.dimensionKey}.${f.key}`
    result[key] = countOptions(items, f.dimensionKey, f.key)
  })
  return result
}

/** 结果摘要（§1.4-A 结果计数："共 N 条 · 已用 X 个筛选条件"） */
export function summarize(filtered, criteria = {}) {
  let usedConditions = 0
  Object.values(criteria).forEach((fields) => {
    Object.values(fields || {}).forEach((values) => {
      if (values && values.length) usedConditions += 1
    })
  })
  return { total: filtered.length, usedConditions }
}

/**
 * 统一解析顶部搜索：空格和中英文分号都可分隔关键词。
 * 标签页用这些关键词做 OR 定位，素材搜索保留 AND 语义。
 */
export function parseSearchTerms(query = '') {
  return [...new Set(
    String(query)
      .toLowerCase()
      .split(/[;；\s]+/)
      .map((term) => term.trim())
      .filter(Boolean)
  )]
}

/** 判断标签名是否命中任意一个搜索关键词。 */
export function matchesAnySearchTerm(label, query = '') {
  const normalized = String(label).toLowerCase()
  const terms = parseSearchTerms(query)
  return terms.length > 0 && terms.some((term) => normalized.includes(term))
}

/**
 * 按关键词搜索素材：标题、来源、备注、文本 body、链接 URL、所有标签值。
 * 多个关键词以空格或中英文分号分隔，全部命中才返回（AND 语义）。
 * @param {Array} items 素材数组
 * @param {string} query 搜索关键词
 */
export function searchItems(items, query = '') {
  const terms = parseSearchTerms(query)
  if (!terms.length) return [...items]
  return items.filter((item) => {
    const textParts = [
      item.title,
      item.source,
      item.note,
      item.content?.body,
      item.content?.url,
      item.content?.siteName
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    // 收集所有标签值
    const tagParts = Object.values(item.attributes || {})
      .flatMap((fields) => Object.values(fields || {}))
      .flatMap((v) => (Array.isArray(v) ? v : [v]))
      .filter((v) => v != null && String(v).trim() !== '')
      .join(' ')
      .toLowerCase()

    const haystack = textParts + ' ' + tagParts
    return terms.every((term) => haystack.includes(term))
  })
}

export default { UNLABELED, filterItems, countOptions, countAllFields, summarize }