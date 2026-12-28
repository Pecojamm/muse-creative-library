<script setup>
/**
 * FilterOption —— 单个筛选选项（chip 形态）
 * 展示：选项名 + 数量角标（§1.4-A）；数量为 0 置灰不可点；选中态高亮。
 */
const props = defineProps({
  label: { type: String, required: true },
  count: { type: Number, default: 0 },
  selected: { type: Boolean, default: false },
  searchMatched: { type: Boolean, default: false },
  color: { type: String, default: '' } // 维度色点
})
defineEmits(['toggle'])
</script>

<template>
  <button
    class="opt"
    :class="{ selected, 'search-matched': searchMatched, disabled: count === 0 && !selected }"
    :disabled="count === 0 && !selected"
    @click="$emit('toggle')"
  >
    <span v-if="color" class="dot" :style="{ background: color }"></span>
    <span class="label">{{ label }}</span>
    <span class="count">({{ count }})</span>
  </button>
</template>

<style scoped>
.opt {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: var(--fs-meta);
  transition: background var(--transition), border-color var(--transition), color var(--transition);
}
.opt:hover:not(.disabled) {
  background: var(--overlay);
}
/* 选中态：实心深底 + 勾选符，形状突出，区别于未选 */
.opt.selected {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
  font-weight: 600;
}
.opt.selected .count {
  color: rgba(255, 255, 255, 0.7);
}
.opt.selected:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
/* 顶部搜索命中：只作视觉定位，不代表该标签已被勾选。 */
.opt.search-matched {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
  font-weight: 600;
}
.opt.search-matched .count {
  color: inherit;
  opacity: 0.7;
}
.opt.disabled {
  color: var(--text-secondary);
  opacity: 0.45;
  cursor: not-allowed;
}
.opt.disabled.search-matched {
  color: var(--bg);
  opacity: 1;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.count {
  color: var(--text-secondary);
}
</style>
