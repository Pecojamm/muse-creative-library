<script setup>
/**
 * ItemCard —— 单张素材卡片（瀑布流单元）
 * 职责单一：只负责展示一条素材的预览 + 标题 + 维度色点标签摘要。
 * 颜色红线：卡片本体黑白灰；仅"标签小圆点"用维度主题色（§1.4-B）。
 */
import { computed, ref, watch, onMounted, nextTick } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'
import { useAssetPreview } from '../services/assetPreviewService.js'
import MediaPlaceholder from './MediaPlaceholder.vue'

const props = defineProps({
  item: { type: Object, required: true },
  selectable: { type: Boolean, default: false },
  compact: { type: Boolean, default: false }, // 看板场景传 true：缩略图固定高度+裁剪，避免图片卡撑爆列
  eager: { type: Boolean, default: false },
  priority: { type: Boolean, default: false }
})
const emit = defineEmits(['open', 'load', 'select-start', 'select-range'])

const store = useLibraryStore()
const rootRef = ref(null)

// 图片/内容尺寸确定后，把卡片根元素回传给父级 MasonryGrid 测量真实高度
function reportSize() {
  if (rootRef.value) emit('load', rootRef.value)
}

// 遍历 Schema 收集该素材已打的标签（维度色点 + 值），不写死维度
const allTagChips = computed(() => {
  const chips = []
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      const v = props.item.attributes?.[dim.key]?.[field.key]
      const vals = Array.isArray(v) ? v : v != null && v !== '' ? [v] : []
      vals.forEach((val) => {
        if (typeof val === 'object') return // 跳过 keyvalue 等
        chips.push({ color: dim.color, label: val })
      })
    })
  })
  return chips
})

// 卡片摘要最多显示 4 个标签，多余折叠为 "+N"（禁止换行挤成多行）
const MAX_TAGS = 4
const tagChips = computed(() => allTagChips.value.slice(0, MAX_TAGS))
const extraTagCount = computed(() => Math.max(0, allTagChips.value.length - MAX_TAGS))

const cover = computed(() => {
  const c = props.item.content || {}
  switch (props.item.type) {
    case 'image':
      return c.src || ''
    case 'video':
      return c.poster || '' // 视频封面专用字段，src 是视频地址不是图片
    case 'link':
      return c.cover || c.favicon || ''
    case 'text':
    default:
      return ''
  }
})

