<script setup>
/**
 * AddWizard —— 问卷式入库向导（功能设计文档 §5）
 *
 * ★ Schema 驱动：问卷步骤 = Schema 维度（getWizardSteps）。
 *   新增维度 → 问卷自动多一步；某维度新增字段 → 该步自动多一个提问。
 * §5 三要素：
 *   - +新增选项：在 FieldEditor 内就地新增，写入 collection，永久可用
 *   - 跳过：当前维度整步不填，直接下一步（保持未标注）
 *   - 存草稿：任意步随时把已填内容存为草稿（draft=true），之后可在护照继续补全
 *
 * 颜色红线：向导本体黑白灰；步骤维度圆点/选中 chip 圆点用维度色点缀。
 */
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
/* global window */
import { getWizardSteps, filterSchema } from '../config/filterSchema.js'
import { createItem, createEmptyAttributes } from '../models/Item.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import { importLocalFile, captureVideoAnalysis, captureVideoFirstFrame, compressImageFile } from '../services/fileAssetService.js'
import { useAssetPreview } from '../services/assetPreviewService.js'
import { parseSharedText } from '../utils/urlUtils.js'
import { canFetchDouyin, fetchDouyinMetadata } from '../services/douyinService.js'
import { isBilibiliUrl, canFetchBilibili, fetchBilibiliMetadata } from '../services/bilibiliService.js'
import {
  buildGameSearchQuery,
  buildTaggingPrompts,
  completeLinkReport,
  createReportAttributes,
  getHunyuanSettings,
  modelsForBaseUrl,
  normalizeTaggingReport,
  prepareAnalysisImage,
  requestHunyuan,
  supplementExplicitRoleSuggestions
} from '../services/hunyuanService.js'
import FieldEditor from './FieldEditor.vue'
import AiTaggingReport from './AiTaggingReport.vue'

const emit = defineEmits(['close', 'saved'])
const props = defineProps({
  // 主界面拖入视频文件触发入库时，由 App 传入的待入库文件
  initialFile: { type: Object, default: null }
})
const store = useLibraryStore()

// 维度步骤（Schema 驱动）；第 0 步是"基本信息"，之后每个维度一步
const dimSteps = computed(() => getWizardSteps())
const totalSteps = computed(() => dimSteps.value.length + 1) // +1 = 基本信息步

const stepIndex = ref(0) // 0=基本信息；1..N=各维度
const saving = ref(false)

// 草稿态素材（用工厂打底，保证 attributes 结构完整、随 Schema 生成）
// 默认素材类型：视频（用户高频入库场景，减少每次手动切换）
const form = ref(
  createItem({
    type: 'video',
    title: '',
    content: { src: '' },
    attributes: createEmptyAttributes()
  })
)

const typeOptions = [
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'link', label: '链接' },
  { key: 'text', label: '文字' }
]

// 从剪贴板粘贴图片作为封面图：读取剪贴板中的图片文件，转为压缩后的 base64 写入 content.src/poster
const pasting = ref(false)
const pasteError = ref('')
const fileInput = ref(null)
const aiFileInput = ref(null)
const aiDragging = ref(false)
const localPath = ref('')

const fileAccept = computed(() =>
  form.value.type === 'video' ? 'video/mp4,video/webm,video/ogg,.mp4' : 'image/jpeg,image/png,image/webp,.jpg,.png,.webp'
)

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function isVideoFile(file) {
  if (!file) return false
  return !!(
    (file.type && file.type.startsWith('video/')) ||
    /\.(mp4|webm|ogg|ogv|mov|m4v|avi|mkv)$/i.test(file.name || '')
  )
}

async function handleAssetFile(file) {
  if (!file) return false
  const isVideo = isVideoFile(file)
  const isImage = file.type.startsWith('image/')
  if (!isVideo && !isImage) {
    pasteError.value = '不支持的文件类型，请选择 MP4 视频或 JPG/PNG 图片'
    return false
  }
  if (isVideo && form.value.type !== 'video') {
    pasteError.value = '当前素材类型不是视频，请切换到「视频」类型后再导入视频文件'
    return false
  }
  if (isImage && form.value.type === 'video') {
    // 图片作为视频封面
    const dataUrl = await compressImageFile(file)
    setContentField({ poster: dataUrl })
    return true
  }

  pasting.value = true
  pasteError.value = ''
  let instantPreviewPending = true
  // 即时预览与正式资产处理并行：首帧/图片一旦可读就先显示，不等待复制和中点截帧。
  if (form.value.type === 'video') {
    captureVideoFirstFrame(file).then((poster) => {
      if (instantPreviewPending && form.value.type === 'video') setContentField({ poster })
    }).catch(() => {})
  } else if (form.value.type === 'image') {
    fileToDataURL(file).then((dataUrl) => {
      if (instantPreviewPending && form.value.type === 'image') setContentField({ src: dataUrl })
    }).catch(() => {})
  }
  // 文件复制与视频解码互不依赖，并行执行；截帧失败由用户选择重试或继续。
  const posterTask = form.value.type === 'video'
    ? captureVideoAnalysis(file).catch((error) => ({ error: error?.message || '本地视频画面读取失败' }))
    : null
  try {
    const itemId = form.value.id || createItem({}).id
    const { localPath: path, dataUrl } = await importLocalFile(file, itemId, form.value.type)

    if (path) {
      localPath.value = path
      setContentField({ localPath: path, src: path })
    }

    if (form.value.type === 'video') {
      if (aiAnalyzing.value) setAiStage(12)
      let analysis = await posterTask
      while (!analysis?.poster) {
        const retry = await askCoverRetry('本地视频', analysis?.error || '未获取到视频中点画面')
        if (!retry) break
        setAiStage(12)
        analysis = await captureVideoAnalysis(file).catch((error) => ({ error: error?.message || '本地视频画面读取失败' }))
      }
      if (analysis?.poster) setContentField({ poster: analysis.poster })
      instantPreviewPending = false
      setContentField({
        duration: analysis?.duration || 0,
        coverError: analysis?.poster ? '' : (analysis?.error || '未获取到视频中点画面'),
        sourceMetadata: {
          platform: '本地视频',
          title: form.value.title || file.name.replace(/\.[^.]+$/, ''),
          fileName: file.name,
          fileSize: file.size || 0,
          mimeType: file.type || '',
          width: analysis?.width || 0,
          height: analysis?.height || 0,
          description: `本地视频文件：${file.name}`,
          tags: [],
          author: '',
          audio: '',
          comments: [],
          collectionName: '',
          duration: analysis?.duration || 0,
          middleFrameTime: analysis?.middleFrameTime || 0,
          hasMiddleFrame: !!analysis?.poster,
          source: 'local_file',
          fetchedAt: new Date().toISOString()
        }
      })
      autoFillHint.value = analysis?.poster
        ? '本地视频已读取标题、元数据和中点画面，将按需联网识别标签'
        : '本地视频已导入，将结合标题与文件元数据联网识别标签'
    } else if (form.value.type === 'image') {
      // 图片：封面即图片本身
      const dataUrlOrCompressed = dataUrl || (await compressImageFile(file))
      instantPreviewPending = false
      setContentField({ src: dataUrlOrCompressed, localPath: path || '' })
    }
    return true
  } catch (err) {
    instantPreviewPending = false
    pasteError.value = '文件导入失败：' + (err?.message || '未知错误')
    return false
  } finally {
    pasting.value = false
  }
}

