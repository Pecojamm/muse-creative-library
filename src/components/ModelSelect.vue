<script setup>
/**
 * ModelSelect —— 带品牌小 icon 的模型选择下拉菜单
 *
 * 原生 <select> 无法在 option 内渲染图标，故采用自定义下拉：
 * 触发器显示当前模型 icon + 名称，浮层内每项前同样带 icon，
 * 并按模型名 / id / 品牌快速筛选。浮层 Teleport 到 body，避免被卡片
 * overflow:hidden 裁剪；配色严格取设计 Token 的黑白灰。
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { getModelIcon } from '../services/modelIconService.js'
import ModelBrandIcon from './ModelBrandIcon.vue'

const props = defineProps({
  modelValue: { type: String, default: '' },
  models: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])

const root = ref(null)
const trigger = ref(null)
const panel = ref(null)
const searchInput = ref(null)
const open = ref(false)
const query = ref('')
const activeIndex = ref(0)
const panelStyle = ref({})

const decorated = computed(() => (props.models || []).map((item) => ({
  ...item,
  icon: getModelIcon(item.id, item.label)
})))
const current = computed(() => decorated.value.find((item) => item.id === props.modelValue))
const currentIcon = computed(() => current.value?.icon || getModelIcon(props.modelValue))
const currentLabel = computed(() => current.value?.label || props.modelValue || '选择模型')
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return decorated.value
  return decorated.value.filter((item) =>
    `${item.label} ${item.id} ${item.icon.label}`.toLowerCase().includes(q)
  )
})

function placePanel() {
  const el = trigger.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const width = Math.max(rect.width, 240)
  const maxHeight = 288
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const dropUp = below < 160 && above > below
  panelStyle.value = {
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
    width: `${width}px`,
    top: dropUp ? `${Math.max(8, rect.top - Math.min(maxHeight, above) - 6)}px` : `${rect.bottom + 6}px`,
    maxHeight: `${Math.min(maxHeight, dropUp ? above : below)}px`
  }
}

function toggle() {
  if (props.disabled) return
  open.value ? close() : openPanel()
}

function openPanel() {
  query.value = ''
  activeIndex.value = Math.max(0, decorated.value.findIndex((item) => item.id === props.modelValue))
  placePanel()
  open.value = true
  nextTick(() => searchInput.value?.focus())
}

function close() {
  open.value = false
  query.value = ''
}

function pick(item) {
  emit('update:modelValue', item.id)
  close()
  trigger.value?.focus()
}

function move(delta) {
  if (!filtered.value.length) return
  activeIndex.value = (activeIndex.value + delta + filtered.value.length) % filtered.value.length
  nextTick(() => {
    panel.value?.querySelector('.model-option.active')?.scrollIntoView({ block: 'nearest' })
  })
}

function onKeydown(event) {
  if (props.disabled) return
  if (!open.value) {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      openPanel()
    }
    return
  }
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (event.key === 'ArrowDown') { event.preventDefault(); move(1); return }
  if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); return }
  if (event.key === 'Enter') {
    event.preventDefault()
    const item = filtered.value[activeIndex.value]
    if (item) pick(item)
  }
}

function onDocPointerDown(event) {
  if (!open.value) return
  const target = event.target
  if (root.value?.contains(target)) return
  if (panel.value?.contains(target)) return
  close()
}

function onViewportChange() {
  if (open.value) placePanel()
}

watch(() => props.models, () => {
  if (open.value) placePanel()
})
watch(query, () => { activeIndex.value = 0 })

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <div ref="root" class="model-select" @keydown="onKeydown">
    <button
      ref="trigger"
      type="button"
      class="model-trigger"
      :class="{ open, disabled }"
      :disabled="disabled"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      aria-label="选择 AI 模型"
      @click="toggle"
    >
      <ModelBrandIcon class="model-icon" :brand="currentIcon.brand" :size="18" />
      <span class="model-name">{{ currentLabel }}</span>
      <svg class="model-chevron" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>
    <Teleport to="body">
      <div v-if="open" ref="panel" class="model-panel" :style="panelStyle" role="listbox" aria-label="AI 模型列表">
        <div class="model-search">
          <input
            ref="searchInput"
            v-model="query"
            class="model-search-input"
            type="text"
            placeholder="搜索模型…"
            autocomplete="off"
            @keydown.stop="onKeydown"
          />
        </div>
        <div class="model-options">
          <button
            v-for="(item, index) in filtered"
            :key="item.id"
            type="button"
            class="model-option"
            :class="{ active: index === activeIndex, selected: item.id === modelValue }"
            role="option"
            :aria-selected="item.id === modelValue"
            @click="pick(item)"
            @mouseenter="activeIndex = index"
          >
            <ModelBrandIcon class="model-icon" :brand="item.icon.brand" :size="18" />
            <span class="model-option-copy">
              <span class="model-option-label">{{ item.label }}</span>
              <span class="model-option-id">{{ item.id }}</span>
            </span>
            <span v-if="item.id === modelValue" class="model-check" aria-hidden="true">✓</span>
          </button>
          <p v-if="!filtered.length" class="model-empty">没有匹配的模型</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.model-select {
  position: relative;
  flex: 1;
  min-width: 0;
  width: 100%;
}
.model-trigger {
  width: 100%;
  height: 38px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  font-size: var(--fs-body);
  outline: none;
  transition: border-color var(--transition);
}
.model-trigger:hover:not(.disabled) {
  border-color: var(--text-secondary);
}
.model-trigger.disabled {
  color: var(--text-secondary);
  cursor: not-allowed;
}
.model-trigger.open {
  border-color: var(--text-secondary);
}
.model-icon {
  width: 18px;
  height: 18px;
  flex: none;
}
.model-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-chevron {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--text-secondary);
  transition: transform var(--transition);
}
.model-trigger.open .model-chevron {
  transform: rotate(180deg);
}
.model-panel {
  position: fixed;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  box-shadow: var(--shadow-hover), 0 8px 24px rgba(0, 0, 0, 0.1);
}
.model-search {
  flex: none;
  padding: var(--space-2);
  border-bottom: 1px solid var(--border);
}
.model-search-input {
  width: 100%;
  height: 30px;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 0 var(--space-2);
  background: var(--bg);
  color: var(--text-primary);
  font-size: var(--fs-meta);
  outline: none;
}
.model-search-input:focus {
  border-color: var(--text-secondary);
}
.model-options {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-1);
}
.model-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2);
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}
.model-option.active {
  background: var(--surface);
}
.model-option.selected {
  background: var(--overlay);
}
.model-option-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.model-option-label {
  font-size: var(--fs-body);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-option-id {
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-check {
  flex: none;
  color: var(--text-primary);
  font-size: var(--fs-meta);
}
.model-empty {
  margin: 0;
  padding: var(--space-3);
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  text-align: center;
}
</style>
