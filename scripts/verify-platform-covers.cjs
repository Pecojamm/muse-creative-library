const { app, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')
const { fetchDouyinPage, downloadCover } = require('../electron/douyin.cjs')
const { fetchBilibiliInfo } = require('../electron/bilibili.cjs')

const platform = process.argv.includes('--bilibili') ? 'bilibili' : 'douyin'
const outputDir = path.resolve(__dirname, '../.recovery', `${platform}-cover-check`)
app.setPath('userData', path.join(outputDir, 'electron-profile'))

function imageInfo(localPath) {
  if (!localPath || !fs.existsSync(localPath)) return null
  const image = nativeImage.createFromPath(localPath)
  return image.isEmpty() ? null : { localPath, ...image.getSize() }
}

async function verifyDouyin() {
  const result = await fetchDouyinPage(
    'https://www.douyin.com/video/7718370151598509375',
    () => outputDir
  )
  let official = { ok: false, error: '页面未提供有效官方封面' }
  if (result.ok && result.cover) {
    official = await downloadCover(result.cover, 'douyin-official', () => outputDir)
  }
  const selected = official.ok ? official.localPath : result.middleFrameLocal
  return {
    ok: result.ok,
    error: result.error || '',
    officialCoverUrlProvided: !!result.cover,
    officialDownload: official.ok ? 'success' : official.error,
    selectedSource: official.ok ? 'platform' : 'middle-frame',
    selectedImage: imageInfo(selected)
  }
}

async function verifyBilibili() {
  const result = await fetchBilibiliInfo(
    'https://www.bilibili.com/video/BV1GJ411x7h7',
    () => outputDir
  )
  const selected = result.coverLocal || result.middleFrameLocal
  return {
    ok: result.ok,
    error: result.error || '',
    officialCoverUrlProvided: !!result.cover,
    selectedSource: result.coverLocal ? 'platform' : 'middle-frame',
    selectedImage: imageInfo(selected)
  }
}

app.whenReady().then(async () => {
  const report = {}
  try {
    Object.assign(report, platform === 'bilibili' ? await verifyBilibili() : await verifyDouyin())
    report.passed = report.ok && report.selectedImage &&
      report.selectedImage.width >= 160 && report.selectedImage.height >= 160
  } catch (error) {
    report.fatalError = error.stack || error.message
  }
  fs.mkdirSync(outputDir, { recursive: true })
  fs.writeFileSync(path.join(outputDir, 'result.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  app.exit(report.passed ? 0 : 1)
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
