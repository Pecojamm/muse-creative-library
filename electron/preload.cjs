const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('museElectron', {
  selectFolder: () => ipcRenderer.invoke('muse:selectFolder'),
  getAssetBasePath: () => ipcRenderer.invoke('muse:getAssetBasePath'),
  openPath: (path) => ipcRenderer.invoke('muse:openPath', path),
  openExternal: (url) => ipcRenderer.invoke('muse:openExternal', url),
  getConfig: () => ipcRenderer.invoke('muse:getConfig'),
  setConfig: (config) => ipcRenderer.invoke('muse:setConfig', config),
  writeAssetFile: (subDir, fileName, buffer) => ipcRenderer.invoke('muse:writeAssetFile', { subDir, fileName, buffer }),
  readAssetFile: (absolutePath) => ipcRenderer.invoke('muse:readAssetFile', absolutePath),
  exportMigration: (backupJson) => ipcRenderer.invoke('muse:exportMigration', { backupJson }),
  importMigration: (zipBuffer) => ipcRenderer.invoke('muse:importMigration', zipBuffer),
  onMigrationProgress: (callback) => {
    const listener = (_, progress) => callback(progress)
    ipcRenderer.on('muse:migrationProgress', listener)
    return () => ipcRenderer.removeListener('muse:migrationProgress', listener)
  },
  writeAutoBackup: (jsonText) => ipcRenderer.invoke('muse:writeAutoBackup', jsonText),
  readClipboardImage: () => ipcRenderer.invoke('muse:readClipboardImage'),
  readClipboardText: () => ipcRenderer.invoke('muse:readClipboardText'),
  fetchDouyinInfo: (url) => ipcRenderer.invoke('muse:fetchDouyinInfo', url),
  fetchBilibiliInfo: (url) => ipcRenderer.invoke('muse:fetchBilibiliInfo', url),
  downloadCover: (url, fileName) => ipcRenderer.invoke('muse:downloadCover', { url, fileName }),
  getHunyuanSettings: () => ipcRenderer.invoke('muse:getHunyuanSettings'),
  setHunyuanSettings: (config) => ipcRenderer.invoke('muse:setHunyuanSettings', config),
  resetHunyuanUsage: () => ipcRenderer.invoke('muse:resetHunyuanUsage'),
  refreshTimiaiModels: () => ipcRenderer.invoke('muse:refreshTimiaiModels'),
  hunyuanRequest: (payload) => ipcRenderer.invoke('muse:hunyuanRequest', payload),
  cancelHunyuanRequest: (requestId) => ipcRenderer.invoke('muse:cancelHunyuanRequest', { requestId }),
  onHunyuanProgress: (callback) => {
    const listener = (_, progress) => callback(progress)
    ipcRenderer.on('muse:hunyuanProgress', listener)
    return () => ipcRenderer.removeListener('muse:hunyuanProgress', listener)
  },
  getUpdateState: () => ipcRenderer.invoke('muse:updates:getState'),
  checkForUpdates: () => ipcRenderer.invoke('muse:updates:check'),
  setUpdateReminder: (mode) => ipcRenderer.invoke('muse:updates:setReminder', mode),
  downloadUpdate: () => ipcRenderer.invoke('muse:updates:download'),
  installUpdate: () => ipcRenderer.invoke('muse:updates:install'),
  onUpdateChange: (callback) => {
    const listener = (_, state) => callback(state)
    ipcRenderer.on('muse:updates:changed', listener)
    return () => ipcRenderer.removeListener('muse:updates:changed', listener)
  }
})
