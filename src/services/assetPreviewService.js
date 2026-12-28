import { ref, watch, onUnmounted } from 'vue'
import { resolveAssetURL } from './fileAssetService.js'

/** 可直接交给 img 的地址；Windows/UNC 本地路径需先经主进程读取为 Blob URL。 */
export function isDirectPreviewSource(value) {
  return typeof value === 'string' && (
    /^data:image\//i.test(value) ||
    /^(?:blob:|https?:\/\/)/i.test(value) ||
    /^(?:assets\/|\/(?!\/)|\.\.?\/)/i.test(value)
  )
}

/** 响应式素材预览：本地文件读取失败时显示占位，不将裸路径交给渲染进程。 */
export function useAssetPreview(source) {
  const previewUrl = ref('')
  const previewError = ref(false)
  let objectUrl = ''
  let revision = 0

  function releaseObjectUrl() {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = ''
  }

  watch(source, async (path) => {
    const currentRevision = ++revision
    releaseObjectUrl()
    previewUrl.value = ''
    previewError.value = false
    if (!path) return
    if (isDirectPreviewSource(path)) {
      previewUrl.value = path
      return
    }
    try {
      const resolved = await resolveAssetURL(path)
      if (currentRevision !== revision) {
        if (resolved?.startsWith('blob:')) URL.revokeObjectURL(resolved)
        return
      }
      if (!resolved || resolved === path) {
        previewError.value = true
        return
      }
      previewUrl.value = resolved
      if (resolved.startsWith('blob:')) objectUrl = resolved
    } catch {
      if (currentRevision === revision) previewError.value = true
    }
  }, { immediate: true })

  function markPreviewError() {
    previewError.value = true
  }

  onUnmounted(() => {
    revision++
    releaseObjectUrl()
  })

  return { previewUrl, previewError, markPreviewError }
}
