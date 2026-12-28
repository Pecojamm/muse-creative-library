<script setup>
/**
 * FocusView —— 聚焦视图（阶段4）
 *
 * 把当前筛选结果以"单条沉浸"方式展示，支持左右键盘翻页。
 * 适合逐条细看素材、做效果复盘。
 */
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { countOptions, UNLABELED } from '../services/filterService.js'
import { useAssetPreview } from '../services/assetPreviewService.js'
import ItemPassport from './ItemPassport.vue'
import MediaPlaceholder from './MediaPlaceholder.vue'

const store = useLibraryStore()
const items = computed(() => store.filtered)
const index = ref(0)
const passportOpen = ref(false)
const navigationDirection = ref('next')

const current = computed(() => items.value[index.value] || null)

function getPreviewImage(item) {
  if (!item || !item.content) return ''
  const c = item.content
  switch (item.type) {
    case 'image':
      return c.src || ''
    case 'video':
      return c.poster || ''
    case 'link':
      return c.cover || c.favicon || ''
    default:
      return ''
  }
}
const previewSource = computed(() => getPreviewImage(current.value))
const { previewUrl, previewError: imageError, markPreviewError: onImageError } = useAssetPreview(previewSource)

/** 顶部概览卡：总数 / 爆款数 / 常搭配画风 / 主要投放平台（§1.5②） */
const overview = computed(() => {
  const pool = items.value
  const total = pool.length

  const perfCounts = countOptions(pool, 'effect', 'perf')
  const hits = perfCounts['爆款'] || 0

  const styleCounts = countOptions(pool, 'form', 'artstyle')
  const topStyle = topEntry(styleCounts)

  const platformCounts = countOptions(pool, 'effect', 'platform')
  const topPlatform = topEntry(platformCounts)

  return {
    total,
    hits,
    topStyle: topStyle ? `${topStyle[0]}（${topStyle[1]}）` : '暂无',
    topPlatform: topPlatform ? `${topPlatform[0]}（${topPlatform[1]}）` : '暂无'
  }
})

/** 从 countOptions 结果里取出出现次数最多的非未标注值：[值, 次数] */
function topEntry(counts) {
  let best = null
  Object.entries(counts).forEach(([key, count]) => {
    if (key === UNLABELED || !count) return
    if (!best || count > best[1]) best = [key, count]
  })
  return best
}

watch(items, () => {
  if (index.value >= items.value.length) index.value = Math.max(0, items.value.length - 1)
})

function prev() {
  if (!items.value.length) return
  navigationDirection.value = 'prev'
  index.value = (index.value - 1 + items.value.length) % items.value.length
}
function next() {
  if (!items.value.length) return
  navigationDirection.value = 'next'
  index.value = (index.value + 1) % items.value.length
}
function onKey(e) {
  if (passportOpen.value) return
  if (e.key === 'ArrowLeft') prev()
  if (e.key === 'ArrowRight') next()
}

onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="focus-view">
    <div class="focus-overview">
      <div class="overview-item">
        <span class="overview-label">总数</span>
        <span class="overview-value">{{ overview.total }}</span>
      </div>
      <div class="overview-item">
        <span class="overview-label">爆款</span>
        <span class="overview-value">{{ overview.hits }}</span>
      </div>
      <div class="overview-item">
        <span class="overview-label">常搭配画风</span>
        <span class="overview-value">{{ overview.topStyle }}</span>
      </div>
      <div class="overview-item">
        <span class="overview-label">主要平台</span>
        <span class="overview-value">{{ overview.topPlatform }}</span>
      </div>
    </div>

    <div v-if="!items.length" class="focus-empty">
      <p>当前筛选没有素材</p>
      <button class="btn" @click="store.clearAll()">清空筛选</button>
    </div>
    <template v-else>
      <div class="focus-stage">
        <button class="nav left" @click="prev">‹</button>

        <Transition :name="`focus-${navigationDirection}`" mode="out-in">
          <article class="focus-card" :key="current?.id || index" @click="passportOpen = true">
            <div class="focus-media">
              <img
                v-if="previewUrl && !imageError"
                :src="previewUrl"
                :alt="current.title"
                @error="onImageError"
              />
              <MediaPlaceholder v-else-if="current" :item="current" />
            </div>
            <div class="focus-info">
              <h3>{{ current?.title || '未命名素材' }}</h3>
              <p class="focus-index">{{ index + 1 }} / {{ items.length }}</p>
              <p class="focus-hint">点击卡片打开素材护照 · ← → 翻页</p>
            </div>
          </article>
        </Transition>

        <button class="nav right" @click="next">›</button>
      </div>

      <Transition name="pp-fade">
        <ItemPassport
          v-if="passportOpen && current"
          :item="current"
          @close="passportOpen = false"
        />
      </Transition>
    </template>
  </div>
</template>

<style scoped>
.focus-view {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 24px;
  overflow: hidden;
}
.focus-overview {
  flex: none;
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
  width: 100%;
  max-width: 720px;
  align-self: center;
}
.overview-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: center;
  padding: 10px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.overview-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.overview-value {
  font-size: var(--fs-card-title);
  font-weight: 700;
  color: var(--text-primary);
}
.focus-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: var(--text-secondary);
}
.focus-empty p {
  margin: 0 0 12px;
}
.focus-stage {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  width: 100%;
  max-width: 720px;
  align-self: center;
  min-height: 0;
}
.nav {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 24px;
  cursor: pointer;
}
.nav:hover {
  background: var(--bg);
}
/* 翻页方向与操作一致，使用轻量位移避免大幅滑动造成晃动感。 */
.focus-next-enter-active,
.focus-next-leave-active,
.focus-prev-enter-active,
.focus-prev-leave-active {
  transition: opacity var(--transition), transform var(--transition);
}
.focus-next-enter-from {
  opacity: 0;
  transform: translateX(10px);
}
.focus-next-leave-to {
  opacity: 0;
  transform: translateX(-10px);
}
.focus-prev-enter-from {
  opacity: 0;
  transform: translateX(-10px);
}
.focus-prev-leave-to {
  opacity: 0;
  transform: translateX(10px);
}
.focus-card {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
  cursor: pointer;
  box-shadow: var(--shadow-hover);
}
.focus-media {
  min-height: 240px;
  background: var(--overlay);
  display: flex;
  align-items: center;
  justify-content: center;
}
.focus-media img {
  max-width: 100%;
  max-height: 50vh;
  display: block;
}
.focus-fallback {
  padding: 60px 24px;
  text-align: center;
  color: var(--text-secondary);
  font-size: var(--fs-body);
}
.focus-info {
  padding: 16px 20px;
  text-align: center;
}
.focus-info h3 {
  margin: 0 0 8px;
  font-size: var(--fs-card-title);
}
.focus-index {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.focus-hint {
  margin: 8px 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-style: italic;
}
.btn {
  border: 1px solid var(--border);
  background: var(--accent);
  color: var(--bg);
  border-radius: var(--radius-control);
  padding: 8px 16px;
  cursor: pointer;
}
</style>
