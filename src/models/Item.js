/**
 * 统一素材模型 Item —— 功能设计文档 §3.1
 *
 * 红线呼应：
 *  - 数据结构与展示解耦：所有类型共用一个 Item，靠 type 区分（§0.1）。
 *  - attributes 是开放键值容器：其结构由 filterSchema 生成，禁止写死维度。
 *    新增维度 → attributes 自动多一个键，历史素材该键默认空但立即可被"未标注"筛选。
 *
 * 本文件只负责「数据结构与操作」，不含存储/UI 逻辑（存储在 /services）。
 */

import { filterSchema } from '../config/filterSchema.js'

/** 生成 uuid（优先用原生 crypto，退化到时间戳随机） */
export function genId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

/** 每个字段的空值：多选 → []，单选/其他 → null（keyvalue → {}，textarea → ''） */
function emptyFieldValue(field) {
  if (field.widget === 'keyvalue') return {}
  if (field.widget === 'textarea') return ''
  return field.multi ? [] : null
}

/**
 * 依据 Schema 生成一份"全维度空标签"的 attributes 容器。
 * ★ 完全遍历 Schema，不写死任何维度/字段——新增维度后这里自动多出对应键。
 */
export function createEmptyAttributes(schema = filterSchema) {
  const attributes = {}
  schema.dimensions.forEach((dim) => {
    attributes[dim.key] = {}
    dim.fields.forEach((field) => {
      attributes[dim.key][field.key] = emptyFieldValue(field)
    })
  })
  return attributes
}

/** 依 type 生成对应的空 content 结构（§3.1 content 说明） */
function emptyContentByType(type) {
  switch (type) {
    case 'image':
      return { src: '', width: 0, height: 0, palette: [], localPath: '' }
    case 'video':
      return { src: '', poster: '', duration: 0, localPath: '' }
    case 'link':
      return { url: '', favicon: '', cover: '', siteName: '', excerpt: '' }
    case 'text':
      return { body: '', kind: 'quote', colors: [] }
    default:
      return {}
  }
}

/**
 * 工厂：创建一条 Item。
 * @param {object} init 初始字段（type/title/content/attributes/note/source 等）
 */
export function createItem(init = {}) {
  const now = Date.now()
  const type = init.type || 'image'
  // 用空 attributes 打底，再深合并传入的 attributes（保证结构完整、缺维度自动补空）
  const attributes = mergeAttributes(createEmptyAttributes(), init.attributes || {})
  const item = {
    id: init.id || genId(),
    type,
    title: init.title ?? '',
    content: { ...emptyContentByType(type), ...(init.content || {}) },
    attributes,
    note: init.note ?? '',
    source: init.source ?? '',
    createdAt: init.createdAt || now,
    updatedAt: init.updatedAt || now,
    draft: init.draft ?? false // §5 存草稿标记
  }
  // 脱离响应式：入库前的 init 常来自 Vue 的 reactive/ref（如向导表单 form.value），
  // 其嵌套字段仍是响应式 Proxy，IndexedDB 结构化克隆无法识别会直接报错
  // "could not be cloned"。这里用 JSON 序列化兜底转成纯净可克隆的普通对象。
  return toPlainClonable(item)
}

/** 转成结构化克隆安全的纯净对象：剥离 Vue 响应式 Proxy / 函数等不可克隆的部分 */
function toPlainClonable(value) {
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return value
  }
}

/** 深合并两个 attributes（一级维度键 + 二级字段键），用于打底补空 */
export function mergeAttributes(base, patch) {
  const result = {}
  const dimKeys = new Set([...Object.keys(base), ...Object.keys(patch)])
  dimKeys.forEach((dimKey) => {
    result[dimKey] = { ...(base[dimKey] || {}), ...(patch[dimKey] || {}) }
  })
  return result
}

/**
 * 读取某素材在指定字段的值（按 维度key/字段key 索引，不写死）。
 * 找不到返回 undefined，交由调用方判空（用于"未标注"判断）。
 */
export function getAttrValue(item, dimensionKey, fieldKey) {
  return item?.attributes?.[dimensionKey]?.[fieldKey]
}

/** 判断某字段是否"未标注"（空数组 / null / 空字符串 / 空对象都算未标注） */
export function isUnlabeled(value) {
  if (value == null) return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'string') return value.trim() === ''
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

/** 更新某字段值并刷新 updatedAt（返回新对象，不原地改） */
export function setAttrValue(item, dimensionKey, fieldKey, value) {
  const next = {
    ...item,
    attributes: mergeAttributes(item.attributes, { [dimensionKey]: { [fieldKey]: value } }),
    updatedAt: Date.now()
  }
  return next
}

export default { createItem, createEmptyAttributes, getAttrValue, isUnlabeled, setAttrValue }