// 主界面或 AI 区域拖入文件时：强制按视频处理，导入、截帧和 AI 分析共用即时反馈。
async function importInitialFile(file) {
  if (!file) return false
  return runAiWorkflow(async (signal) => {
    const isVideo = isVideoFile(file)
    if (isVideo) form.value.type = 'video'
    if (!form.value.title.trim() && file.name) {
      form.value.title = file.name.replace(/\.[^.]+$/, '')
    }
    setAiStage(5)
    const imported = await handleAssetFile(file)
    throwIfAnalysisCancelled(signal)
    if (imported && isVideo) await performHunyuanAnalysis(signal)
    return imported
  })
}

async function onFileSelected(event) {
  const file = event.target.files?.[0]
  if (file) {
    if (isVideoFile(file)) await importInitialFile(file)
    else await handleAssetFile(file)
  }
  if (fileInput.value) fileInput.value.value = ''
}

async function onCoverDrop(e) {
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  if (isVideoFile(file)) await importInitialFile(file)
  else await handleAssetFile(file)
}

function onAiDragEnter(e) {
  if (Array.from(e.dataTransfer?.types || []).includes('Files')) aiDragging.value = true
}

async function onAiVideoDrop(e) {
  aiDragging.value = false
  if (aiAnalyzing.value || pasting.value) return
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  if (!isVideoFile(file)) {
    aiError.value = '请拖入视频文件，支持 MP4、WebM、MOV 等常见格式'
    return
  }
  aiError.value = ''
  await importInitialFile(file)
}

async function onAiFileSelected(event) {
  const file = event.target.files?.[0]
  if (file) await importInitialFile(file)
  if (aiFileInput.value) aiFileInput.value.value = ''
}

// 兜底：在封面区域内直接 Ctrl+V 时，从粘贴事件里取图片（部分浏览器对 clipboard.read() 有权限限制）
async function onCoverPaste(e) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (!file) continue
      pasteError.value = ''
      await handleAssetFile(file)
      e.preventDefault()
      return
    }
  }
}

// 点击按钮从系统剪贴板读取图片
async function pasteCoverFromClipboard() {
  pasting.value = true
  pasteError.value = ''
  try {
    if (window.museElectron?.readClipboardImage) {
      const result = await window.museElectron.readClipboardImage()
      if (result.empty) {
        pasteError.value = '剪贴板中没有找到图片'
        pasting.value = false
        return
      }
      const dataUrl = result.dataUrl
      await handleAssetFile(new File([dataUrlToBlob(dataUrl)], 'clipboard.png', { type: 'image/png' }))
      return
    }
    // 非 Electron 环境兜底
    const items = await navigator.clipboard.read()
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'))
      if (imageType) {
        const blob = await item.getType(imageType)
        await handleAssetFile(new File([blob], 'clipboard.png', { type: imageType }))
        return
      }
    }
    pasteError.value = '剪贴板中没有找到图片'
  } catch (err) {
    pasteError.value = '读取剪贴板失败，请改用拖拽或选择文件'
  } finally {
    pasting.value = false
  }
}

function dataUrlToBlob(dataUrl) {
  const arr = dataUrl.split(',')
  const mime = arr[0].match(/:(.*?);/)[1]
  const bstr = atob(arr[1])
  let n = bstr.length
  const u8arr = new Uint8Array(n)
  while (n--) u8arr[n] = bstr.charCodeAt(n)
  return new Blob([u8arr], { type: mime })
}

// 当前封面来源（video 取 poster，其余取 src），本地路径异步转换为可显示 URL。
const coverSource = computed(() =>
  form.value.type === 'video' ? form.value.content.poster || '' : form.value.content.src || ''
)
const { previewUrl: coverPreview, previewError: coverPreviewError, markPreviewError: markCoverPreviewError } = useAssetPreview(coverSource)

// 当前维度步（stepIndex>=1 时）
const currentDim = computed(() => (stepIndex.value >= 1 ? dimSteps.value[stepIndex.value - 1] : null))

function valueOf(dimKey, fieldKey) {
  return form.value.attributes?.[dimKey]?.[fieldKey]
}
function setValue(dimKey, fieldKey, val) {
  if (!form.value.attributes[dimKey]) form.value.attributes[dimKey] = {}
  form.value.attributes[dimKey][fieldKey] = val
}

// 内容字段：随 type 变化的主字段（简化，只暴露最关键的一个内容入口）
function setContentField(patch) {
  form.value.content = { ...form.value.content, ...patch }
}

// 提示条：粘贴分享文案后，展示"已自动补齐"的结果，方便用户知晓发生了什么
const autoFillHint = ref('')
const coverRetryPrompt = ref(null)
let coverRetryResolver = null

function askCoverRetry(platform, reason) {
  coverRetryPrompt.value = { platform, reason }
  return new Promise((resolve) => { coverRetryResolver = resolve })
}

function resolveCoverRetry(retry) {
  coverRetryPrompt.value = null
  coverRetryResolver?.(retry)
  coverRetryResolver = null
}

// 打开"添加素材"时自动检测一次系统剪贴板：若里面有链接，
// 用不打断操作的小提示条询问是否按"方案 A"自动匹配元数据。
const clipboardHint = ref(null) // { url, title, tags } | null

