/**
 * fileAssetService —— 本地文件资产处理
 *
 * 处理逻辑：
 *  1. 打包 Electron 环境：通过 preload 暴露的 IPC，让主进程（拥有 Node fs 权限）写入资产目录
 *  2. 浏览器环境（File System Access API 可用）：把文件写入用户选择的资产目录
 *  3. 其他浏览器：降级为 base64 内嵌
 *
 * 元数据（标题、标签、备注等）仍然存在 IndexedDB 的 items 表里；
 * 媒体本体存在本地文件系统，数据库只存路径/文件名。
 */

import { getAssetDirHandle } from './settingsService.js'

function sanitizeFileName(name) {
  return name.replace(/[\\/:*?"<>|]/g, '_')
}

function imageDir() {
  return 'images'
}

function videoDir() {
  return 'videos'
}

function isElectron() {
  return typeof window !== 'undefined' && !!window.museElectron
}

function fileNameOf(localPath) {
  return String(localPath).split(/[\\/]/).pop() || 'asset'
}

function mimeTypeOf(fileName) {
  const extension = fileName.split('.').pop()?.toLowerCase()
  return {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
    webm: 'video/webm', ogg: 'video/ogg', ogv: 'video/ogg',
    avi: 'video/x-msvideo', mkv: 'video/x-matroska',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp'
  }[extension] || 'application/octet-stream'
}

async function readFromAssetDirectory(localPath) {
  const dirHandle = await getAssetDirHandle()
  if (!dirHandle) return null
  const parts = localPath.split('/').filter(Boolean)
  const subParts = parts.slice(1)
  if (subParts.length === 0) return null
  let current = dirHandle
  for (let i = 0; i < subParts.length - 1; i++) {
    current = await current.getDirectoryHandle(subParts[i])
  }
  const fileHandle = await current.getFileHandle(subParts[subParts.length - 1])
  return fileHandle.getFile()
}

/**
 * 把已入库的本地资产重新读为 File，供详情页重新截帧或恢复图片封面。
 * 不修改原文件；读取失败时由调用方保留素材现状并展示原因。
 */
export async function readLocalAssetFile(localPath) {
  if (!localPath) throw new Error('没有可读取的本地文件')
  const fileName = fileNameOf(localPath)
  if (isElectron() && window.museElectron.readAssetFile) {
    const buffer = await window.museElectron.readAssetFile(localPath)
    if (!buffer) throw new Error(`找不到本地文件：${fileName}`)
    return new File([buffer], fileName, { type: mimeTypeOf(fileName) })
  }
  try {
    const file = await readFromAssetDirectory(localPath)
    if (file) return file
  } catch (error) {
    throw new Error(`本地文件读取失败：${error?.message || '请检查资产目录权限'}`)
  }
  throw new Error('当前环境无法读取该本地文件，请重新关联资产目录')
}

/**
 * 把 File/Blob 转成 ArrayBuffer
 */
function blobToArrayBuffer(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsArrayBuffer(blob)
  })
}

/**
 * 把 File/Blob 转成 base64 data URL
 */
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * 导入本地文件到资产目录
 * @param {File} file 浏览器 File 对象
 * @param {string} itemId 素材 id，用于生成唯一文件名
 * @param {string} type 素材类型（image/video 等）
 * @returns {Promise<{localPath: string, dataUrl?: string}>}
 */
