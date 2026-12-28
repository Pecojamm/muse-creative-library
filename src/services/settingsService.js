/**
 * settingsService —— 用户偏好/设置持久化
 *
 * 当前只包含「本地资产目录」，以后可扩展自动备份开关、界面语言等。
 * 设置存在 IndexedDB 的 meta 表（key: 'assetDir' / 'assetDirHandle'），跟随 JSON 备份一起迁移。
 *
 * 打包 Electron 环境：真实资产目录以主进程配置文件（muse-config.json）为准，
 * 通过 preload 暴露的 IPC 读写，渲染进程不直接访问 Node fs。
 * 浏览器环境：无法获得本地目录的绝对路径，使用 File System Access API 的目录句柄。
 */

import * as db from './db.js'

const { STORES } = db

/** 默认资产目录（相对标识，仅用于显示） */
export const DEFAULT_ASSET_DIR = 'assets'

function isElectron() {
  return typeof window !== 'undefined' && !!window.museElectron
}

/** 读取设置 */
export async function getSetting(key, defaultValue) {
  const row = await db.get(STORES.META, key)
  return row ? row.value : defaultValue
}

/** 写入设置 */
export async function setSetting(key, value) {
  await db.put(STORES.META, { key, value })
  if (key === 'assetDir' && value && isElectron()) {
    try {
      await window.museElectron.setConfig({ assetDir: value })
    } catch (e) {
      console.warn('同步 Electron 资产配置失败：', e)
    }
  }
  return value
}

/**
 * 获取当前资产目录标识（字符串路径或名称，仅用于显示/备份）
 */
export async function getAssetDir() {
  if (isElectron()) {
    try {
      const path = await window.museElectron.getAssetBasePath()
      if (path) return path.replace(/\\/g, '/')
    } catch (e) {
      console.warn('读取 Electron 资产目录失败：', e)
    }
  }
  return await getSetting('assetDir', DEFAULT_ASSET_DIR)
}

/**
 * 浏览器环境：获取已保存的目录句柄
 */
export async function getAssetDirHandle() {
  const stored = await getSetting('assetDirHandle', null)
  if (!stored) return null
  try {
    return await restoreDirectoryHandle(stored)
  } catch (e) {
    console.warn('恢复目录句柄失败：', e)
    return null
  }
}

/**
 * 弹出系统文件夹选择窗口
 * - 打包 Electron 环境：通过 IPC 调用主进程的原生文件夹选择对话框
 * - 浏览器环境：使用 File System Access API 的 showDirectoryPicker
 * @returns {Promise<{name: string, path?: string, handle?: FileSystemDirectoryHandle}|null>}
 */
export async function selectAssetDir() {
  if (isElectron()) {
    const selected = await window.museElectron.selectFolder()
    if (!selected) return null
    await setSetting('assetDir', selected)
    return { name: selected, path: selected }
  }
  return selectAssetDirBrowser()
}

async function selectAssetDirBrowser() {
  if (typeof window === 'undefined' || !window.showDirectoryPicker) {
    throw new Error('当前浏览器不支持文件夹选择，请使用最新版 Chrome / Edge，或手动输入路径')
  }

  const handle = await window.showDirectoryPicker()
  if (!handle) return null

  // 保存序列化后的句柄，便于下次启动时恢复
  const serialized = await serializeDirectoryHandle(handle)
  await setSetting('assetDirHandle', serialized)
  await setSetting('assetDir', handle.name)

  return { name: handle.name, handle }
}

/**
 * 序列化 FileSystemDirectoryHandle 以便存入 IndexedDB
 * showDirectoryPicker 返回的句柄本身是可序列化的（structured clone）
 */
async function serializeDirectoryHandle(handle) {
  return handle
}

async function restoreDirectoryHandle(handle) {
  // 直接返回，因为存入 IndexedDB 时 structuredClone 已经保留了句柄
  return handle
}

export default {
  DEFAULT_ASSET_DIR,
  getSetting,
  setSetting,
  getAssetDir,
  getAssetDirHandle,
  selectAssetDir
}