async function detectClipboardLinkOnOpen() {
  clipboardHint.value = null
  try {
    let text = ''
    if (window.museElectron?.readClipboardText) {
      const result = await window.museElectron.readClipboardText()
      text = result?.text || ''
    } else if (navigator.clipboard?.readText) {
      // 浏览器兜底：部分环境需要授权/页面聚焦，读取失败时静默忽略
      text = await navigator.clipboard.readText().catch(() => '')
    }
    if (!text) return
    const parsed = parseSharedText(text)
    if (!parsed.url) return
    clipboardHint.value = parsed
  } catch (e) {
    // 静默失败：剪贴板检测是增强能力，不能影响添加素材主流程
  }
}

function dismissClipboardHint() {
  clipboardHint.value = null
}

async function applyClipboardHint() {
  if (!clipboardHint.value) return
  const parsed = clipboardHint.value
  clipboardHint.value = null
  await applySharedTextAndMaybeAnalyze(parsed)
}

/**
 * 视频链接的网页解析可能耗时数秒，和后续 AI 请求放在同一个可观察工作流中。
 * 普通图片/文字链接不触发 AI，保持原有轻量粘贴行为。
 */
async function applySharedTextAndMaybeAnalyze(parsed, field = form.value.type === 'link' ? 'url' : 'src') {
  const shouldAnalyze = form.value.type === 'video' || /douyin\.com/i.test(parsed.url || '') || isBilibiliUrl(parsed.url || '')
  if (!shouldAnalyze) {
    await applyParsedSharedText(parsed, field)
    return
  }
  await runAiWorkflow(async (signal) => {
    setAiStage(5)
    await applyParsedSharedText(parsed, field)
    throwIfAnalysisCancelled(signal)
    if (form.value.type === 'video') await performHunyuanAnalysis(signal)
  })
}

// 抖音联网解析进行中标志（防止重复触发，也让UI能显示"解析中"状态）
const douyinFetching = ref(false)

/**
 * 统一应用分享文案：先保存链接和标题；游戏等分类只在完整资料到齐后由 AI 建议，
 * 不再根据单个话题提前写入，避免活动名、创作者计划被误认为游戏 / IP。
 */
async function applyParsedSharedText(parsed, field = form.value.type === 'link' ? 'url' : 'src') {
  const filled = []
  if (parsed.url) {
    setContentField({ [field]: parsed.url })
    filled.push('链接')
  }
  // 标题仅在当前为空时才自动填，避免覆盖用户已手动填写的内容
  if (parsed.title && !form.value.title.trim()) {
    form.value.title = parsed.title
    filled.push('标题')
  }
  if (parsed.rawText && /douyin\.com|bilibili\.com|b23\.tv/i.test(parsed.url || '')) {
    setContentField({
      sourceMetadata: {
        platform: /douyin\.com/i.test(parsed.url) ? '抖音' : 'B站',
        title: parsed.title || '',
        rawText: parsed.rawText,
        description: parsed.rawText,
        tags: parsed.tags || [],
        comments: []
      }
    })
  }
  autoFillHint.value = filled.length ? `已自动补齐：${filled.join('、')}` : ''

  // 完整资料到齐后再统一打标；链接解析阶段不创建、不预填游戏标签。
  if (canFetchDouyin() && /douyin\.com/i.test(parsed.url)) {
    await enrichFromVideoLink(parsed.url, '抖音')
  } else if (canFetchBilibili() && isBilibiliUrl(parsed.url)) {
    await enrichFromVideoLink(parsed.url, 'B站')
  }
}

async function onUrlPaste(e, field) {
  const pasted = e.clipboardData?.getData('text')

  // 统一走解析：无论粘贴的是"纯净链接"还是"整段分享文案"，链接框里最终都只落干净 URL；
  // 若文案里还带了标题/话题标签，一并识别并填到对应字段（纯链接场景下 title/tags 天然为空，不会产生副作用）。
  const parsed = parseSharedText(pasted)
  if (!parsed.url) {
    // 兜底：解析不出链接时，让粘贴按原生行为进行（避免吞掉用户输入）
    return
  }

  e.preventDefault()
  await applySharedTextAndMaybeAnalyze(parsed, field)
}

function onAiUrlInput(event) {
  const nextSource = event.target.value
  const previousSource = form.value.type === 'video' ? form.value.content.src || '' : ''
  form.value.type = 'video'
  if (nextSource !== previousSource) {
    localPath.value = ''
    setContentField({
      src: nextSource,
      poster: '',
      duration: 0,
      coverError: '',
      sourceMetadata: null
    })
    return
  }
  setContentField({ src: nextSource })
}

async function onAiUrlPaste(event) {
  form.value.type = 'video'
  aiError.value = ''
  pasteError.value = ''
  await onUrlPaste(event, 'src')
}

/** 将任一支持平台返回的统一结构应用到当前素材。 */
function applyVideoLinkResult(res, platform, originalUrl) {
  const shared = form.value.content.sourceMetadata || {}
  if (res.url && res.url !== originalUrl) {
    const field = form.value.content.url === originalUrl ? 'url' : 'src'
    setContentField({ [field]: res.url })
  }
  if (res.title) form.value.title = res.title
  if (res.coverLocal || res.cover) {
    setContentField({ poster: res.coverLocal || res.cover })
  }
  setContentField({
    duration: res.duration || 0,
    coverError: res.coverLocal
      ? ''
      : (res.coverError || res.middleFrameError || (res.cover ? '' : '未获取到可用封面')),
    sourceMetadata: {
      platform,
      url: res.url || originalUrl,
      title: res.title || shared.title || '',
      rawText: shared.rawText || '',
      description: [res.description, shared.rawText].filter(Boolean).filter((value, index, list) => list.indexOf(value) === index).join('\n'),
      tags: [...new Set([...(res.tags || []), ...(shared.tags || [])])],
      author: res.author || '',
      audio: res.audio || '',
      comments: res.comments || [],
      collectionName: res.collectionName || '',
      duration: res.duration || 0,
      middleFrameTime: res.middleFrameTime || 0,
      hasMiddleFrame: !!res.middleFrameLocal,
      source: res.source || '',
      fetchedAt: new Date().toISOString()
    }
  })
  if (form.value.type !== 'video') form.value.type = 'video'
}

function fetchVideoLinkResult(url, platform) {
  return platform === 'B站' ? fetchBilibiliMetadata(url) : fetchDouyinMetadata(url)
}

