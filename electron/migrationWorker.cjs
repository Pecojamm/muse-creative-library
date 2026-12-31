const { parentPort, workerData } = require('worker_threads')
const path = require('path')
const fs = require('fs')
const fsp = fs.promises
const { pipeline } = require('stream/promises')
const JSZip = require(path.join(__dirname, '..', 'node_modules', 'jszip'))

const COMPRESSED_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg',
  '.mp4', '.webm', '.ogg', '.ogv', '.mov', '.m4v', '.avi', '.mkv',
  '.mp3', '.wav', '.zip', '.7z', '.rar'
])

function report(progress) {
  parentPort.postMessage({ type: 'progress', ...progress })
}

async function collectFiles(dirPath, relativeDir = '', files = []) {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true })
  for (const entry of entries) {
    const absolutePath = path.join(dirPath, entry.name)
    const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      await collectFiles(absolutePath, relativePath, files)
    } else if (entry.isFile()) {
      files.push({ absolutePath, relativePath })
    }
  }
  return files
}

async function exportPackage() {
  const { backupJson, assetDir, targetPath } = workerData
  const tempPath = `${targetPath}.muse-${process.pid}-${Date.now()}.tmp`

  try {
    report({ phase: 'scanning', percent: 0, message: '正在扫描媒体文件…' })
    let files = []
    try {
      files = await collectFiles(assetDir)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }

    const zip = new JSZip()
    zip.file('muse-backup.json', backupJson, {
      compression: 'DEFLATE',
      compressionOptions: { level: 1 }
    })
    for (const file of files) {
      const extension = path.extname(file.absolutePath).toLowerCase()
      zip.file(`assets/${file.relativePath}`, fs.createReadStream(file.absolutePath), {
        binary: true,
        compression: COMPRESSED_EXTENSIONS.has(extension) ? 'STORE' : 'DEFLATE',
        compressionOptions: { level: 1 }
      })
    }

    report({
      phase: 'compressing',
      percent: 5,
      current: 0,
      total: files.length,
      message: `正在打包 ${files.length} 个媒体文件…`
    })
    await fsp.mkdir(path.dirname(targetPath), { recursive: true })

    let lastReported = -1
    const zipStream = zip.generateNodeStream({
      type: 'nodebuffer',
      streamFiles: true,
      compression: 'DEFLATE',
      compressionOptions: { level: 1 }
    }, (metadata) => {
      const percent = Math.min(99, Math.max(5, Math.round(metadata.percent)))
      if (percent === lastReported) return
      lastReported = percent
      report({
        phase: 'compressing',
        percent,
        current: metadata.currentFile ? 1 : 0,
        total: files.length,
        message: '正在压缩并写入迁移包…'
      })
    })

    await pipeline(zipStream, fs.createWriteStream(tempPath))
    await fsp.rename(tempPath, targetPath)
    parentPort.postMessage({ type: 'done', targetPath })
  } catch (error) {
    await fsp.rm(tempPath, { force: true }).catch(() => {})
    parentPort.postMessage({
      type: 'error',
      message: error?.message || '导出迁移包失败'
    })
  }
}

exportPackage()
