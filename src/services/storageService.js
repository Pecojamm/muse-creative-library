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
  ensureInitialized,
  resetAll
}