/** 链接资料与封面任一获取失败时主动询问；用户可重试，也可保留已有资料继续。 */
async function enrichFromVideoLink(url, platform) {
  if (douyinFetching.value) return
  douyinFetching.value = true
  if (aiAnalyzing.value) setAiStage(8)
  autoFillHint.value = `正在解析${platform}视频资料…`
  try {
    let res = await fetchVideoLinkResult(url, platform)
    while (!res.ok || !res.coverLocal) {
      if (res.ok) applyVideoLinkResult(res, platform, url)
      const reason = res.ok
        ? (res.coverError || res.middleFrameError || '未获取到可用封面')
        : (res.error || '视频资料与封面获取失败')
      autoFillHint.value = res.ok ? `${platform}资料已获取，但封面获取失败` : `${platform}视频资料获取失败`
      const retry = await askCoverRetry(platform, reason)
      if (!retry) return
      setAiStage(8)
      autoFillHint.value = `正在重新获取${platform}视频资料与封面…`
      res = await fetchVideoLinkResult(url, platform)
    }
    applyVideoLinkResult(res, platform, url)
    autoFillHint.value = `${platform}资料与视频封面已获取`
  } catch (error) {
    console.warn(`${platform}联网解析异常：`, error)
    autoFillHint.value = `${platform}联网解析异常，已保留现有资料`
    const retry = await askCoverRetry(platform, error?.message || '解析过程异常')
    if (retry) {
      douyinFetching.value = false
      await enrichFromVideoLink(url, platform)
    }
  } finally {
    douyinFetching.value = false
  }
}

const isFirst = computed(() => stepIndex.value === 0)
const isLast = computed(() => stepIndex.value === totalSteps.value - 1)

function next() {
  if (!isLast.value) stepIndex.value++
}
function prev() {
  if (!isFirst.value) stepIndex.value--
}
function goToStep(index) {
  // 允许自由跳转到任意步骤（每步均可跳过/存草稿，不强制按顺序填写）
  stepIndex.value = index
}
// 跳过：维度步不填，直接下一步（保持未标注）
function skip() {
  next()
}

const saveError = ref('')

async function finish() {
  saving.value = true
  saveError.value = ''
  try {
    const saved = await store.saveItem({ ...form.value, draft: false })
    emit('saved', saved)
  } catch (err) {
    saveError.value = '保存失败：' + (err?.message || '未知错误，请稍后重试或换一张更小的封面图')
  } finally {
    saving.value = false
  }
}

async function saveDraft() {
  saving.value = true
  saveError.value = ''
  try {
    const saved = await store.saveItem({ ...form.value, draft: true })
    emit('saved', saved)
  } catch (err) {
    saveError.value = '保存失败：' + (err?.message || '未知错误，请稍后重试或换一张更小的封面图')
  } finally {
    saving.value = false
  }
}

// 打开向导时，把「标签管理」中为各字段指定的默认标签预填进表单（用户仍可手动改/取消）。
// 未指定默认标签的字段保持"未标注"。默认值若已被删除（不在选项集合中）则跳过，避免悬空引用。
function applyDefaultTags() {
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      if (field.widget !== 'chips') return
      const def = store.defaultOf(dim.key, field.key)
      if (!def) return
      const options = field.options || store.optionsOf(field.collection)
      if (!options.includes(def)) return
      // 素材类型字段同步到表单顶层的类型选择按钮
      if (dim.key === 'meta' && field.key === 'type') {
        if (typeOptions.some((t) => t.key === def)) form.value.type = def
      }
      setValue(dim.key, field.key, field.multi ? [def] : def)
    })
  })
}

/* ---------------------------- AI 自动打标 ---------------------------- */
const aiAnalyzing = ref(false)
const aiError = ref('')
const aiSettings = ref({ supported: false, hasApiKey: false, model: 'hy4-flash' })
const aiModelLabel = computed(() => {
  const config = aiSettings.value
  const models = modelsForBaseUrl(config.baseUrl, config.timiaiModels)
  return models.find((item) => item.id === config.model)?.label || config.model
})
const aiReport = ref(null)
const aiReportAttributes = ref({})
const aiReportOpen = ref(false)
const aiProgress = ref(0)
const aiProgressText = ref('')
const aiElapsedSeconds = ref(0)
const aiPanel = ref(null)
let aiElapsedTimer = null
let activeAiController = null

async function loadHunyuanConfig() {
  try {
    aiSettings.value = await getHunyuanSettings()
  } catch (error) {
    aiError.value = error?.message || '读取 AI 配置失败'
  }
}

function goHunyuanSettings() {
  store.currentView = 'settings'
  emit('close')
}

function hasAnalysisInput() {
  const content = form.value.content || {}
  return !!(
    form.value.title.trim() ||
    form.value.note?.trim() ||
    content.body?.trim() ||
    content.url?.trim() ||
    content.poster ||
    content.cover ||
    content.src
  )
}

function setAiStage(progress) {
  aiProgress.value = progress
  aiProgressText.value = progress >= 100
    ? '打标完成'
    : progress >= 90
      ? '正在整理打标结果'
      : progress >= 20
        ? 'AI 正在分析素材'
        : '正在准备素材'
}

function throwIfAnalysisCancelled(signal) {
  if (!signal?.aborted) return
  const error = new Error('已停止本次 AI 分析')
  error.name = 'AbortError'
  throw error
}

/** 所有入口共用同一等待状态，避免重复请求，并保证提示先出现在屏幕上。 */
async function runAiWorkflow(task) {
  if (aiAnalyzing.value || saving.value) return false
  const controller = new AbortController()
  activeAiController = controller
  aiError.value = ''
  saveError.value = ''
  aiReportOpen.value = false
  aiElapsedSeconds.value = 0
  setAiStage(2)
  aiAnalyzing.value = true
  const startedAt = Date.now()
  aiElapsedTimer = setInterval(() => {
    aiElapsedSeconds.value = Math.floor((Date.now() - startedAt) / 1000)
  }, 500)
  await nextTick()
  aiPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  try {
    return await task(controller.signal)
  } catch (error) {
    aiProgress.value = 0
    aiProgressText.value = ''
    aiError.value = controller.signal.aborted || error?.name === 'AbortError'
      ? '已停止本次 AI 分析'
      : error?.message || 'AI 分析失败，请稍后重试'
    return false
  } finally {
    if (activeAiController === controller) activeAiController = null
    aiElapsedSeconds.value = Math.max(0, Math.round((Date.now() - startedAt) / 1000))
    clearInterval(aiElapsedTimer)
    aiElapsedTimer = null
    aiAnalyzing.value = false
  }
}

