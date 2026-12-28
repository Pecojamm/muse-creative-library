<script setup>
/**
 * ItemPassport —— 素材护照（功能设计文档 §1.6）
 *
 * 单条素材的"全貌档案"：上方内容预览，下方按 5 维度分区展示所有标签字段。
 * ★ Schema 驱动：维度分区、字段行全部遍历 filterSchema 生成，不写死。
 *   新增字段配置 → 护照对应维度区自动多出一行可编辑项。
 * 未标注字段显示灰色"未标注"提示（§1.6）。
 * 每个字段就地可编辑（复用 FieldEditor），编辑后"保存"落库。
 *
 * 颜色红线：护照本体黑白灰；维度标题圆点、选中 chip 圆点用维度色点缀；内容预览是素材本身。
 */
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
/* global window */
import { filterSchema } from '../config/filterSchema.js'
import { isUnlabeled } from '../models/Item.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import { importLocalFile, captureVideoPoster, compressImageFile } from '../services/fileAssetService.js'
import { useAssetPreview } from '../services/assetPreviewService.js'
import { recoverItemCover } from '../services/coverRecoveryService.js'
import { extractFirstUrl, parseSharedText } from '../utils/urlUtils.js'
import FieldEditor from './FieldEditor.vue'
import MediaPlaceholder from './MediaPlaceholder.vue'

const props = defineProps({
  item: { type: Object, required: true }
})
const emit = defineEmits(['close', 'saved'])

const store = useLibraryStore()

// 编辑副本（深拷贝，避免直接改 store 中的对象）
const draft = ref(clone(props.item))
watch(
  () => props.item,
  (v) => (draft.value = clone(v))
)
function clone(obj) {
  return JSON.parse(JSON.stringify(obj))
}

const dimensions = computed(() => filterSchema.dimensions)

// 读/写某字段值（按 维度key/字段key，不写死）
function valueOf(dimKey, fieldKey) {
  return draft.value.attributes?.[dimKey]?.[fieldKey]
}
function setValue(dimKey, fieldKey, val) {
  if (!draft.value.attributes[dimKey]) draft.value.attributes[dimKey] = {}
  draft.value.attributes[dimKey][fieldKey] = val
}
function unlabeled(dimKey, fieldKey) {
  return isUnlabeled(valueOf(dimKey, fieldKey))
}

const editing = ref(false)
const saving = ref(false)
const deleting = ref(false)
const deleteConfirmOpen = ref(false)
const deleteError = ref('')
const coverRetrying = ref(false)
const coverRetryMessage = ref('')

async function removeCurrentItem() {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    await store.removeItem(props.item.id)
    deleteConfirmOpen.value = false
    emit('close')
  } catch (error) {
    deleteError.value = error?.message || '删除失败，请稍后重试'
  } finally {
    deleting.value = false
  }
}

watch(
  () => props.item.id,
  () => {
    editing.value = false
    deleteConfirmOpen.value = false
    deleteError.value = ''
    coverRetryMessage.value = ''
    detectClipboardLink()
  }
)

// ---- 基本信息编辑：标题 / URL·正文 / 封面（本地文件·剪贴板） / 备注 ----
function setDraftContentField(patch) {
  draft.value.content = { ...draft.value.content, ...patch }
}

