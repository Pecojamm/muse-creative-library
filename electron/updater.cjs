const RELEASES_URL = 'https://github.com/Pecojamm/muse-creative-library/releases'
const CHECK_DELAY_MS = 4000

function canAutoInstall(platform, isPackaged) {
  // macOS autoUpdater requires a Developer ID signature; unsigned builds remain manual.
  return platform === 'win32' && isPackaged
}

function createUpdateManager({ app, autoUpdater, ipcMain, platform = process.platform }) {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowDowngrade = false
  autoUpdater.fullChangelog = true

  const state = {
    supported: app.isPackaged,
    platform,
    currentVersion: app.getVersion(),
    status: app.isPackaged ? 'idle' : 'unavailable',
    message: app.isPackaged ? '' : '开发测试版不执行自动更新，请使用已安装版本。',
    version: '',
    releaseName: '',
    releaseNotes: '',
    releaseUrl: RELEASES_URL,
    percent: 0,
    transferred: 0,
    total: 0,
    bytesPerSecond: 0
  }
  let windowGetter = () => null
  let checking = null

  function broadcast() {
    const mainWindow = windowGetter()
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('muse:updates:changed', { ...state })
    }
  }

  function update(patch) {
    Object.assign(state, patch)
    broadcast()
  }

  function available(info) {
    update({
      status: 'available',
      message: '',
      version: info?.version || '',
      releaseName: info?.releaseName || '',
      releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes.slice(0, 12000) : '',
      percent: 0
    })
  }

  function friendlyError(error) {
    const text = String(error?.message || error || '未知错误')
    if (/504|403|rate limit|ENOTFOUND|EAI_AGAIN|ECONN|network|timeout/i.test(text)) {
      return '暂时无法连接 GitHub，请检查网络后重试。'
    }
    return `更新检测失败：${text.split('\n')[0].slice(0, 240)}`
  }

  async function check() {
    if (!app.isPackaged) return { ...state }
    if (['downloading', 'downloaded', 'installing'].includes(state.status)) return { ...state }
    if (checking) return checking
    checking = (async () => {
      update({ status: 'checking', message: '' })
      try {
        await autoUpdater.checkForUpdates()
      } catch (error) {
        update({ status: 'error', message: friendlyError(error) })
      } finally {
        checking = null
      }
      return { ...state }
    })()
    return checking
  }

  async function download() {
    if (!app.isPackaged || state.status !== 'available') return { ...state }
    if (!canAutoInstall(platform, app.isPackaged)) {
      update({ status: 'mac-download', message: 'macOS 自动安装需要 Apple 开发者签名，请下载新版后覆盖安装。' })
      return { ...state }
    }
    update({ status: 'downloading', message: '', percent: 0 })
    try {
      await autoUpdater.downloadUpdate()
    } catch (error) {
      update({ status: 'error', message: friendlyError(error) })
    }
    return { ...state }
  }

  function install() {
    if (!canAutoInstall(platform, app.isPackaged) || state.status !== 'downloaded') return false
    update({ status: 'installing', message: '正在关闭当前版本并安装更新，Muse 将自动重启。' })
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return true
  }

  autoUpdater.on('update-available', available)
  autoUpdater.on('update-not-available', () => {
    if (state.status === 'checking') update({ status: 'not-available', message: '当前已是最新版本。' })
  })
  autoUpdater.on('download-progress', (progress) => {
    update({
      transferred: Number(progress.transferred) || 0,
      total: Number(progress.total) || 0,
      bytesPerSecond: Number(progress.bytesPerSecond) || 0,
      percent: Math.min(100, Math.max(0, Number(progress.percent) || 0))
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    update({
      status: 'downloaded',
      version: info?.version || state.version,
      percent: 100,
      message: '更新已下载，正在保存数据并准备重启安装。'
    })
  })
  autoUpdater.on('error', (error) => {
    // EventEmitter would throw on unhandled "error"; downloading/check helper reports friendly messages.
    console.warn('[Muse update]', error?.message || error)
  })

  ipcMain.handle('muse:updates:getState', () => ({ ...state }))
  ipcMain.handle('muse:updates:check', check)
  ipcMain.handle('muse:updates:download', download)
  ipcMain.handle('muse:updates:install', () => install())

  return {
    state,
    check,
    download,
    install,
    start(getWindow) {
      windowGetter = getWindow
      if (!app.isPackaged) return
      const timer = setTimeout(check, CHECK_DELAY_MS)
      timer.unref()
    }
  }
}

module.exports = { RELEASES_URL, CHECK_DELAY_MS, canAutoInstall, createUpdateManager }
