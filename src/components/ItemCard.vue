<script setup>
/**
 * ItemCard —— 单张素材卡片（瀑布流单元）
 * 职责单一：只负责展示一条素材的预览 + 标题 + 维度色点标签摘要。
 * 颜色红线：卡片本体黑白灰；仅"标签小圆点"用维度主题色（§1.4-B）。
 */
import { computed, ref, onMounted, nextTick } from 'vue'
import { filterSchema } from '../config/filterSchema.js'

const props = defineProps({
  item: { type: Object, required: true }
})
const emit = defineEmits(['open', 'load'])

const rootRef = ref(null)

// 图片/内容尺寸确定后，把卡片根元素回传给父级 MasonryGrid 测量真实高度
function reportSize() {
  if (rootRef.value) emit('load', rootRef.value)
}

// 遍历 Schema 收集该素材已打的标签（维度色点 + 值），不写死维度
const tagChips = computed(() => {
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
  return chips.slice(0, 6) // 卡片摘要最多显示 6 个，避免过长
})

const cover = computed(() => {
  const c = props.item.content || {}
  return c.src || c.poster || c.cover || ''
})

const typeLabel = computed(() => ({ image: '图', video: '视频', link: '链接', text: '文字' }[props.item.type] || props.item.type))

// 无封面图（文字/链接卡）时，挂载后直接上报一次真实高度
onMounted(() => {
  if (!cover.value) nextTick(reportSize)
})
</script>

<template>
  <article ref="rootRef" class="card" tabindex="0" @click="$emit('open', item)" @keydown.enter="$emit('open', item)">
    <div class="media">
      <img v-if="cover" :src="cover" :alt="item.title" loading="lazy" @load="reportSize" @error="reportSize" />
      <div v-else class="media-fallback">{{ item.content?.body || item.title }}</div>
      <span class="type-badge">{{ typeLabel }}</span>
      <span v-if="item.draft" class="draft-badge">草稿</span>
    </div>
    <div class="body">
      <h3 class="title">{{ item.title || '未命名素材' }}</h3>
      <div class="tags">
        <span v-for="(t, i) in tagChips" :key="i" class="tag">
          <span class="dot" :style="{ background: t.color }"></span>{{ t.label }}
        </span>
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
  transition: box-shadow var(--transition), transform var(--transition);
}
.card:hover {
  box-shadow: var(--shadow-hover);
}
.media {
  position: relative;
  background: var(--overlay);
  line-height: 0;
}
.media img {
  width: 100%;
  height: auto;
  display: block;
}
.media-fallback {
  padding: 32px 16px;
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  text-align: center;
}
.type-badge,
.draft-badge {
  position: absolute;
  top: 8px;
  font-size: var(--fs-meta);
  padding: 2px 8px;
  border-radius: var(--radius-control);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
}
.type-badge {
  left: 8px;
}
.draft-badge {
  right: 8px;
  background: var(--text-secondary);
}
.body {
  padding: 10px 12px 12px;
}
.title {
  margin: 0 0 8px;
  font-size: var(--fs-card-title);
  font-weight: 600;
  line-height: 1.4;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 2px 8px;
}
.tag.empty {
  font-style: italic;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
</style>
