import { readBackupFile, restoreBackup } from './exportService.js'
import storage from './storageService.js'
import { getAssetDirHandle } from './settingsService.js'
import { useLibraryStore } from '../stores/libraryStore.js'

function isElectron() {
  return typeof window !== 'undefined' && !!window.museElectron
}

/**
 * 导出完整迁移包（ZIP：数据库 JSON + assets 媒体文件）。
 * Electron 环境由独立工作线程压缩并流式写盘，避免阻塞界面。
 */
export async function exportMigrationPackage(items, collections, { onProgress } = {}) {
  if (!isElectron()) {
    throw new Error('一键迁移包功能仅在 Muse 桌面版可用，浏览器环境请手动复制资产目录')
  }

  const defaultTags = await storage.getDefaultTags()
  const payload = {
    version: 1,
    exportedAt: Date.now(),
    migration: true,
    items,
    collections,
    defaultTags
  }
  const backupJson = JSON.stringify(payload, null, 2)
  const stopProgress = typeof onProgress === 'function' && window.museElectron.onMigrationProgress
    ? window.museElectron.onMigrationProgress(onProgress)
    : () => {}

  try {
    return await window.museElectron.exportMigration(backupJson)
  } finally {
    stopProgress()
  }
}

/**
 * 读取迁移包（ZIP）并恢复数据。
 * @param {File} file 用户选择的 .zip 文件
 */
export async function importMigrationPackage(file) {
  if (isElectron()) {
    const arrayBuffer = await file.arrayBuffer()
    const { backupJson } = await window.museElectron.importMigration(arrayBuffer)
    const jsonBlob = new Blob([backupJson], { type: 'application/json' })
    const { items, collections, defaultTags } = await readBackupFile(jsonBlob)

    if (items.length === 0 && Object.keys(collections).length === 0) {
      throw new Error('备份文件为空或格式不正确')
    }

    await restoreBackup(items, collections, storage, useLibraryStore(), defaultTags)
    return { items: items.length }
  }

  // 浏览器环境：用 JSZip 在渲染进程本地解析
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(file)

  const backupFile = zip.file('muse-backup.json')
  if (!backupFile) {
    throw new Error('迁移包中缺少 muse-backup.json 文件')
  }

  const jsonText = await backupFile.async('text')
  const jsonBlob = new Blob([jsonText], { type: 'application/json' })
  const { items, collections, defaultTags } = await readBackupFile(jsonBlob)

  if (items.length === 0 && Object.keys(collections).length === 0) {
    throw new Error('备份文件为空或格式不正确')
  }

  const assetFiles = zip.folder('assets')
  if (assetFiles) {
    await extractAssetsBrowser(assetFiles)
  }

  await restoreBackup(items, collections, storage, useLibraryStore(), defaultTags)
  return { items: items.length }
}

async function extractAssetsBrowser(assetFolder) {
  const files = []

  function collect(folder, prefix) {
    folder.forEach((relativePath, file) => {
      const fullPath = prefix ? `${prefix}/${relativePath}` : relativePath
      if (file.dir) {
        collect(file, fullPath)
      } else {
        files.push({ path: fullPath, file })
      }
    })
  }
  collect(assetFolder, '')

  if (files.length === 0) return

  const dirHandle = await getAssetDirHandle()
  if (!dirHandle) {
    throw new Error('浏览器环境需要先设置本地资产目录才能导入媒体文件，请在「设置」中点击「浏览…」选择文件夹')
  }

  for (const { path: relativePath, file } of files) {
    const parts = relativePath.split('/').filter(Boolean)
    let current = dirHandle
    for (let i = 0; i < parts.length - 1; i++) {
      current = await current.getDirectoryHandle(parts[i], { create: true })
    }
    const fileHandle = await current.getFileHandle(parts[parts.length - 1], { create: true })
    const blob = await file.async('blob')
    const writable = await fileHandle.createWritable()
    await writable.write(blob)
    await writable.close()
  }
}
