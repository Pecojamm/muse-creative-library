<script setup>
/**
 * GalleryView —— 画廊主视图（阶段2+4）
 * 布局契约：
 *   - 4K/大屏：顶栏高度固定，左侧筛选栏宽度固定 280px，中心内容区自适应。
 *   - 中屏/iPad/手机：左侧栏收起为抽屉，避免挤压内容区，保证素材网格可用。
 * 内容区内的瀑布流网格会根据实际可用宽度自动计算列数并重排。
 */
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { setSetting } from '../services/settingsService.js'
import FilterSidebar from '../components/FilterSidebar.vue'
import MasonryGrid from '../components/MasonryGrid.vue'

const store = useLibraryStore()
const sidebarOpen = ref(false)

const filtered = computed(() => store.filtered)
const summary = computed(() => store.summary)

/* ------------------------------ 画廊缩放 ------------------------------ */
// zoom = 百分比（40%～250%，步进 10%）：越大卡片越大、列数越少；越小一屏容纳越多素材。
// 通过映射瀑布流的 minColWidth / maxColumns 实现，位置与数量随容器宽度自适应重排。
const ZOOM_MIN = 40
const ZOOM_MAX = 250
const ZOOM_STEP = 10
const ZOOM_DEFAULT = 100
const zoom = ref(store.galleryZoom || ZOOM_DEFAULT)

// 基准列宽 180px / 基准最大 5 列，随缩放等比换算
const gridMinColWidth = computed(() => Math.max(60, Math.round((180 * zoom.value) / 100)))
const gridMaxColumns = computed(() => Math.max(2, Math.round((5 * 100) / zoom.value)))

function setZoom(v) {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v))
  zoom.value = Math.round(clamped / ZOOM_STEP) * ZOOM_STEP
  store.galleryZoom = zoom.value
}
function persistZoom() {
  setSetting('galleryZoom', zoom.value).catch(() => {})
}
function resetZoom() {
  setZoom(ZOOM_DEFAULT)
  persistZoom()
}

