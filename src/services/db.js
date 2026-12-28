/**
 * IndexedDB 底层封装 —— 唯一直接接触 IndexedDB 的文件。
 *
 * 设计目的（§7-12 云同步）：把"底层存储"锁死在这一层，
 * 上层 storageService 只调用 get/put/getAll 等语义方法，不感知 IndexedDB。
 * 将来换云端，只需替换 storageService 的实现，调用方无感。
 *
 * 零依赖、Promise 化的 IndexedDB 薄封装。
 *
 * 稳定性说明：IndexedDB 连接在少数情况下会变成"僵尸连接"（例如浏览器多标签页同时打开、
 * 版本升级冲突、系统休眠恢复等），此时后续所有请求既不会成功也不会报错，永久悬空，
 * 表现为界面一直显示"保存中"。为此这里做了两层防护：
 *  1. 监听 onversionchange/onclose，连接失效时清空缓存的连接，下次请求会重新打开。
 *  2. 所有请求都套一层超时（默认 8 秒），超时主动 reject，避免调用方永久等待。
 */

const DB_NAME = 'muse-creative-library'
const DB_VERSION = 1
const REQUEST_TIMEOUT_MS = 8000

// 对象仓库（store）定义
export const STORES = {
  ITEMS: 'items', // 素材（key: id）
  COLLECTIONS: 'collections', // 动态选项集合（key: collection 名，value: 选项数组）
  VIEWS: 'views', // 已存视图（阶段4用，先建仓）
  META: 'meta' // 杂项元数据（如首装标记）
}

let dbPromise = null

/** 包一层超时：requestPromise 在 timeoutMs 内未完成则主动 reject，避免永久悬空 */
function withTimeout(promise, timeoutMs, label) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} 超时（${timeoutMs}ms 内无响应），可能是数据库连接异常，请刷新页面后重试`))
    }, timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function openDB() {
  if (dbPromise) return dbPromise
  dbPromise = withTimeout(
    new Promise((resolve, reject) => {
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
      req.onblocked = () => {
        // 另一个标签页占用了旧版本连接未关闭，明确报错而不是静默悬空
        reject(new Error('数据库被其他页面占用，请关闭其他打开的 Muse 页面/标签后重试'))
      }
      req.onsuccess = () => {
        const db = req.result
        // 连接失效（版本冲突/被关闭）时清空缓存，下次请求会重新 openDB，避免复用僵尸连接
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        db.onclose = () => {
          dbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => reject(req.error || new Error('打开数据库失败'))
    }),
    REQUEST_TIMEOUT_MS,
    '打开数据库'
  ).catch((err) => {
    dbPromise = null // 打开失败不缓存，允许下次重试
    throw err
  })
  return dbPromise
}

function tx(storeName, mode = 'readonly') {
  return openDB().then((db) => {
    const transaction = db.transaction(storeName, mode)
    return transaction.objectStore(storeName)
  })
}

function promisify(request, label) {
  const p = new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error(`${label} 失败`))
  })
  return withTimeout(p, REQUEST_TIMEOUT_MS, label)
}

export async function put(storeName, value) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.put(value), '写入数据')
}

export async function get(storeName, key) {
  const store = await tx(storeName)
  return promisify(store.get(key), '读取数据')
}

export async function getAll(storeName) {
  const store = await tx(storeName)
  return promisify(store.getAll(), '读取全部数据')
}

export async function del(storeName, key) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.delete(key), '删除数据')
}

export async function clear(storeName) {
  const store = await tx(storeName, 'readwrite')
  return promisify(store.clear(), '清空数据')
}

/** 允许测试环境注入 fake-indexeddb 后重置连接 */
export function _resetDBForTest() {
  dbPromise = null
}

export default { STORES, put, get, getAll, del, clear }
