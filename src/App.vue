<script setup>
/**
 * App —— 应用根组件（阶段4）
 * 顶部栏（Logo + 命令面板 + 视图切换 + 已存视图 + 添加/批量入口）+ 当前视图。
 */
import { onMounted, onBeforeUnmount, ref, computed, watch, nextTick, defineAsyncComponent } from 'vue'
import { useLibraryStore } from './stores/libraryStore.js'
import { localBackup } from './services/localBackupService.js'
import { saveSnapshot, restoreFromSnapshot } from './services/librarySnapshotService.js'
import { initUpdateService, destroyUpdateService } from './services/updateService.js'
import UpdateDialogs from './components/UpdateDialogs.vue'
import storage from './services/storageService.js'
import theme, { THEMES } from './services/themeService.js'
import {
  exportItemsToMarkdown,
  downloadMarkdown,
  exportBackupJSON,
  readBackupFile,
  restoreBackup
} from './services/exportService.js'
import { resolveAssetURL } from './services/fileAssetService.js'
import ViewSwitcher from './components/ViewSwitcher.vue'
import SavedViews from './components/SavedViews.vue'
import BatchToolbar from './components/BatchToolbar.vue'

// 非首屏模块按需加载，避免入库向导、详情和设置阻塞首屏解析。
const GalleryView = defineAsyncComponent(() => import('./views/GalleryView.vue'))
const FocusView = defineAsyncComponent(() => import('./components/FocusView.vue'))
const BoardView = defineAsyncComponent(() => import('./components/BoardView.vue'))
const MatrixView = defineAsyncComponent(() => import('./components/MatrixView.vue'))
const TagManagerView = defineAsyncComponent(() => import('./components/TagManagerView.vue'))
const AddWizard = defineAsyncComponent(() => import('./components/AddWizard.vue'))
const CommandPalette = defineAsyncComponent(() => import('./components/CommandPalette.vue'))
const ItemPassport = defineAsyncComponent(() => import('./components/ItemPassport.vue'))
const SettingsView = defineAsyncComponent(() => import('./views/SettingsView.vue'))

const store = useLibraryStore()
const booting = ref(true)
const viewTransitionEnabled = ref(false)
const wizardOpen = ref(false)
// 主界面拖入的待入库视频文件：打开向导时作为 initialFile 传入 AddWizard
const wizardFile = ref(null)
const paletteOpen = ref(false)
const importInput = ref(null)
const importing = ref(false)
const lastBackupAt = ref(localBackup.getLastBackupTime())
const moreOpen = ref(false)
const isDark = ref(false)
const themeChanging = ref(false)
const toast = ref('')
let toastTimer = null

function showToast(text, duration = 5000) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, duration)
}

onMounted(async () => {
  await initUpdateService()
  const [currentTheme] = await Promise.all([theme.initTheme(), store.init()])
  isDark.value = currentTheme === THEMES.DARK ||
    (currentTheme === THEMES.SYSTEM && window.matchMedia('(prefers-color-scheme: dark)').matches)

  // 重装/换机恢复：本地库为空且资产库目录中存在快照时自动恢复（仅桌面版生效）。
  // 配合默认资产库 G:\MuseLibrary，重装后首次启动即自动找回全部素材；
  // 若用户改了自定义路径，在设置页重新指定到旧目录同样触发恢复。
  // 注意：必须用非阻塞 toast 提示，不能用 alert——alert 会冻结渲染进程事件循环，
  // 连带阻塞主进程 ready-to-show 后的资产库初始化和自动快照回写（已踩坑）。
  if (store.items.length === 0) {
    try {
      const restored = await restoreFromSnapshot(store)
      if (restored != null) {
        showToast(`已从资产库快照恢复 ${restored} 条素材`)
      }
    } catch (e) {
      console.warn('资产库快照恢复失败：', e)
    }
  }

  // 用户已正式开始整理自己的素材：不再自动回填演示种子
  booting.value = false
  await nextTick()
  viewTransitionEnabled.value = true

  // 启动每周自动备份检查（首次进入页面时触发）
  localBackup.checkAndRun(store.items, store.collections, () => {
    lastBackupAt.value = localBackup.getLastBackupTime()
  })

  // 全局 Ctrl+K 打开命令面板
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('muse-theme-change', onThemeChange)
})

