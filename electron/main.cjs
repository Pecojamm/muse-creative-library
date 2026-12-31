const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, nativeImage, net } = require('electron')
const path = require('path')
const fs = require('fs')
const { registerHunyuanIpc } = require('./hunyuan.cjs')
const { registerDouyinIpc } = require('./douyin.cjs')
const { registerBilibiliIpc } = require('./bilibili.cjs')
const { createUpdateManager } = require('./updater.cjs')
const { autoUpdater } = require('electron-updater')

registerHunyuanIpc()
registerDouyinIpc({ getAssetBasePath })
registerBilibiliIpc({ getAssetBasePath })

let mainWindow = null
const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
}
const updateManager = createUpdateManager({ app, autoUpdater, ipcMain, readConfig, writeConfig })

function getConfigPath() {
  return path.join(app.getPath('userData'), 'muse-config.json')
}

function readConfig() {
  try {
    const configPath = getConfigPath()
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8'))
    }
  } catch (e) {
    console.warn('读取配置文件失败：', e)
  }
  return {}
}

function writeConfig(config) {
  try {
    const configPath = getConfigPath()
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8')
  } catch (e) {
    console.error('写入配置文件失败：', e)
  }
}

function getDefaultAssetDir() {
  // 默认资产库独立于安装目录与应用数据目录，卸载/重装不会触碰素材。
  // Windows 沿用用户指定的 G:\MuseLibrary；macOS 使用系统文稿目录。
  if (app.isPackaged) {
    const preferred = process.platform === 'win32'
      ? 'G:\\MuseLibrary'
      : path.join(app.getPath('documents'), 'MuseLibrary')
    try {
      fs.mkdirSync(preferred, { recursive: true })
      return preferred
    } catch (e) {
      console.warn('默认资产库不可用，回退到文档目录：', e)
      return path.join(app.getPath('documents'), 'MuseAssets')
    }
  }
  return path.join(__dirname, '..', 'assets')
}

function getAssetBasePath() {
  const config = readConfig()
  if (config.assetDir) return config.assetDir
  return getDefaultAssetDir()
}

async function ensureAssetDirSelected() {
  const config = readConfig()
  if (config.assetDir && fs.existsSync(config.assetDir)) {
    return config.assetDir
  }

  // 首次启动/重装后：直接使用默认目录（G:\MuseLibrary）并自动创建，
  // 不再强制弹窗打断；用户可随时在「设置 → 本地资产目录」中更改。
  const def = getDefaultAssetDir()
  try {
    fs.mkdirSync(def, { recursive: true })
    config.assetDir = def
    writeConfig(config)
    return def
  } catch (e) {
    console.warn('创建默认资产库目录失败，改为手动选择：', e)
  }

  // 兜底：默认目录创建失败（如 G: 盘不可用且文档目录也异常）才弹出手动选择
  const result = await dialog.showOpenDialog({
    title: '请选择 Muse 资产库目录',
    message: '首次启动 Muse，请选择一个文件夹作为素材资产库。\n之后导入图片/视频都会存放于此。',
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: '设为资产库'
  })

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    dialog.showErrorBox('必须指定资产库目录', 'Muse 需要本地文件夹来存储图片、视频等素材，请点击"设为资产库"选择一个目录。')
    return ensureAssetDirSelected()
  }

  const selected = result.filePaths[0]
  config.assetDir = selected
  writeConfig(config)
  return selected
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 480,
    minHeight: 480,
    title: 'Muse 创意素材库 - Made By PecoXu',
    icon: path.join(__dirname, '..', app.isPackaged ? 'dist' : 'public', 'favicon.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
      // 窗口在后台时不冻结绘制与定时器，减少长时间挂机后恢复白屏和集中补帧。
      backgroundThrottling: false
    },
    show: false,
    autoHideMenuBar: true
  })

  const repaintWindow = () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.invalidate()
    }
  }
  mainWindow.on('show', repaintWindow)
  mainWindow.on('restore', repaintWindow)
  mainWindow.on('focus', repaintWindow)

  // 系统休眠或显卡驱动异常可能使渲染进程退出，自动重载恢复窗口。
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (mainWindow && !mainWindow.isDestroyed() && details.reason !== 'clean-exit') {
      mainWindow.webContents.reload()
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    // 主界面已显示后，再检查/弹出资产库选择框，避免用户在看到界面前被弹窗拦住
    if (app.isPackaged) {
      ensureAssetDirSelected()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // 素材详情里的外部链接（target="_blank" 或 window.open）：
  // 默认 Electron 会自己开一个内嵌 BrowserWindow，这里拦截改为调用系统默认浏览器打开。
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // 防止页面内 <a href> 未加 target="_blank" 时把主窗口本身导航到外部网址
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isAppPage = url.startsWith('file://') || url.startsWith('http://127.0.0.1:10902')
    if (!isAppPage) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url)
      }
    }
  })

  if (app.isPackaged) {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  } else {
    await mainWindow.loadURL('http://127.0.0.1:10902/')
    mainWindow.webContents.openDevTools()
  }
}

if (hasSingleInstanceLock) {
  updateManager.start(() => mainWindow)
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return
  await createWindow()
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

ipcMain.handle('muse:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择 Muse 资产库目录',
    message: '请选择素材资产库存放的文件夹。',
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: '选择此文件夹'
  })
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null
  }
  const selected = result.filePaths[0]
  const config = readConfig()
  config.assetDir = selected
  writeConfig(config)
  return selected
})

