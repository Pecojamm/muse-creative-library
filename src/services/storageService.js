/**
 * storageService —— 统一存储门面（唯一给业务层调用的存储入口）
 *
 * 调用方（Pinia store / 组件 / 验证入口）只依赖本文件的语义方法，
 * 完全不感知 IndexedDB。将来换云端后端，只需替换本文件内部实现（改 db.js 调用为
 * fetch/云 SDK），上层零改动。这是文档 §7-12「读写走统一 service 层」的落地。
 */

import * as db from './db.js'
import { createItem } from '../models/Item.js'
import { initialCollections, listReferencedCollections } from '../config/filterSchema.js'

const { STORES } = db

/* ------------------------------ 素材 Item ------------------------------ */

export async function getAllItems() {
  return db.getAll(STORES.ITEMS)
}

export async function getItem(id) {
  return db.get(STORES.ITEMS, id)
}

/** 保存（新建或更新）一条素材，统一经 createItem 规整结构后落库 */
export async function saveItem(itemLike) {
  const item = createItem(itemLike)
  await db.put(STORES.ITEMS, item)
  return item
}

export async function deleteItem(id) {
  return db.del(STORES.ITEMS, id)
}

/* -------------------------- 动态选项 collection -------------------------- */
/* 承载 filterSchema 里 collection 字段的可增删选项，支持 §5 的 +新增选项。 */

export async function getCollection(name) {
  const row = await db.get(STORES.COLLECTIONS, name)
  return row ? row.options : []
}

/** 读取所有 collection，返回 { name: options[] } 映射 */
export async function getAllCollections() {
  const rows = await db.getAll(STORES.COLLECTIONS)
  const map = {}
  rows.forEach((r) => {
    map[r.name] = r.options
  })
  return map
}

/** 覆盖写入某 collection 的选项数组 */
export async function setCollection(name, options) {
  await db.put(STORES.COLLECTIONS, { name, options: [...new Set(options)] })
  return getCollection(name)
}

/**
 * 向 collection 追加一个新选项（§5 +新增选项：当场加、写入 Schema collection、永久可用）。
 * 已存在则原样返回，不重复。
 */
export async function addOption(name, value) {
  const v = (value || '').trim()
  if (!v) return getCollection(name)
  const options = await getCollection(name)
  if (!options.includes(v)) options.push(v)
  await db.put(STORES.COLLECTIONS, { name, options })
  return options
}

/* ------------------------------ 已存视图 ------------------------------ */
/* 阶段4使用，先提供最小读写，保证 service 层接口完整。 */

export async function getAllViews() {
  return db.getAll(STORES.VIEWS)
}

export async function saveView(view) {
  await db.put(STORES.VIEWS, view)
  return view
}

export async function deleteView(id) {
  return db.del(STORES.VIEWS, id)
}

/* ------------------------------ 默认标签配置 ------------------------------ */
/* 每个 chips 字段可指定一个默认标签（也可不指定）：
 *   { "dimKey.fieldKey": "标签值" } —— 新建素材时自动预填。
 * 存 META 区，并纳入资产库快照（muse-library.json），重装后随恢复一起回来。
 */

export async function getDefaultTags() {
  const row = await db.get(STORES.META, 'defaultTags')
  return row && row.value && typeof row.value === 'object' ? row.value : {}
}

export async function setDefaultTags(map) {
  await db.put(STORES.META, { key: 'defaultTags', value: map || {} })
  return getDefaultTags()
}

/* --------------------------- 自定义分类（Schema 扩展） --------------------------- */
/* 用户自定义的一级/二级分类定义，存 META 区：
 *   { dimensions: [...], fieldExtensions: { dimKey: [field...] }, colorOverrides: { dimKey: '#xxx' } }
 * 启动时 merge 进 filterSchema（见 filterSchema.applyCustomSchema），
 * 筛选栏 / 入库问卷 / 素材护照三处自动生效，符合 Schema 驱动红线。
 * 同时纳入资产库快照，重装后随恢复一起回来。
 */

export async function getCustomSchema() {
  const row = await db.get(STORES.META, 'customSchema')
  const v = row && row.value && typeof row.value === 'object' ? row.value : {}
  return {
    dimensions: Array.isArray(v.dimensions) ? v.dimensions : [],
    fieldExtensions: v.fieldExtensions && typeof v.fieldExtensions === 'object' ? v.fieldExtensions : {},
    colorOverrides: v.colorOverrides && typeof v.colorOverrides === 'object' ? v.colorOverrides : {},
    // 一级分类显示顺序（dimKey 数组）；未列出的维度保持内置默认顺序排在其后
    dimensionOrder: Array.isArray(v.dimensionOrder) ? v.dimensionOrder : []
  }
}

export async function setCustomSchema(custom) {
  const safe = custom && typeof custom === 'object' ? custom : {}
  await db.put(STORES.META, { key: 'customSchema', value: safe })
  return getCustomSchema()
}

/** 删除一个 collection（自定义分类被移除时连带清理其选项集合） */
export async function deleteCollection(name) {
  await db.del(STORES.COLLECTIONS, name)
}

/* ------------------------------ 主题偏好 ------------------------------ */

export { getTheme, setTheme, initTheme } from './themeService.js'

/* ------------------------------ 初始化 ------------------------------ */

/**
 * 首装初始化：为 Schema 引用到的每个 collection 建好记录，
 * 并写入 §3.3 的初始选项。已初始化过则跳过（幂等）。
 */
export async function ensureInitialized() {
  const flag = await db.get(STORES.META, 'initialized')
  if (flag && flag.value === true) return

  // Schema 引用的所有 collection 都建记录，未给初始值的置空数组
  const referenced = listReferencedCollections()
  for (const name of referenced) {
    const existing = await db.get(STORES.COLLECTIONS, name)
    if (!existing) {
      await db.put(STORES.COLLECTIONS, {
        name,
        options: initialCollections[name] ? [...initialCollections[name]] : []
      })
    }
  }
  await db.put(STORES.META, { key: 'initialized', value: true })
}

/** 清空全部数据（重置用，验证入口会用到） */
export async function resetAll() {
  await db.clear(STORES.ITEMS)
  await db.clear(STORES.COLLECTIONS)
  await db.clear(STORES.VIEWS)
  await db.clear(STORES.META)
}



export default {
  getAllItems,
  getItem,
  saveItem,
  deleteItem,
  getCollection,
  getAllCollections,
  setCollection,
  addOption,
  getAllViews,
  saveView,
  deleteView,
  getDefaultTags,
  setDefaultTags,
  getCustomSchema,
  setCustomSchema,
  deleteCollection,
  ensureInitialized,
  resetAll
}