function onGlobalKeydown(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    paletteOpen.value = true
  }
}

function onThemeChange(event) {
  isDark.value = Boolean(event.detail?.isDark)
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('muse-theme-change', onThemeChange)
  destroyUpdateService()
  clearTimeout(toastTimer)
  clearTimeout(snapshotTimer)
})

// 库数据（素材/标签集合/默认标签配置）每次变化后，防抖 1.5s 自动写入资产库快照，
// 保证 muse-library.json 始终接近最新状态（仅桌面版真实写盘）。
let snapshotTimer = null
watch(
  () => [store.items, store.collections, store.defaultTags],
  () => {
    if (!store.ready) return
    clearTimeout(snapshotTimer)
    snapshotTimer = setTimeout(() => {
      saveSnapshot(store.items, store.collections, store.defaultTags)
    }, 1500)
  },
  { deep: true }
)

function onSearchInput(e) {
  store.setSearchQuery(e.target.value)
}

async function toggleTheme(event) {
  if (themeChanging.value) return
  themeChanging.value = true
  try {
    const next = isDark.value ? THEMES.LIGHT : THEMES.DARK
    await theme.setTheme(next, {
      origin: { x: event?.clientX, y: event?.clientY }
    })
  } catch (error) {
    console.error('主题切换失败：', error)
    showToast('主题切换失败，请重试')
  } finally {
    themeChanging.value = false
  }
}

const currentViewComponent = computed(() => ({
  gallery: GalleryView,
  focus: FocusView,
  board: BoardView,
  matrix: MatrixView,
  tags: TagManagerView,
  settings: SettingsView
}[store.currentView] || GalleryView))

const VIDEO_FILE_EXTS = ['.mp4', '.webm', '.ogg', '.ogv', '.mov', '.m4v', '.avi', '.mkv']

function isVideoFile(file) {
  if (!file) return false
  if (file.type && file.type.startsWith('video/')) return true
  const name = (file.name || '').toLowerCase()
  return VIDEO_FILE_EXTS.some((ext) => name.endsWith(ext))
}

// 全局拖拽悬停反馈：拖文件进入窗口时显示全屏提示层
const isDragOver = ref(false)
let dragDepth = 0

function hasDraggedFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes('Files')
}

function onGlobalDragEnter(event) {
  if (!hasDraggedFiles(event) || wizardOpen.value) return
  dragDepth++
  isDragOver.value = true
}

function onGlobalDragOver(event) {
  if (!hasDraggedFiles(event) || wizardOpen.value) return
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  if (!isDragOver.value) isDragOver.value = true
}

function onGlobalDragLeave(event) {
  if (!hasDraggedFiles(event)) return
  dragDepth = Math.max(0, dragDepth - 1)
  // relatedTarget 为空说明已拖出窗口；计数兜底防止子元素间移动造成闪烁
  if (dragDepth === 0 || !event.relatedTarget) {
    dragDepth = 0
    isDragOver.value = false
  }
}

// 视频拖入主界面任意位置：自动打开入库向导并把文件带进去；
// 向导已打开时不拦截，交由向导内封面区自身的拖放逻辑处理。
function onGlobalDrop(event) {
  dragDepth = 0
  isDragOver.value = false
  if (wizardOpen.value) return
  const files = Array.from(event.dataTransfer?.files || [])
  if (!files.length) return
  const videoFile = files.find(isVideoFile)
  if (!videoFile) {
    showToast('仅支持拖入视频文件进行入库')
    return
  }
  wizardFile.value = videoFile
  wizardOpen.value = true
}

function closeWizard() {
  wizardOpen.value = false
  wizardFile.value = null
}

function onWizardSaved() {
  closeWizard()
}

function exportMarkdown() {
  const md = exportItemsToMarkdown(store.filtered, store.criteria)
  const date = new Date().toISOString().slice(0, 10)
  downloadMarkdown(md, `muse-export-${date}.md`)
}

function exportJSON() {
  exportBackupJSON(store.items, store.collections, store.defaultTags)
}

function triggerAutoBackup() {
  localBackup.forceRun(store.items, store.collections, () => {
    lastBackupAt.value = localBackup.getLastBackupTime()
    alert('已生成自动备份文件')
  })
}

