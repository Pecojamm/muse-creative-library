import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createUpdateManager, canAutoInstall } from '../../electron/updater.cjs'

class MockUpdater extends EventEmitter {
  async checkForUpdates() {
    this.emit('update-not-available', { version: '2.8.0' })
  }
  async downloadUpdate() {
    this.emit('download-progress', { percent: 48.5, transferred: 485, total: 1000, bytesPerSecond: 100 })
    this.emit('update-downloaded', { version: '2.9.0' })
    return ['mock-update.exe']
  }
  quitAndInstall() {
    this.quitCalled = true
  }
}

function setup(platform = 'win32') {
  const autoUpdater = new MockUpdater()
  const sent = []
  const manager = createUpdateManager({
    app: { isPackaged: true, getVersion: () => '2.8.0' },
    autoUpdater,
    ipcMain: { handle() {} },
    platform
  })
  manager.start(() => ({ isDestroyed: () => false, webContents: { send: (_, state) => sent.push(state) } }))
  return { autoUpdater, manager, sent }
}

assert.equal(canAutoInstall('win32', true), true)
assert.equal(canAutoInstall('darwin', true), false)
assert.equal(canAutoInstall('win32', false), false)

const latest = setup()
await latest.manager.check()
assert.equal(latest.manager.state.status, 'not-available')
assert.equal(latest.autoUpdater.autoDownload, false)
assert.equal(latest.autoUpdater.allowDowngrade, false)
assert.ok(latest.sent.length > 0)

latest.autoUpdater.emit('update-available', { version: '2.9.0', releaseNotes: '改进与修复' })
assert.equal(latest.manager.state.status, 'available')
assert.equal(latest.autoUpdater.quitCalled, undefined)
await latest.manager.download()
assert.equal(latest.manager.state.status, 'downloaded')
assert.equal(latest.manager.state.percent, 100)
assert.equal(latest.autoUpdater.quitCalled, undefined)
assert.equal(latest.manager.install(), true)
await new Promise((resolve) => setImmediate(resolve))
assert.equal(latest.autoUpdater.quitCalled, true)

const mac = setup('darwin')
mac.autoUpdater.emit('update-available', { version: '2.9.0' })
await mac.manager.download()
assert.equal(mac.manager.state.status, 'mac-download')
assert.equal(mac.manager.install(), false)

const broken = setup()
broken.autoUpdater.checkForUpdates = async () => { throw new Error('getaddrinfo ENOTFOUND github.com') }
await broken.manager.check()
assert.match(broken.manager.state.message, /暂时无法连接 GitHub/)

console.log('自动更新验证通过：启动检测、用户确认下载、进度、保存后安装、macOS 手动降级与网络错误')
