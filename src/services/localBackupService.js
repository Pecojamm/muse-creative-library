/**
 * 本地自动备份服务
 *
 * 规则：
 * - 每周最多自动备份一次（7 天）
 * - 备份文件写入系统「下载」文件夹，文件名带日期
 * - 使用 Node.js 原生 fs 模块，仅在前端通过 Vite 的 import.meta.env 判断环境
 *   实际运行在 Electron/本地 Node 环境时可用；纯浏览器环境降级为手动下载
 *
 * 当前实现：通过 Vite 的 `import.meta.env.SSR` 与 `process` polyfill 检测本地环境，
 * 如果存在 node 环境则写入 Downloads，否则通过浏览器 download 方式保存。
 */

import { exportBackupJSON } from './exportService.js'

const BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000 // 7 天
const STORAGE_KEY = 'muse_last_backup_time'

export const localBackup = {
  getLastBackupTime() {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return '从未备份'
    const ts = parseInt(raw, 10)
    if (isNaN(ts)) return '从未备份'
    return new Date(ts).toLocaleString('zh-CN')
  },

  shouldBackup() {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return true
    const last = parseInt(raw, 10)
    return Date.now() - last >= BACKUP_INTERVAL_MS
  },

  markBackupDone() {
    localStorage.setItem(STORAGE_KEY, String(Date.now()))
  },

  /**
   * 尝试自动备份。只在 shouldBackup 为 true 时执行。
   */
  checkAndRun(items, collections, onDone) {
    if (!this.shouldBackup()) return
    this.forceRun(items, collections, onDone)
  },

  /**
   * 强制立即备份。
   */
  forceRun(items, collections, onDone) {
    try {
      // 优先尝试本地文件系统写入
      writeToDownloads(items, collections)
      this.markBackupDone()
      if (typeof onDone === 'function') onDone()
    } catch (e) {
      // 降级：使用浏览器下载
      console.warn('本地自动备份写入失败，降级为浏览器下载：', e)
      exportBackupJSON(items, collections)
      this.markBackupDone()
      if (typeof onDone === 'function') onDone()
    }
  }
}

/**
 * 尝试写入用户下载文件夹。
 * 打包 Electron 环境：走 IPC 让主进程写入；其他环境直接抛错走浏览器下载降级。
 */
function writeToDownloads(items, collections) {
  if (typeof window === 'undefined' || !window.museElectron) {
    throw new Error('非 Electron 环境，无法直接写入文件系统')
  }

  const payload = {
    version: 1,
    exportedAt: Date.now(),
    autoBackup: true,
    items,
    collections
  }

  window.museElectron.writeAutoBackup(JSON.stringify(payload, null, 2)).then((targetPath) => {
    console.log('Muse 自动备份已保存到：', targetPath)
  })
}

export default localBackup
