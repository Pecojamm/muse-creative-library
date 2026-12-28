<script setup>
/**
 * TagManagerView —— 标签管理视图（两级结构）
 *
 * 层级展示：一级大标题（维度，如「归属」）→ 二级小标题（字段，如「游戏 / IP」）→ 标签。
 * 能力：
 *  - 新增/删除一级分类（维度），删除会连带清理素材数据；内置维度不可删
 *  - 在任意一级分类下新增/删除二级分类（chips 字段）
 *  - 指定/修改一级分类的标签颜色（圆点/chip 点缀色，红线2允许的彩色范围）
 *  - 标签级管理：重命名 / 合并 / 删除 / 新增 / 指定默认标签（同步所有素材）
 *
 * 完全按 filterSchema（含自定义扩展）遍历，不写死任何维度/字段。
 */
import { ref, computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'
import { parseSearchTerms, matchesAnySearchTerm } from '../services/filterService.js'

const store = useLibraryStore()
const hasSearch = computed(() => parseSearchTerms(store.searchQuery).length > 0)

// 编辑态：{ [fieldKey]: { oldValue, newValue, mode: 'rename'|'merge' } }
const editing = ref({})
// 新增标签输入态：{ [fieldKey]: string }
const adding = ref({})
// 待删除标签确认态：{ [fieldKey]: value }
const pendingDelete = ref({})

// 新增一级分类表单：null 或 { label, color }
const addingDim = ref(null)
// 新增二级分类输入态：{ [dimKey]: string }
const addingField = ref({})
// 删除分类确认态
const removingDim = ref('') // dimKey
const removingField = ref('') // 'dimKey.fieldKey'

// 按维度聚合的两级分组；schemaVersion 变化时重取 Schema（自定义分类增删改色后刷新）
const dimensionGroups = computed(() => {
  void store.schemaVersion
  const total = filterSchema.dimensions.length
  return filterSchema.dimensions.map((dim, index) => ({
    key: dim.key,
    label: dim.label,
    color: dim.color,
    custom: !!dim.custom,
    index,
    isFirst: index === 0,
    isLast: index === total - 1,
    fields: dim.fields
      .filter((f) => f.widget === 'chips')
      .map((field) => ({
        key: `${dim.key}.${field.key}`,
        dimKey: dim.key,
        fieldKey: field.key,
        fieldLabel: field.label,
        color: dim.color,
        collection: field.collection || '',
        fixedOptions: field.collection ? null : field.options || [],
        multi: field.multi,
        custom: !!field.custom
      }))
  }))
})

function optionsOf(field) {
  return field.fixedOptions || store.optionsOf(field.collection)
}

function isSearchMatch(value) {
  return matchesAnySearchTerm(value, store.searchQuery)
}

function visibleOptions(field) {
  const options = optionsOf(field)
  return hasSearch.value ? options.filter(isSearchMatch) : options
}

// 搜索时只保留包含匹配标签的分组和维度，清空后恢复完整标签管理页。
const visibleDimensionGroups = computed(() => {
  if (!hasSearch.value) return dimensionGroups.value
  return dimensionGroups.value
    .map((dim) => ({
      ...dim,
      fields: dim.fields
        .map((field) => ({ ...field, visibleOptions: visibleOptions(field) }))
        .filter((field) => field.visibleOptions.length > 0)
    }))
    .filter((dim) => dim.fields.length > 0)
})

/* ------------------------------ 分类管理（一级/二级） ------------------------------ */

function startAddDim() {
  addingDim.value = { label: '', color: '#808080' }
  removingDim.value = ''
  removingField.value = ''
}

function cancelAddDim() {
  addingDim.value = null
}

async function confirmAddDim() {
  const { label, color } = addingDim.value || {}
  try {
    await store.addDimensionCategory(label, color)
    addingDim.value = null
  } catch (e) {
    alert(e.message || '新增一级分类失败')
  }
}

function startAddField(dim) {
  addingField.value = { [dim.key]: '' }
  removingDim.value = ''
  removingField.value = ''
}

function cancelAddField() {
  addingField.value = {}
}

async function confirmAddField(dim) {
  const label = addingField.value[dim.key]
  try {
    await store.addFieldCategory(dim.key, label)
    addingField.value = {}
  } catch (e) {
    alert(e.message || '新增二级分类失败')
  }
}

async function onColorChange(dim, event) {
  const color = event.target.value
  if (color) await store.setDimensionColor(dim.key, color)
}

// 上移/下移一级分类：筛选栏、入库问卷、素材护照的顺序同步变化
async function moveDim(dim, direction) {
  await store.moveDimension(dim.key, direction)
}

function askRemoveDim(dim) {
  removingDim.value = dim.key
  removingField.value = ''
  addingField.value = {}
}

function askRemoveField(field) {
  removingField.value = field.key
  removingDim.value = ''
  addingField.value = {}
}

function cancelRemove() {
  removingDim.value = ''
  removingField.value = ''
}

async function confirmRemoveDim(dim) {
  await store.removeDimensionCategory(dim.key)
  removingDim.value = ''
}

async function confirmRemoveField(field) {
  await store.removeFieldCategory(field.dimKey, field.fieldKey)
  removingField.value = ''
}

/* ------------------------------ 默认标签 ------------------------------ */

function defaultOf(field) {
  return store.defaultOf(field.dimKey, field.fieldKey)
}

function isDefault(field, value) {
  return defaultOf(field) === value
}

// 同一字段再点一次当前默认标签 = 取消默认（不指定任何标签为默认）
async function toggleDefault(field, value) {
  const next = isDefault(field, value) ? null : value
  await store.setDefaultTag(field.dimKey, field.fieldKey, next)
}

const tagUsageCounts = computed(() => {
  const counts = new Map()
  for (const dim of dimensionGroups.value) {
    for (const field of dim.fields) {
      for (const value of optionsOf(field)) counts.set(`${field.key}\0${value}`, 0)
    }
  }
  for (const item of store.items) {
    for (const dim of dimensionGroups.value) {
      for (const field of dim.fields) {
        const raw = item.attributes?.[field.dimKey]?.[field.fieldKey]
        const values = Array.isArray(raw) ? raw : [raw]
        for (const value of new Set(values)) {
          const key = `${field.key}\0${value}`
          if (counts.has(key)) counts.set(key, counts.get(key) + 1)
        }
      }
    }
  }
  return counts
})
function usageCount(field, value) {
  return tagUsageCounts.value.get(`${field.key}\0${value}`) || 0
}

function startRename(field, value) {
  editing.value = {
    [field.key]: { oldValue: value, newValue: value, mode: 'rename' }
  }
  pendingDelete.value = {}
}

function startMerge(field, value) {
  editing.value = {
    [field.key]: { oldValue: value, newValue: '', mode: 'merge' }
  }
  pendingDelete.value = {}
}

function cancelEdit() {
  editing.value = {}
}

async function confirmEdit(field) {
  const edit = editing.value[field.key]
  if (!edit) return
  const { oldValue, newValue, mode } = edit
  const trimmed = (newValue || '').trim()
  if (!trimmed || trimmed === oldValue) {
    cancelEdit()
    return
  }

  if (mode === 'rename') {
    await store.renameTag(field.dimKey, field.fieldKey, field.collection, oldValue, trimmed)
  } else if (mode === 'merge') {
    await store.mergeTag(field.dimKey, field.fieldKey, field.collection, oldValue, trimmed)
  }
  cancelEdit()
}

function askDelete(field, value) {
  pendingDelete.value = { [field.key]: value }
  editing.value = {}
}

function cancelDelete() {
  pendingDelete.value = {}
}

async function confirmDelete(field) {
  const value = pendingDelete.value[field.key]
  if (value == null) return
  await store.deleteTag(field.dimKey, field.fieldKey, field.collection, value)
  pendingDelete.value = {}
}

function startAdd(field) {
  adding.value = { [field.key]: '' }
}

function cancelAdd() {
  adding.value = {}
}

async function confirmAdd(field) {
  const value = (adding.value[field.key] || '').trim()
  if (!value) {
    cancelAdd()
    return
  }
  await store.addOptionTo(field.collection, value)
  cancelAdd()
}

function isEditing(field, value) {
  return editing.value[field.key]?.oldValue === value
}

function isDeleting(field, value) {
  return pendingDelete.value[field.key] === value
}
</script>

<template>
  <div class="tag-manager">
    <header class="tm-head">
      <h2>标签管理</h2>
      <p class="tm-hint">
        一级大标题是分类维度，二级小标题是具体标签组。可新增/删除自定义分类、为一级分类指定颜色、用 ↑↓ 调整顺序
        （入库问卷、筛选栏、素材护照的分类顺序同步变化）。标签的重命名、合并、删除会同步更新所有已应用该标签的素材；
        每个标签组可指定一个「默认标签」，新建素材时自动打上。
      </p>
      <p v-if="hasSearch" class="tm-search-hint">
        正在筛选顶部搜索中的标签；多个标签用分号分隔，任一匹配的标签都会显示并高亮。
      </p>
    </header>

    <div class="tm-body">
      <div v-if="hasSearch && visibleDimensionGroups.length === 0" class="tm-empty">
        <p>没有找到匹配“{{ store.searchQuery }}”的标签</p>
        <button class="tm-tag-btn" @click="store.clearSearch()">清空搜索</button>
      </div>
      <section v-for="dim in visibleDimensionGroups" :key="dim.key" class="tm-dim">
        <!-- 一级大标题：色点（点击改色）+ 名称 + 操作 -->
        <div class="tm-dim-head">
          <label class="tm-color" :title="'修改「' + dim.label + '」的标签颜色'">
            <input type="color" :value="dim.color" @change="onColorChange(dim, $event)" />
            <span class="dot" :style="{ background: dim.color }"></span>
          </label>
          <h3 class="tm-dim-title">{{ dim.label }}</h3>
          <span v-if="dim.custom" class="tm-badge">自定义</span>
          <div class="tm-dim-actions">
            <button
              class="tm-order-btn"
              :disabled="dim.isFirst"
              title="上移（入库问卷、筛选栏顺序同步调整）"
              @click="moveDim(dim, -1)"
            >↑</button>
            <button
              class="tm-order-btn"
              :disabled="dim.isLast"
              title="下移（入库问卷、筛选栏顺序同步调整）"
              @click="moveDim(dim, 1)"
            >↓</button>
            <button class="tm-tag-btn" @click="startAddField(dim)">+ 新增二级分类</button>
            <button v-if="dim.custom" class="tm-tag-btn danger" @click="askRemoveDim(dim)">删除分类</button>
          </div>
        </div>

        <!-- 删除一级分类确认 -->
        <div v-if="removingDim === dim.key" class="tm-confirm">
          <span>确认删除一级分类「{{ dim.label }}」？其下所有二级分类及素材上已打的对应标签都会被清除。</span>
          <button class="tm-tag-btn danger" @click="confirmRemoveDim(dim)">确认删除</button>
          <button class="tm-tag-btn" @click="cancelRemove">取消</button>
        </div>

        <!-- 新增二级分类输入 -->
        <div v-if="addingField[dim.key] != null" class="tm-confirm">
          <input
            v-model="addingField[dim.key]"
            class="tm-edit-input"
            placeholder="二级分类名，如：赛季口径"
            autofocus
            @keydown.enter.prevent="confirmAddField(dim)"
            @keydown.esc="cancelAddField"
          />
          <button class="tm-tag-btn primary" @click="confirmAddField(dim)">添加</button>
          <button class="tm-tag-btn" @click="cancelAddField">取消</button>
        </div>

        <!-- 二级小标题 + 标签组 -->
        <div v-for="field in dim.fields" :key="field.key" class="tm-group">
          <div class="tm-group-head">
            <span class="tm-group-title">{{ field.fieldLabel }}</span>
            <button
              v-if="field.custom"
              class="tm-tag-btn danger"
              title="删除该二级分类"
              @click="askRemoveField(field)"
            >删除分类</button>
          </div>

          <!-- 删除二级分类确认 -->
          <div v-if="removingField === field.key" class="tm-confirm">
            <span>确认删除二级分类「{{ field.fieldLabel }}」？素材上已打的对应标签会被清除。</span>
            <button class="tm-tag-btn danger" @click="confirmRemoveField(field)">确认删除</button>
            <button class="tm-tag-btn" @click="cancelRemove">取消</button>
          </div>

          <div class="tm-tags">
            <template v-for="value in (field.visibleOptions || optionsOf(field))" :key="value">
              <!-- 正常展示态 -->
              <div
                v-if="!isEditing(field, value) && !isDeleting(field, value)"
                class="tm-tag"
                :class="{
                  'tm-tag-default': isDefault(field, value),
                  'tm-tag-search-match': isSearchMatch(value)
                }"
              >
                <span class="tm-tag-label">{{ value }}</span>
                <span v-if="isDefault(field, value)" class="tm-default-badge">
                  <span class="dot" :style="{ background: field.color }"></span>默认
                </span>
                <span class="tm-tag-count">{{ usageCount(field, value) }}</span>
                <button
                  class="tm-tag-btn"
                  :class="{ primary: isDefault(field, value) }"
                  :title="isDefault(field, value) ? '取消该字段的默认标签' : '新建素材时自动打上该标签'"
                  @click="toggleDefault(field, value)"
                >{{ isDefault(field, value) ? '取消默认' : '设为默认' }}</button>
                <template v-if="field.collection">
                  <button class="tm-tag-btn" title="重命名" @click="startRename(field, value)">重命名</button>
                  <button class="tm-tag-btn" title="合并到…" @click="startMerge(field, value)">合并</button>
                  <button class="tm-tag-btn danger" title="删除" @click="askDelete(field, value)">删除</button>
                </template>
              </div>

              <!-- 编辑态：重命名 / 合并 -->
              <div v-else-if="isEditing(field, value)" class="tm-tag tm-tag-edit">
                <input
                  v-model="editing[field.key].newValue"
                  class="tm-edit-input"
                  :placeholder="editing[field.key].mode === 'merge' ? '合并到…' : '新名称'"
                  autofocus
                  @keydown.enter.prevent="confirmEdit(field)"
                  @keydown.esc="cancelEdit"
                />
                <button class="tm-tag-btn primary" @click="confirmEdit(field)">确认</button>
                <button class="tm-tag-btn" @click="cancelEdit">取消</button>
              </div>

              <!-- 删除确认态 -->
              <div v-else-if="isDeleting(field, value)" class="tm-tag tm-tag-delete">
                <span class="tm-tag-label">确认删除「{{ value }}」？</span>
                <button class="tm-tag-btn danger" @click="confirmDelete(field)">确认删除</button>
                <button class="tm-tag-btn" @click="cancelDelete">取消</button>
              </div>
            </template>

            <!-- 新增标签 -->
            <template v-if="!hasSearch">
              <div v-if="adding[field.key] != null" class="tm-tag tm-tag-edit">
                <input
                  v-model="adding[field.key]"
                  class="tm-edit-input"
                  placeholder="新标签名称"
                  autofocus
                  @keydown.enter.prevent="confirmAdd(field)"
                  @keydown.esc="cancelAdd"
                />
                <button class="tm-tag-btn primary" @click="confirmAdd(field)">添加</button>
                <button class="tm-tag-btn" @click="cancelAdd">取消</button>
              </div>
              <button v-else-if="field.collection" class="tm-add" @click="startAdd(field)">+ 新增标签</button>
            </template>
          </div>
        </div>
      </section>

      <!-- 新增一级分类 -->
      <div v-if="!hasSearch" class="tm-add-dim">
        <div v-if="addingDim" class="tm-confirm">
          <input
            v-model="addingDim.label"
            class="tm-edit-input"
            placeholder="一级分类名，如：投放渠道"
            autofocus
            @keydown.enter.prevent="confirmAddDim"
            @keydown.esc="cancelAddDim"
          />
          <label class="tm-color" title="指定该分类的标签颜色">
            <input type="color" v-model="addingDim.color" />
            <span class="dot" :style="{ background: addingDim.color }"></span>
          </label>
          <button class="tm-tag-btn primary" @click="confirmAddDim">添加</button>
          <button class="tm-tag-btn" @click="cancelAddDim">取消</button>
        </div>
        <button v-else class="tm-add" @click="startAddDim">+ 新增一级分类</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tag-manager {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.tm-head {
  flex: none;
  padding: 12px var(--pad-content);
  border-bottom: 1px solid var(--border);
}
.tm-head h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
  flex: none;
}
.tm-hint {
  margin: 4px 0 0;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.tm-search-hint {
  margin: 8px 0 0;
  font-size: var(--fs-meta);
  color: var(--text-primary);
}
.tm-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px var(--pad-content) 40px;
}
.tm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 56px 16px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.tm-empty p {
  margin: 0;
}
.tm-empty .tm-tag-btn {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 6px 12px;
}

