<script setup>
/**
 * MediaPlaceholder —— 素材预览占位符
 *
 * 用于替代图片/视频加载失败或没有封面时浏览器默认的“裂开图标”。
 * 显示统一的类型图标 + 标题提示，保持黑白灰极简风格。
 */
const props = defineProps({
  item: { type: Object, required: true },
  compact: { type: Boolean, default: false }
})

const typeIcon = {
  image: '◆',
  video: '▶',
  link: '↗',
  text: '≡'
}
const typeLabel = {
  image: '图片',
  video: '视频',
  link: '链接',
  text: '文字'
}
</script>

<template>
  <div class="mp-root" :class="{ compact }">
    <div class="mp-inner">
      <span class="mp-icon">{{ typeIcon[item.type] || '◇' }}</span>
      <span class="mp-label">{{ typeLabel[item.type] || '素材' }}</span>
      <span v-if="item.title" class="mp-title" :title="item.title">{{ item.title }}</span>
      <span v-else class="mp-hint">暂无预览</span>
    </div>
  </div>
</template>

<style scoped>
.mp-root {
  width: 100%;
  height: 100%;
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg);
  color: var(--text-secondary);
  user-select: none;
}
.mp-root.compact {
  min-height: 0;
}
.mp-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
}
.mp-icon {
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  border-radius: 50%;
  font-size: 18px;
  line-height: 1;
  color: var(--text-secondary);
}
.mp-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.mp-title {
  max-width: 240px;
  font-size: var(--fs-body);
  color: var(--text-primary);
  line-height: var(--lh-body);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.mp-hint {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
</style>
