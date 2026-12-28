<script setup>
/**
 * BoardView —— 看板视图（阶段4）
 *
 * 按 Schema 中任意 chips 字段的值把素材分组。
 * 用户可通过命令面板或顶部分组选择器切换分组字段。
 */
import { computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'
import { getItemTagValues } from '../services/filterService.js'
import MasonryGrid from './MasonryGrid.vue'

const store = useLibraryStore()

const fieldOptions = computed(() => {
  const list = []
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      if (field.widget === 'chips') {
        list.push({
          key: `${dim.key}.${field.key}`,
          dimKey: dim.key,
          fieldKey: field.key,
          label: `${dim.label} · ${field.label}`
        })
      }
    })
  })
  return list
})

const activeField = computed(() => {
  const f = store.boardField
  return fieldOptions.value.find((o) => o.key === f) || fieldOptions.value[0]
})

const groups = computed(() => {
  const f = activeField.value
  if (!f) return []
  const map = new Map()
  // 先收集所有字段可用值（含未标注）
  const allValues = new Set()
  store.filtered.forEach((item) => {
    const vals = getItemTagValues(item, f.dimKey, f.fieldKey)
    vals.forEach((v) => allValues.add(v))
  })

  allValues.forEach((v) => map.set(v, []))
  store.filtered.forEach((item) => {
    const vals = getItemTagValues(item, f.dimKey, f.fieldKey)
    vals.forEach((v) => map.get(v).push(item))
  })

  return [...map.entries()].sort((a, b) => {
    if (a[0] === '未标注') return 1
    if (b[0] === '未标注') return -1
    return a[0].localeCompare(b[0], 'zh-CN')
  })
})

function setField(key) {
  store.boardField = key
}
</script>

<template>
  <div class="board-view">
    <div class="board-bar">
      <span class="board-label">按字段分组</span>
      <select :value="activeField?.key" class="board-select" @change="setField($event.target.value)">
        <option v-for="opt in fieldOptions" :key="opt.key" :value="opt.key">{{ opt.label }}</option>
      </select>
      <span class="board-count">共 {{ store.filtered.length }} 条</span>
    </div>

    <div class="board-columns">
      <section v-for="[label, items] in groups" :key="label" class="board-column">
        <header class="column-header">
          <h4>{{ label }}</h4>
          <span class="column-count">{{ items.length }}</span>
        </header>
        <div class="column-body">
          <MasonryGrid v-if="items.length" :items="items" :max-columns="1" :gap="8" compact @open="(it) => store.openPassport(it)" />
          <div v-else class="column-empty">
            <span class="column-empty-text">该分组暂无素材</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.board-view {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.board-bar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--pad-content);
  border-bottom: 1px solid var(--border);
  flex: none;
}
.board-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.board-select {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
  font-size: var(--fs-body);
  height: var(--control-height);
}
.board-count {
  margin-left: auto;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.board-columns {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  padding: var(--space-4) var(--pad-content);
  overflow-x: auto;
  min-height: 0;
}
.board-column {
  flex: 1 1 0;
  min-width: 240px;
  display: flex;
  flex-direction: column;
  max-height: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--bg);
  overflow: hidden;
}
.column-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3);
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.column-header h4 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.column-count {
  flex: none;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.column-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-3);
  min-height: 0;
}
.column-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-6) 0;
}
.column-empty-text {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
</style>