/* 一级大标题（维度） */
.tm-dim {
  margin-bottom: 28px;
}
.tm-dim-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 12px;
}
.tm-dim-title {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
}
.tm-badge {
  font-size: 11px;
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 1px 8px;
}
.tm-dim-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.tm-order-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: color var(--transition), border-color var(--transition), opacity var(--transition);
}
.tm-order-btn:hover:not(:disabled) {
  border-color: var(--text-secondary);
  color: var(--text-primary);
}
.tm-order-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.tm-dim-actions .tm-tag-btn {
  margin-left: 4px;
}

/* 颜色选择：圆点即按钮 */
.tm-color {
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  flex: none;
}
.tm-color input[type='color'] {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.tm-color .dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid var(--border);
}

/* 二级小标题（字段组） */
.tm-group {
  margin-bottom: 16px;
  padding-left: 20px;
}
.tm-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.tm-group-title {
  font-size: var(--fs-meta);
  font-weight: 600;
  color: var(--text-primary);
}
/* 操作确认行（新增/删除分类） */
.tm-confirm {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin: 0 0 12px 20px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-control);
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.tm-dim > .tm-confirm {
  margin-left: 0;
}
.tm-add-dim {
  margin-top: 8px;
}
.tm-add-dim .tm-confirm {
  margin-left: 0;
  display: inline-flex;
}

