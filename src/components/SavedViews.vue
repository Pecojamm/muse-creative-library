<script setup>
/**
 * SavedViews —— 已存视图管理（阶段4）
 *
 * 保存当前筛选+视图配置；点击快速切换；可删除。
 * 顶部栏为单行布局：默认展示已存视图 chip 列表 + 一个"存为视图"按钮；
 * 点击按钮后原位切换为输入框，避免撑高顶部横向工具栏。
 */
import { ref, nextTick } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'

const store = useLibraryStore()
const nameInput = ref('')
const saving = ref(false)
const editing = ref(false)
const inputRef = ref(null)

function startSave() {
  editing.value = true
  nextTick(() => inputRef.value?.focus())
}

async function saveCurrent() {
  const name = nameInput.value.trim() || `视图 ${store.views.length + 1}`
  saving.value = true
  await store.saveCurrentView(name)
  nameInput.value = ''
  saving.value = false
  editing.value = false
}

function cancelSave() {
  nameInput.value = ''
  editing.value = false
}
</script>

<template>
  <div class="saved-views">
    <div v-if="editing" class="save-row">
      <input
        ref="inputRef"
        v-model="nameInput"
        class="save-input"
        placeholder="视图名称"
        @keydown.enter="saveCurrent"
        @keydown.esc="cancelSave"
      />
      <button class="btn solid" :disabled="saving" @click="saveCurrent">
        {{ saving ? '保存中…' : '保存' }}
      </button>
      <button class="btn ghost" @click="cancelSave">取消</button>
    </div>
    <template v-else>
      <button class="btn ghost save-trigger" @click="startSave">+ 存为视图</button>
      <div v-if="store.views.length" class="view-list">
        <button
          v-for="v in store.views"
          :key="v.id"
          class="view-chip"
          :class="{ active: store.activeViewId === v.id }"
          @click="store.loadView(v)"
        >
          <span class="view-name">{{ v.name }}</span>
          <span class="view-type">{{ v.viewType }}</span>
          <span class="view-del" @click.stop="store.deleteViewById(v.id)">×</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.saved-views {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: var(--control-height);
  min-width: 0;
  overflow: hidden;
}
.save-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.save-input {
  width: 160px;
  height: var(--control-height);
  box-sizing: border-box;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 0 var(--space-3);
  font-size: var(--fs-body);
}
.btn.solid,
.btn.ghost {
  height: var(--control-height);
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-control);
  padding: 0 var(--space-4);
  font-size: var(--fs-meta);
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}
.btn.solid {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: var(--bg);
}
.btn.ghost {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.btn.ghost:hover {
  border-color: var(--text-secondary);
}
.save-trigger {
  flex: none;
}
.view-list {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  overflow-x: auto;
  min-width: 0;
}
.view-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  height: var(--control-height);
  box-sizing: border-box;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 0 var(--space-2) 0 var(--space-3);
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: background var(--transition), color var(--transition), border-color var(--transition);
}
.view-chip:hover {
  background: var(--surface);
}
.view-chip.active {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--bg);
}
.view-chip.active .view-del {
  color: var(--bg);
}
.view-type {
  color: var(--text-secondary);
  font-size: 11px;
  text-transform: uppercase;
}
.view-chip.active .view-type {
  color: rgba(255, 255, 255, 0.75);
}
.view-del {
  color: var(--text-secondary);
  padding: 0 var(--space-1);
  cursor: pointer;
}
.view-del:hover {
  color: var(--text-primary);
}
</style>
