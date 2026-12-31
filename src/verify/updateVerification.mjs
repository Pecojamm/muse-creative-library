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

function setup(platform = 'win32', initialConfig = {}) {
  const autoUpdater = new MockUpdater()
  const sent = []
  const config = { ...initialConfig }
  const manager = createUpdateManager({
    app: { isPackaged: true, getVersion: () => '2.8.0' },
    autoUpdater,
    ipcMain: { handle() {} },
    platform,
    readConfig: () => config,
    writeConfig: (next) => Object.assign(config, next)
  })
  manager.start(() => ({ isDestroyed: () => false, webContents: { send: (_, state) => sent.push(state) } }))
  return { autoUpdater, manager, sent, config }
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

const reminder = setup()
reminder.autoUpdater.emit('update-available', { version: '3.0.0' })
reminder.manager.setReminder('skip')
assert.equal(reminder.manager.state.reminderSuppressed, true)
assert.equal(reminder.config.updateReminder.mode, 'skip')
reminder.autoUpdater.emit('update-available', { version: '3.0.0' })
assert.equal(reminder.manager.state.reminderSuppressed, true)
reminder.autoUpdater.checkForUpdates = async () => {
  reminder.autoUpdater.emit('update-available', { version: '3.0.0' })
}
await reminder.manager.check(true)
assert.equal(reminder.manager.state.reminderSuppressed, false)
reminder.autoUpdater.emit('update-available', { version: '3.1.0' })
assert.equal(reminder.manager.state.reminderSuppressed, false)

const restored = setup('win32', reminder.config)
restored.autoUpdater.emit('update-available', { version: '3.0.0' })
assert.equal(restored.manager.state.reminderSuppressed, true)

reminder.manager.setReminder('later')
assert.equal(reminder.manager.state.reminder.mode, 'later')
assert.equal(reminder.manager.state.reminderSuppressed, true)
assert.ok(reminder.manager.state.reminder.remindAt > Date.now() + 6 * 24 * 60 * 60 * 1000)
reminder.manager.setReminder('normal')
assert.equal(reminder.manager.state.reminder.mode, 'normal')
assert.equal(reminder.manager.state.reminderSuppressed, false)
assert.equal(restored.config.updateReminder.mode, 'skip')

console.log('自动更新验证通过：启动检测、用户确认下载、进度、保存后安装、跳过版本、7 天提醒、手动检查与网络错误')