function onUrlPaste(e, field) {
  const pasted = e.clipboardData?.getData('text')
  const trimmed = (pasted || '').trim()
  // 如果粘贴内容本身已是 http(s) 开头的纯链接，直接正常粘贴
  if (/^https?:\/\//i.test(trimmed)) return
  const extracted = extractFirstUrl(pasted)
  if (extracted) {
    e.preventDefault()
    setDraftContentField({ [field]: extracted })
  }
}

const basicPasting = ref(false)
const basicPasteError = ref('')
const basicFileInput = ref(null)
const basicLocalPath = ref('')

const basicFileAccept = computed(() =>
  draft.value.type === 'video'
    ? 'video/mp4,video/webm,video/ogg,.mp4'
    : 'image/jpeg,image/png,image/webp,.jpg,.png,.webp'
)

// 编辑态下的封面预览（video 取 poster，其余取 src）
const draftCoverSource = computed(() =>
  draft.value.type === 'video' ? draft.value.content?.poster || '' : draft.value.content?.src || ''
)
const {
  previewUrl: draftCoverPreview,
  previewError: draftCoverError,
  markPreviewError: markDraftCoverError
} = useAssetPreview(draftCoverSource)

async function handleBasicAssetFile(file) {
  if (!file) return
  const isVideo = file.type.startsWith('video/')
  const isImage = file.type.startsWith('image/')
  if (!isVideo && !isImage) {
    basicPasteError.value = '不支持的文件类型，请选择 MP4 视频或 JPG/PNG 图片'
    return
  }
  if (isVideo && draft.value.type !== 'video') {
    basicPasteError.value = '当前素材类型不是视频，无法导入视频文件'
    return
  }
  if (isImage && draft.value.type === 'video') {
    const dataUrl = await compressImageFile(file)
    setDraftContentField({ poster: dataUrl, coverError: '' })
    return
  }

  basicPasting.value = true
  basicPasteError.value = ''
  try {
    const { localPath: path, dataUrl } = await importLocalFile(file, draft.value.id, draft.value.type)

    if (path) {
      basicLocalPath.value = path
      setDraftContentField({ localPath: path, src: path })
    }

    if (draft.value.type === 'video') {
      try {
        const poster = await captureVideoPoster(file)
        setDraftContentField({ poster, coverError: '' })
      } catch (e) {
        setDraftContentField({ coverError: e?.message || '视频封面截取失败' })
        console.warn('视频首帧截取失败：', e)
      }
    } else if (draft.value.type === 'image') {
      const dataUrlOrCompressed = dataUrl || (await compressImageFile(file))
      setDraftContentField({ src: dataUrlOrCompressed, localPath: path || '', coverError: '' })
    }
  } catch (err) {
    basicPasteError.value = '文件导入失败：' + (err?.message || '未知错误')
  } finally {
    basicPasting.value = false
  }
}

async function onBasicFileSelected(event) {
  const file = event.target.files?.[0]
  if (file) await handleBasicAssetFile(file)
  if (basicFileInput.value) basicFileInput.value.value = ''
}

async function onBasicCoverDrop(e) {
  const file = e.dataTransfer?.files?.[0]
  if (file) await handleBasicAssetFile(file)
}

async function onBasicCoverPaste(e) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (!file) continue
      basicPasteError.value = ''
      await handleBasicAssetFile(file)
      e.preventDefault()
      return
    }
  }
}

async function pasteBasicCoverFromClipboard() {
  basicPasting.value = true
  basicPasteError.value = ''
  try {
    if (window.museElectron?.readClipboardImage) {
      const result = await window.museElectron.readClipboardImage()
      if (result.empty) {
        basicPasteError.value = '剪贴板中没有找到图片'
        basicPasting.value = false
        return
      }
      const dataUrl = result.dataUrl
      await handleBasicAssetFile(new File([dataUrlToBlob(dataUrl)], 'clipboard.png', { type: 'image/png' }))
      return
    }
    // 非 Electron 环境兜底
    const items = await navigator.clipboard.read()
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'))
      if (imageType) {
        const blob = await item.getType(imageType)
        await handleBasicAssetFile(new File([blob], 'clipboard.png', { type: imageType }))
        return
      }
    }
    basicPasteError.value = '剪贴板中没有找到图片'
  } catch (err) {
    basicPasteError.value = '读取剪贴板失败，请改用拖拽或选择文件'
  } finally {
    basicPasting.value = false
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

async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const saved = await store.saveItem({ ...draft.value, draft: false })
    editing.value = false
    emit('saved', saved)
  } finally {
    saving.value = false
  }
}

const cover = computed(() => {
  const c = props.item.content || {}
  switch (props.item.type) {
    case 'image':
      return c.src || ''
    case 'video':
      return c.poster || '' // 视频封面专用字段，src 是视频地址不是图片
    case 'link':
      return c.cover || c.favicon || ''
    case 'text':
    default:
      return ''
  }
})
const { previewUrl: coverUrl, previewError: coverError, markPreviewError: markCoverError } = useAssetPreview(cover)

const showCoverRetry = computed(() =>
  props.item.type !== 'text' && !!(
    props.item.content?.coverError || coverError.value || !cover.value
  )
)
const coverFailureReason = computed(() =>
  props.item.content?.coverError ||
  (coverError.value ? '封面文件无法读取' : '尚未生成可用封面')
)

async function retryCover() {
  if (coverRetrying.value || deleting.value) return
  coverRetrying.value = true
  coverRetryMessage.value = ''
  try {
    const contentPatch = await recoverItemCover(props.item)
    const saved = await store.saveItem({
      ...props.item,
      content: { ...props.item.content, ...contentPatch, coverError: '' }
    })
    draft.value = clone(saved)
    coverRetryMessage.value = '封面已重新获取并保存'
    emit('saved', saved)
  } catch (error) {
    const reason = error?.message || '封面重新获取失败，请稍后重试'
    coverRetryMessage.value = `重试失败：${reason}`
    // 保留旧封面和其他内容，只记录失败原因，便于下次进入详情继续重试。
    try {
      const saved = await store.saveItem({
        ...props.item,
        content: { ...props.item.content, coverError: reason }
      })
      draft.value = clone(saved)
      emit('saved', saved)
    } catch {
      coverRetryMessage.value += '（失败状态未能保存）'
    }
  } finally {
    coverRetrying.value = false
  }
}

