<script setup>
import { computed, watch, ref } from 'vue'
import {
  updateState,
  updateDialogVisible,
  downloadUpdate,
  installUpdate,
  dismissUpdate,
  openUpdateRelease
} from '../services/updateService.js'
import { saveSnapshot } from '../services/librarySnapshotService.js'
import { useLibraryStore } from '../stores/libraryStore.js'

const store = useLibraryStore()
const preparing = ref(false)
const description = computed(() => {
  if (updateState.status === 'downloaded') return updateState.message || '下载完成，正在保存数据并准备安装。'
  if (updateState.platform === 'darwin') return '适配 Intel 与 Apple Silicon；签名后支持自动安装。'
  return '下载完成后，Muse 将自动保存数据、重启并完成覆盖安装。现有素材、标签和配置都会保留。'
})
const percentLabel = computed(() => `${Math.round(updateState.percent)}%`)

watch(() => updateState.status, async (status) => {
  if (status !== 'downloaded' || preparing.value) return
  preparing.value = true
  try {
    // 下载完成后无需再次点按，先补齐最近 1.5 秒内的库变更，再自动安装。
    await saveSnapshot(store.items, store.collections, store.defaultTags)
  } catch (error) {
    console.warn('更新前保存快照失败：', error)
  }
  await installUpdate()
})
</script>

<template>
  <Transition name="update-fade">
    <div v-if="updateDialogVisible" class="update-mask">
      <section class="update-dialog" role="dialog" aria-modal="true" aria-labelledby="update-title">
        <header class="update-head">
          <div>
            <p class="update-eyebrow">MUSE 更新</p>
            <h2 id="update-title">{{ updateState.releaseName || `Muse v${updateState.version} 已就绪` }}</h2>
          </div>
          <button
            v-if="['available', 'mac-download'].includes(updateState.status)"
            class="update-close"
            title="本次启动稍后再提醒，可前往设置手动检查"
            aria-label="关闭更新提示"
            @click="dismissUpdate"
          >×</button>
        </header>

        <div class="update-body">
          <div class="version-line">
            <span>当前版本 v{{ updateState.currentVersion }}</span>
            <span>最新版本 v{{ updateState.version }}</span>
          </div>
          <p class="update-description">{{ description }}</p>

          <div v-if="['downloading', 'downloaded', 'installing'].includes(updateState.status)" class="update-progress">
            <div class="progress-label">
              <span v-if="updateState.status === 'downloading'">正在从 GitHub 下载更新</span>
              <span v-else-if="updateState.status === 'downloaded'">下载完成，保存数据并准备安装</span>
              <span v-else>正在安装，Muse 将自动重启</span>
              <strong>{{ updateState.status === 'downloading' ? percentLabel : '✓' }}</strong>
            </div>
            <div
              class="progress-track"
              role="progressbar"
              aria-label="更新下载进度"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(updateState.percent)"
            >
              <div class="progress-fill" :style="{ width: `${updateState.percent}%` }"></div>
            </div>
            <span class="progress-note">请保持网络连接，下载期间可以继续使用 Muse。</span>
          </div>
          <details v-if="updateState.status === 'available' && updateState.releaseNotes" class="release-notes">
            <summary>查看本次更新日志</summary>
            <p>{{ updateState.releaseNotes }}</p>
          </details>
        </div>

        <footer class="update-foot">
          <button v-if="updateState.status === 'available'" class="btn" @click="dismissUpdate">稍后再说</button>
          <button v-if="updateState.status === 'mac-download'" class="btn solid" @click="openUpdateRelease">前往 GitHub 下载</button>
          <button v-if="updateState.status === 'available'" class="btn solid" @click="downloadUpdate">下载并更新</button>
          <button class="text-btn" @click="openUpdateRelease">查看 GitHub 发布页</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.update-mask {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--overlay);
}
.update-dialog {
  width: min(480px, 100%);
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
}
.update-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 24px 0;
}
.update-eyebrow {
  margin: 0 0 8px;
  color: var(--text-secondary);
  font-size: 11px;
  letter-spacing: 0.12em;
}
.update-head h2 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-title);
  line-height: var(--lh-title);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.update-close {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 24px;
  cursor: pointer;
}
.update-body {
  padding: 20px 24px 24px;
}
.version-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.version-line span:last-child {
  color: var(--text-primary);
}
.update-description {
  margin: 16px 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
}
.update-progress {
  margin-top: 22px;
}
.progress-label {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-primary);
  font-size: var(--fs-meta);
}
.progress-label strong {
  font-variant-numeric: tabular-nums;
}
.progress-track {
  height: 6px;
  margin-top: 12px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--border);
}
.progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 180ms ease-out;
}
.progress-note {
  display: block;
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.release-notes {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
.release-notes summary {
  color: var(--text-primary);
  font-size: var(--fs-meta);
  cursor: pointer;
}
.release-notes p {
  max-height: 180px;
  overflow-y: auto;
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.update-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 14px 24px;
  border-top: 1px solid var(--border);
}
.btn {
  min-height: 34px;
  padding: 7px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-primary);
  font-size: var(--fs-meta);
  cursor: pointer;
}
.btn.solid {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
}
.text-btn {
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.update-fade-enter-active,
.update-fade-leave-active {
  transition: opacity var(--transition);
}
.update-fade-enter-from,
.update-fade-leave-to {
  opacity: 0;
}
@media (max-width: 480px) {
  .update-head,
  .update-body,
  .update-foot {
    padding-left: 18px;
    padding-right: 18px;
  }
  .text-btn {
    margin-left: 0;
  }
}
</style>