export async function importLocalFile(file, itemId, type) {
  if (!file) throw new Error('没有选择文件')

  const safeName = sanitizeFileName(file.name)
  const ext = safeName.includes('.') ? safeName.slice(safeName.lastIndexOf('.')) : ''
  const base = `${itemId}${ext}`
  const subDir = type === 'video' || file.type.startsWith('video/') ? videoDir() : imageDir()

  // 优先：打包 Electron 环境，走 IPC 让主进程写入
  if (isElectron()) {
    try {
      const arrayBuffer = await blobToArrayBuffer(file)
      const targetPath = await window.museElectron.writeAssetFile(subDir, base, arrayBuffer)
      return { localPath: targetPath }
    } catch (e) {
      console.warn('Electron IPC 写入资产文件失败，降级为 base64：', e)
    }
  }

  // 其次：浏览器 File System Access API
  const dirHandle = await getAssetDirHandle()
  if (dirHandle && dirHandle.getDirectoryHandle && dirHandle.getFileHandle) {
    try {
      const subDirHandle = await dirHandle.getDirectoryHandle(subDir, { create: true })
      const fileHandle = await subDirHandle.getFileHandle(base, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(file)
      await writable.close()

      return {
        localPath: `${dirHandle.name}/${subDir}/${base}`
      }
    } catch (e) {
      console.warn('File System Access API 写入失败，降级为 base64：', e)
    }
  }

  // 兜底：base64 内嵌
  return {
    localPath: '',
    dataUrl: await blobToDataURL(file)
  }
}

/**
 * 从本地文件路径读取为可展示 URL
 * @param {string} localPath 本地绝对/相对路径
 * @returns {Promise<string>} 可给 <img>/<video> 使用的 URL
 */
export async function resolveAssetURL(localPath) {
  if (!localPath) return ''

  // 打包 Electron 环境：走 IPC 读取
  if (isElectron()) {
    try {
      const arrayBuffer = await window.museElectron.readAssetFile(localPath)
      if (arrayBuffer) {
        const blob = new Blob([arrayBuffer])
        return URL.createObjectURL(blob)
      }
    } catch (e) {
      console.warn('通过 Electron IPC 读取本地资产文件失败：', e)
    }
  }

  // 浏览器环境：尝试从句柄读取文件
  try {
    const file = await readFromAssetDirectory(localPath)
    if (file) return URL.createObjectURL(file)
  } catch (e) {
    console.warn('从句柄读取文件失败：', e)
  }

  // 兜底：直接作为相对 URL
  return localPath
}

/**
 * 首帧加载后立即生成轻量预览，不等完整文件复制与中点截帧完成。
 * 仅用于入库过程中的即时反馈，正式封面仍由后续流程写入。
 */
export async function captureVideoFirstFrame(videoFile) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(videoFile)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    let settled = false
    const timeout = setTimeout(() => finish(new Error('视频首帧预览超时')), 5000)
    function cleanup() {
      clearTimeout(timeout)
      URL.revokeObjectURL(url)
      video.removeEventListener('loadeddata', onLoaded)
      video.removeEventListener('error', onError)
      video.pause()
    }
    function finish(error, poster = '') {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve(poster)
    }
    function onLoaded() {
      try {
        const width = video.videoWidth || 1280
        const height = video.videoHeight || 720
        const scale = Math.min(1, 640 / Math.max(width, height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        finish(null, canvas.toDataURL('image/jpeg', 0.76))
      } catch (error) {
        finish(error)
      }
    }
    function onError() {
      finish(new Error('视频首帧无法解析'))
    }
    video.addEventListener('loadeddata', onLoaded)
    video.addEventListener('error', onError)
    video.src = url
  })
}

/**
 * 提取本地视频中点画面及可确定的元数据，不读取完整音轨或假装分析完整视频。
 * @returns {Promise<{poster:string,duration:number,middleFrameTime:number,width:number,height:number}>}
 */
export async function captureVideoAnalysis(videoFile) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(videoFile)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'

    let settled = false
    const timeout = setTimeout(() => finish(new Error('视频中点截取超时')), 12000)
    function cleanup() {
      clearTimeout(timeout)
      URL.revokeObjectURL(url)
      video.removeEventListener('loadedmetadata', onMetadata)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      video.pause()
    }
    function finish(error, result = null) {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve(result)
    }
    function capture() {
      try {
        const sourceWidth = video.videoWidth || 1280
        const sourceHeight = video.videoHeight || 720
        const scale = Math.min(1, 960 / Math.max(sourceWidth, sourceHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(sourceWidth * scale))
        canvas.height = Math.max(1, Math.round(sourceHeight * scale))
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        finish(null, {
          poster: canvas.toDataURL('image/jpeg', 0.82),
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          middleFrameTime: video.currentTime || 0,
          width: sourceWidth,
          height: sourceHeight
        })
      } catch (error) {
        finish(error)
      }
    }
    function onMetadata() {
      const duration = Number.isFinite(video.duration) ? video.duration : 0
      const target = duration > 0 ? Math.max(0, Math.min(duration / 2, duration - 0.05)) : 0.1
      if (Math.abs(video.currentTime - target) < 0.01 && video.readyState >= 2) capture()
      else video.currentTime = target
    }
    function onSeeked() {
      capture()
    }
    function onError() {
      finish(new Error('视频无法解析'))
    }
    video.addEventListener('loadedmetadata', onMetadata)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.src = url
  })
}

/** 保留原有封面接口，供只需要 poster 的场景使用。 */
export async function captureVideoPoster(videoFile) {
  const analysis = await captureVideoAnalysis(videoFile)
  return analysis.poster
}

/**
 * 压缩图片文件到指定最大边长
 * @param {File} file
 * @param {number} maxEdge 默认 1600
 * @returns {Promise<string>} base64 JPEG data URL
 */
export async function compressImageFile(file, maxEdge = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      let { width, height } = img
      const longEdge = Math.max(width, height)
      if (longEdge > maxEdge) {
        const scale = maxEdge / longEdge
        width = Math.round(width * scale)
        height = Math.round(height * scale)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, width, height)
      try {
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图片解析失败'))
    }
    img.src = url
  })
}