// ---- 封面点击播放：与详情页底部"打开原视频"行为一致 ----
// 本地文件 → 系统默认播放器；抖音/远程链接 → 系统浏览器直接打开。
const canPlayVideo = computed(() => {
  if (props.item.type !== 'video' || editing.value || !cover.value) return false
  const c = props.item.content || {}
  return !!(c.localPath || c.src || c.poster)
})

async function playVideo() {
  const c = props.item.content || {}
  // 与底部链接优先级一致：localPath（资产库）→ src（本地路径或 URL）→ poster
  const target = c.localPath || c.src || c.poster || ''
  if (!target) return
  if (isClickableUrl(target)) {
    await openExternalLink(toAbsoluteUrl(target))
  } else if (isLocalFilePath(target)) {
    await openLocalFile(target)
  }
}
const typeLabel = computed(
  () => ({ image: '图片', video: '视频', link: '链接', text: '文字' }[props.item.type] || props.item.type)
)

function fmtDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const list = computed(() => store.filtered)
const currentIndex = computed(() => list.value.findIndex((it) => it.id === props.item.id))
const hasPrev = computed(() => currentIndex.value > 0)
const hasNext = computed(() => currentIndex.value >= 0 && currentIndex.value < list.value.length - 1)

function prev() {
  if (!hasPrev.value) return
  store.openPassport(list.value[currentIndex.value - 1])
}

function next() {
  if (!hasNext.value) return
  store.openPassport(list.value[currentIndex.value + 1])
}

async function copyLink(url) {
  try {
    await navigator.clipboard.writeText(url)
  } catch (e) {
    const ta = document.createElement('textarea')
    ta.value = url
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }
}