function stopAiAnalysis() {
  if (!aiAnalyzing.value || !activeAiController) return
  activeAiController.abort()
  resolveCoverRetry(false)
  aiReportOpen.value = false
  aiProgress.value = 0
  aiProgressText.value = '正在停止…'
  aiError.value = '已停止本次 AI 分析'
}

function onGlobalKeydown(event) {
  if (event.key !== 'Escape' || !aiAnalyzing.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  stopAiAnalysis()
}

function requestClose() {
  if (aiAnalyzing.value || saving.value) return
  emit('close')
}

function handleAiAnalysisProgress(progress) {
  if (progress?.type === 'started') {
    setAiStage(30)
  } else if (progress?.type === 'searching') {
    setAiStage(22)
  } else if (progress?.type === 'retrying') {
    setAiStage(10)
  } else if (progress?.type === 'streaming') {
    // 流式响应没有总长度，使用不确定进度动画即可。
    aiProgress.value = null
    aiProgressText.value = 'AI 正在分析素材'
  } else if (progress?.type === 'committed') {
    setAiStage(90)
  }
}

async function analyzeWithHunyuan() {
  return runAiWorkflow(performHunyuanAnalysis)
}

async function performHunyuanAnalysis(signal) {
  setAiStage(6)
  throwIfAnalysisCancelled(signal)
  const config = await getHunyuanSettings()
  throwIfAnalysisCancelled(signal)
  aiSettings.value = config
  if (!config.supported) throw new Error('AI 打标目前仅在 Muse 桌面版中可用')
  if (!config.hasApiKey) throw new Error('请先在设置中填写并保存 AI API Key')
  if (douyinFetching.value) throw new Error('请等待视频链接解析完成后再进行 AI 分析')
  if (!hasAnalysisInput()) throw new Error('请先拖入视频、粘贴视频链接或补充素材信息')

  setAiStage(10)
  // Schema 刷新与图片读取并行；只读取标签集合，不重载素材库。
  const [{ schema, collections }, image] = await Promise.all([
    store.refreshTaggingContext(),
    prepareAnalysisImage(form.value)
  ])
  throwIfAnalysisCancelled(signal)
  // 每次都用刚刷新的运行时 Schema 和 collections 构建提示词，新大类、新字段、新标签立即可见。
  const prompts = buildTaggingPrompts(form.value, { schema, collections })
  const sourceMetadata = form.value.content.sourceMetadata || null
  // 游戏已知但存在角色分类时仍联网核验人物；没有角色分类则保留原有按需搜索。
  const webSearchQuery = sourceMetadata
    ? buildGameSearchQuery(form.value, collections, schema)
    : ''
  setAiStage(20)
  const response = await requestHunyuan({
    ...prompts,
    imageUrls: image ? [image] : [],
    // 模型严格跟随设置页选择，链接与本地素材不再强制切换模型。
    model: config.model,
    maxTokens: sourceMetadata ? 2048 : 4096,
    disableThinking: true,
    jsonMode: true,
    webSearch: !!webSearchQuery,
    webSearchQuery,
    allowOutputRetry: !sourceMetadata,
    timeoutMs: sourceMetadata ? 120000 : 90000
  }, handleAiAnalysisProgress, { signal })
  throwIfAnalysisCancelled(signal)
  if (!response.ok) throw new Error(response.error || 'AI 分析失败')

  setAiStage(90)
  const reviewed = supplementExplicitRoleSuggestions(normalizeTaggingReport(response.content, {
    schema,
    collections
  }), form.value, { schema, collections })
  const normalized = completeLinkReport(reviewed, sourceMetadata)
  normalized.model = response.model || config.model
  normalized.analyzedAt = new Date().toISOString()
  normalized.usage = response.usage || null
  normalized.sourceMetadata = sourceMetadata
  normalized.webSources = response.searchResults || []
  normalized.webSearch = response.webSearch || null
  if (response.webSearch?.fallback) normalized.warnings.push(response.webSearch.fallback)
  aiReportAttributes.value = createReportAttributes(form.value, normalized, schema)
  aiReport.value = normalized
  setAiStage(100)
  aiReportOpen.value = true
  return true
}

async function retryHunyuanAnalysis() {
  aiReportOpen.value = false
  await analyzeWithHunyuan()
}

/** 只有用户逐项处理未匹配标签并点击确认后，才写入批准的新标签和正式素材。 */
async function confirmAiImport({ attributes, newOptions }) {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    for (const addition of newOptions) {
      await store.addOptionTo(addition.collection, addition.value)
    }
    const saved = await store.saveItem({
      ...form.value,
      attributes,
      draft: false
    })
    aiReportOpen.value = false
    emit('saved', saved)
  } catch (error) {
    saveError.value = 'AI 打标入库失败：' + (error?.message || '未知错误，请稍后重试')
    aiReportOpen.value = false
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKeydown, true)
  applyDefaultTags()
  loadHunyuanConfig()
  // 主界面拖入视频打开向导的场景：默认标签可能把类型改走，先按拖入文件强制回视频再导入
  if (props.initialFile) {
    await importInitialFile(props.initialFile)
  }
  detectClipboardLinkOnOpen()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown, true)
  activeAiController?.abort()
  activeAiController = null
  resolveCoverRetry(false)
  clearInterval(aiElapsedTimer)
  aiElapsedTimer = null
})
</script>