async function onImportFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  importing.value = true
  try {
    const { items, collections, defaultTags } = await readBackupFile(file)
    if (items.length === 0 && Object.keys(collections).length === 0) {
      alert('备份文件为空或格式不正确')
      return
    }

    // 检查本地文件资产是否存在
    const missingAssets = []
    for (const item of items) {
      const lp = item.content?.localPath
      if (lp && lp.startsWith('assets/')) {
        const url = await resolveAssetURL(lp).catch(() => '')
        if (!url) missingAssets.push(lp)
      }
    }
    let confirmed = true
    if (missingAssets.length > 0) {
      confirmed = confirm(
        `检测到 ${missingAssets.length} 个本地媒体文件在 assets/ 目录中不存在，这些素材可能无法预览。\n\n是否仍要继续恢复？（建议先把原 assets 文件夹一并复制到当前项目目录后再恢复）`
      )
    }
    if (!confirmed) return

    confirmed = confirm(
      `即将恢复 ${items.length} 条素材。恢复会覆盖当前库中的所有数据，是否继续？`
    )
    if (!confirmed) return
    await restoreBackup(items, collections, storage, store, defaultTags)
    alert(`恢复完成，共导入 ${items.length} 条素材`)
  } catch (e) {
    alert(e.message || '导入失败')
  } finally {
    importing.value = false
    if (importInput.value) importInput.value.value = ''
  }
}
</script>