/* 标签 chips（沿用原有风格） */
.tm-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.tm-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: var(--fs-meta);
  transition: border-color var(--transition);
}
.tm-tag:hover {
  border-color: var(--text-secondary);
}
.tm-tag-label {
  color: var(--text-primary);
}
.tm-tag-count {
  color: var(--text-secondary);
  font-size: 11px;
}
.tm-tag-search-match {
  background: var(--accent);
  border-color: var(--accent);
  font-weight: 600;
}
.tm-tag-search-match .tm-tag-label,
.tm-tag-search-match .tm-tag-count,
.tm-tag-search-match .tm-tag-btn,
.tm-tag-search-match .tm-default-badge {
  color: var(--bg);
}
.tm-tag-search-match .tm-tag-count,
.tm-tag-search-match .tm-default-badge {
  opacity: 0.75;
}
.tm-tag-default {
  border-color: var(--text-secondary);
}
.tm-default-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--text-secondary);
}
.tm-default-badge .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.tm-tag-btn {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
  padding: 0 2px;
  transition: color var(--transition);
}
.tm-tag-btn:hover {
  color: var(--text-primary);
}
.tm-tag-btn.primary {
  color: var(--accent);
}
.tm-tag-btn.danger {
  color: var(--text-secondary);
}
.tm-tag-btn.danger:hover {
  color: #c0392b;
}
.tm-tag-edit {
  background: var(--surface);
  padding: 3px 8px;
}
.tm-tag-delete {
  background: var(--surface);
  border-color: var(--border);
}
.tm-edit-input {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 3px 8px;
  font-size: var(--fs-meta);
  width: 160px;
  outline: none;
  background: var(--bg);
  color: var(--text-primary);
}
.tm-edit-input:focus {
  border-color: var(--text-secondary);
}
.tm-add {
  border: 1px dashed var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  border-radius: 999px;
  padding: 4px 12px;
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: color var(--transition), border-color var(--transition), background-color var(--transition);
}
.tm-add:hover {
  border-color: var(--text-secondary);
  color: var(--text-primary);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
</style>