function isClickableUrl(val) {
  return typeof val === 'string' && (val.trim().startsWith('http://') || val.trim().startsWith('https://') || /^[a-zA-Z0-9][-a-zA-Z0-9]*(\.[a-zA-Z0-9][-a-zA-Z0-9]*)+/i.test(val.trim()))
}
function isLocalFilePath(val) {
  if (typeof val !== 'string') return false
  const v = val.trim()
  // Windows 盘符路径 C:\ 或 C:/
  if (/^[a-zA-Z]:[\\/]/i.test(v)) return true
  // file:// 协议
  if (/^file:\/\//i.test(v)) return true
  // UNC 网络路径 \\server\share
  if (/^\\\\[^\\]+\\/i.test(v)) return true
  // Unix 绝对路径
  if (/^\//.test(v)) return true
  return false
}
function toAbsoluteUrl(val) {
  const v = val.trim()
  if (/^https?:\/\//i.test(v)) return v
  return `https://${v}`
}
async function openExternalLink(url) {
  try {
    if (window.museElectron?.openExternal) {
      await window.museElectron.openExternal(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  } catch (e) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
async function openLocalFile(filePath) {
  try {
    if (window.museElectron?.openPath) {
      await window.museElectron.openPath(filePath)
    } else {
      await copyLink(filePath)
      window.alert('已复制路径到剪贴板，请在系统中手动打开：' + filePath)
    }
  } catch (e) {
    console.error('打开本地文件失败：', e)
  }
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    if (deleteConfirmOpen.value) {
      deleteConfirmOpen.value = false
      return
    }
    if (!coverRetrying.value && !deleting.value) emit('close')
    return
  }
  if (deleteConfirmOpen.value || coverRetrying.value || deleting.value) return
  if (editing.value) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault()
    prev()
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault()
    next()
  }
}

// ---- 剪贴板自动识别提示条：进入详情面板那一刻静默检测一次系统剪贴板 ----
// 若检测到链接（可能带分享文案），弹出不打断操作的小提示条，询问是否自动匹配链接/标题/游戏信息。
// 逻辑与 AddWizard.vue 的"方案 A"完全一致：纯离线文本解析，不发起任何网络请求。
const clipboardHint = ref(null) // { url, title, tags } | null，非空即显示提示条
const clipboardApplyHint = ref('') // 点击"是"后展示"已自动补齐：xxx"

const GAME_TAG_STOPWORDS = new Set([
  '搞笑', '抽象', '整活', '沙雕', '日常', '热梗', '热点', '好玩', '有趣', '爽',
  '推荐', '涨知识', '涨姿势', '干货', '教程', '攻略', '解说', '实况', '直播',
  '游戏', '游戏推荐', '手游', '端游', '网游', '单机', '剪辑', '混剪', '短视频',
  'fyp', 'foryou', 'viral', 'funny'
])

function matchGameOption(candidates) {
  const gameOptions = store.optionsOf('games') || []
  if (!gameOptions.length) return null
  const normalize = (s) => (s || '').toLowerCase().replace(/\s+/g, '')
  for (const text of candidates) {
    const n = normalize(text)
    if (!n) continue
    const hit = gameOptions.find((opt) => {
      const on = normalize(opt)
      return on && (n === on || n.includes(on) || on.includes(n))
    })
    if (hit) return hit
  }
  return null
}

function pickNewGameCandidate(tags, title) {
  const isStopword = (w) => GAME_TAG_STOPWORDS.has(w.toLowerCase())
  const isValidLength = (w) => w.length >= 2 && w.length <= 8
  const fromTags = (tags || []).filter((t) => t && isValidLength(t) && !isStopword(t))
  if (fromTags.length) return fromTags[0]
  const titleWords = (title || '').match(/[\u4e00-\u9fa5]+|[a-zA-Z0-9]+/g) || []
  const fromTitle = titleWords.filter((w) => isValidLength(w) && !isStopword(w))
  return fromTitle[0] || null
}

async function detectClipboardLink() {
  clipboardHint.value = null
  clipboardApplyHint.value = ''
  try {
    let text = ''
    if (window.museElectron?.readClipboardText) {
      const result = await window.museElectron.readClipboardText()
      text = result?.text || ''
    } else if (navigator.clipboard?.readText) {
      // 非 Electron 环境兜底：部分浏览器需要用户授权，读取失败时静默忽略
      text = await navigator.clipboard.readText().catch(() => '')
    }
    if (!text) return
    const parsed = parseSharedText(text)
    if (!parsed.url) return
    clipboardHint.value = parsed
  } catch (e) {
    // 静默失败：剪贴板检测是锦上添花功能，任何异常都不应打断详情面板的正常展示
  }
}

function applyClipboardHint() {
  if (!clipboardHint.value) return
  const parsed = clipboardHint.value
  const filled = []

  if (parsed.url) {
    if (draft.value.type === 'link') {
      setDraftContentField({ url: parsed.url })
    } else {
      setDraftContentField({ src: parsed.url })
    }
    filled.push('链接')
  }
  if (parsed.title && !draft.value.title?.trim()) {
    draft.value.title = parsed.title
    filled.push('标题')
  }
  if (isUnlabeled(valueOf('belong', 'game'))) {
    // 游戏 / IP 字段为多选（Schema multi:true），命中值追加进数组而不是覆盖
    const appendGame = (val) => {
      const cur = valueOf('belong', 'game')
      const arr = Array.isArray(cur) ? cur : cur != null && cur !== '' ? [cur] : []
      if (!arr.includes(val)) arr.push(val)
      setValue('belong', 'game', arr)
    }
    const matched = matchGameOption([...parsed.tags, parsed.title])
    if (matched) {
      appendGame(matched)
      filled.push(`游戏 / IP「${matched}」`)
    } else {
      const candidate = pickNewGameCandidate(parsed.tags, parsed.title)
      if (candidate) {
        store.addOptionTo('games', candidate).then(() => {
          appendGame(candidate)
        })
        filled.push(`游戏 / IP「${candidate}」（新建标签）`)
      }
    }
  }

  clipboardApplyHint.value = filled.length ? `已自动补齐：${filled.join('、')}` : '剪贴板链接中未识别到可补充的信息'
  clipboardHint.value = null
  // 应用剪贴板信息属于对素材的实质修改，自动进入编辑态方便用户查看/继续调整
  editing.value = true
}

function dismissClipboardHint() {
  clipboardHint.value = null
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  detectClipboardLink()
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="passport-mask" @click.self="emit('close')">
      <div class="passport" role="dialog" aria-modal="true">
      <!-- 头部 -->
      <header class="pp-head">
        <div class="pp-title-wrap">
          <span class="pp-type">{{ typeLabel }}</span>
          <h2 class="pp-title">{{ item.title || '未命名素材' }}</h2>
          <span v-if="item.draft" class="pp-draft">草稿</span>
        </div>
        <div class="pp-actions">
          <button class="btn ghost" title="上一个 (←)" :disabled="!hasPrev" @click="prev">‹</button>
          <button class="btn ghost" title="下一个 (→)" :disabled="!hasNext" @click="next">›</button>
          <button v-if="!editing" class="btn ghost" :disabled="coverRetrying || deleting" @click="editing = true">编辑</button>
          <button
            v-if="!editing"
            class="btn danger"
            :disabled="coverRetrying || deleting"
            @click="deleteConfirmOpen = true"
          >删除</button>
          <template v-else>
            <button class="btn ghost" @click="editing = false">取消</button>
            <button class="btn solid" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
          </template>
          <button class="btn icon" title="关闭" :disabled="coverRetrying || deleting" @click="emit('close')">×</button>
        </div>
      </header>

      <!-- 剪贴板自动识别提示条：进入详情页时静默检测到剪贴板链接才显示，不打断操作 -->
      <div v-if="clipboardHint" class="pp-clip-hint">
        <span class="pp-clip-text">检测到剪贴板中有链接，是否自动匹配链接/标题/游戏信息？</span>
        <div class="pp-clip-actions">
          <button class="btn ghost sm" @click="dismissClipboardHint">否</button>
          <button class="btn solid sm" @click="applyClipboardHint">是</button>
        </div>
      </div>
      <div v-else-if="clipboardApplyHint" class="pp-clip-hint pp-clip-result">
        <span class="pp-clip-text">{{ clipboardApplyHint }}</span>
      </div>

      <div class="pp-body">
        <Transition name="pp-switch" mode="out-in">
        <div :key="item.id" class="pp-inner">
        <!-- 内容预览（素材本身，允许彩色） -->
        <section
          class="pp-preview"
          :class="{ playable: canPlayVideo }"
          @click="canPlayVideo && playVideo()"
        >
          <img
            v-if="coverUrl && !coverError"
            :src="coverUrl"
            :alt="item.title"
            @error="markCoverError"
          />
          <div v-else-if="item.type === 'text' && !coverError" class="preview-text">{{ item.content?.body || '（无正文）' }}</div>
          <MediaPlaceholder v-else :item="item" />
          <button v-if="canPlayVideo" class="play-btn" type="button" title="播放视频" @click.stop="playVideo">▶</button>
        </section>

        <section v-if="showCoverRetry" class="cover-recovery" aria-live="polite">
          <div class="cover-recovery-copy">
            <strong>封面获取失败</strong>
            <span>{{ coverRetryMessage || coverFailureReason }}</span>
          </div>
          <button
            type="button"
            class="btn ghost"
            :disabled="coverRetrying || deleting"
            @click="retryCover"
          >{{ coverRetrying ? '重新获取中…' : '重新获取封面' }}</button>
        </section>
        <p v-else-if="coverRetryMessage" class="cover-retry-success" aria-live="polite">{{ coverRetryMessage }}</p>

        <!-- 链接素材：封面下方单独显示可点击直达区域 -->
        <section v-if="item.type === 'link' && item.content?.url" class="pp-link-box">
          <a class="pp-link-url" :href="item.content.url" target="_blank" rel="noreferrer" :title="item.content.url">
            <span class="pp-link-icon">↗</span>
            <span class="pp-link-text">{{ item.content.url }}</span>
          </a>
          <button class="pp-link-copy" type="button" title="复制链接" @click="copyLink(item.content.url)">复制</button>
        </section>

        <!-- 元信息 -->
        <div class="pp-meta">
          <span v-if="item.source">来源：{{ item.source }}</span>
          <span>收录于 {{ fmtDate(item.createdAt) }}</span>
          <span v-if="item.updatedAt !== item.createdAt">更新于 {{ fmtDate(item.updatedAt) }}</span>
        </div>
        <p v-if="item.note" class="pp-note">{{ item.note }}</p>

        <!-- 基本信息：始终显示；只读态展示纯文本，编辑态切换为输入控件 -->
        <section class="pp-dim pp-basic">
          <h3 class="pp-dim-title">基本信息</h3>

          <div class="pp-field">
            <div class="pp-field-label">标题</div>
            <div class="pp-field-value">
              <input v-if="editing" v-model="draft.title" class="basic-input" placeholder="给这条素材起个名字" />
              <template v-else>
                <span v-if="!item.title" class="unlabeled">未标注</span>
                <span v-else class="text-val">{{ item.title }}</span>
              </template>
            </div>
          </div>

          <div class="pp-field">
            <div class="pp-field-label">
              {{ item.type === 'link' ? '链接地址' : item.type === 'text' ? '正文内容' : '媒体地址（URL）' }}
            </div>
            <div class="pp-field-value">
              <template v-if="editing">
                <input
                  v-if="draft.type === 'link'"
                  :value="draft.content?.url || ''"
                  class="basic-input"
                  placeholder="https://…"
                  @input="setDraftContentField({ url: $event.target.value })"
                  @paste="onUrlPaste($event, 'url')"
                />
                <textarea
                  v-else-if="draft.type === 'text'"
                  :value="draft.content?.body || ''"
                  class="basic-input"
                  rows="4"
                  placeholder="粘贴文案 / 金句…"
                  @input="setDraftContentField({ body: $event.target.value })"
                ></textarea>
                <input
                  v-else
                  :value="draft.content?.src || ''"
                  class="basic-input"
                  placeholder="图片 / 视频 URL"
                  @input="setDraftContentField({ src: $event.target.value })"
                  @paste="onUrlPaste($event, 'src')"
                />
              </template>
              <template v-else>
                <span v-if="item.type === 'link'">
                  <span v-if="!item.content?.url" class="unlabeled">未标注</span>
                  <a
                    v-else
                    class="text-val basic-link"
                    :href="toAbsoluteUrl(item.content.url)"
                    target="_blank"
                    rel="noreferrer"
                    @click.prevent="openExternalLink(toAbsoluteUrl(item.content.url))"
                  >{{ item.content.url }}</a>
                </span>
                <span v-else-if="item.type === 'text'">
                  <span v-if="!item.content?.body" class="unlabeled">未标注</span>
                  <span v-else class="text-val">{{ item.content.body }}</span>
                </span>
                <span v-else>
                  <span v-if="!item.content?.src" class="unlabeled">未标注</span>
                  <a
                    v-else-if="isClickableUrl(item.content.src)"
                    class="text-val basic-link"
                    :href="toAbsoluteUrl(item.content.src)"
                    target="_blank"
                    rel="noreferrer"
                    @click.prevent="openExternalLink(toAbsoluteUrl(item.content.src))"
                  >{{ item.content.src }}</a>
                  <a
                    v-else-if="isLocalFilePath(item.content.src)"
                    class="text-val basic-link"
                    href="#"
                    title="使用系统默认播放器打开"
                    @click.prevent="openLocalFile(item.content.src)"
                  >{{ item.content.src }}</a>
                  <span v-else class="text-val basic-url">{{ item.content.src }}</span>
                </span>
              </template>
            </div>
          </div>

          <div v-if="item.type === 'image' || item.type === 'video'" class="pp-field">
            <div class="pp-field-label">
              {{ item.type === 'video' ? '封面 / 本地视频' : '封面 / 本地图片' }}
            </div>
            <div class="pp-field-value">
              <template v-if="editing">
                <div
                  class="basic-cover-box"
                  tabindex="0"
                  @paste="onBasicCoverPaste"
                  @dragover.prevent
                  @drop.prevent="onBasicCoverDrop"
                >
                  <img v-if="draftCoverPreview && !draftCoverError" :src="draftCoverPreview" class="basic-cover-preview" alt="封面预览" @error="markDraftCoverError" />
                  <div v-else class="basic-cover-placeholder">
                    点击此区域后按 Ctrl+V 粘贴图片，或拖拽文件到此处
                  </div>
                  <div class="basic-cover-actions">
                    <input ref="basicFileInput" type="file" :accept="basicFileAccept" style="display: none" @change="onBasicFileSelected" />
                    <button type="button" class="btn ghost" :disabled="basicPasting" @click="basicFileInput?.click()">
                      选择本地文件
                    </button>
                    <button type="button" class="btn ghost" :disabled="basicPasting" @click="pasteBasicCoverFromClipboard">
                      {{ basicPasting ? '读取中…' : '从剪贴板粘贴' }}
                    </button>
                  </div>
                </div>
                <span v-if="basicLocalPath" class="basic-hint">已关联本地文件：{{ basicLocalPath }}</span>
                <span v-if="basicPasteError" class="basic-error">{{ basicPasteError }}</span>
              </template>
              <template v-else>
                <img
                  v-if="coverUrl && !coverError"
                  :src="coverUrl"
                  class="basic-cover-preview"
                  alt="封面预览"
                  @error="markCoverError"
                />
                <span v-else class="unlabeled">无预览</span>
              </template>
            </div>
          </div>

          <div class="pp-field">
            <div class="pp-field-label">备注</div>
            <div class="pp-field-value">
              <input v-if="editing" v-model="draft.note" class="basic-input" placeholder="备注 / 灵感来源说明" />
              <template v-else>
                <span v-if="!item.note" class="unlabeled">未标注</span>
                <span v-else class="text-val">{{ item.note }}</span>
              </template>
            </div>
          </div>
        </section>

        <!-- 维度分区：遍历 Schema 生成（Schema 驱动） -->
        <section v-for="dim in dimensions" :key="dim.key" class="pp-dim">
          <h3 class="pp-dim-title">
            <span class="dot" :style="{ background: dim.color }"></span>{{ dim.label }}
          </h3>
          <div v-for="field in dim.fields" :key="field.key" class="pp-field">
            <div class="pp-field-label">{{ field.label }}</div>
            <div class="pp-field-value">
              <!-- 编辑态：统一用 FieldEditor -->
              <FieldEditor
                v-if="editing"
                :field="field"
                :dot-color="dim.color"
                :model-value="valueOf(dim.key, field.key)"
                @update:model-value="(v) => setValue(dim.key, field.key, v)"
              />
              <!-- 只读态 -->
              <template v-else>
                <span v-if="unlabeled(dim.key, field.key)" class="unlabeled">未标注</span>
                <template v-else>
                  <!-- chips / 单值 / 多值 -->
                  <template v-if="field.widget === 'chips'">
                    <span
                      v-for="v in (Array.isArray(valueOf(dim.key, field.key)) ? valueOf(dim.key, field.key) : [valueOf(dim.key, field.key)])"
                      :key="v"
                      class="tag"
                    >
                      <span class="dot" :style="{ background: dim.color }"></span>{{ v }}
                    </span>
                  </template>
                  <!-- keyvalue -->
                  <template v-else-if="field.widget === 'keyvalue'">
                    <span v-for="(v, k) in valueOf(dim.key, field.key)" :key="k" class="kv-chip">{{ k }}: {{ v }}</span>
                  </template>
                  <!-- textarea / 其他 -->
                  <span v-else class="text-val">{{ valueOf(dim.key, field.key) }}</span>
                </template>
              </template>
            </div>
          </div>
        </section>
        </div>
        </Transition>
      </div>
    </div>

    <Transition name="delete-fade">
      <div v-if="deleteConfirmOpen" class="delete-mask" @click.self="deleteConfirmOpen = false">
        <div class="delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-description">
          <h3 id="delete-title">删除这条素材？</h3>
          <p id="delete-description">「{{ item.title || '未命名素材' }}」将从素材库中移除，此操作无法撤销。</p>
          <p v-if="deleteError" class="delete-error" role="alert">{{ deleteError }}</p>
          <div class="delete-dialog-actions">
            <button type="button" class="btn ghost" :disabled="deleting" @click="deleteConfirmOpen = false">取消</button>
            <button type="button" class="btn danger" :disabled="deleting" @click="removeCurrentItem">
              {{ deleting ? '删除中…' : '确认删除' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.passport-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay-strong);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 16px;
  z-index: 50;
}
.passport {
  width: 100%;
  max-width: 720px;
  max-height: calc(100vh - 80px);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
  overflow: hidden;
}
.pp-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.pp-title-wrap {
  display: flex;
  flex: 1 1 160px;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.pp-type {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 2px 8px;
  flex: none;
}
.pp-title {
  margin: 0;
  font-size: var(--fs-card-title);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pp-draft {
  font-size: var(--fs-meta);
  color: var(--bg);
  background: var(--text-secondary);
  border-radius: var(--radius-control);
  padding: 2px 8px;
  flex: none;
}
.pp-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  flex: none;
  position: relative;
  z-index: 1;
}
.btn {
  border-radius: var(--radius-control);
  padding: 6px 14px;
  font-size: var(--fs-body);
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.btn.ghost:hover:not(:disabled) {
  border-color: var(--text-secondary);
}
.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.btn.solid {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.btn.solid:hover {
  background: var(--accent-hover);
}
/* 用户明确要求的危险操作红色，仅用于删除入口与最终确认。 */
.btn.danger {
  color: #ffffff;
  background: #c53b3b;
  border-color: #c53b3b;
  transition: background-color var(--transition), border-color var(--transition), opacity var(--transition);
}
.btn.danger:hover:not(:disabled) {
  background: #a92f2f;
  border-color: #a92f2f;
}
.btn.icon {
  padding: 4px 10px;
  font-size: 18px;
  line-height: 1;
}
.pp-body {
  padding: 20px;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.pp-clip-hint {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 20px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  font-size: var(--fs-meta);
}
.pp-clip-text {
  color: var(--text-secondary);
  min-width: 0;
}
.pp-clip-result .pp-clip-text {
  font-style: italic;
}
.pp-clip-actions {
  flex: none;
  display: flex;
  gap: 8px;
}
.btn.sm {
  padding: 3px 12px;
  font-size: var(--fs-meta);
}
.pp-inner {
  min-height: 0;
}
.pp-preview {
  margin-bottom: 16px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: var(--overlay-weak, var(--bg));
}
.pp-preview img {
  width: 100%;
  display: block;
}
.preview-text {
  padding: 24px;
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  color: var(--text-primary);
  background: var(--bg);
}

/* 顶部封面可点击播放视频：始终显示播放按钮，悬停增强 */
.pp-preview.playable {
  position: relative;
  cursor: pointer;
}
.play-btn {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 2px solid var(--bg);
  background: var(--overlay-strong);
  color: var(--bg);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background var(--transition), transform var(--transition);
  z-index: 2;
}
.play-btn:hover {
  background: var(--text-secondary);
}
.pp-preview.playable:hover .play-btn {
  transform: translate(-50%, -50%) scale(1.08);
}
.preview-link {
  padding: 20px;
  background: var(--bg);
  word-break: break-all;
}
.pp-link-box {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  padding: 14px 16px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
}
.pp-link-url {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: var(--accent);
  text-decoration: none;
  font-size: var(--fs-body);
  word-break: break-all;
}
.pp-link-url:hover {
  text-decoration: underline;
}
.pp-link-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--border);
  border-radius: 50%;
  font-size: 14px;
  color: var(--text-secondary);
}
.pp-link-text {
  min-width: 0;
}
.pp-link-copy {
  flex: none;
  padding: 6px 12px;
  font-size: var(--fs-meta);
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  cursor: pointer;
}
.pp-link-copy:hover {
  border-color: var(--text-secondary);
}
.preview-empty {
  padding: 40px;
  text-align: center;
  color: var(--text-secondary);
  background: var(--bg);
}
.pp-preview .mp-root {
  min-height: 220px;
}
.cover-recovery {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: -4px 0 16px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.cover-recovery-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.cover-recovery-copy strong {
  color: var(--text-primary);
  font-weight: 600;
}
.cover-recovery .btn {
  flex: none;
}
.cover-retry-success {
  margin: -4px 0 16px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.pp-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  margin-bottom: 8px;
}
.pp-note {
  font-size: var(--fs-body);
  color: var(--text-primary);
  margin: 0 0 16px;
}
.pp-dim {
  padding: 12px 0;
  border-top: 1px solid var(--border);
}
.pp-basic .pp-field {
  grid-template-columns: 96px 1fr;
}
.basic-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 8px 10px;
  font-size: var(--fs-body);
  font-family: inherit;
  color: var(--text-primary);
  background: var(--bg);
}
.basic-cover-box {
  width: 100%;
  border: 1px dashed var(--border);
  border-radius: var(--radius-control);
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  outline: none;
}
.basic-cover-box:focus {
  border-color: var(--text-secondary);
}
.basic-cover-preview {
  width: 96px;
  height: 64px;
  object-fit: cover;
  border-radius: 4px;
  flex: none;
  background: var(--bg);
}
.basic-cover-placeholder {
  flex: 1;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.basic-cover-actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.basic-hint {
  display: block;
  margin-top: 6px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  word-break: break-all;
}
.basic-error {
  display: block;
  margin-top: 6px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
.basic-link {
  color: var(--accent);
  text-decoration: none;
  word-break: break-all;
}
.basic-link:hover {
  text-decoration: underline;
}
.basic-url {
  word-break: break-all;
}
.pp-dim-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: var(--fs-body);
  font-weight: 600;
}
.pp-field {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 12px;
  padding: 6px 0;
  align-items: start;
}
.pp-field-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  padding-top: 3px;
}
.pp-field-value {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.tag,
.kv-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-meta);
  color: var(--text-primary);
  background: var(--bg);
  border: 1px solid var(--text-secondary);
  border-radius: 999px;
  padding: 3px 10px;
}
.text-val {
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  color: var(--text-primary);
  white-space: pre-wrap;
}
.unlabeled {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
.delete-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--overlay-strong);
}
.delete-dialog {
  width: min(400px, 100%);
  padding: 22px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: var(--shadow-hover);
}
.delete-dialog h3 {
  margin: 0 0 10px;
  font-size: var(--fs-card-title);
}
.delete-dialog p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  word-break: break-word;
}
.delete-dialog .delete-error {
  margin-top: 10px;
  color: var(--text-primary);
}
.delete-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
.delete-fade-enter-active,
.delete-fade-leave-active {
  transition: opacity var(--transition);
}
.delete-fade-enter-active .delete-dialog,
.delete-fade-leave-active .delete-dialog {
  transition: opacity var(--transition), transform var(--transition);
}
.delete-fade-enter-from,
.delete-fade-leave-to,
.delete-fade-enter-from .delete-dialog,
.delete-fade-leave-to .delete-dialog {
  opacity: 0;
}
.delete-fade-enter-from .delete-dialog,
.delete-fade-leave-to .delete-dialog {
  transform: translateY(6px) scale(0.985);
}

/* 遮罩与面板共用全局动效 Token，父级卸载前完成退出过渡。 */
.pp-fade-enter-active,
.pp-fade-leave-active {
  transition: opacity var(--motion-slow) var(--ease-standard);
}
.pp-fade-enter-active .passport,
.pp-fade-leave-active .passport {
  transition: opacity var(--motion-slow) var(--ease-emphasized),
    transform var(--motion-slow) var(--ease-emphasized);
}
.pp-fade-enter-from,
.pp-fade-leave-to {
  opacity: 0;
}
.pp-fade-enter-from .passport {
  opacity: 0;
  transform: translateY(12px) scale(0.98);
}
.pp-fade-leave-to .passport {
  opacity: 0;
  transform: translateY(8px) scale(0.985);
}

/* 内容切换过渡：面板内素材切换时做柔和淡入淡出 */
.pp-switch-enter-active,
.pp-switch-leave-active {
  transition: opacity var(--transition), transform var(--transition);
}
.pp-switch-enter-from {
  opacity: 0;
  transform: translateX(12px);
}
.pp-switch-leave-to {
  opacity: 0;
  transform: translateX(-12px);
}

@media (max-width: 640px) {
  .passport-mask {
    padding: 16px 8px;
  }
  .passport {
    max-height: calc(100vh - 32px);
  }
  .pp-head {
    align-items: stretch;
    padding: 12px;
  }
  .pp-title-wrap {
    flex-basis: 100%;
  }
  .pp-actions {
    width: 100%;
    justify-content: flex-start;
  }
  .pp-actions .btn.danger {
    margin-left: auto;
    margin-right: 4px;
  }
}
</style>
