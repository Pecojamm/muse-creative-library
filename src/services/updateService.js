import { computed, reactive } from 'vue'

export const updateState = reactive({
  supported: false,
  platform: '',
  currentVersion: '',
  status: 'unavailable',
  message: '',
  version: '',
  releaseName: '',
  releaseNotes: '',
  releaseUrl: 'https://github.com/Pecojamm/muse-creative-library/releases',
  reminder: { mode: 'normal', version: '', remindAt: 0 },
  reminderSuppressed: false,
  percent: 0,
  transferred: 0,
  total: 0,
  bytesPerSecond: 0
})

const dismissed = reactive({ available: false })
let stopListening = null

export const updateDialogVisible = computed(() => {
  if (updateState.status === 'available') return !dismissed.available && !updateState.reminderSuppressed
  return ['downloading', 'downloaded', 'installing', 'mac-download'].includes(updateState.status)
})

export function applyUpdateState(next) {
  if (!next) return
  if (next.status === 'available' && (updateState.status !== 'available' || next.reminderSuppressed === false)) {
    dismissed.available = false
  }
  if (next.status === 'available' && next.reminderSuppressed) dismissed.available = true
  Object.assign(updateState, next)
}

export async function initUpdateService() {
  if (!window.museElectron?.getUpdateState) return
  try {
    applyUpdateState(await window.museElectron.getUpdateState())
    stopListening = window.museElectron.onUpdateChange(applyUpdateState)
  } catch (error) {
    console.warn('读取更新状态失败：', error)
  }
}

export function destroyUpdateService() {
  stopListening?.()
  stopListening = null
}

export async function checkForUpdates() {
  if (window.museElectron?.checkForUpdates) {
    dismissed.available = false
    applyUpdateState({ status: 'checking', message: '正在连接 GitHub 检查新版本…' })
    applyUpdateState(await window.museElectron.checkForUpdates())
  }
}

export async function setUpdateReminder(mode) {
  if (!window.museElectron?.setUpdateReminder) return
  applyUpdateState(await window.museElectron.setUpdateReminder(mode))
}

export async function downloadUpdate() {
  if (window.museElectron?.downloadUpdate) {
    applyUpdateState(await window.museElectron.downloadUpdate())
  }
}

export async function installUpdate() {
  if (updateState.status !== 'downloaded') return false
  return window.museElectron.installUpdate()
}

export async function openUpdateRelease() {
  if (window.museElectron?.openExternal) await window.museElectron.openExternal(updateState.releaseUrl)
  else window.open(updateState.releaseUrl, '_blank', 'noopener,noreferrer')
}

export function dismissUpdate() {
  dismissed.available = true
}
