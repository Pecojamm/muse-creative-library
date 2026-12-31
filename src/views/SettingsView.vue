<script setup>
/**
 * SettingsView —— 设置页
 * 当前支持：自定义本地资产目录（图片/视频文件存放位置）
 */
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import settings from '../services/settingsService.js'
import theme, { THEMES } from '../services/themeService.js'
import ModelSelect from '../components/ModelSelect.vue'
import ModelBrandIcon from '../components/ModelBrandIcon.vue'
import { getModelIcon } from '../services/modelIconService.js'
import { exportMigrationPackage, importMigrationPackage } from '../services/migrationService.js'
import { loadSnapshot, restoreFromSnapshot } from '../services/librarySnapshotService.js'
import packageInfo from '../../package.json'
import {
  updateState,
  checkForUpdates,
  downloadUpdate,
  setUpdateReminder
} from '../services/updateService.js'
import {
  DEFAULT_HUNYUAN_MODEL,
  DEFAULT_HUNYUAN_BASE_URL,
  DEFAULT_TOKEN_BUDGET,
  HUNYUAN_MODELS,
  HUNYUAN_BASE_URLS,
  isTimiaiBaseUrl,
  modelsForBaseUrl,
  emptyHunyuanUsage,
  getHunyuanSettings,
  saveHunyuanSettings,
  refreshTimiaiModels,
  resetHunyuanUsage,
  onHunyuanProgress,
  testHunyuanConnection
} from '../services/hunyuanService.js'

const store = useLibraryStore()
const assetDir = ref('')
const currentTheme = ref(THEMES.LIGHT)
const saved = ref(false)
const message = ref('')
const selecting = ref(false)
const migrationOperation = ref('')
const migrationProgress = ref({ percent: 0, message: '' })
const migrating = computed(() => migrationOperation.value !== '')
const importInput = ref(null)
const aiApiKey = ref('')
const aiModel = ref(DEFAULT_HUNYUAN_MODEL)
const aiBaseUrl = ref(DEFAULT_HUNYUAN_BASE_URL)
const aiTokenBudget = ref(DEFAULT_TOKEN_BUDGET)
const aiUsage = ref(emptyHunyuanUsage())
const aiLive = ref(null)
const aiHasKey = ref(false)
const aiKeyPreview = ref('')
const aiSupported = ref(false)
const aiSaving = ref(false)
const aiTesting = ref(false)
const aiResetting = ref(false)
const aiRefreshingModels = ref(false)
const aiMessage = ref('')
const aiMessageSuccess = ref(false)
const timiaiModels = ref([])
let stopHunyuanProgress = () => {}

const isPackagedElectron = computed(() => typeof window !== 'undefined' && !!window.museElectron)
const updateButtonLabel = computed(() => ({
  idle: '检查更新',
  checking: '检查中…',
  'not-available': '重新检查',
  available: '下载并更新',
  downloading: '下载中…',
  downloaded: '正在准备安装…',
  installing: '安装中…',
  error: '重新检查'
}[updateState.status] || '检查更新'))
const updateButtonAction = computed(() => updateState.status === 'available' ? downloadUpdate : checkForUpdates)
const updateBusy = computed(() => ['checking', 'downloading', 'downloaded', 'installing'].includes(updateState.status))
const updateReminderAvailable = computed(() => updateState.status === 'available' && !!updateState.version)
const updateReminderMode = computed(() => {
  const reminder = updateState.reminder
  if (reminder?.version !== updateState.version) return 'normal'
  if (reminder.mode === 'later' && reminder.remindAt <= Date.now()) return 'normal'
  return reminder.mode
})
const updateReminderHint = computed(() => {
  if (!updateReminderAvailable.value) return '发现新版本后，可在这里调整该版本的提醒方式。'
  if (updateReminderMode.value === 'skip') return `不再自动提醒 v${updateState.version}；发布更高版本后仍会提醒。`
  if (updateReminderMode.value === 'later') {
    const date = new Date(updateState.reminder.remindAt)
    return `将在 ${date.toLocaleDateString('zh-CN')} 后恢复 v${updateState.version} 的自动提醒。`
  }
  return `每次启动都会提醒 v${updateState.version}，手动检查更新不受此设置影响。`
})
const aiLiveTokens = computed(() => {
  if (!aiLive.value) return 0
  const exact = aiLive.value.usage?.total_tokens
  return Number.isFinite(Number(exact))
    ? Number(exact)
    : Number(aiLive.value.estimatedCompletionTokens) || 0
})
const aiDisplayTotal = computed(() => (aiUsage.value.totalTokens || 0) + aiLiveTokens.value)
const aiUsagePercent = computed(() => {
  const budget = Math.max(1, Number(aiTokenBudget.value) || DEFAULT_TOKEN_BUDGET)
  return aiDisplayTotal.value / budget * 100
})
const aiUsageFill = computed(() => Math.min(100, Math.max(0, aiUsagePercent.value)))
const aiModelLabel = computed(() => aiAvailableModels.value.find((item) => item.id === aiModel.value)?.label || aiModel.value)
const aiModelIcon = computed(() => getModelIcon(aiModel.value, aiModelLabel.value))
const aiBaseUrlLabel = computed(() =>
  HUNYUAN_BASE_URLS.find((item) => item.id === aiBaseUrl.value)?.label || '普通混元 API'
)
const aiIsTimiai = computed(() => isTimiaiBaseUrl(aiBaseUrl.value))
const aiIsTokenLink = computed(() => aiBaseUrl.value === 'https://tokenlink.woa.com/openapi/v1')
const aiAvailableModels = computed(() => modelsForBaseUrl(aiBaseUrl.value, timiaiModels.value))
const aiApiKeyPlaceholder = computed(() => {
  if (aiHasKey.value) return `已保存 ${aiKeyPreview.value}，留空表示不修改`
  if (aiIsTimiai.value) return '填写 TIMI AI 平台创建的 API Key'
  return aiIsTokenLink.value ? '填写 TokenLink API Key' : '填写普通混元 API Key'
})