<template>
  <div class="wiz-mask" @click.self="requestClose">
    <div class="wizard" role="dialog" aria-modal="true" :aria-busy="aiAnalyzing">
      <header class="wiz-head">
        <div class="wiz-title-wrap">
          <h2 class="wiz-title">添加素材</h2>
          <span class="wiz-progress">第 {{ stepIndex + 1 }} / {{ totalSteps }} 步</span>
        </div>
        <button class="btn icon" title="关闭" :disabled="aiAnalyzing || saving" @click="requestClose">×</button>
      </header>

      <!-- 步骤指示：基本信息 + 各维度（遍历生成），已到达过的步骤可点击跳转 -->
      <div class="steps">
        <button
          type="button"
          class="step-pill"
          :class="{ on: stepIndex === 0, reachable: true }"
          :disabled="aiAnalyzing || saving"
          @click="stepIndex = 0"
        >基本信息</button>
        <button
          v-for="(dim, i) in dimSteps"
          :key="dim.key"
          type="button"
          class="step-pill reachable"
          :class="{ on: stepIndex === i + 1 }"
          :disabled="aiAnalyzing || saving"
          @click="goToStep(i + 1)"
        >
          <span class="dot" :style="{ background: dim.color }"></span>{{ dim.label }}
        </button>
      </div>

      <!-- 打开向导时检测到剪贴板链接：由用户确认后填入并自动进行 AI 打标 -->
      <div v-if="clipboardHint" class="wiz-clip-hint">
        <span class="wiz-clip-text">检测到剪贴板中有链接，是否填入并自动进行 AI 打标？</span>
        <div class="wiz-clip-actions">
          <button class="btn ghost sm" type="button" @click="dismissClipboardHint">否</button>
          <button class="btn solid sm" type="button" @click="applyClipboardHint">是</button>
        </div>
      </div>

      <div class="wiz-body">
        <Transition name="wiz-step" mode="out-in">
          <div :key="stepIndex" class="wiz-step-page">
        <!-- 第 0 步：基本信息 -->
        <div v-if="isFirst" class="basic">
          <label class="fld">
            <span class="fld-label">素材类型</span>
            <div class="type-row">
              <button
                v-for="t in typeOptions"
                :key="t.key"
                type="button"
                class="chip"
                :class="{ on: form.type === t.key }"
                @click="form.type = t.key"
              >{{ t.label }}</button>
            </div>
          </label>

          <label class="fld">
            <span class="fld-label">标题</span>
            <input v-model="form.title" class="input" placeholder="给这条素材起个名字" />
          </label>

          <label v-if="form.type !== 'video'" class="fld">
            <span class="fld-label">
              {{ form.type === 'link' ? '链接地址' : form.type === 'text' ? '正文内容' : '媒体地址（URL）' }}
            </span>
            <input
              v-if="form.type === 'link'"
              :value="form.content.url || ''"
              class="input"
              placeholder="https://…"
              @input="setContentField({ url: $event.target.value })"
              @paste="onUrlPaste($event, 'url')"
            />
            <textarea
              v-else-if="form.type === 'text'"
              :value="form.content.body || ''"
              class="input"
              rows="4"
              placeholder="粘贴文案 / 金句…"
              @input="setContentField({ body: $event.target.value })"
            ></textarea>
            <input
              v-else
              :value="form.content.src || ''"
              class="input"
              placeholder="图片 / 视频 URL"
              @input="setContentField({ src: $event.target.value })"
              @paste="onUrlPaste($event, 'src')"
            />
            <span v-if="autoFillHint" class="auto-fill-hint">{{ autoFillHint }}</span>
          </label>

      <!-- 图片封面 / 本地文件；视频导入与中点帧预览统一放在下方 AI 区域 -->
      <label v-if="form.type === 'image'" class="fld">
        <span class="fld-label">封面 / 本地图片文件</span>
        <div
          class="cover-box"
          tabindex="0"
          @paste="onCoverPaste"
          @dragover.prevent
          @drop.prevent="onCoverDrop"
        >
          <img v-if="coverPreview && !coverPreviewError" :src="coverPreview" class="cover-preview" alt="封面预览" @error="markCoverPreviewError" />
          <div v-else class="cover-placeholder">
            点击此区域后按 Ctrl+V 粘贴图片，或拖拽文件到此处
          </div>
          <div class="cover-actions">
            <input ref="fileInput" type="file" :accept="fileAccept" style="display: none" @change="onFileSelected" />
            <button type="button" class="btn ghost cover-btn" :disabled="pasting" @click="fileInput?.click()">
              选择本地文件
            </button>
            <button type="button" class="btn ghost cover-btn" :disabled="pasting" @click="pasteCoverFromClipboard">
              {{ pasting ? '读取中…' : '从剪贴板粘贴' }}
            </button>
          </div>
        </div>
        <span v-if="localPath" class="cover-hint">已关联本地文件：{{ localPath }}</span>
        <span v-if="pasteError" class="cover-error">{{ pasteError }}</span>
      </label>

          <label class="fld">
            <span class="fld-label">备注（可选）</span>
            <input v-model="form.note" class="input" placeholder="备注 / 灵感来源说明" />
          </label>

          <section ref="aiPanel" class="ai-panel">
            <div class="ai-panel-head">
              <div>
                <h3>AI 自动打标</h3>
                <p>结合元数据、视频中点帧及按需联网核验，生成报告后由你确认入库。</p>
              </div>
              <span v-if="aiSettings.hasApiKey" class="ai-state">
                {{ aiModelLabel }} · 已配置
              </span>
            </div>

            <div
              class="ai-source"
              :class="{ dragging: aiDragging, disabled: aiAnalyzing || pasting }"
              @dragenter.prevent="onAiDragEnter"
              @dragover.prevent
              @dragleave.prevent="aiDragging = false"
              @drop.prevent="onAiVideoDrop"
            >
              <input
                ref="aiFileInput"
                type="file"
                accept="video/mp4,video/webm,video/ogg,.mp4,.webm,.mov,.m4v,.avi,.mkv"
                style="display: none"
                @change="onAiFileSelected"
              />
              <div class="ai-source-main">
                <img v-if="form.type === 'video' && coverPreview && !coverPreviewError" :src="coverPreview" class="ai-video-poster" alt="视频封面预览" @error="markCoverPreviewError" />
                <div class="ai-source-copy">
                  <strong>{{ pasting ? '正在导入视频并提取中点帧…' : '拖入本地视频到这里' }}</strong>
                  <span>或粘贴抖音、B 站视频链接，自动解析内容并打标</span>
                </div>
                <button type="button" class="btn ghost ai-select-btn" :disabled="aiAnalyzing || pasting" @click="aiFileInput?.click()">
                  选择视频
                </button>
              </div>
              <input
                :value="form.type === 'video' ? form.content.src || '' : ''"
                class="input ai-url-input"
                type="url"
                placeholder="粘贴抖音或 B 站视频链接后自动分析"
                :disabled="aiAnalyzing || pasting"
                @input="onAiUrlInput"
                @paste="onAiUrlPaste"
              />
              <span v-if="form.type === 'video' && localPath" class="cover-hint">已关联本地文件：{{ localPath }}</span>
              <span v-if="form.type === 'video' && autoFillHint" class="auto-fill-hint">{{ autoFillHint }}</span>
              <span v-if="form.type === 'video' && pasteError" class="cover-error">{{ pasteError }}</span>
            </div>

            <p v-if="!aiSettings.supported" class="ai-hint">请在 Muse 桌面版中使用 AI 打标。</p>
            <p v-else-if="!aiSettings.hasApiKey" class="ai-hint">尚未配置 API Key，可先到设置中完成配置。</p>

            <div v-if="aiAnalyzing || aiProgress === 100" class="ai-analysis-progress">
              <div
                class="ai-progress-track"
                role="progressbar"
                aria-label="AI 分析进度"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="aiProgress === null ? undefined : aiProgress"
                :aria-valuetext="aiProgressText"
              >
                <div
                  class="ai-progress-fill"
                  :class="{ streaming: aiProgress === null }"
                  :style="aiProgress === null ? {} : { width: `${aiProgress}%` }"
                ></div>
              </div>
              <div class="ai-progress-meta" aria-live="polite">
                <span>{{ aiProgressText }}</span>
                <span v-if="aiAnalyzing">已等待 {{ aiElapsedSeconds }} 秒</span>
                <span v-else-if="aiProgress === 100">用时 {{ aiElapsedSeconds }} 秒</span>
              </div>
              <div v-if="aiAnalyzing" class="ai-wait-hint">按 Esc 可强制停止本次分析</div>
            </div>

            <p v-if="aiError" class="ai-error">{{ aiError }}</p>
            <div class="ai-actions">
              <button v-if="aiSettings.supported && !aiSettings.hasApiKey" type="button" class="btn ghost" @click="goHunyuanSettings">
                去配置 API Key
              </button>
              <button type="button" class="btn solid" :disabled="aiAnalyzing || saving || pasting || douyinFetching" @click="analyzeWithHunyuan">
                {{ aiAnalyzing ? 'AI 分析中…' : aiProgress === 100 ? '重新生成打标报告' : '生成打标报告' }}
              </button>
            </div>
          </section>
        </div>

        <!-- 维度步：遍历该维度字段，统一用 FieldEditor -->
        <div v-else class="dim-step">
          <h3 class="dim-title">
            <span class="dot" :style="{ background: currentDim.color }"></span>{{ currentDim.label }}
          </h3>
          <p class="dim-hint">按需填写，拿不准可留空或点"跳过这一步"，之后随时能在素材护照补全。</p>
          <div v-for="field in currentDim.fields" :key="field.key" class="fld">
            <span class="fld-label">{{ field.label }}</span>
            <FieldEditor
              :field="field"
              :dot-color="currentDim.color"
              :model-value="valueOf(currentDim.key, field.key)"
              @update:model-value="(v) => setValue(currentDim.key, field.key, v)"
            />
          </div>
        </div>
          </div>
        </Transition>
      </div>

      <!-- 底部操作：上一步 / 跳过 / 存草稿 / 下一步|完成 -->
      <footer class="wiz-foot">
        <button class="btn ghost" :disabled="isFirst || aiAnalyzing || saving" @click="prev">上一步</button>
        <div class="foot-right">
          <span v-if="saveError" class="save-error">{{ saveError }}</span>
          <button class="btn ghost" :disabled="saving || aiAnalyzing" @click="saveDraft">存草稿</button>
          <button v-if="!isFirst && !isLast" class="btn ghost" :disabled="aiAnalyzing || saving" @click="skip">跳过这一步</button>
          <button v-if="!isLast" class="btn solid" :disabled="aiAnalyzing || saving" @click="next">下一步</button>
          <button v-else class="btn solid" :disabled="saving || aiAnalyzing" @click="finish">
            {{ saving ? '保存中…' : '完成入库' }}
          </button>
        </div>
      </footer>
    </div>

    <Transition name="status-float">
      <div v-if="aiAnalyzing" class="ai-floating-progress" role="status" aria-live="polite">
        <span class="ai-spinner" aria-hidden="true"></span>
        <div class="ai-floating-copy">
          <strong>{{ aiProgressText || 'AI 打标处理中' }}</strong>
          <span>已等待 {{ aiElapsedSeconds }} 秒 · 按 Esc 强制停止</span>
        </div>
      </div>
    </Transition>

    <Transition name="dialog-pop">
      <div v-if="coverRetryPrompt" class="cover-retry-mask" @click.self="resolveCoverRetry(false)">
        <div class="cover-retry-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cover-retry-title">
          <h3 id="cover-retry-title">{{ coverRetryPrompt.platform }}封面获取失败</h3>
          <p>{{ coverRetryPrompt.reason }}</p>
          <p class="cover-retry-note">可以重新获取，也可以暂不获取封面，使用已有资料继续 AI 打标。</p>
          <div class="cover-retry-actions">
            <button type="button" class="btn ghost" @click="resolveCoverRetry(false)">暂不获取，继续</button>
            <button type="button" class="btn solid" @click="resolveCoverRetry(true)">重试</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="report-fade">
      <AiTaggingReport
        v-if="aiReportOpen && aiReport"
        :report="aiReport"
        :attributes="aiReportAttributes"
        :item="form"
        :saving="saving"
        @close="aiReportOpen = false"
        @retry="retryHunyuanAnalysis"
        @confirm="confirmAiImport"
      />
    </Transition>
  </div>