<template>
  <div
    class="app"
    @dragenter.prevent="onGlobalDragEnter"
    @dragover.prevent="onGlobalDragOver"
    @dragleave="onGlobalDragLeave"
    @drop.prevent="onGlobalDrop"
  >
    <header class="topbar">
      <img class="brand-icon" src="/assets/muse-icon.svg" alt="Muse" />
      <div class="search-wrap">
        <span class="search-icon">⌕</span>
        <input
          :value="store.searchQuery"
          class="search-input"
          type="text"
          :placeholder="store.currentView === 'tags' ? '搜索标签，多个标签用分号分隔…' : '搜索素材标题、标签、来源，多个标签用分号分隔…'"
          @input="onSearchInput"
        />
        <button
          v-if="store.searchQuery"
          class="search-clear"
          title="清除搜索"
          @click="store.clearSearch()"
        >✕</button>
      </div>
      <div class="topbar-mid">
        <ViewSwitcher />
        <SavedViews />
      </div>
      <div class="actions">
        <button
          class="btn ghost icon-btn theme-toggle"
          :title="isDark ? '切换到浅色' : '切换到深色'"
          :aria-label="isDark ? '切换到浅色' : '切换到深色'"
          @click="toggleTheme"
          :disabled="themeChanging"
        >
          {{ isDark ? '☾' : '☀' }}
        </button>
        <button class="btn ghost icon-btn" @click="store.currentView = 'settings'" :disabled="importing" title="设置">⚙</button>
        <button class="btn ghost wide-only" @click="exportMarkdown" :disabled="importing" title="导出 Markdown 文档">导出 Markdown</button>
        <button class="btn ghost wide-only" @click="exportJSON" :disabled="importing" title="导出 JSON 备份">备份 JSON</button>
        <button class="btn ghost mid-only" @click="triggerAutoBackup" :disabled="importing" title="上次自动备份：{{ lastBackupAt }}">立即备份</button>
        <label class="btn ghost import-label" :class="{ disabled: importing }" title="恢复 JSON">
          <input ref="importInput" type="file" accept="application/json,.json" @change="onImportFile" />
          <span class="label-text">{{ importing ? '恢复中…' : '恢复 JSON' }}</span>
        </label>
        <button
          class="btn ghost"
          :class="{ active: store.batchMode }"
          @click="store.batchMode = !store.batchMode"
          :disabled="importing"
        >
          {{ store.batchMode ? '退出批量' : '批量管理' }}
        </button>
        <button class="btn ghost" @click="wizardOpen = true" :disabled="importing">+ 添加素材</button>
        <div class="more-menu" :class="{ open: moreOpen }">
          <button class="btn ghost more-toggle" title="更多操作" @click="moreOpen = !moreOpen">⋮</button>
          <Transition name="dropdown-pop">
            <div v-if="moreOpen" class="more-dropdown" @click="moreOpen = false">
              <button class="btn ghost" @click="exportMarkdown" :disabled="importing">导出 Markdown</button>
              <button class="btn ghost" @click="exportJSON" :disabled="importing">备份 JSON</button>
              <button class="btn ghost" @click="triggerAutoBackup" :disabled="importing">立即备份</button>
              <button class="btn ghost" @click="store.currentView = 'settings'" :disabled="importing">设置</button>
            </div>
          </Transition>
        </div>
      </div>
    </header>

    <Transition name="batch-slide">
      <BatchToolbar v-if="store.batchMode" />
    </Transition>

    <div v-if="booting" class="booting" aria-label="正在加载素材库" aria-busy="true">
      <div class="boot-result"></div>
      <div class="boot-main">
        <div class="boot-sidebar"></div>
        <div class="boot-grid">
          <div v-for="i in 10" :key="i" class="boot-card"></div>
        </div>
      </div>
    </div>
    <Transition
      v-else
      name="view-fade"
      mode="out-in"
      :css="viewTransitionEnabled"
      :duration="viewTransitionEnabled ? 220 : 0"
    >
      <component :is="currentViewComponent" :key="store.currentView" />
    </Transition>

    <!-- 弹层 Transition 必须放在条件卸载之外，关闭时才有完整的退出动画。 -->
    <Transition name="wiz-fade">
      <AddWizard v-if="wizardOpen" :initial-file="wizardFile" @close="closeWizard" @saved="onWizardSaved" />
    </Transition>

    <Transition name="palette-fade">
      <CommandPalette v-if="paletteOpen" @close="paletteOpen = false" @open-wizard="wizardOpen = true" />
    </Transition>
    <Transition name="pp-fade" :duration="260">
      <ItemPassport
        v-if="store.activePassportItem"
        :item="store.activePassportItem"
        @close="store.closePassport"
        @saved="store.activePassportItem = $event"
      />
    </Transition>

    <UpdateDialogs />

    <!-- 全局轻提示（非阻塞，自动消失） -->
    <Transition name="toast-fade">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </Transition>

    <!-- 拖入文件悬停提示层：松手即可入库视频 -->
    <Transition name="dropzone-fade">
      <div v-if="isDragOver" class="dropzone-overlay">
        <div class="dropzone-box">
          <div class="dropzone-icon">⬇</div>
          <div class="dropzone-title">松手将视频加入素材库</div>
          <div class="dropzone-sub">支持 MP4 / WebM / MOV 等常见视频格式</div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.topbar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 0 var(--pad-content);
  height: 56px;
  min-width: 0;
  border-bottom: 1px solid var(--border);
  flex: none;
}
.brand-icon {
  width: 28px;
  height: 28px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #FFFFFF;
  object-fit: contain;
  flex: none;
}
.search-wrap {
  flex: 1;
  max-width: 320px;
  min-width: 0;
  height: var(--control-height);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 0 var(--space-3);
  background: var(--surface);
  transition: border-color var(--transition);
}
.search-wrap:focus-within {
  border-color: var(--text-secondary);
}
.search-icon {
  font-size: 16px;
  color: var(--text-secondary);
  flex: none;
}
.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  font-size: var(--fs-body);
  color: var(--text-primary);
  outline: none;
}
.search-input::placeholder {
  color: var(--text-secondary);
}
.search-clear {
  flex: none;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--bg);
  color: var(--text-secondary);
  font-size: 10px;
  cursor: pointer;
}
.search-clear:hover {
  border-color: var(--text-secondary);
  color: var(--text-primary);
}
.topbar-mid {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  flex: 1;
  min-width: 0;
  overflow: hidden;
}
.actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  min-width: 0;
}
.more-menu {
  position: relative;
  display: none;
}
.more-toggle {
  width: var(--control-height);
  padding: 0;
  justify-content: center;
}
.more-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
  min-width: 160px;
  z-index: 100;
}
.more-dropdown .btn {
  justify-content: flex-start;
  width: 100%;
}
.btn {
  height: var(--control-height);
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: var(--radius-control);
  padding: 0 var(--space-3);
  font-size: var(--fs-meta);
  color: var(--text-primary);
  cursor: pointer;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
  flex: none;
  min-width: 0;
}
.btn.ghost:hover,
.btn.ghost.active {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.btn:disabled,
.btn.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.icon-btn {
  padding: 0;
  width: var(--control-height);
  justify-content: center;
  font-size: 18px;
}
.import-label {
  position: relative;
  overflow: hidden;
}
.import-label input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.label-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.booting {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: var(--text-secondary);
}
.boot-result {
  height: 48px;
  flex: none;
  border-bottom: 1px solid var(--border);
}
.boot-main {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 280px 1fr;
  overflow: hidden;
}
.boot-sidebar {
  border-right: 1px solid var(--border);
}
.boot-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: start;
  gap: var(--space-4);
  padding: 1vh 1vw;
}
.boot-card {
  height: 240px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.boot-card:nth-child(3n + 2) {
  height: 300px;
}
.boot-card:nth-child(3n) {
  height: 200px;
}
@media (max-width: 1024px) {
  .boot-main {
    grid-template-columns: 1fr;
  }
  .boot-sidebar {
    display: none;
  }
  .boot-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 768px) {
  .boot-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--accent);
  color: var(--bg);
  border-radius: var(--radius-control);
  padding: 10px 20px;
  font-size: var(--fs-meta);
  z-index: 999;
  pointer-events: none;
  box-shadow: var(--shadow-hover);
}

