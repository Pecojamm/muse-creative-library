<script setup>
/**
 * GalleryView —— 画廊主视图（阶段2）
 * 组装：顶部结果计数 + 已选条件面包屑 + 左侧5维度筛选栏 + 右侧瀑布流画廊。
 * 交叉筛选、计数均来自 store（复用 filterService），本视图只做布局与空态引导（§1.4-C）。
 */
import { computed, ref } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import FilterSidebar from '../components/FilterSidebar.vue'
import FilterBreadcrumb from '../components/FilterBreadcrumb.vue'
import MasonryGrid from '../components/MasonryGrid.vue'
import ItemPassport from '../components/ItemPassport.vue'

const store = useLibraryStore()

const filtered = computed(() => store.filtered)
const summary = computed(() => store.summary)

// 素材护照（§1.6）：点击卡片打开当前素材详情
const activeItem = ref(null)
function openItem(item) {
  activeItem.value = item
}
function closePassport() {
  activeItem.value = null
}
function onSaved(saved) {
  // 保存后用最新数据刷新护照内的展示
  activeItem.value = saved
}
</script>

<template>
  <div class="gallery">
    <!-- 结果计数（§1.4-A） -->
    <div class="result-count">
      共 <strong>{{ summary.total }}</strong> 条
      <span v-if="summary.usedConditions"> · 已用 {{ summary.usedConditions }} 个筛选条件</span>
      <span v-else class="muted"> · 未筛选</span>
    </div>

    <!-- 已选条件面包屑（§1.4-A） -->
    <FilterBreadcrumb />

    <div class="main">
      <FilterSidebar />

      <section class="content">
        <MasonryGrid v-if="filtered.length" :items="filtered" @open="openItem" />

        <!-- 空态引导（§1.4-C） -->
        <div v-else class="empty">
          <p class="empty-title">没有同时满足这些条件的素材</p>
          <p class="empty-sub">试试移除部分筛选条件，或换一个组合。</p>
          <button class="empty-btn" @click="store.clearAll()">清空全部筛选条件</button>
        </div>
      </section>
    </div>

    <!-- 素材护照弹层（§1.6） -->
    <ItemPassport v-if="activeItem" :item="activeItem" @close="closePassport" @saved="onSaved" />
  </div>
</template>

<style scoped>
.gallery {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 56px);
  min-height: 0;
}
.result-count {
  padding: 12px var(--pad-content);
  font-size: var(--fs-body);
  color: var(--text-primary);
  border-bottom: 1px solid var(--border);
}
.result-count .muted {
  color: var(--text-secondary);
}
.main {
  flex: 1;
  display: grid;
  grid-template-columns: 280px 1fr;
  min-height: 0;
  overflow: hidden;
}
.content {
  min-width: 0;
  min-height: 0;
  padding: 16px 0;
  overflow: hidden;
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

/* 响应式：移动端筛选栏收窄（阶段2先简单适配，抽屉留待后续） */
@media (max-width: 768px) {
  .main {
    flex-direction: column;
  }
}
</style>
