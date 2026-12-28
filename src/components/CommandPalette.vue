<script setup>
/**
 * CommandPalette —— 命令面板（§1.7 快速调取）
 *
 * 快捷键 Ctrl+K 或点击搜索框触发。
 * 支持：
 *   - 按关键词搜索素材并直接跳转打开
 *   - 切换视图（画廊 / 聚焦 / 看板 / 矩阵）
 *   - 应用已存视图
 *   - 快速跳转添加素材
 *   - 清空筛选
 *
 * 颜色红线：面板本体黑白灰；仅命令图标/高亮用 accent（已有 Token）。
 */
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'
import { searchItems } from '../services/filterService.js'

const emit = defineEmits(['close', 'openWizard'])

const store = useLibraryStore()
const query = ref('')
const activeIndex = ref(0)
const inputRef = ref(null)

const VIEWS = [
  { key: 'gallery', label: '画廊视图', icon: '▦', action: () => store.setView('gallery') },
  { key: 'focus', label: '聚焦视图', icon: '◉', action: () => store.setView('focus') },
  { key: 'board', label: '看板视图', icon: '▤', action: () => store.setView('board') },
  { key: 'matrix', label: '矩阵视图', icon: '⊞', action: () => store.setView('matrix') }
]

const TYPE_ICON = { image: '▣', video: '▶', link: '↗', text: '❝' }

const commands = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = []

  // 1. 视图切换
  VIEWS.forEach((v) => list.push({ type: 'view', ...v }))

  // 2. 已存视图
  store.views.forEach((v) => {
    list.push({
      type: 'saved',
      key: `view-${v.id}`,
      label: `打开视图：${v.name}`,
      icon: '★',
      action: () => store.loadView(v)
    })
  })

  // 3. 快速筛选：按维度/字段值
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      if (field.widget !== 'chips') return
      const values = field.options || store.optionsOf(field.collection)
      values.forEach((val) => {
        list.push({
          type: 'filter',
          key: `filter-${dim.key}-${field.key}-${val}`,
          label: `筛选：${dim.label} · ${field.label} = ${val}`,
          icon: '⌕',
          action: () => {
            store.clearAll()
            store.toggleCriterion(dim.key, field.key, val, field.multi)
          }
        })
      })
    })
  })

  // 4. 操作
  list.push({
    type: 'action',
    key: 'clear',
    label: '清空全部筛选',
    icon: '✕',
    action: () => store.clearAll()
  })
  list.push({
    type: 'action',
    key: 'add',
    label: '添加新素材',
    icon: '+',
    action: () => emit('openWizard')
  })

  // 5. 素材搜索（仅当输入关键词时显示）
  if (q) {
    const matched = searchItems(store.items, q).slice(0, 8)
    matched.forEach((item) => {
      list.unshift({
        type: 'item',
        key: `item-${item.id}`,
        label: item.title || '未命名素材',
        sublabel: item.source || `#${item.id.slice(0, 6)}`,
        icon: TYPE_ICON[item.type] || '▣',
        item,
        action: () => store.openPassport(item)
      })
    })
  }

  if (!q) return list
  return list.filter((c) => {
    if (c.type === 'item') return true
    return c.label.toLowerCase().includes(q)
  })
})

const filtered = computed(() => commands.value)
watch(query, () => { activeIndex.value = 0 })

function onKeydown(e) {
  if (e.key === 'Escape') {
    emit('close')
    return
  }
  if (!filtered.value.length && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
    e.preventDefault()
    activeIndex.value = 0
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % filtered.value.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + filtered.value.length) % filtered.value.length
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const cmd = filtered.value[activeIndex.value]
    if (cmd) run(cmd)
  }
}

function run(cmd) {
  cmd.action()
  emit('close')
}

onMounted(() => {
  nextTick(() => inputRef.value?.focus())
})
</script>

<template>
  <div class="palette-mask" @click.self="emit('close')">
      <div class="palette" role="dialog" aria-label="命令面板">
      <div class="palette-input-wrap">
        <span class="palette-icon">⌕</span>
        <input
          ref="inputRef"
          v-model="query"
          class="palette-input"
          placeholder="搜索素材、命令或视图…"
          @keydown="onKeydown"
        />
      </div>
      <div class="palette-list">
        <button
          v-for="(cmd, i) in filtered"
          :key="cmd.key"
          class="palette-item"
          :class="{ active: i === activeIndex, item: cmd.type === 'item' }"
          @mouseenter="activeIndex = i"
          @click="run(cmd)"
        >
          <span class="item-icon">{{ cmd.icon }}</span>
          <span class="item-label">
            {{ cmd.label }}
            <span v-if="cmd.sublabel" class="item-sublabel">{{ cmd.sublabel }}</span>
          </span>
        </button>
        <div v-if="!filtered.length" class="palette-empty">没有匹配的素材或命令</div>
      </div>
      <div class="palette-hint">
        <span>↑↓ 选择</span>
        <span>↵ 执行</span>
        <span>Esc 关闭</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.palette-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 120px;
  z-index: 100;
}
.palette {
  width: 100%;
  max-width: 560px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
  overflow: hidden;
}
.palette-input-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}
.palette-icon {
  font-size: 18px;
  color: var(--text-secondary);
}
.palette-input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: var(--fs-body);
  color: var(--text-primary);
  outline: none;
}
.palette-input::placeholder {
  color: var(--text-secondary);
}
.palette-list {
  max-height: 360px;
  overflow-y: auto;
}
.palette-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--fs-body);
  text-align: left;
  cursor: pointer;
  transition: background var(--transition), color var(--transition);
}
.palette-item:hover,
.palette-item.active {
  background: var(--bg);
}
.item-icon {
  width: 24px;
  text-align: center;
  color: var(--text-secondary);
}
.palette-item.item .item-icon {
  color: var(--accent);
}
.item-label {
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.item-sublabel {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.palette-empty {
  padding: 24px;
  text-align: center;
  color: var(--text-secondary);
  font-size: var(--fs-body);
}
.palette-hint {
  display: flex;
  gap: 16px;
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}

/* 遮罩与面板分别过渡，关闭时也由 App 的 Transition 完整驱动。 */
.palette-fade-enter-active,
.palette-fade-leave-active {
  transition: opacity var(--transition);
}
.palette-fade-enter-active .palette,
.palette-fade-leave-active .palette {
  transition: opacity var(--transition), transform var(--transition);
}
.palette-fade-enter-from,
.palette-fade-leave-to {
  opacity: 0;
}
.palette-fade-enter-from .palette,
.palette-fade-leave-to .palette {
  opacity: 0;
  transform: translateY(-8px) scale(0.985);
}
</style>