/* 自定义滑块（自绘轨道，尺寸完全可控，与整体极简风格一致） */
const trackRef = ref(null)
const zoomPct = computed(() => ((zoom.value - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 100)
let zoomDragging = false

function zoomFromClientX(clientX) {
  const el = trackRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  setZoom(ZOOM_MIN + ratio * (ZOOM_MAX - ZOOM_MIN))
}
function onTrackPointerDown(e) {
  zoomDragging = true
  e.currentTarget.setPointerCapture?.(e.pointerId)
  zoomFromClientX(e.clientX)
}
function onTrackPointerMove(e) {
  if (zoomDragging) zoomFromClientX(e.clientX)
}
function onTrackPointerUp() {
  if (!zoomDragging) return
  zoomDragging = false
  persistZoom()
}

// Ctrl + 滚轮在内容区上直接缩放（需要 passive:false 才能拦截浏览器原生缩放）
const contentRef = ref(null)
function onContentWheel(e) {
  if (!e.ctrlKey) return
  e.preventDefault()
  setZoom(zoom.value + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP))
  persistZoom()
}

onMounted(() => {
  contentRef.value?.addEventListener('wheel', onContentWheel, { passive: false })
})
onBeforeUnmount(() => {
  contentRef.value?.removeEventListener('wheel', onContentWheel)
})
</script>

<template>
  <div class="gallery">
    <!-- 结果计数（§1.4-A） -->
    <div class="result-count">
      <button class="filter-toggle" @click="sidebarOpen = !sidebarOpen">
        {{ sidebarOpen ? '收起筛选' : '筛选' }}
      </button>
      <span class="count-text">
        共 <strong>{{ summary.total }}</strong> 条
        <span v-if="summary.usedConditions"> · 已用 {{ summary.usedConditions }} 个筛选条件</span>
        <span v-else class="muted"> · 未筛选</span>
      </span>
      <span class="right-cluster">
        <span v-if="store.searchQuery" class="search-chip">
          搜索：{{ store.searchQuery }}
          <button class="chip-clear" title="清除搜索" @click="store.clearSearch()">✕</button>
        </span>
        <span class="zoom-ctrl" title="缩放素材网格（也可按住 Ctrl 滚动鼠标滚轮）">
          <span
            ref="trackRef"
            class="zoom-track"
            role="slider"
            :aria-valuenow="zoom"
            :aria-valuemin="40"
            :aria-valuemax="250"
            @pointerdown="onTrackPointerDown"
            @pointermove="onTrackPointerMove"
            @pointerup="onTrackPointerUp"
            @pointercancel="onTrackPointerUp"
          >
            <span class="zoom-fill" :style="{ width: zoomPct + '%' }"></span>
            <span class="zoom-thumb" :style="{ left: zoomPct + '%' }"></span>
          </span>
          <button class="zoom-value" title="恢复默认 100%" @click="resetZoom">{{ zoom }}%</button>
        </span>
      </span>
    </div>

    <div class="main" :class="{ 'sidebar-open': sidebarOpen }">
      <div class="sidebar-wrap">
        <FilterSidebar />
      </div>
      <Transition name="sidebar-mask-fade">
        <div v-if="sidebarOpen" class="sidebar-mask" @click="sidebarOpen = false"></div>
      </Transition>

      <section ref="contentRef" class="content">
        <MasonryGrid
          v-if="filtered.length"
          key="grid"
          :items="filtered"
          :min-col-width="gridMinColWidth"
          :max-columns="gridMaxColumns"
          @open="store.openPassport"
        />

        <!-- 空态引导（§1.4-C） -->
        <div v-else key="empty" class="empty">
          <p class="empty-title">没有同时满足这些条件的素材</p>
          <p class="empty-sub">试试移除部分筛选条件，或换一个组合。</p>
          <button class="empty-btn" @click="store.clearAll()">清空全部筛选条件</button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.gallery {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 56px);
  min-height: 0;
  min-width: 0;
}
.result-count {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 12px var(--pad-content);
  font-size: var(--fs-body);
  color: var(--text-primary);
  border-bottom: 1px solid var(--border);
}
.result-count .muted {
  color: var(--text-secondary);
}
.filter-toggle {
  display: none;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 var(--space-3);
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: var(--radius-control);
  font-size: var(--fs-meta);
  color: var(--text-primary);
  cursor: pointer;
}
.count-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.right-cluster {
  margin-left: auto;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
}
.search-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  font-size: var(--fs-meta);
  color: var(--text-primary);
}
.zoom-ctrl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  opacity: 0.75;
  transition: opacity var(--motion-fast) var(--ease-standard);
}
.zoom-ctrl:hover {
  opacity: 1;
}
/* 自绘细滑块：96px 短轨道、2px 线、10px 圆点，与整体极简黑白灰语言一致 */
.zoom-track {
  position: relative;
  flex: none;
  width: 96px;
  height: 14px;
  cursor: pointer;
  touch-action: none;
}
.zoom-track::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 2px;
  margin-top: -1px;
  border-radius: 1px;
  background: var(--border);
}
.zoom-fill {
  position: absolute;
  left: 0;
  top: 50%;
  height: 2px;
  margin-top: -1px;
  border-radius: 1px;
  background: var(--text-primary);
  transition: width var(--motion-fast) var(--ease-standard);
}
.zoom-thumb {
  position: absolute;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--text-primary);
  transform: translate(-50%, -50%);
  transition: left var(--motion-fast) var(--ease-standard), width var(--motion-fast) var(--ease-standard), height var(--motion-fast) var(--ease-standard);
}
.zoom-track:active .zoom-fill,
.zoom-track:active .zoom-thumb {
  transition: none;
}
.zoom-track:hover .zoom-thumb {
  width: 12px;
  height: 12px;
}
.zoom-value {
  border: none;
  background: none;
  padding: 0;
  font-size: 11px;
  line-height: 1;
  color: var(--text-secondary);
  min-width: 30px;
  text-align: right;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.zoom-value:hover {
  color: var(--text-primary);
}
.chip-clear {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: var(--bg);
  color: var(--text-secondary);
  font-size: 10px;
  cursor: pointer;
}
.chip-clear:hover {
  background: var(--accent);
  color: var(--bg);
}
.main {
  flex: 1;
  display: grid;
  grid-template-columns: 280px 1fr;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
.sidebar-wrap {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.content {
  min-width: 0;
  min-height: 0;
  padding: 1vh 1vw;
  overflow: hidden;
}
.result-fade-enter-active,
.result-fade-leave-active,
.sidebar-mask-fade-enter-active,
.sidebar-mask-fade-leave-active {
  transition: opacity var(--transition);
}
.result-fade-enter-from,
.result-fade-leave-to,
.sidebar-mask-fade-enter-from,
.sidebar-mask-fade-leave-to {
  opacity: 0;
}
.result-fade-enter-active {
  transition-delay: 40ms;
}
.empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-secondary);
  text-align: center;
}
.empty-title {
  font-size: var(--fs-body);
  color: var(--text-primary);
  margin: 0;
}
.empty-sub {
  font-size: var(--fs-meta);
  margin: 0;
}
.empty-btn {
  margin-top: 8px;
  border: 1px solid var(--border);
  background: var(--accent);
  color: var(--bg);
  border-radius: var(--radius-control);
  padding: 8px 16px;
  font-size: var(--fs-body);
}
.empty-btn:hover {
  background: var(--accent-hover);
}

@media (max-width: 1024px) {
  .main {
    grid-template-columns: 1fr;
    position: relative;
  }
  .sidebar-wrap {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: 280px;
    z-index: 30;
    transform: translateX(-100%);
    transition: transform var(--transition);
    background: var(--bg);
    box-shadow: 2px 0 8px rgba(0,0,0,0.08);
  }
  .main.sidebar-open .sidebar-wrap {
    transform: translateX(0);
  }
  .sidebar-mask {
    position: absolute;
    inset: 0;
    background: rgba(0,0,0,0.2);
    z-index: 20;
  }
  .filter-toggle {
    display: inline-flex;
  }
}

@media (max-width: 768px) {
  .result-count {
    padding: 10px var(--space-3);
  }
  .gallery {
    height: calc(100vh - 48px);
  }
}
</style>
