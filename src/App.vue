<script setup>
/**
 * App —— 应用根组件（阶段2）
 * 顶部栏（Logo + 占位的搜索/添加/视图切换，阶段4逐步激活）+ 画廊主视图。
 * 初始化：注入设计 Token、初始化 store、首次为空时灌入演示种子。
 */
import { onMounted, ref } from 'vue'
import { useLibraryStore } from './stores/libraryStore.js'
import storage from './services/storageService.js'
import { buildGallerySeed } from './config/gallerySeed.js'
import GalleryView from './views/GalleryView.vue'
import AddWizard from './components/AddWizard.vue'

const store = useLibraryStore()
const booting = ref(true)
const wizardOpen = ref(false)

onMounted(async () => {
  await store.init()

  // 一次性迁移：若库里仍存着旧的外部大图或 demo/ 路径，清空后重灌新小图种子
  const hasLegacyImage = store.items.some((it) => {
    const c = it.content || {}
    const src = (c.src || '') + (c.poster || '') + (c.cover || '')
    return src.includes('picsum.photos') || src.includes('demo/')
  })
  if (hasLegacyImage) {
    await storage.resetAll()
    await store.reload()
  }

  await store.seedIfEmpty(buildGallerySeed(40))
  booting.value = false
})

function onWizardSaved() {
  wizardOpen.value = false
}
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">Muse</div>
      <div class="search-placeholder">搜索 / Ctrl+K 命令调取（阶段4）</div>
      <div class="actions">
        <button class="btn ghost" @click="wizardOpen = true">+ 添加素材</button>
        <button class="btn ghost" disabled>视图切换（阶段4）</button>
      </div>
    </header>

    <div v-if="booting" class="booting">正在加载素材库…</div>
    <GalleryView v-else />

    <!-- 问卷式入库向导（§5） -->
    <AddWizard v-if="wizardOpen" @close="wizardOpen = false" @saved="onWizardSaved" />
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 var(--pad-content);
  height: 56px;
  border-bottom: 1px solid var(--border);
  flex: none;
}
.brand {
  font-size: var(--fs-title);
  font-weight: 700;
  letter-spacing: 0.5px;
}
.search-placeholder {
  flex: 1;
  max-width: 480px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 8px 12px;
  background: var(--surface);
}
.actions {
  margin-left: auto;
  display: flex;
  gap: 8px;
}
.btn {
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: var(--radius-control);
  padding: 6px 12px;
  font-size: var(--fs-meta);
  color: var(--text-primary);
}
.btn.ghost:disabled {
  color: var(--text-secondary);
  cursor: not-allowed;
}
.booting {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
}
</style>
