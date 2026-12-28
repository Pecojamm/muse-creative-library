<script setup>
/**
 * FilterSidebar —— 左侧筛选栏（§1.4-B 按 5 维度分组折叠）
 *
 * ★ Schema 驱动核心体现之一：完全遍历 filterSchema.dimensions / fields 渲染，
 *   不写死任何维度/字段/选项。新增字段配置后，这里自动多出对应筛选器。
 *
 * 选项来源：
 *  - field.options   → 直接用固定枚举
 *  - field.collection → 从 store 的动态选项集合读取
 *  每个 chips 字段末尾追加"未标注"选项（§1.4-D）。
 *  keyvalue / textarea 类字段不作为筛选器（无离散选项）。
 */
import { computed, ref } from 'vue'
import { filterSchema } from '../config/filterSchema.js'
import { UNLABELED, matchesAnySearchTerm } from '../services/filterService.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import FilterOption from './FilterOption.vue'

const store = useLibraryStore()

// 记录各维度折叠状态（默认展开）
const collapsed = ref({})

// 某维度是否存在已选条件（控制类别级"清空"按钮显隐）
function dimHasSelection(dimKey) {
  const fields = store.criteria[dimKey]
  if (!fields) return false
  return Object.values(fields).some((vals) => vals && vals.length)
}

// 任意维度存在已选条件（控制底部全局清空按钮显隐）
const hasAnySelection = computed(() => Object.keys(store.criteria).length > 0)
function toggleGroup(key) {
  collapsed.value[key] = !collapsed.value[key]
}

// 仅 chips 字段可作为筛选器
function filterableFields(dim) {
  return dim.fields.filter((f) => f.widget === 'chips')
}

// 取某字段的选项列表（含"未标注"）
function optionsFor(field) {
  const base = field.options || store.optionsOf(field.collection)
  return [...base]
}

function countOf(dimKey, fieldKey, value) {
  return store.counts[`${dimKey}.${fieldKey}`]?.[value] || 0
}
function unlabeledCount(dimKey, fieldKey) {
  return store.counts[`${dimKey}.${fieldKey}`]?.[UNLABELED] || 0
}

const dimensions = computed(() => filterSchema.dimensions)

// 顶部搜索同时用于定位左侧标签：仅突出名称命中的标签，不自动勾选或改变筛选条件。
function matchesSearch(label) {
  return matchesAnySearchTerm(label, store.searchQuery)
}
</script>

<template>
  <aside class="sidebar">
    <button
      v-if="hasAnySelection"
      class="clear-all-top"
      @click="store.clearAll()"
    >清空全部筛选</button>
    <div v-for="dim in dimensions" :key="dim.key" class="group">
      <button class="group-head" :aria-expanded="!collapsed[dim.key]" @click="toggleGroup(dim.key)">
        <span class="dot" :style="{ background: dim.color }"></span>
        <span class="group-label">{{ dim.label }}</span>
        <button
          v-if="dimHasSelection(dim.key)"
          class="clear-dim"
          title="清空该类别的多选"
          @click.stop="store.clearDimension(dim.key)"
        >清空</button>
        <span class="caret">{{ collapsed[dim.key] ? '+' : '−' }}</span>
      </button>

      <div class="group-body-wrap" :class="{ collapsed: collapsed[dim.key] }">
        <div class="group-body">
          <div v-for="field in filterableFields(dim)" :key="field.key" class="field">
            <div class="field-label">{{ field.label }}</div>
            <div class="options">
              <FilterOption
                v-for="opt in optionsFor(field)"
                :key="opt"
                :label="opt"
                :count="countOf(dim.key, field.key, opt)"
                :selected="store.isSelected(dim.key, field.key, opt)"
                :search-matched="matchesSearch(opt)"
                @toggle="store.toggleCriterion(dim.key, field.key, opt, true)"
              />
              <FilterOption
                label="未标注"
                :count="unlabeledCount(dim.key, field.key)"
                :selected="store.isSelected(dim.key, field.key, UNLABELED)"
                @toggle="store.toggleCriterion(dim.key, field.key, UNLABELED, true)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <button v-if="hasAnySelection" class="clear-all-bottom" @click="store.clearAll()">清空全部筛选</button>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 280px;
  flex: none;
  height: 100%;
  overflow-y: auto;
  border-right: 1px solid var(--border);
  padding: 16px 16px 40px;
  background: var(--bg);
}
.group {
  border-bottom: 1px solid var(--border);
  padding: 4px 0 12px;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: none;
  background: none;
  padding: 8px 0;
  font-size: var(--fs-body);
  font-weight: 600;
  color: var(--text-primary);
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex: none;
}
.group-label {
  flex: 1;
  text-align: left;
}
.clear-dim {
  flex: none;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  border-radius: var(--radius-control);
  padding: 2px 8px;
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}
.clear-dim:hover {
  color: var(--text-primary);
  border-color: var(--text-secondary);
}
.caret {
  color: var(--text-secondary);
  font-size: 16px;
  width: 16px;
  transition: transform var(--transition);
}
.group-head[aria-expanded='false'] .caret {
  transform: rotate(-90deg);
}
/* 分组折叠：grid-rows 0fr→1fr 平滑展开，不依赖固定高度（克制、零彩色） */
.group-body-wrap {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows var(--transition);
}
.group-body-wrap.collapsed {
  grid-template-rows: 0fr;
}
.group-body {
  overflow: hidden;
  min-height: 0;
}
.field {
  margin: 8px 0 4px;
}
.field-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.clear-all-top,
.clear-all-bottom {
  width: 100%;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 8px 0;
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: background var(--transition), border-color var(--transition), color var(--transition);
}
.clear-all-top {
  margin-bottom: 16px;
}
.clear-all-bottom {
  margin-top: 16px;
}
.clear-all-top:hover,
.clear-all-bottom:hover {
  background: var(--overlay);
  border-color: var(--text-secondary);
}
</style>
