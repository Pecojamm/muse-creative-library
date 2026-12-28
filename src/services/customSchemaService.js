/**
 * customSchemaService —— 自定义分类管理（标签体系的一级/二级分类）
 *
 * 概念映射：
 *   一级分类 = filterSchema 的 dimension（如「归属」），可指定颜色
 *   二级分类 = dimension 下的 chips 字段（如「游戏 / IP」），自带一个可增删选项的 collection
 *
 * 职责：
 *   - 读写 storageService 的 customSchema（持久化）
 *   - 生成唯一 key / collection 名
 *   - 调用 filterSchema.applyCustomSchema 让变更即时生效（Schema 驱动红线不破）
 *
 * 内置维度/字段不可删除，自定义的（custom:true）可以。
 */

import storage from './storageService.js'
import { filterSchema, applyCustomSchema } from '../config/filterSchema.js'

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** 重新应用持久化的自定义分类到运行时 Schema */
export async function refreshSchema() {
  const custom = await storage.getCustomSchema()
  applyCustomSchema(custom)
  return custom
}

/**
 * 新增一级分类（维度）。
 * @param {string} label 分类名
 * @param {string} color 标签颜色（hex）
 */
export async function addDimension(label, color) {
  const name = (label || '').trim()
  if (!name) throw new Error('分类名不能为空')
  if (filterSchema.dimensions.some((d) => d.label === name)) {
    throw new Error(`一级分类「${name}」已存在`)
  }
  const custom = await storage.getCustomSchema()
  custom.dimensions.push({
    key: uid('dim'),
    label: name,
    color: color || '#808080',
    custom: true,
    fields: []
  })
  await storage.setCustomSchema(custom)
  await refreshSchema()
}

/**
 * 在指定一级分类下新增二级分类（chips 字段，自带 collection）。
 * @param {string} dimKey 一级分类 key
 * @param {string} label 二级分类名
 */
export async function addField(dimKey, label) {
  const name = (label || '').trim()
  if (!name) throw new Error('分类名不能为空')
  const dim = filterSchema.dimensions.find((d) => d.key === dimKey)
  if (!dim) throw new Error('目标一级分类不存在')
  if (dim.fields.some((f) => f.label === name)) {
    throw new Error(`「${dim.label}」下已存在二级分类「${name}」`)
  }

  const fieldKey = uid('f')
  const field = {
    key: fieldKey,
    label: name,
    widget: 'chips',
    multi: true,
    collection: uid('coll'),
    custom: true
  }

  const custom = await storage.getCustomSchema()
  if (dim.custom) {
    const target = custom.dimensions.find((d) => d.key === dimKey)
    if (!target) throw new Error('自定义分类数据异常')
    target.fields = Array.isArray(target.fields) ? target.fields : []
    target.fields.push(field)
  } else {
    custom.fieldExtensions[dimKey] = [...(custom.fieldExtensions[dimKey] || []), field]
  }
  await storage.setCustomSchema(custom)
  await storage.setCollection(field.collection, [])
  await refreshSchema()
}

/** 修改一级分类的标签颜色（内置/自定义维度均可） */
export async function setDimensionColor(dimKey, color) {
  const custom = await storage.getCustomSchema()
  custom.colorOverrides[dimKey] = color
  await storage.setCustomSchema(custom)
  await refreshSchema()
}

/**
 * 保存一级分类的显示顺序。
 * @param {string[]} orderKeys 按目标顺序排列的全部维度 key
 */
export async function setDimensionOrder(orderKeys) {
  const custom = await storage.getCustomSchema()
  custom.dimensionOrder = Array.isArray(orderKeys) ? [...orderKeys] : []
  await storage.setCustomSchema(custom)
  await refreshSchema()
}

/** 查找自定义字段的持久化位置（内置维度的扩展区 or 自定义维度内） */
function locateField(custom, dimKey, fieldKey) {
  const ext = custom.fieldExtensions[dimKey]
  if (Array.isArray(ext) && ext.some((f) => f.key === fieldKey)) {
    return { container: ext, isDimension: false }
  }
  const dim = custom.dimensions.find((d) => d.key === dimKey)
  if (dim && Array.isArray(dim.fields) && dim.fields.some((f) => f.key === fieldKey)) {
    return { container: dim.fields, isDimension: true }
  }
  return null
}

/**
 * 删除一个二级分类（仅自定义）：
 * 返回被删字段定义（含 collection 名），调用方负责清理素材数据与 collection。
 */
export async function removeField(dimKey, fieldKey) {
  const custom = await storage.getCustomSchema()
  const located = locateField(custom, dimKey, fieldKey)
  if (!located) throw new Error('只能删除自定义的二级分类')
  const idx = located.container.findIndex((f) => f.key === fieldKey)
  const [field] = located.container.splice(idx, 1)
  await storage.setCustomSchema(custom)
  await refreshSchema()
  return field
}

/**
 * 删除一个一级分类（仅自定义维度）：
 * 返回被删维度定义，调用方负责清理素材数据与各字段 collection。
 */
export async function removeDimension(dimKey) {
  const custom = await storage.getCustomSchema()
  const idx = custom.dimensions.findIndex((d) => d.key === dimKey)
  if (idx < 0) throw new Error('只能删除自定义的一级分类')
  const [dim] = custom.dimensions.splice(idx, 1)
  await storage.setCustomSchema(custom)
  await refreshSchema()
  return dim
}

export default {
  refreshSchema,
  addDimension,
  addField,
  setDimensionColor,
  setDimensionOrder,
  removeField,
  removeDimension
}
