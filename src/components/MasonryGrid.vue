<script setup>
/**
 * MasonryGrid —— 瀑布流画廊 + 虚拟滚动（§1.3 瀑布流 / §1.7-C 虚拟滚动）
 *
 * 策略：
 *  1) 自适应列数（大屏4-5 / 中屏3 / 移动2），列数按容器宽度计算。
 *  2) 估算每张卡片高度（按内容宽高比），把卡片贪心分配到最短列，得到每张卡的绝对定位。
 *  3) 虚拟滚动：只渲染滚动视口 + 上下缓冲区内的卡片，容器高度用总高度撑起，滚动流畅。
 *
 * 只负责"如何把一批 items 高性能地铺成瀑布流"，不含筛选逻辑（数据源来自父级）。
 */
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import ItemCard from './ItemCard.vue'

const props = defineProps({
  items: { type: Array, required: true },
  gap: { type: Number, default: 16 },
  minColWidth: { type: Number, default: 240 },
  buffer: { type: Number, default: 600 } // 视口上下缓冲像素
})
defineEmits(['open'])

const wrapRef = ref(null)
const containerWidth = ref(0)
const scrollTop = ref(0)
const viewportH = ref(0)

// 真实高度缓存：图片/内容加载后测得的实际高度，覆盖估算值，消除重叠
const measured = ref({})

// 列数：按容器宽度 / 最小列宽，限定 2~5 列
const columns = computed(() => {
  const w = containerWidth.value
  if (!w) return 3
  return Math.max(2, Math.min(5, Math.floor((w + props.gap) / (props.minColWidth + props.gap))))
})
const colWidth = computed(() => {
  const w = containerWidth.value
  const n = columns.value
  return (w - props.gap * (n - 1)) / n
})

// 估算卡片高度：媒体高度(按宽高比) + 卡片文字区固定高
function estimateHeight(item, cw) {
  const c = item.content || {}
  let ratio = 0.7 // 无尺寸时的默认宽高比
  if (c.width && c.height) ratio = c.height / c.width
  else if (item.type === 'text') ratio = 0.5
  const mediaH = Math.round(cw * ratio)
  return mediaH + 78 // 78 ≈ 标题+标签区
}

// 单张卡片高度：优先用测得的真实高度，否则回退到估算值
function cardHeight(item, cw) {
  const m = measured.value[item.id]
  return m && m > 0 ? m : estimateHeight(item, cw)
}

// 计算每张卡的绝对布局（top/left/height）与总高度
const layout = computed(() => {
  const n = columns.value
  const cw = colWidth.value
  if (!cw || cw <= 0) return { positions: [], totalHeight: 0 }
  const colHeights = new Array(n).fill(0)
  const positions = props.items.map((item) => {
    // 选最短列
    let col = 0
    for (let i = 1; i < n; i++) if (colHeights[i] < colHeights[col]) col = i
    const h = cardHeight(item, cw)
    const top = colHeights[col]
    const left = col * (cw + props.gap)
    colHeights[col] = top + h + props.gap
    return { item, top, left, height: h, width: cw }
  })
  return { positions, totalHeight: Math.max(...colHeights, 0) }
})

// 虚拟滚动：仅渲染视口 + 缓冲区内的卡片
const visible = computed(() => {
  const vh = viewportH.value || 800
  const top = scrollTop.value - props.buffer
  const bottom = scrollTop.value + vh + props.buffer
  return layout.value.positions.filter((p) => p.top + p.height >= top && p.top <= bottom)
})

let ro = null
function measure() {
  if (!wrapRef.value) return
  containerWidth.value = wrapRef.value.clientWidth
  viewportH.value = wrapRef.value.clientHeight
}
function onScroll() {
  scrollTop.value = wrapRef.value.scrollTop
}

// 卡片内容（含图片）加载/尺寸变化后，回填真实高度并触发重排
function onCellMeasure(id, el) {
  if (!el) return
  const h = el.offsetHeight
  if (h > 0 && measured.value[id] !== h) {
    measured.value = { ...measured.value, [id]: h }
  }
}

onMounted(() => {
  measure()
  // 兜底：首帧布局未完成时 clientWidth 可能为 0，下一帧再测一次
  requestAnimationFrame(measure)
  ro = new ResizeObserver(measure)
  ro.observe(wrapRef.value)
})
onBeforeUnmount(() => ro && ro.disconnect())
// 列宽变化时清空测量缓存，重新按新宽度回填，避免旧高度错位
watch(colWidth, () => (measured.value = {}))
watch(() => props.items, () => (scrollTop.value = wrapRef.value ? wrapRef.value.scrollTop : 0))
</script>

<template>
  <div ref="wrapRef" class="masonry-viewport" @scroll="onScroll">
    <div class="masonry-canvas" :style="{ height: layout.totalHeight + 'px' }">
      <div
        v-for="p in visible"
        :key="p.item.id"
        class="cell"
        :style="{ transform: `translate(${p.left}px, ${p.top}px)`, width: p.width + 'px' }"
      >
        <ItemCard
          :item="p.item"
          @open="$emit('open', $event)"
          @load="(e) => onCellMeasure(p.item.id, e)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.masonry-viewport {
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0 var(--pad-content);
}
.masonry-canvas {
  position: relative;
  width: 100%;
}
.cell {
  position: absolute;
  top: 0;
  left: 0;
  will-change: transform;
}
</style>
