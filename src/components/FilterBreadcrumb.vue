<script setup>
/**
 * FilterBreadcrumb —— 已选条件面包屑（§1.4-A 筛选状态永远可见）
 * 展示每个已选条件为可点击 chip，点 × 单独移除，末尾"清空全部"。
 * 每个 chip 带其维度主题色点。
 */
import { computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { UNLABELED } from '../services/filterService.js'

const store = useLibraryStore()
const chips = computed(() => store.activeChips)

function display(value) {
  return value === UNLABELED ? '未标注' : value
}
</script>

<template>
  <div v-if="chips.length" class="breadcrumb">
    <span class="lead">已选条件</span>
    <span
      v-for="(c, i) in chips"
      :key="c.dimKey + c.fieldKey + c.value + i"
      class="chip"
    >
      <span class="dot" :style="{ background: c.dimColor }"></span>
      <span class="txt">{{ display(c.value) }}</span>
      <button class="x" aria-label="移除" @click="store.removeCriterion(c.dimKey, c.fieldKey, c.value)">×</button>
    </span>
    <button class="clear" @click="store.clearAll()">清空全部</button>
  </div>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px var(--pad-content);
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.lead {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 4px 3px 10px;
  font-size: var(--fs-meta);
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.x {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1;
  padding: 0 4px;
  border-radius: 50%;
}
.x:hover {
  color: var(--accent-hover);
  background: var(--overlay);
}
.clear {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  text-decoration: underline;
  margin-left: 4px;
}
.clear:hover {
  color: var(--accent-hover);
}
</style>