ipcMain.handle('muse:getAssetBasePath', () => {
  return getAssetBasePath()
})

ipcMain.handle('muse:getConfig', () => {
  return readConfig()
})

ipcMain.handle('muse:setConfig', (_, config) => {
  writeConfig({ ...readConfig(), ...config })
  return true
})

ipcMain.handle('muse:openPath', async (_, targetPath) => {
  if (typeof targetPath !== 'string') return
  const normalized = path.normalize(targetPath)
  if (!fs.existsSync(normalized)) {
    dialog.showErrorBox('文件不存在', `无法找到文件：\n${normalized}`)
    return
  }
  const result = await shell.openPath(normalized)
  if (result && result.trim() !== '') {
    dialog.showErrorBox('打开失败', `系统无法打开该文件：\n${result}`)
  }
})

ipcMain.handle('muse:openExternal', async (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    await shell.openExternal(url)
  }
})

// ---- 文件资产读写（主进程持有 Node fs 权限，渲染进程通过 IPC 调用） ----

ipcMain.handle('muse:writeAssetFile', async (_, { subDir, fileName, buffer }) => {
  const assetBase = getAssetBasePath()
  const dir = path.join(assetBase, subDir)
  fs.mkdirSync(dir, { recursive: true })
  const targetPath = path.join(dir, fileName)
  fs.writeFileSync(targetPath, Buffer.from(buffer))
  return targetPath.replace(/\\/g, '/')
})

ipcMain.handle('muse:readAssetFile', async (_, absolutePath) => {
  if (!fs.existsSync(absolutePath)) return null
  const buffer = fs.readFileSync(absolutePath)
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
})

// ---- 迁移包导出/导入（压缩任务放到工作线程，避免阻塞桌面主进程） ----

ipcMain.handle('muse:exportMigration', async (event, { backupJson }) => {
  const dateStr = new Date().toISOString().slice(0, 10)
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '保存迁移包',
    defaultPath: path.join(app.getPath('downloads'), `muse-migration-${dateStr}.zip`),
    filters: [{ name: 'Zip 压缩包', extensions: ['zip'] }]
  })
  if (result.canceled || !result.filePath) return null

  const { Worker } = require('worker_threads')
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'migrationWorker.cjs'), {
      workerData: {
        backupJson,
        assetDir: getAssetBasePath(),
        targetPath: result.filePath
      }
    })
    let settled = false

    worker.on('message', (message) => {
      if (message.type === 'progress') {
        if (!event.sender.isDestroyed()) {
          event.sender.send('muse:migrationProgress', message)
        }
        return
      }
      if (message.type === 'done') {
        settled = true
        resolve(message.targetPath)
      } else if (message.type === 'error') {
        settled = true
        reject(new Error(message.message))
      }
    })
    worker.on('error', (error) => {
      settled = true
      reject(error)
    })
    worker.on('exit', (code) => {
      if (!settled && code !== 0) {
        reject(new Error(`迁移打包线程异常退出（${code}）`))
      } else if (!settled) {
        reject(new Error('迁移打包未完成，请重试'))
      }
    })
  })
})

ipcMain.handle('muse:importMigration', async (_, zipBuffer) => {
  const JSZip = require(path.join(__dirname, '..', 'node_modules', 'jszip'))
  const zip = await JSZip.loadAsync(Buffer.from(zipBuffer))

  const backupFile = zip.file('muse-backup.json')
  if (!backupFile) throw new Error('迁移包中缺少 muse-backup.json 文件')
  const backupJson = await backupFile.async('text')

  const assetDir = getAssetBasePath()
  const assetsFolder = zip.folder('assets')
  if (assetsFolder) {
    const files = []
    function collect(folder, prefix) {
      folder.forEach((relativePath, file) => {
        const fullPath = prefix ? `${prefix}/${relativePath}` : relativePath
        if (file.dir) collect(file, fullPath)
        else files.push({ path: fullPath, file })
      })
    }
    collect(assetsFolder, '')
    for (const { path: relativePath, file } of files) {
      const buffer = await file.async('nodebuffer')
      const targetPath = path.join(assetDir, relativePath)
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      fs.writeFileSync(targetPath, buffer)
    }
  }

  return { backupJson }
})

ipcMain.handle('muse:writeAutoBackup', async (_, jsonText) => {
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `muse-auto-backup-${dateStr}.json`
  const targetPath = path.join(app.getPath('downloads'), filename)
  fs.writeFileSync(targetPath, jsonText, 'utf-8')
  return targetPath
})

// 从系统剪贴板读取图片（Electron 渲染进程默认无此权限，必须由主进程处理）
ipcMain.handle('muse:readClipboardImage', async () => {
  const image = clipboard.readImage()
  if (image.isEmpty()) {
    return { empty: true }
  }
  const buffer = image.toPNG()
  return { empty: false, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` }
})

// 从系统剪贴板静默读取文本（用于素材详情页自动检测剪贴板链接，无需用户按 Ctrl+V 授权）
ipcMain.handle('muse:readClipboardText', async () => {
  const text = clipboard.readText()
  return { empty: !text, text: text || '' }
})