/* 4K 大屏：保持原样，按钮平铺 */
@media (min-width: 1440px) {
  .topbar {
    gap: var(--space-4);
  }
}

/* 中等屏幕：收起部分文字按钮到更多菜单 */
@media (max-width: 1280px) {
  .wide-only {
    display: none;
  }
  .more-menu {
    display: block;
  }
}

/* iPad / 小平板 */
@media (max-width: 1024px) {
  .topbar {
    padding: 0 var(--space-4);
  }
  .topbar-mid {
    gap: var(--space-3);
  }
  .search-wrap {
    max-width: 220px;
  }
}

/* 手机 */
@media (max-width: 768px) {
  .topbar {
    height: 48px;
    padding: 0 var(--space-3);
    gap: var(--space-2);
  }
  .search-wrap {
    max-width: none;
    flex: 1;
  }
  .search-input::placeholder {
    font-size: var(--fs-meta);
  }
  .topbar-mid {
    display: none;
  }
  .mid-only {
    display: none;
  }
  .actions .btn:not(.more-toggle):not(:last-child) {
    padding: 0 var(--space-2);
  }
  .actions .btn:nth-last-child(2) {
    display: none;
  }
}

/* 视图切换过渡：淡入淡出 + 轻微上浮，避免生硬跳变（150-200ms ease-out） */
.view-fade-enter-active {
  transition: opacity var(--transition), transform var(--transition);
}
.view-fade-leave-active {
  transition: opacity var(--transition);
}
.view-fade-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.view-fade-leave-to {
  opacity: 0;
}

/* 轻提示：底部浮入浮出 */
.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: opacity var(--transition), transform var(--transition);
}
.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

/* 更多菜单与批量栏共用统一的进入/退出节奏。 */
.dropdown-pop-enter-active,
.dropdown-pop-leave-active {
  transition: opacity var(--motion-fast) var(--ease-standard), transform var(--motion-fast) var(--ease-standard);
  transform-origin: top right;
}
.dropdown-pop-enter-from,
.dropdown-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
.batch-slide-enter-active,
.batch-slide-leave-active {
  transition: opacity var(--transition), transform var(--transition);
}
.batch-slide-enter-from,
.batch-slide-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

/* 拖入文件悬停提示层：全屏遮罩 + 中央虚线框，黑白灰极简 */
.dropzone-overlay {
  position: fixed;
  inset: 0;
  z-index: 998;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--overlay-strong);
  pointer-events: none;
}
.dropzone-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  padding: 40px 64px;
  border: 2px dashed var(--text-secondary);
  border-radius: var(--radius-card);
  background: var(--bg);
}
.dropzone-icon {
  font-size: 40px;
  line-height: 1;
  color: var(--text-primary);
}
.dropzone-title {
  font-size: var(--fs-title);
  font-weight: 600;
  color: var(--text-primary);
}
.dropzone-sub {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.dropzone-fade-enter-active,
.dropzone-fade-leave-active {
  transition: opacity var(--transition);
}
.dropzone-fade-enter-from,
.dropzone-fade-leave-to {
  opacity: 0;
}
</style>