function formatTokens(value) {
  return new Intl.NumberFormat('zh-CN').format(Math.max(0, Math.floor(Number(value) || 0)))
}

function modelUsageLabel(model) {
  return formatTokens(aiUsage.value.byModel?.[model]?.totalTokens || 0)
}

function applyHunyuanConfig(config) {
  aiSupported.value = config.supported
  aiModel.value = config.model || DEFAULT_HUNYUAN_MODEL
  aiBaseUrl.value = config.baseUrl || DEFAULT_HUNYUAN_BASE_URL
  aiTokenBudget.value = config.tokenBudget || DEFAULT_TOKEN_BUDGET
  aiUsage.value = config.usage || emptyHunyuanUsage()
  aiHasKey.value = config.hasApiKey
  aiKeyPreview.value = config.apiKeyPreview || ''
  timiaiModels.value = Array.isArray(config.timiaiModels) ? config.timiaiModels : []
}

function selectBaseUrl(event) {
  const next = event.target.value
  const previous = aiBaseUrl.value
  aiBaseUrl.value = next
  if (previous === next) return
  const models = modelsForBaseUrl(next, timiaiModels.value)
  aiModel.value = models[0]?.id || DEFAULT_HUNYUAN_MODEL
  showAiMessage('')
}

async function handleUpdateReminder(event) {
  await setUpdateReminder(event.target.value)
}

function handleHunyuanProgress(progress) {
  if (progress?.stats) aiUsage.value = progress.stats
  if (progress?.type === 'started' || progress?.type === 'streaming') {
    aiLive.value = progress
  } else if (progress?.type === 'committed' || progress?.type === 'failed') {
    if (aiLive.value?.requestId === progress.requestId || progress.type === 'committed') {
      aiLive.value = null
    }
  }
}

async function loadHunyuanSettings() {
  try {
    applyHunyuanConfig(await getHunyuanSettings())
  } catch (error) {
    aiMessage.value = error?.message || '读取混元配置失败'
  }
}

function showAiMessage(text, success = false) {
  aiMessage.value = text
  aiMessageSuccess.value = success
}

async function persistHunyuan(clearApiKey = false) {
  aiSaving.value = true
  showAiMessage('')
  try {
    const config = await saveHunyuanSettings({
      apiKey: aiApiKey.value,
      model: aiModel.value,
      baseUrl: aiBaseUrl.value,
      tokenBudget: aiTokenBudget.value,
      clearApiKey
    })
    aiApiKey.value = ''
    applyHunyuanConfig(config)
    showAiMessage(clearApiKey ? 'API Key 已清除' : 'AI API 配置已保存', true)
    return true
  } catch (error) {
    showAiMessage(error?.message || '保存混元配置失败')
    return false
  } finally {
    aiSaving.value = false
  }
}

async function clearHunyuanKey() {
  await persistHunyuan(true)
}

async function handleRefreshTimiaiModels() {
  if (aiRefreshingModels.value) return
  aiRefreshingModels.value = true
  showAiMessage('')
  try {
    const savedConfig = await persistHunyuan(false)
    if (!savedConfig) return
    if (!aiHasKey.value) {
      showAiMessage('请先填写并保存 API Key')
      return
    }
    showAiMessage('正在获取 TIMI AI 可用模型…')
    const result = await refreshTimiaiModels()
    timiaiModels.value = result.models || []
    showAiMessage(`已获取 ${timiaiModels.value.length} 个可用文本模型`, true)
  } catch (error) {
    showAiMessage(error?.message || '获取 TIMI AI 模型列表失败')
  } finally {
    aiRefreshingModels.value = false
  }
}

async function clearUsageStats() {
  if (aiResetting.value || aiLive.value) return
  if (!confirm('仅清零本机 Token 统计，不会影响腾讯云账单或账户额度。是否继续？')) return
  aiResetting.value = true
  try {
    applyHunyuanConfig(await resetHunyuanUsage())
    showAiMessage('本机 Token 统计已清零', true)
  } catch (error) {
    showAiMessage(error?.message || '清零失败')
  } finally {
    aiResetting.value = false
  }
}

