/**
 * librarySnapshotService —— 资产库元数据快照（Electron 桌面版专用）
 *
 * 背景与目的：
 *   素材元数据（items + collections）存在 IndexedDB（%APPDATA%\Muse）中，
 *   媒体文件存在资产库目录（默认 G:\MuseLibrary）。卸载/重装 Muse 时
 *   %APPDATA% 有被清掉的风险，但资产库目录是用户数据区、绝不动它。
 *   因此把元数据以 muse-library.json 实时快照进资产库根目录，
 *   与媒体文件共存——重装后只要重新指定到该目录，即可从快照恢复全部数据。
 *
 * 行为：
 *   - 库数据变化后自动（防抖）写入快照；浏览器环境为 no-op。
 *   - 启动时本地库为空且快照存在 → 自动恢复。
 *   - 设置页把资产库改到一个含快照的目录 → 库为空自动恢复，库非空则询问。
 */

import storage from './storageService.js'
import { restoreBackup } from './exportService.js'
import { applyCustomSchema } from '../config/filterSchema.js'

const SNAPSHOT_NAME = 'muse-library.json'

function isElectron() {
  return typeof window !== 'undefined' && !!window.museElectron
}

/** 将当前库数据写入资产库根目录的 muse-library.json（含自定义分类定义） */
export async function saveSnapshot(items, collections, defaultTags = {}) {
  if (!isElectron()) return false
  try {
    const customSchema = await storage.getCustomSchema().catch(() => null)
    const payload = {
      version: 1,
      snapshot: true,
      savedAt: Date.now(),
      items,
      collections,
      defaultTags: defaultTags && typeof defaultTags === 'object' ? defaultTags : {},
      customSchema: customSchema || undefined
    }
    const json = JSON.stringify(payload)
    await window.museElectron.writeAssetFile('', SNAPSHOT_NAME, new TextEncoder().encode(json))
    return true
  } catch (e) {
    console.warn('写入资产库快照失败：', e)
    return false
  }
}

/**
 * 读取资产库根目录的快照。
 * @returns {Promise<{items: Array, collections: object, savedAt: number}|null>} 无快照/为空/损坏时返回 null
 */
export async function loadSnapshot() {
  if (!isElectron()) return null
  try {
    const base = await window.museElectron.getAssetBasePath()
    if (!base) return null
    const normalized = String(base).replace(/[\\/]+$/, '')
    const buffer = await window.museElectron.readAssetFile(`${normalized}/${SNAPSHOT_NAME}`)
    if (!buffer) return null
    const payload = JSON.parse(new TextDecoder().decode(buffer))
    const items = Array.isArray(payload.items) ? payload.items : []
    const collections =
      payload.collections && typeof payload.collections === 'object' ? payload.collections : {}
    const defaultTags =
      payload.defaultTags && typeof payload.defaultTags === 'object' ? payload.defaultTags : {}
    const customSchema =
      payload.customSchema && typeof payload.customSchema === 'object' ? payload.customSchema : null
    // 空快照视为无快照：避免用户有意清空素材库后，重启又被"恢复"回来
    if (items.length === 0 && Object.keys(collections).length === 0) return null
    return { items, collections, defaultTags, customSchema, savedAt: payload.savedAt || 0 }
  } catch (e) {
    console.warn('读取资产库快照失败：', e)
    return null
  }
}

/**
 * 从资产库快照恢复（覆盖式恢复整个库）。
 * @returns {Promise<number|null>} 恢复的素材条数；无快照返回 null
 */
export async function restoreFromSnapshot(store) {
  const snap = await loadSnapshot()
  if (!snap) return null
  await restoreBackup(snap.items, snap.collections, storage, store, snap.defaultTags)
  // 恢复自定义分类（一级/二级分类定义与颜色）并即时合并进 Schema
  if (snap.customSchema) {
    await storage.setCustomSchema(snap.customSchema)
    applyCustomSchema(snap.customSchema)
    if (store) store.schemaVersion = (store.schemaVersion || 0) + 1
    await store.reload()
  }
  return snap.items.length
}

export default {
  SNAPSHOT_NAME,
  saveSnapshot,
  loadSnapshot,
  restoreFromSnapshot
}
