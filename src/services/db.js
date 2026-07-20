/**
 * IndexedDB 底层封装 —— 唯一直接接触 IndexedDB 的文件。
 *
 * 设计目的（§7-12 云同步）：把"底层存储"锁死在这一层，
 * 上层 storageService 只调用 get/put/getAll 等语义方法，不感知 IndexedDB。
 * 将来换云端，只需替换 storageService 的实现，调用方无感。
 *
 * 零依赖、Promise 化的 IndexedDB 薄封装。
 */

const DB_NAME = 'muse-creative-library'
const DB_VERSION = 1

// 对象仓库（store）定义
export const STORES = {
  ITEMS: 'items', // 素材（key: id）
  COLLECTIONS: 'collections', // 动态选项集合（key: collection 名，value: 选项数组）
  VIEWS: 'views', // 已存视图（阶段4用，先建仓）
  META: 'meta' // 杂项元数据（如首装标记）
}

let dbPromise = null

function openDB() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = (e) => {
      const db = e.target.result
      if (!db.objectStoreNames.contains(STORES.ITEMS)) {
        const s = db.createObjectStore(STORES.ITEMS, { keyPath: 'id' })
        s.createIndex('createdAt', 'createdAt')
        s.createIndex('updatedAt', 'updatedAt')
        s.createIndex('type', 'type')
      }
      if (!db.objectStoreNames.contains(STORES.COLLECTIONS)) {
        db.createObjectStore(STORES.COLLECTIONS, { keyPath: 'name' })
      }
      if (!db.objectStoreNames.contains(STORES.VIEWS)) {
        db.createObjectStore(STORES.VIEWS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function tx(storeName, mode = 'readonly') {
  return openDB().then((db) => {
    const transaction = db.transaction(storeName, mode)
    return transaction.objectStore(storeName)
  })
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function put(storeName, value) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.put(value))
}

export async function get(storeName, key) {
  const store = await tx(storeName)
  return promisify(store.get(key))
}

export async function getAll(storeName) {
  const store = await tx(storeName)
  return promisify(store.getAll())
}

export async function del(storeName, key) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.delete(key))
}

export async function clear(storeName) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.clear())
}

/** 允许测试环境注入 fake-indexeddb 后重置连接 */
export function _resetDBForTest() {
  dbPromise = null
}

export default { STORES, put, get, getAll, del, clear }