async function testHunyuan() {
  const savedConfig = await persistHunyuan(false)
  if (!savedConfig) return
  if (!aiHasKey.value) {
    showAiMessage('请先填写并保存 API Key')
    return
  }
  aiTesting.value = true
  showAiMessage(`正在通过 ${aiBaseUrlLabel.value} 连接 ${aiModelLabel.value}…`)
  try {
    const result = await testHunyuanConnection()
    const tokens = result.usage?.total_tokens ? `，本次 ${formatTokens(result.usage.total_tokens)} Token` : ''
    showAiMessage(
      result.ok ? `连接成功：${aiBaseUrlLabel.value} · ${aiModelLabel.value}${tokens}` : result.error,
      result.ok
    )
  } catch (error) {
    showAiMessage(error?.message || '连接测试失败')
  } finally {
    aiTesting.value = false
  }
}

onMounted(async () => {
  stopHunyuanProgress = onHunyuanProgress(handleHunyuanProgress)
  await loadHunyuanSettings()
  if (isPackagedElectron.value) {
    try {
      const config = await window.museElectron.getConfig()
      if (config && config.assetDir) {
        assetDir.value = config.assetDir
        await settings.setSetting('assetDir', config.assetDir)
      } else {
        const dir = await settings.getAssetDir()
        assetDir.value = dir
      }
    } catch (e) {
      console.warn('读取 Electron 配置失败：', e)
      const dir = await settings.getSetting('assetDir', settings.DEFAULT_ASSET_DIR)
      assetDir.value = dir
    }
  } else {
    const dir = await settings.getSetting('assetDir', settings.DEFAULT_ASSET_DIR)
    assetDir.value = dir
  }
  const t = await theme.getTheme()
  currentTheme.value = t === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT
})

onUnmounted(() => {
  stopHunyuanProgress()
})

async function setThemeMode(mode, event) {
  if (currentTheme.value === mode) return
  currentTheme.value = mode
  await theme.setTheme(mode, {
    origin: { x: event?.clientX, y: event?.clientY }
  })
  message.value = '主题已切换'
  setTimeout(() => { message.value = '' }, 1200)
}

async function saveAssetDir() {
  const raw = (assetDir.value || '').trim()
  const dir = raw || settings.DEFAULT_ASSET_DIR
  assetDir.value = dir
  await settings.setSetting('assetDir', dir)
  saved.value = true
  message.value = `已保存：${dir}`
  setTimeout(() => { saved.value = false; message.value = '' }, 2000)
}

async function resetAssetDir() {
  if (isPackagedElectron.value) {
    // 桌面版：清空自定义路径，让主进程回落到真正的默认目录（G:\MuseLibrary）
    try {
      await window.museElectron.setConfig({ assetDir: '' })
      const def = await window.museElectron.getAssetBasePath()
      assetDir.value = String(def).replace(/\\/g, '/')
      await settings.setSetting('assetDir', assetDir.value)
      saved.value = true
      message.value = `已恢复默认：${assetDir.value}`
      setTimeout(() => { saved.value = false; message.value = '' }, 2000)
      return
    } catch (e) {
      console.warn('重置默认资产目录失败：', e)
    }
  }
  assetDir.value = settings.DEFAULT_ASSET_DIR
  saveAssetDir()
}

async function browseFolder() {
  selecting.value = true
  message.value = ''
  try {
    const selected = await settings.selectAssetDir()
    if (selected) {
      assetDir.value = selected.name || selected.path || selected
      saved.value = true

      // 新目录中若存在资产库快照（muse-library.json）：
      // 当前库为空 → 自动恢复（重装后重新指定路径的核心场景）；
      // 当前库非空 → 询问是否覆盖恢复，避免误丢现有数据。
      if (isPackagedElectron.value) {
        const snap = await loadSnapshot()
        if (snap) {
          if (store.items.length === 0) {
            const n = await restoreFromSnapshot(store)
            message.value = `已保存：${assetDir.value}；已从该目录快照恢复 ${n} 条素材`
            setTimeout(() => { saved.value = false; message.value = '' }, 4000)
            return
          }
          const ok = confirm(
            `检测到该目录包含 Muse 资产库快照（${snap.items.length} 条素材）。\n是否用快照覆盖当前素材库？`
          )
          if (ok) {
            const n = await restoreFromSnapshot(store)
            message.value = `已保存：${assetDir.value}；已恢复 ${n} 条素材`
            setTimeout(() => { saved.value = false; message.value = '' }, 4000)
            return
          }
        }
      }

      message.value = `已保存：${assetDir.value}`
      setTimeout(() => { saved.value = false; message.value = '' }, 2000)
    }
  } catch (err) {
    saved.value = false
    message.value = err?.message || '选择文件夹失败'
  } finally {
    selecting.value = false
  }
}