</template>

<style scoped>
.wiz-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 16px;
  z-index: 50;
  overflow-y: auto;
}
.wizard {
  width: 100%;
  max-width: 640px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
  display: flex;
  flex-direction: column;
}
.wiz-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
}
.wiz-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.wiz-title {
  margin: 0;
  font-size: var(--fs-card-title);
  font-weight: 600;
}
.wiz-progress {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.steps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border);
}
.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 10px;
  background: var(--bg);
  cursor: default;
  font-family: inherit;
}
.step-pill.on {
  color: var(--text-primary);
  border-color: var(--text-primary);
  font-weight: 600;
}
.step-pill.reachable {
  cursor: pointer;
}
.step-pill.reachable:hover {
  border-color: var(--text-secondary);
  color: var(--text-primary);
}
.wiz-clip-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 20px 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.wiz-clip-text {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.wiz-clip-actions {
  display: flex;
  gap: 8px;
  flex: none;
}
.btn.sm {
  padding: 4px 10px;
  font-size: var(--fs-meta);
}
.wiz-body {
  padding: 20px;
  min-height: 220px;
}
.basic,
.dim-step {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.wiz-step-enter-active,
.wiz-step-leave-active {
  transition: opacity var(--motion-fast) var(--ease-standard), transform var(--motion-fast) var(--ease-standard);
}
.wiz-step-enter-from {
  opacity: 0;
  transform: translateY(5px);
}
.wiz-step-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
.dim-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
}
.dim-hint {
  margin: -8px 0 0;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fld-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.input {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 8px 10px;
  font-size: var(--fs-body);
  font-family: inherit;
  width: 100%;
}
.type-row {
  display: flex;
  gap: 6px;
}
.chip {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  border-radius: 999px;
  padding: 5px 14px;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.chip.on {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.cover-box {
  border: 1px dashed var(--border);
  border-radius: var(--radius-control);
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  outline: none;
}
.cover-box:focus {
  border-color: var(--text-secondary);
}
.cover-preview {
  width: 96px;
  height: 64px;
  object-fit: cover;
  border-radius: 4px;
  flex: none;
  background: var(--bg);
}
.cover-placeholder {
  flex: 1;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.cover-actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cover-btn {
  flex: none;
  white-space: nowrap;
}
.cover-hint {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  word-break: break-all;
}
.cover-error {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
.auto-fill-hint {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
.save-error {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
  align-self: center;
}
.ai-panel {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.ai-panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.ai-panel h3 {
  margin: 0 0 5px;
  font-size: var(--fs-body);
  font-weight: 600;
}
.ai-panel p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.ai-state {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.ai-source {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-control);
  transition: border-color var(--transition), background var(--transition), opacity var(--transition);
}
.ai-source.dragging {
  border-color: var(--text-primary);
  background: var(--surface);
}
.ai-source.disabled {
  opacity: 0.65;
}
.ai-source-main {
  display: flex;
  align-items: center;
  gap: 12px;
}
.ai-source-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ai-source-copy strong {
  font-size: var(--fs-body);
  font-weight: 500;
}
.ai-source-copy span {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.ai-video-poster {
  width: 112px;
  height: 72px;
  flex: none;
  object-fit: cover;
  border-radius: 4px;
  background: var(--surface);
}
.ai-select-btn {
  flex: none;
  white-space: nowrap;
}
.ai-url-input {
  box-sizing: border-box;
  background: var(--surface);
  color: var(--text-primary);
  outline: none;
}
.ai-url-input:focus {
  border-color: var(--text-secondary);
}
.ai-analysis-progress {
  margin-top: 12px;
}
.ai-progress-track {
  height: 8px;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
}
.ai-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--text-primary);
  transition: width 180ms ease-out;
}
.ai-progress-fill.streaming {
  width: 35%;
  animation: ai-streaming 1.4s ease-in-out infinite;
}
.ai-progress-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.ai-scope,
.ai-wait-hint {
  margin-top: 5px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.ai-floating-progress {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 70;
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(520px, calc(100vw - 32px));
  padding: 13px 16px;
  transform: translateX(-50%);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: var(--shadow-hover);
}
.ai-spinner {
  width: 18px;
  height: 18px;
  flex: none;
  border: 2px solid var(--border);
  border-top-color: var(--text-primary);
  border-radius: 50%;
  animation: ai-spin 0.8s linear infinite;
}
.ai-floating-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.ai-floating-copy strong {
  color: var(--text-primary);
  font-size: var(--fs-body);
  font-weight: 600;
}
.ai-floating-copy span {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
@keyframes ai-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .ai-spinner,
  .ai-progress-fill.streaming {
    animation-duration: 2.4s;
  }
}
@keyframes ai-streaming {
  from { transform: translateX(-110%); }
  to { transform: translateX(300%); }
}
.cover-retry-mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--overlay);
}
.cover-retry-dialog {
  width: min(420px, 100%);
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: var(--shadow-hover);
}
.cover-retry-dialog h3 {
  margin: 0 0 12px;
  color: var(--text-primary);
  font-size: var(--fs-card-title);
}
.cover-retry-dialog p {
  margin: 0 0 10px;
  color: var(--text-primary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  word-break: break-word;
}
.cover-retry-dialog .cover-retry-note {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.cover-retry-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}
.status-float-enter-active,
.status-float-leave-active {
  transition: opacity var(--transition), transform var(--transition);
}
.status-float-enter-from,
.status-float-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
.dialog-pop-enter-active,
.dialog-pop-leave-active,
.report-fade-enter-active,
.report-fade-leave-active {
  transition: opacity var(--motion-slow) var(--ease-standard);
}
.dialog-pop-enter-active .cover-retry-dialog,
.dialog-pop-leave-active .cover-retry-dialog,
.report-fade-enter-active :deep(.report),
.report-fade-leave-active :deep(.report) {
  transition: opacity var(--motion-slow) var(--ease-emphasized), transform var(--motion-slow) var(--ease-emphasized);
}
.dialog-pop-enter-from,
.dialog-pop-leave-to,
.report-fade-enter-from,
.report-fade-leave-to {
  opacity: 0;
}
.dialog-pop-enter-from .cover-retry-dialog,
.dialog-pop-leave-to .cover-retry-dialog,
.report-fade-enter-from :deep(.report),
.report-fade-leave-to :deep(.report) {
  opacity: 0;
  transform: translateY(8px) scale(0.985);
}
.ai-panel .ai-hint,
.ai-panel .ai-error {
  margin-top: 8px;
}
.ai-panel .ai-error {
  color: var(--text-primary);
}
.ai-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.wiz-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 20px;
  border-top: 1px solid var(--border);
}
.foot-right {
  display: flex;
  gap: 8px;
}
.btn {
  border-radius: var(--radius-control);
  padding: 8px 16px;
  font-size: var(--fs-body);
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.btn.ghost:hover:not(:disabled) {
  border-color: var(--text-secondary);
}
.btn.solid {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.btn.solid:hover {
  background: var(--accent-hover);
}
.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.btn.icon {
  padding: 4px 10px;
  font-size: 18px;
  line-height: 1;
  border: none;
  background: none;
}

/* 根遮罩由 App 卸载前过渡，内部面板使用相同节奏。 */
.wiz-fade-enter-active,
.wiz-fade-leave-active {
  transition: opacity var(--motion-slow) var(--ease-standard);
}
.wiz-fade-enter-active .wizard,
.wiz-fade-leave-active .wizard {
  transition: opacity var(--motion-slow) var(--ease-emphasized), transform var(--motion-slow) var(--ease-emphasized);
}
.wiz-fade-enter-from,
.wiz-fade-leave-to {
  opacity: 0;
}
.wiz-fade-enter-from .wizard,
.wiz-fade-leave-to .wizard {
  opacity: 0;
  transform: translateY(10px) scale(0.985);
}
</style>