const typeLabel = computed(() => ({ image: '图片', video: '视频', link: '链接', text: '文字' }[props.item.type] || props.item.type))
const mediaDimensions = computed(() => {
  if (props.compact) return null
  const width = Number(props.item.content?.width)
  const height = Number(props.item.content?.height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
})
const mediaStyle = computed(() => {
  const size = mediaDimensions.value
  return size ? { aspectRatio: `${size.width} / ${size.height}` } : {}
})
const { previewUrl: coverUrl, previewError: imageError, markPreviewError: onImageError } = useAssetPreview(cover)

function onCheckboxChange(e) {
  if (e.shiftKey) {
    emit('select-range', props.item.id)
  } else {
    store.toggleSelection(props.item.id)
    emit('select-start', props.item.id)
  }
}

function onClickCard(e) {
  // 批量模式下点击卡片切换选中态，避免误打开
  if (props.selectable) {
    // 如果点的是 checkbox，由 checkbox 自身处理
    if (e.target.tagName === 'INPUT') return
    if (e.shiftKey) {
      emit('select-range', props.item.id)
      return
    }
    store.toggleSelection(props.item.id)
    emit('select-start', props.item.id)
  } else {
    emit('open', props.item)
  }
}

// 无封面图或本地封面读取失败时，上报占位内容的实际高度。
onMounted(() => {
  if (!coverUrl.value) nextTick(reportSize)
})
watch(coverUrl, (value) => {
  if (!value) nextTick(reportSize)
})
</script>

<template>
  <article
    ref="rootRef"
    class="card"
    :class="{ selected: selectable && store.isBatchSelected(item.id) }"
    tabindex="0"
    @click="onClickCard"
    @keydown.enter.prevent="onClickCard"
  >
    <div class="media" :class="{ compact, 'has-ratio': !!mediaDimensions }" :style="mediaStyle">
      <img
        v-if="coverUrl && !imageError"
        :src="coverUrl"
        :alt="item.title"
        :width="mediaDimensions?.width"
        :height="mediaDimensions?.height"
        :loading="eager ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : 'auto'"
        decoding="async"
        @load="reportSize"
        @error="() => { onImageError(); reportSize() }"
      />
      <MediaPlaceholder v-else :item="item" :compact="compact" />
      <span class="type-badge">{{ typeLabel }}</span>
      <span v-if="item.draft" class="draft-badge">草稿</span>
      <label v-if="selectable" class="select-overlay" @click.stop>
        <input
          type="checkbox"
          :checked="store.isBatchSelected(item.id)"
          @change="onCheckboxChange"
        />
      </label>
    </div>
    <div class="body">
      <h3 class="title" :title="item.title || '未命名素材'">{{ item.title || '未命名素材' }}</h3>
      <div class="tags">
        <span v-for="(t, i) in tagChips" :key="i" class="tag">
          <span class="dot" :style="{ background: t.color }"></span>{{ t.label }}
        </span>
        <span v-if="extraTagCount > 0" class="tag more">+{{ extraTagCount }}</span>
        <span v-if="tagChips.length === 0" class="tag empty">未标注</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
  cursor: pointer;
  min-width: 0;
  transition: box-shadow var(--transition), border-color var(--transition);
}
.card:hover {
  box-shadow: var(--shadow-hover);
  border-color: var(--text-secondary);
}
.card:focus-visible {
  outline-offset: -2px;
}
.card.selected {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  position: relative;
  z-index: 1;
}
.media {
  position: relative;
  background: var(--surface);
  line-height: 0;
}
.media img {
  width: 100%;
  height: auto;
  display: block;
}
.media.has-ratio .mp-root {
  min-height: 0;
}
/* 紧凑模式（看板专用）：限高直接加在缩略图容器+img本身，禁止图片按原始比例撑高列 */
.media.compact {
  height: 120px;
  overflow: hidden;
}
.media.compact img {
  width: 100%;
  height: 120px;
  object-fit: cover;
  display: block;
}
.media.compact .mp-root {
  height: 120px;
  min-height: 0;
}
.media-fallback {
  padding: var(--space-6) var(--space-4);
  min-height: 120px;
  max-height: 220px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  text-align: center;
}
.type-badge,
.draft-badge {
  position: absolute;
  top: var(--space-2);
  font-size: calc(var(--fs-body) * 0.75);
  font-weight: 600;
  line-height: 1;
  padding: 4.5px 7.5px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  border: 1px solid var(--accent);
  box-shadow: 0 1px 2px rgba(0,0,0,0.12);
}
.type-badge {
  left: var(--space-2);
}
.draft-badge {
  right: var(--space-2);
  background: var(--text-secondary);
  border-color: var(--text-secondary);
}
.select-overlay {
  position: absolute;
  top: var(--space-2);
  right: var(--space-2);
  width: 22px;
  height: 22px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.select-overlay input {
  width: 16px;
  height: 16px;
  accent-color: var(--accent);
  cursor: pointer;
}
.body {
  padding: var(--pad-card) var(--pad-card) var(--space-4);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
}
.title {
  margin: 0;
  width: 100%;
  font-size: var(--fs-card-title);
  font-weight: 600;
  line-height: var(--lh-title);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tags {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  overflow: hidden;
}
.tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  background: var(--bg);
  border: 1px solid var(--text-secondary);
  border-radius: 999px;
  padding: var(--space-1) var(--space-2);
  white-space: nowrap;
  max-width: 100%;
}
.tag:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.tag.empty {
  font-style: italic;
}
.tag.more {
  color: var(--text-primary);
  font-weight: 600;
  background: var(--surface);
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
</style>