async function exportMigration() {
  if (migrating.value) return
  migrationOperation.value = 'export'
  migrationProgress.value = { percent: 0, message: '正在准备迁移数据…' }
  message.value = '正在打包迁移包…'
  saved.value = false
  try {
    const path = await exportMigrationPackage(store.items, store.collections, {
      onProgress: (progress) => {
        migrationProgress.value = {
          percent: Math.max(0, Math.min(100, Number(progress.percent) || 0)),
          message: progress.message || '正在打包迁移包…'
        }
      }
    })
    message.value = path ? `迁移包已保存到：${path}` : '已取消导出'
  } catch (err) {
    message.value = err?.message || '导出迁移包失败'
  } finally {
    migrationOperation.value = ''
    setTimeout(() => { message.value = '' }, 4000)
  }
}

async function onImportFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  if (!file.name.toLowerCase().endsWith('.zip')) {
    message.value = '请选择 .zip 格式的迁移包'
    if (importInput.value) importInput.value.value = ''
    return
  }

  migrationOperation.value = 'import'
  message.value = '正在恢复迁移包…'
  saved.value = false
  try {
    const result = await importMigrationPackage(file)
    message.value = `恢复完成，共导入 ${result.items} 条素材`
    await store.reload()
  } catch (err) {
    message.value = err?.message || '导入迁移包失败'
  } finally {
    migrationOperation.value = ''
    if (importInput.value) importInput.value.value = ''
    setTimeout(() => { message.value = '' }, 4000)
  }
}
</script>

