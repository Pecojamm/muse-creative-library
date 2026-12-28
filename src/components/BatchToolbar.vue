<script setup>
/**
 * BatchToolbar —— 批量管理工具栏（优化版）
 *
 * 优化点：
 *   - 工具栏改为两行：上行聚焦选择；下行聚焦操作
 *   - 支持全选当前筛选结果、清空选择
 *   - 支持「追加 / 移除 / 覆盖 / 清空字段」四种批量操作
 *   - 删除素材需要二次确认
 *   - 未选素材时禁用操作按钮
 *
 * 颜色红线：黑白灰，danger 仅用于删除。
 */
import { ref, computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'

const store = useLibraryStore()
const confirmDelete = ref(false)

const allSelected = computed(() => {
  if (!store.filtered.length) return false
  return store.filtered.every((it) => store.selectedIds.has(it.id))
})

function toggleSelectAll() {
  if (allSelected.value) store.clearSelection()
  else store.filtered.forEach((it) => store.selectedIds.add(it.id))
}

const batchField = ref('')
const batchValue = ref('')
const action = ref('append') // append | remove | replace | clear

const chipFields = computed(() => {
  void store.schemaVersion // 分类体系（一级/二级）变更后重取 Schema
  const list = []
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      if (field.widget === 'chips') {
        list.push({ ...field, dimensionKey: dim.key, dimensionLabel: dim.label })
      }
    })
  })
  return list
})

const fieldDef = computed(() => chipFields.value.find((f) => `${f.dimensionKey}.${f.key}` === batchField.value))
const isMultiField = computed(() => !!fieldDef.value?.multi)

function optionsFor(field) {
  if (!field) return []
  return field.options || store.optionsOf(field.collection)
}

function resetValue() {
  batchValue.value = ''
}

const actionDisabled = computed(() => {
  if (!batchField.value) return true
  if (!store.selectedIds.size) return true
  if (action.value === 'clear') return false
  return !batchValue.value
})

async function runAction() {
  if (actionDisabled.value) return
  const [dimKey, fieldKey] = batchField.value.split('.')
  await store.batchSetField(dimKey, fieldKey, batchValue.value, action.value)
  if (action.value !== 'clear') batchValue.value = ''
}

async function deleteSelected() {
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  await store.batchDelete()
  confirmDelete.value = false
}

function cancelDelete() {
  confirmDelete.value = false
}

function exitBatchMode() {
  store.batchMode = false
  store.clearSelection()
}
</script>

<template>
  <div class="batch-bar">
    <!-- 上行：选择控制 -->
    <div class="batch-row batch-row-top">
      <div class="batch-select-bar">
        <label class="batch-check">
          <input type="checkbox" :checked="allSelected" @change="toggleSelectAll" />
          <span class="batch-check-label">全选当前筛选结果</span>
        </label>
        <span class="batch-count">已选 <strong>{{ store.selectedIds.size }}</strong> 条 / 当前共 {{ store.filtered.length }} 条</span>
        <button v-if="store.selectedIds.size" class="text-btn" @click="store.clearSelection()">清空选择</button>
      </div>
    </div>

    <!-- 下行：批量操作 -->
    <div class="batch-row">
      <div class="batch-actions">
        <select v-model="batchField" class="batch-select" @change="resetValue">
          <option value="">选择字段…</option>
          <option v-for="f in chipFields" :key="`${f.dimensionKey}.${f.key}`" :value="`${f.dimensionKey}.${f.key}`">
            {{ f.dimensionLabel }} · {{ f.label }}
          </option>
        </select>

        <select v-model="action" class="batch-select action-select">
          <option value="append">追加标签</option>
          <option value="remove">移除标签</option>
          <option value="replace">覆盖为</option>
          <option value="clear">清空该字段</option>
        </select>

        <select v-if="action !== 'clear'" v-model="batchValue" class="batch-select">
          <option value="">选择值…</option>
          <option v-for="opt in optionsFor(fieldDef)" :key="opt" :value="opt">{{ opt }}</option>
        </select>

        <button class="btn" :disabled="actionDisabled" @click="runAction">应用</button>

        <div class="batch-divider"></div>

        <button v-if="!confirmDelete" class="btn danger" :disabled="!store.selectedIds.size" @click="deleteSelected">批量删除</button>
        <template v-else>
          <span class="danger-hint">确定删除已选 {{ store.selectedIds.size }} 条素材？</span>
          <button class="btn danger" @click="deleteSelected">确认删除</button>
          <button class="btn ghost" @click="cancelDelete">取消</button>
        </template>
      </div>

      <button class="btn ghost" @click="exitBatchMode">退出批量</button>
    </div>
  </div>
</template>

<style scoped>
.batch-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px var(--pad-content);
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  flex: none;
}
.batch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.batch-row-top {
  padding: 0;
}
.batch-select-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.batch-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
.batch-check input[type="checkbox"] {
  width: 15px;
  height: 15px;
  accent-color: var(--accent);
  cursor: pointer;
  margin: 0;
}
.batch-check-label {
  font-size: var(--fs-meta);
  color: var(--text-primary);
  white-space: nowrap;
}
.batch-count {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  flex: 1;
}
.batch-count strong {
  color: var(--text-primary);
  font-weight: 600;
}
.text-btn {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  cursor: pointer;
  padding: 0;
}
.text-btn:hover {
  color: var(--text-primary);
}
.batch-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.batch-select {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 5px 8px;
  font-size: var(--fs-meta);
  min-width: 120px;
}
.action-select {
  min-width: 96px;
}
.batch-divider {
  width: 1px;
  height: 20px;
  background: var(--border);
  margin: 0 4px;
}
.danger-hint {
  font-size: var(--fs-meta);
  color: #b42318;
}
.btn {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 5px 12px;
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}
.btn:hover:not(:disabled) {
  border-color: var(--text-secondary);
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn.danger {
  border-color: #b42318;
  color: #b42318;
}
.btn.danger:hover:not(:disabled) {
  background: #b42318;
  color: var(--bg);
}
.btn.ghost:hover {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
</style>
