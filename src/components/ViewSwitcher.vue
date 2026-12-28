<script setup>
/**
 * ViewSwitcher —— 视图切换按钮组（阶段4）
 *
 * 画廊 / 聚焦 / 看板 / 矩阵 四视图切换。
 * 当前激活视图用 accent 色背景高亮，其余黑白灰。
 */
import { useLibraryStore } from '../stores/libraryStore.js'

const store = useLibraryStore()

const VIEWS = [
  { key: 'gallery', label: '画廊' },
  { key: 'focus', label: '聚焦' },
  { key: 'board', label: '看板' },
  { key: 'matrix', label: '矩阵' },
  { key: 'tags', label: '标签' }
]
</script>

<template>
  <div class="view-switcher">
    <button
      v-for="v in VIEWS"
      :key="v.key"
      class="view-btn"
      :class="{ active: store.currentView === v.key }"
      @click="store.setView(v.key)"
    >
      {{ v.label }}
    </button>
  </div>
</template>

<style scoped>
.view-switcher {
  display: flex;
  align-items: stretch;
  height: var(--control-height);
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  overflow: hidden;
  flex: none;
}
.view-btn {
  border: none;
  background: var(--bg);
  color: var(--text-primary);
  padding: 0 var(--space-4);
  font-size: var(--fs-meta);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background var(--transition), color var(--transition);
}
.view-btn:not(:last-child) {
  border-right: 1px solid var(--border);
}
.view-btn:hover {
  background: var(--surface);
}
.view-btn.active {
  background: var(--accent);
  color: var(--bg);
}
</style>