<template>
  <div class="settings">
    <header class="topbar">
      <div class="header-copy">
        <h1>设置</h1>
        <p>管理界面、AI 服务与本地素材数据</p>
      </div>
      <button class="btn back-btn" @click="store.currentView = 'gallery'">返回素材库</button>
    </header>

    <main class="settings-body">
      <div class="settings-layout">
        <div class="settings-primary">
        <section class="card card-ai">
          <div class="card-head">
            <div>
              <h2>AI API 配置</h2>
              <p>腾讯混元 HY4 / HY4-flash</p>
            </div>
            <span class="status-badge" :class="{ muted: !aiHasKey }">{{ aiHasKey ? '已配置密钥' : '未配置密钥' }}</span>
          </div>
          <div class="card-content">
            <p class="desc">模型、密钥和用量统一管理。添加素材时，AI 分析严格使用此处保存的配置。</p>

            <div class="form-grid">
              <label class="field field-wide">
                <span class="field-label">接入方式</span>
                <select
                  :value="aiBaseUrl"
                  class="input"
                  :disabled="!aiSupported || aiSaving || aiTesting || aiRefreshingModels"
                  @change="selectBaseUrl"
                >
                  <option v-for="endpoint in HUNYUAN_BASE_URLS" :key="endpoint.id" :value="endpoint.id">
                    {{ endpoint.label }} · {{ endpoint.id }}
                  </option>
                </select>
              </label>
              <label class="field field-wide">
                <span class="field-label">API Key</span>
                <input
                  v-model="aiApiKey"
                  type="password"
                  class="input"
                  autocomplete="off"
                  :disabled="!aiSupported || aiSaving || aiTesting"
                  :placeholder="aiApiKeyPlaceholder"
                />
              </label>
              <label class="field">
                <span class="field-label">模型</span>
                <div class="model-row">
                  <ModelSelect
                    v-model="aiModel"
                    :models="aiAvailableModels"
                    :disabled="!aiSupported || aiSaving || aiTesting || aiRefreshingModels"
                  />
                  <button
                    v-if="aiIsTimiai"
                    class="btn model-refresh"
                    :disabled="!aiSupported || aiSaving || aiTesting || aiRefreshingModels"
                    @click="handleRefreshTimiaiModels"
                  >{{ aiRefreshingModels ? '获取中…' : '刷新模型' }}</button>
                </div>
              </label>
              <label class="field">
                <span class="field-label">月度 Token 目标</span>
                <input
                  v-model.number="aiTokenBudget"
                  type="number"
                  class="input"
                  min="1000"
                  step="10000"
                  :disabled="!aiSupported || aiSaving || aiTesting"
                />
              </label>
            </div>

            <div class="usage-panel">
              <div class="usage-head">
                <span>本月 Token 用量</span>
                <button class="usage-reset" :disabled="aiResetting || !!aiLive" @click="clearUsageStats">
                  {{ aiResetting ? '清零中…' : '清零重计' }}
                </button>
              </div>
              <div class="usage-numbers">
                <strong>{{ formatTokens(aiDisplayTotal) }} <span>/ {{ formatTokens(aiTokenBudget) }}</span></strong>
                <span>{{ aiUsagePercent.toFixed(1) }}%</span>
              </div>
              <div
                class="usage-track"
                role="progressbar"
                aria-label="本月 Token 用量"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="Math.round(aiUsageFill)"
              >
                <div class="usage-fill" :class="{ live: !!aiLive && !aiLive.usage }" :style="{ width: `${aiUsageFill}%` }"></div>
              </div>
              <div class="usage-meta">
                <span>输入 {{ formatTokens(aiUsage.promptTokens) }}</span>
                <span>输出 {{ formatTokens(aiUsage.completionTokens) }}</span>
                <span>请求 {{ formatTokens(aiUsage.requestCount) }} 次</span>
              </div>
              <div class="usage-meta">
                <span>当前模型 {{ aiModelLabel }}：{{ modelUsageLabel(aiModel) }}</span>
              </div>
              <p v-if="aiLive" class="usage-live">
                {{ aiLive.model }} 正在生成：{{ aiLive.usage ? '本次 API 累计' : '本次输出约' }} {{ formatTokens(aiLiveTokens) }} Token。
                {{ aiLive.usage ? '已收到 API 实时用量。' : '流式输出估算，输入与总用量将在完成后按 API usage 校准。' }}
              </p>
              <p v-else class="usage-note">按 API 返回的 usage 在本机累计，随月份自动归零；不是账户余额或剩余额度。</p>
            </div>

            <p class="hint">
              密钥仅保存在本机系统加密存储中，不随素材备份或迁移包导出。首帧分析不等同于完整视频理解，调用可能产生费用。
              <span v-if="aiIsTimiai">当前使用 TIMI AI（司内），请连接办公网络，并填写 <a class="ai-link" href="https://timiai.woa.com/accessKey" target="_blank" rel="noreferrer">TIMI AI 控制台</a> 创建的 Key；模型权限由所属应用组决定。切换渠道后需重新选择模型，可点击「刷新模型」获取应用组已授权的文本模型。</span>
              <span v-else-if="aiIsTokenLink">当前使用司内 TokenLink 网关，请连接办公网络，并填写 TokenLink 平台创建的 Key；它与普通混元 API Key 不通用。</span>
              <span v-else>
                当前使用普通混元 API（TokenHub），请填写 TokenHub 创建的 Key。
                <a class="ai-link" href="https://console.cloud.tencent.com/hunyuan/start" target="_blank" rel="noreferrer">开通服务并创建 API Key</a>
              </span>
            </p>
            <p v-if="!aiSupported" class="hint">混元配置目前仅在 Muse 桌面版中可用。</p>
          </div>
          <div class="actions-foot">
            <button v-if="aiHasKey" class="btn ghost" :disabled="aiSaving || aiTesting" @click="clearHunyuanKey">清除密钥</button>
            <button class="btn ghost" :disabled="!aiSupported || aiSaving || aiTesting" @click="testHunyuan">
              {{ aiTesting ? '测试中…' : '测试连接' }}
            </button>
            <button class="btn solid" :disabled="!aiSupported || aiSaving || aiTesting" @click="persistHunyuan(false)">
              {{ aiSaving ? '保存中…' : '保存配置' }}
            </button>
          </div>
          <p v-if="aiMessage" class="message" :class="{ success: aiMessageSuccess }">{{ aiMessage }}</p>
        </section>

        <div class="settings-side">
        <section class="card card-appearance">
          <div class="card-head">
            <h2>外观</h2>
            <span class="section-meta">界面显示</span>
          </div>
          <div class="card-content">
            <p class="desc">选择更适合当前环境的界面模式。</p>
            <div class="theme-row" role="group" aria-label="界面主题">
              <button
                v-for="mode in [
                  { key: THEMES.LIGHT, label: '☀ 浅色' },
                  { key: THEMES.DARK, label: '☾ 深色' }
                ]"
                :key="mode.key"
                class="btn theme-btn"
                :class="{ active: currentTheme === mode.key }"
                :aria-pressed="currentTheme === mode.key"
                @click="setThemeMode(mode.key, $event)"
              >
                {{ mode.label }}
              </button>
            </div>
          </div>
        </section>

        <section class="card card-storage">
          <div class="card-head">
            <h2>本地资产目录</h2>
            <span class="section-meta">文件存储</span>
          </div>
          <div class="card-content">
            <p class="desc">媒体文件保存在 <code>images/</code> 与 <code>videos/</code> 子目录中。</p>
            <label class="field">
              <span class="field-label">资产目录路径</span>
              <div class="path-row">
                <input
                  v-model="assetDir"
                  type="text"
                  class="input"
                  :placeholder="isPackagedElectron ? '使用「浏览…」选择本地资产目录' : '例如：assets（浏览器环境请使用「浏览…」选择）'"
                  :disabled="isPackagedElectron"
                  @change="saveAssetDir"
                />
                <button class="btn" :disabled="selecting" @click="browseFolder">
                  {{ selecting ? '选择中…' : '浏览…' }}
                </button>
              </div>
            </label>
            <p class="hint">
              默认目录为 <code>G:\MuseLibrary</code>。卸载或重装不会删除素材；重新指定此目录即可从
              <code>muse-library.json</code> 快照恢复。
            </p>
          </div>
          <div class="actions-foot">
            <button class="btn ghost" @click="resetAssetDir">恢复默认</button>
            <button class="btn solid" @click="saveAssetDir">保存</button>
          </div>
          <p v-if="message" class="message" :class="{ success: saved }">{{ message }}</p>
        </section>

        <section class="card card-migration">
          <div class="card-head">
            <h2>备份与迁移</h2>
            <div v-if="migrationOperation === 'export'" class="migration-head-progress">
              <div
                class="migration-track"
                role="progressbar"
                aria-label="迁移包打包进度"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="migrationProgress.percent"
              >
                <div class="migration-fill" :style="{ width: `${migrationProgress.percent}%` }"></div>
              </div>
              <span class="migration-percent">{{ migrationProgress.percent }}%</span>
            </div>
            <span v-else class="section-meta">ZIP 迁移包</span>
          </div>
          <div class="card-content">
            <p class="desc">将数据库和本地媒体打包，迁移到另一台电脑。</p>
            <div class="migration-actions">
              <label class="btn ghost import-label" :class="{ disabled: migrating }">
                <input ref="importInput" type="file" accept=".zip,application/zip" :disabled="migrating" @change="onImportFile" />
                <span class="label-text">{{ migrationOperation === 'import' ? '恢复中…' : '导入迁移包' }}</span>
              </label>
              <button class="btn solid" :disabled="migrating" @click="exportMigration">
                {{ migrationOperation === 'export' ? '打包中…' : '导出迁移包' }}
              </button>
            </div>
            <p v-if="migrationOperation === 'export'" class="migration-stage">{{ migrationProgress.message }}</p>
            <p class="hint">导入会覆盖当前库数据，请提前备份。</p>
          </div>
        </section>
        </div>
        </div>

        <section class="card card-about">
          <div class="card-head">
            <h2>关于 Muse</h2>
            <span class="section-meta">v{{ packageInfo.version }}</span>
          </div>
          <div class="about-content">
            <div class="about-main">
              <div class="about-identity">
                <a
                  class="about-icon-link"
                  href="https://github.com/Pecojamm/muse-creative-library"
                  target="_blank"
                  rel="noreferrer"
                  aria-label="在 GitHub 打开 Muse 创意素材库仓库"
                >
                  <img class="about-icon" src="/assets/muse-icon.svg" alt="Muse" />
                </a>
                <div>
                  <a
                    class="about-title-link"
                    href="https://github.com/Pecojamm/muse-creative-library"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <h3>Muse 创意素材库</h3>
                  </a>
                  <p>收集灵感，理解内容，快速找到每一份创意。</p>
                </div>
              </div>
              <p class="about-description">
                本地优先的桌面创意素材库，支持 AI 标签建议、多维筛选、本地资产管理与备份恢复。素材与标签数据保存在本机。
              </p>
              <div class="about-updates">
                <div class="about-update-copy">
                  <span class="update-title">软件更新</span>
                  <p>{{ updateState.message || '每次启动自动检查 GitHub 新版本；Windows 支持软件内下载、自动重启更新。' }}</p>
                  <div class="update-preference-row">
                    <label for="update-reminder">新版本提醒</label>
                    <select
                      id="update-reminder"
                      class="input update-preference-select"
                      :value="updateReminderMode"
                      :disabled="!updateState.supported || updateBusy || !updateReminderAvailable"
                      @change="handleUpdateReminder"
                    >
                      <option value="normal">每次启动提醒</option>
                      <option value="skip">跳过当前版本</option>
                      <option value="later">7 天后再提醒</option>
                    </select>
                  </div>
                  <p class="update-preference-hint">{{ updateReminderHint }}</p>
                </div>
                <button class="btn" :disabled="!updateState.supported || updateBusy" @click="updateButtonAction">
                  {{ updateButtonLabel }}
                </button>
              </div>
            </div>
            <dl class="about-meta">
              <div>
                <dt>制作者</dt>
                <dd>PecoXu</dd>
              </div>
              <div class="about-tech">
                <dt>技术支持</dt>
                <dd>
                  <span class="meta-inline">
                    <svg class="brand-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 0a1 1 0 0 1 0 24 1 1 0 0 1 0-24m1.65 1.12c.533.097 1.023.233 1.41.404 6.086 2.686 7.398 9.217 1.603 14.341a3.782 3.782 0 0 1-6.126-1.75 3.66 3.66 0 0 1-.095-1.622c-1.934.6-3.295 2.305-3.524 4.45-.204 1.912.324 4.044 2.056 5.634A11 11 0 1 0 13.65 1.12M2.748 6.21A11 11 0 0 0 8.9 22.55c-5.377-4.022-6.06-8.4-2.43-13.87a2.234 2.234 0 1 0-3.722-2.47m10.157-5.172c4.408 1.33 3.61 5.41 2.447 6.924-.86 1.117-2.922 1.46-3.708 2.238a4.18 4.18 0 0 0-1.212 2.292A5.3 5.3 0 0 1 12 12.258a5.672 5.672 0 0 0 1.404-11.169 11 11 0 0 0-.5-.052" />
                    </svg>
                    <span>腾讯混元</span>
                  </span>
                </dd>
              </div>
              <div class="about-model">
                <dt>当前 AI 模型</dt>
                <dd>
                  <span class="about-model-inline">
                    <ModelBrandIcon :brand="aiModelIcon.brand" :size="18" />
                    <span>{{ aiModelLabel }}</span>
                  </span>
                </dd>
              </div>
              <div class="about-repository">
                <dt>GitHub 仓库</dt>
                <dd>
                  <a
                    class="repository-link"
                    href="https://github.com/Pecojamm/muse-creative-library"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <svg class="github-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2.23c-3.22.7-3.9-1.37-3.9-1.37-.52-1.34-1.28-1.7-1.28-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.57-.29-5.27-1.29-5.27-5.72 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a10.98 10.98 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.44-2.71 5.42-5.29 5.71.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .7Z" />
                    </svg>
                    <span>Pecojamm / muse-creative-library</span>
                    <span class="external-mark" aria-hidden="true">↗</span>
                  </a>
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<style scoped>
.settings {
  flex: 1;
  height: auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
}
.topbar {
  min-height: 72px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3) var(--pad-content);
  border-bottom: 1px solid var(--border);
  flex: none;
  background: var(--bg);
}
.header-copy {
  min-width: 0;
}
.header-copy h1 {
  margin: 0;
  font-size: var(--fs-title);
  line-height: var(--lh-title);
  font-weight: 650;
  letter-spacing: 0.02em;
}
.header-copy p {
  margin: var(--space-1) 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.btn {
  min-width: 0;
  height: var(--control-height);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: var(--radius-control);
  padding: 0 var(--space-4);
  font-size: var(--fs-meta);
  line-height: 1;
  white-space: nowrap;
  color: var(--text-primary);
  cursor: pointer;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}
.btn:hover:not(:disabled):not(.disabled) {
  border-color: var(--text-secondary);
}
.btn.solid {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.btn.solid:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
.btn:disabled,
.btn.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.back-btn {
  flex: none;
}
.settings-body {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: var(--space-6) var(--pad-content) 40px;
}
.settings-layout {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.settings-primary {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(320px, 1fr);
  align-items: stretch;
  gap: var(--space-4);
}
.card-ai {
  height: fit-content;
}
.settings-side {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-4);
}
.settings-side .card {
  flex: none;
}
.card {
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
}
.card-about {
  width: 100%;
}
.card-head {
  min-height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 20px;
  border-bottom: 1px solid var(--border);
}
.card-head h2 {
  margin: 0;
  font-size: var(--fs-card-title);
  font-weight: 600;
  line-height: var(--lh-title);
  color: var(--text-primary);
}
.card-head p {
  margin: var(--space-1) 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.section-meta {
  flex: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.status-badge {
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--text-primary);
  background: var(--bg);
  font-size: 11px;
  line-height: 1.4;
}
.status-badge.muted {
  color: var(--text-secondary);
}
.card-content,
.about-content {
  padding: 20px;
}
.card-content {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.settings-side .card-head {
  min-height: 48px;
  padding: var(--space-3) var(--space-4);
}
.settings-side .card-content {
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
}
.settings-side .card-content > *,
.card-ai .card-content > * {
  flex: none;
}
.settings-side .theme-row,
.settings-side .migration-actions,
.settings-side .hint {
  margin-top: 0;
}
.settings-side .field {
  margin-top: 0;
}
.settings-side .actions-foot {
  padding: var(--space-3) var(--space-4);
}
.card-ai .card-content {
  padding: var(--space-4) 20px;
}
.actions-foot {
  margin-top: auto;
}
.desc {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
}
.desc code,
.hint code {
  padding: 1px 4px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text-primary);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin-top: var(--space-4);
}
.field {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: var(--space-4);
}
.form-grid .field {
  margin-top: 0;
}
.field-wide {
  grid-column: 1 / -1;
}
.field-label {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-weight: 500;
}
.input {
  width: 100%;
  min-width: 0;
  height: 38px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 0 var(--space-3);
  background: var(--bg);
  color: var(--text-primary);
  font-size: var(--fs-body);
  outline: none;
  text-overflow: ellipsis;
  transition: border-color var(--transition);
}
.input:focus {
  border-color: var(--text-secondary);
}
.input:disabled {
  color: var(--text-secondary);
  cursor: not-allowed;
}
.path-row {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.path-row .input {
  flex: 1;
}
.path-row .btn {
  flex: none;
}
.model-row {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.model-row .input {
  flex: 1;
}
.model-row .model-refresh {
  flex: none;
  height: 38px;
}
.theme-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
  margin-top: var(--space-4);
}
.theme-btn.active {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.hint {
  margin: var(--space-3) 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
  overflow-wrap: anywhere;
}
.actions-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-3) 20px;
  border-top: 1px solid var(--border);
}
.message {
  margin: 0;
  padding: 0 20px var(--space-4);
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  overflow-wrap: anywhere;
}
.message.success {
  color: var(--text-primary);
}
.ai-link {
  color: var(--text-primary);
  text-underline-offset: 3px;
  overflow-wrap: anywhere;
}
.usage-panel {
  margin-top: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.usage-head,
.usage-numbers,
.usage-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.usage-head {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.usage-reset {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.usage-reset:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.usage-numbers {
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.usage-numbers strong {
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.usage-numbers strong span {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-weight: 400;
}
.usage-track {
  height: 6px;
  margin: var(--space-3) 0;
  overflow: hidden;
  border-radius: 999px;
  background: var(--border);
}
.usage-fill {
  height: 100%;
  min-width: 0;
  border-radius: inherit;
  background: var(--text-primary);
  transition: width 180ms ease-out;
}
.usage-fill.live {
  opacity: 0.55;
  animation: usage-pulse 1.2s ease-in-out infinite alternate;
}
.usage-meta {
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: var(--space-1) var(--space-4);
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.usage-live,
.usage-note {
  margin: var(--space-3) 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.usage-live {
  color: var(--text-primary);
}
@keyframes usage-pulse {
  from { opacity: 0.35; }
  to { opacity: 0.75; }
}
.migration-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-4);
}
.migration-head-progress {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 104px;
}
.migration-track {
  width: 88px;
  height: 5px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--border);
}
.migration-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--text-primary);
  transition: width 180ms ease-out;
}
.migration-percent {
  min-width: 32px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.migration-stage {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.import-label {
  position: relative;
  overflow: hidden;
}
.import-label input {
  position: absolute;
  inset: 0;
  width: 100%;
  opacity: 0;
  cursor: pointer;
}
.about-updates {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border);
}
.about-update-copy {
  flex: 1 1 220px;
  min-width: 0;
}
.update-title {
  color: var(--text-primary);
  font-size: var(--fs-meta);
  font-weight: 600;
}
.about-update-copy p {
  margin: var(--space-1) 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.update-preference-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
}
.update-preference-row label {
  flex: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.update-preference-select {
  width: auto;
  min-width: 144px;
  height: 32px;
  font-size: var(--fs-meta);
}
.about-update-copy .update-preference-hint {
  margin-top: var(--space-2);
}
.about-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-4);
}
.about-identity {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.about-identity > div {
  min-width: 0;
}
.about-icon {
  width: 48px;
  height: 48px;
  flex: none;
  padding: var(--space-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: #FFFFFF;
  object-fit: contain;
  transition: border-color var(--transition);
}
.about-icon-link {
  flex: none;
  display: inline-flex;
  border-radius: var(--radius-control);
}
.about-icon-link:hover .about-icon {
  border-color: var(--text-secondary);
}
.about-title-link {
  display: inline-block;
  max-width: 100%;
  color: var(--text-primary);
  text-decoration: none;
}
.about-title-link:hover h3 {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.about-identity h3 {
  margin: 0 0 var(--space-1);
  color: var(--text-primary);
  font-size: var(--fs-body);
  font-weight: 600;
}
.about-identity p,
.about-description {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.about-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-6);
  align-items: center;
}
.about-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  margin: 0;
  padding: 0 0 0 var(--space-6);
  border-left: 1px solid var(--border);
}
.about-meta div {
  min-width: 0;
}
.about-meta dt {
  margin-bottom: var(--space-1);
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.about-meta dd {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-body);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.repository-link {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  gap: var(--space-2);
  color: var(--text-primary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
  text-decoration: none;
}
.repository-link > span:not(.external-mark) {
  min-width: 0;
  overflow-wrap: anywhere;
}
.repository-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.meta-inline {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.about-model-inline {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.github-icon,
.brand-icon {
  width: 18px;
  height: 18px;
  flex: none;
  fill: currentColor;
}
.external-mark {
  flex: none;
  color: var(--text-secondary);
  text-decoration: none;
}
@media (max-width: 1100px) {
  .settings-layout {
    max-width: 760px;
  }
  .settings-primary {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }
  .settings-side {
    display: contents;
  }
  .card-appearance { order: 1; }
  .card-ai { order: 2; }
  .card-storage { order: 3; }
  .card-migration { order: 4; }
  .about-content {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  .about-meta {
    padding: var(--space-4) 0 0;
    border-left: none;
    border-top: 1px solid var(--border);
  }
}
@media (max-width: 640px) {
  .topbar {
    min-height: 64px;
    padding: var(--space-3) var(--space-4);
  }
  .header-copy p {
    display: none;
  }
  .settings-body {
    padding: var(--space-4) var(--space-4) 32px;
    scrollbar-gutter: auto;
  }
  .card-head,
  .card-content,
  .about-content {
    padding-left: var(--space-4);
    padding-right: var(--space-4);
  }
  .actions-foot {
    padding-left: var(--space-4);
    padding-right: var(--space-4);
  }
  .form-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .field-wide {
    grid-column: auto;
  }
  .card-ai .actions-foot .btn {
    flex: 1 1 120px;
  }
}
@media (max-width: 420px) {
  .topbar {
    gap: var(--space-2);
    padding-left: var(--space-3);
    padding-right: var(--space-3);
  }
  .settings-body {
    padding-left: var(--space-3);
    padding-right: var(--space-3);
  }
  .path-row {
    align-items: stretch;
    flex-direction: column;
  }
  .path-row .btn {
    align-self: flex-end;
  }
  .migration-actions .btn {
    flex: 1 1 120px;
  }
  .about-identity {
    align-items: flex-start;
  }
  .about-meta {
    grid-template-columns: minmax(0, 1fr);
  }
  .about-model {
    grid-column: auto;
  }
}
</style>
