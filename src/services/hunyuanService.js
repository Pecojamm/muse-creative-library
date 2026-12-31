/**
 * hunyuanService —— 腾讯混元配置、素材分析与打标结果规整
 *
 * API Key 只由 Electron 主进程使用系统安全存储加密保存，渲染进程不持有明文密钥。
 * 本文件中的解析与合并不写库，方便在生成报告后由用户主动确认。
 */
import { filterSchema, flattenFields, getFieldDef } from '../config/filterSchema.js'
import { createEmptyAttributes, isUnlabeled, mergeAttributes } from '../models/Item.js'

export const DEFAULT_HUNYUAN_MODEL = 'hy4-flash'
export const DEFAULT_HUNYUAN_BASE_URL = 'https://tokenhub.tencentmaas.com/v1'
export const TIMI_AI_BASE_URL = 'http://api.timiai.woa.com/ai_api_manage/llmproxy'
export const DEFAULT_TIMI_AI_MODEL = 'claude-sonnet-4.6'
export const DEFAULT_TOKEN_BUDGET = 1000000
export const HUNYUAN_MODELS = [
  { id: 'hy4', label: 'HY4' },
  { id: 'hy4-flash', label: 'HY4-flash' }
]
/** TIMI AI 平台模型众多，精选常用文本对话模型；其余可通过「刷新模型列表」获取。 */
export const TIMI_AI_MODELS = [
  { id: DEFAULT_TIMI_AI_MODEL, label: 'Claude Sonnet 4.6' },
  { id: 'claude-opus-4.6', label: 'Claude Opus 4.6' },
  { id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5' },
  { id: 'claude-haiku-4.5', label: 'Claude Haiku 4.5' },
  { id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
  { id: 'claude-opus-5', label: 'Claude Opus 5' },
  { id: 'gpt-5.4', label: 'GPT-5.4' },
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
  { id: 'glm-5.3-flash', label: 'GLM-5.3 Flash' },
  { id: 'glm-5.4', label: 'GLM-5.4' },
  { id: 'kimi-k2.6', label: 'Kimi K2.6' },
  { id: 'qwen3.5-plus', label: 'Qwen3.5 Plus' },
  { id: 'gemini-3.1-pro-preview-stb', label: 'Gemini 3.1 Pro' },
  { id: 'gemini-3.5-flash-bft', label: 'Gemini 3.5 Flash' },
  { id: 'hy4', label: 'HY4' },
  { id: 'hy4-flash', label: 'HY4-flash' }
]
export const HUNYUAN_BASE_URLS = [
  { id: DEFAULT_HUNYUAN_BASE_URL, label: '普通混元 API（TokenHub）' },
  { id: 'https://tokenlink.woa.com/openapi/v1', label: 'TokenLink（司内）' },
  { id: TIMI_AI_BASE_URL, label: 'TIMI AI（司内）' }
]

export function isTimiaiBaseUrl(baseUrl) {
  return String(baseUrl || '').replace(/\/+$/, '') === TIMI_AI_BASE_URL
}

/** 接入方式决定可用模型；TIMI AI 合并本机缓存的网关模型列表。 */
export function modelsForBaseUrl(baseUrl, timiaiModels = []) {
  if (!isTimiaiBaseUrl(baseUrl)) return HUNYUAN_MODELS
  const seen = new Set()
  return [...TIMI_AI_MODELS, ...timiaiModels]
    .filter((item) => {
      const id = typeof item === 'string' ? item : item?.id
      if (!id || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map((item) => typeof item === 'string' ? { id: item, label: item } : item)
}

export function emptyHunyuanUsage() {
  return {
    period: '',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    requestCount: 0,
    byModel: {},
    updatedAt: ''
  }
}

function isElectron() {
  return typeof window !== 'undefined' && !!window.museElectron?.hunyuanRequest
}

export async function getHunyuanSettings() {
  if (!isElectron()) {
    return {
      supported: false,
      model: DEFAULT_HUNYUAN_MODEL,
      baseUrl: DEFAULT_HUNYUAN_BASE_URL,
      tokenBudget: DEFAULT_TOKEN_BUDGET,
      usage: emptyHunyuanUsage(),
      hasApiKey: false,
      apiKeyPreview: '',
      timiaiModels: []
    }
  }
  return window.museElectron.getHunyuanSettings()
}

export async function saveHunyuanSettings(payload) {
  if (!isElectron()) throw new Error('混元配置目前仅在 Muse 桌面版中可用')
  return window.museElectron.setHunyuanSettings(payload)
}

/** 从 TIMI AI 网关实时拉取可用模型，结果缓存在本机配置中。 */
export async function refreshTimiaiModels() {
  if (!isElectron()) throw new Error('模型列表刷新目前仅在 Muse 桌面版中可用')
  return window.museElectron.refreshTimiaiModels()
}

export async function resetHunyuanUsage() {
  if (!isElectron()) throw new Error('Token 用量管理目前仅在 Muse 桌面版中可用')
  return window.museElectron.resetHunyuanUsage()
}

/** 主进程只向当前 Muse 窗口发送进度，不暴露原始网络流。 */
export function onHunyuanProgress(callback) {
  if (typeof window === 'undefined' || !window.museElectron?.onHunyuanProgress) return () => {}
  return window.museElectron.onHunyuanProgress(callback)
}

export async function requestHunyuan(payload, onProgress, { signal } = {}) {
  if (!isElectron()) return { ok: false, error: '混元分析目前仅在 Muse 桌面版中可用' }
  const requestId = globalThis.crypto?.randomUUID?.() ||
    `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const unsubscribe = onHunyuanProgress((progress) => {
    if (progress?.requestId === requestId) onProgress?.(progress)
  })
  const cancel = () => {
    window.museElectron.cancelHunyuanRequest?.(requestId).catch(() => {})
  }
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  try {
    const result = await window.museElectron.hunyuanRequest({ ...payload, requestId })
    return signal?.aborted ? { ...result, ok: false, cancelled: true, requestId } : result
  } catch (error) {
    return signal?.aborted
      ? { ok: false, cancelled: true, error: '已停止本次 AI 分析', requestId }
      : { ok: false, error: error?.message || '混元请求失败，请稍后重试', requestId }
  } finally {
    signal?.removeEventListener('abort', cancel)
    unsubscribe()
  }
}

export async function testHunyuanConnection(onProgress) {
  return requestHunyuan({
    prompt: '请仅回复：连接成功',
    systemPrompt: '你是连接测试助手。',
    maxTokens: 32,
    disableThinking: true,
    allowOutputRetry: false
  }, onProgress)
}

function text(value, maxLength = 1000) {
  return String(value ?? '').trim().slice(0, maxLength)
}

function stringList(value, maxLength = 20) {
  const list = Array.isArray(value) ? value : value == null ? [] : [value]
  return [...new Set(list.map((v) => text(v, 200)).filter(Boolean))].slice(0, maxLength)
}

/** 从模型文本中提取 JSON，兼容 Markdown 代码围栏及前后说明。 */
export function parseModelJson(content) {
  if (content && typeof content === 'object') return content
  const source = String(content || '').trim()
  if (!source) throw new Error('混元返回了空内容')
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim()
  const candidate = fenced || source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1)
  if (!candidate || !candidate.startsWith('{')) throw new Error('混元未返回可识别的 JSON 报告')
  try {
    return JSON.parse(candidate)
  } catch {
    throw new Error('混元报告格式不完整，请重新分析')
  }
}

function normalizeOptionText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s\-_·•]+/g, '')
    .replace(/[（(【\[]/g, '(')
    .replace(/[）)】\]]/g, ')')
}

function optionAliases(option) {
  const source = String(option ?? '').trim()
  const aliases = [source]
  const bracketAliases = source.match(/[（(【\[]([^）)】\]]+)[）)】\]]/g) || []
  bracketAliases.forEach((part) => aliases.push(part.slice(1, -1)))
  const withoutBrackets = source.replace(/[（(【\[][^）)】\]]+[）)】\]]/g, '')
  if (withoutBrackets) aliases.push(withoutBrackets)
  return aliases.map(normalizeOptionText).filter(Boolean)
}

function canonicalOption(value, options) {
  const normalized = normalizeOptionText(value)
  const exact = options.find((option) => optionAliases(option).includes(normalized))
  if (exact) return exact

  // 衍生内容话题不是新游戏名：提取明确的实体前缀，再匹配已有选项或其括号别名。
  const derivative = normalized.match(/^(.+?)(?:二创|同人|攻略|解说|剪辑|混剪|整活|集锦|cos)$/i)
  if (!derivative || derivative[1].length < 2) return ''
  const entity = derivative[1]
  return options.find((option) => optionAliases(option).some((alias) =>
    alias.length >= entity.length && alias.startsWith(entity)
  )) || ''
}

function isCampaignTopic(value) {
  return /(?:超创|创作者|创作|激励|征集|挑战|活动|大赛|赛事|计划)/i.test(normalizeOptionText(value))
}

function isGenericGameOption(value) {
  return /^(?:其他|其它|未知|未识别|其他游戏|其它游戏)$/.test(normalizeOptionText(value))
}

function normalizeConfidence(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.max(0, Math.min(1, number))
}

/**
 * 把模型建议严格映射到当前 Schema。
 * 固定枚举不允许创造新值；动态 collection 的新值只标记，确认入库前不会写入选项库。
 */
export function normalizeTaggingReport(content, { schema = filterSchema, collections = {} } = {}) {
  const raw = parseModelJson(content)
  const suggestions = []
  const normalizationWarnings = []
  const entries = Array.isArray(raw.suggestions) ? [...raw.suggestions] : []
  if (text(raw.gameIp, 40) && !entries.some((entry) => entry?.dimensionKey === 'belong' && entry?.fieldKey === 'game')) {
    entries.push({ dimensionKey: 'belong', fieldKey: 'game', values: [raw.gameIp] })
  }

  entries.forEach((entry) => {
    const dimensionKey = text(entry?.dimensionKey, 100)
    const fieldKey = text(entry?.fieldKey, 100)
    const field = getFieldDef(dimensionKey, fieldKey, schema)
    if (!field) {
      normalizationWarnings.push(`已忽略不属于当前分类体系的字段：${dimensionKey}.${fieldKey}`)
      return
    }

    const reason = text(entry.reason || entry.evidence, 500)
    const confidence = normalizeConfidence(entry.confidence)
    const alternatives = stringList(entry.alternatives, 10)
    let value = null
    let newValues = []
    let uncertainValues = []

    if (field.widget === 'chips') {
      const options = field.options || collections[field.collection] || []
      const proposed = stringList(entry.values ?? entry.value, 20)
      if (dimensionKey === 'belong' && fieldKey === 'game') {
        const recognizedGame = text(raw.gameIp, 40)
        const hasSpecificGame = proposed.some((item) => !isGenericGameOption(item))
        if (recognizedGame && !hasSpecificGame) {
          proposed.splice(0, proposed.length, recognizedGame)
        } else if (hasSpecificGame) {
          const specificGames = proposed.filter((item) => !isGenericGameOption(item))
          proposed.splice(0, proposed.length, ...specificGames)
        }
      }
      const accepted = []
      const ambiguous = confidence != null && confidence < 0.7
      proposed.forEach((item) => {
        if (dimensionKey === 'belong' && fieldKey === 'game' && isCampaignTopic(item)) {
          normalizationWarnings.push(`“${item}”是活动或创作计划话题，不能单独作为游戏 / IP，已忽略`)
          return
        }
        const existing = canonicalOption(item, options)
        if (existing) {
          if (ambiguous) {
            // 低置信度：已有标签匹配不自动填入，进入人工裁决
            uncertainValues.push(existing)
          } else if (!accepted.includes(existing)) {
            accepted.push(existing)
          }
        } else if (field.collection) {
          const cleaned = text(item, 40)
          if (cleaned && !accepted.includes(cleaned)) {
            accepted.push(cleaned)
            newValues.push(cleaned)
          }
        } else {
          normalizationWarnings.push(`「${field.label}」的“${item}”不在固定选项中，已忽略`)
        }
      })
      // AI 提供的候选已有标签也进入裁决候选
      alternatives.forEach((alt) => {
        const existing = canonicalOption(alt, options)
        if (existing && !uncertainValues.includes(existing)) uncertainValues.push(existing)
      })
      if (!accepted.length && !uncertainValues.length) return
      value = field.multi ? accepted : accepted[0] || null
      if (!field.multi) newValues = newValues.slice(0, 1)
    } else if (field.widget === 'keyvalue') {
      const source = entry.value ?? entry.values
      if (!source || typeof source !== 'object' || Array.isArray(source)) return
      value = {}
      Object.entries(source).slice(0, 20).forEach(([key, val]) => {
        const cleanKey = text(key, 60)
        const cleanValue = text(val, 200)
        if (cleanKey && cleanValue) value[cleanKey] = cleanValue
      })
      if (!Object.keys(value).length) return
    } else if (field.widget === 'textarea') {
      value = text(entry.value ?? entry.values, 4000)
      if (!value) return
    } else {
      return
    }

    suggestions.push({
      dimensionKey,
      fieldKey,
      value,
      reason,
      confidence,
      newValues,
      uncertainValues
    })
  })

  return {
    summary: text(raw.summary, 2000) || '混元已完成当前素材的元数据分析。',
    metadataAnalysis: text(raw.metadataAnalysis, 3000),
    contentAnalysis: text(raw.contentAnalysis, 3000),
    commentAnalysis: text(raw.commentAnalysis, 3000),
    missingInformation: stringList(raw.missingInformation, 20),
    warnings: [...stringList(raw.warnings, 20), ...normalizationWarnings],
    suggestions,
    ignoredSuggestionCount: entries.length - suggestions.length
  }
}

/** 链接资料完整性是确定性信息，本地生成，避免占用模型推理与输出。 */
export function completeLinkReport(report, sourceMetadata) {
  if (!sourceMetadata) return report
  if (sourceMetadata.platform === '本地视频') {
    return {
      ...report,
      metadataAnalysis: `已读取本地文件名${sourceMetadata.duration ? `和视频时长 ${Math.round(sourceMetadata.duration)} 秒` : ''}；${sourceMetadata.hasMiddleFrame ? '已提取中点画面' : '未提取到中点画面'}。AI 仅依据这些资料${sourceMetadata.hasMiddleFrame ? '与中点画面' : ''}分析，未读取完整音轨或评论。`,
      missingInformation: sourceMetadata.hasMiddleFrame ? [] : ['视频中点画面']
    }
  }
  const available = [
    ['视频标题', sourceMetadata.title],
    ['发布人账号', sourceMetadata.author],
    ['视频标签', sourceMetadata.tags?.length],
    ['视频简介', sourceMetadata.description],
    ['使用的音频', sourceMetadata.audio],
    ['评论', sourceMetadata.comments?.length]
  ]
  const present = available.filter(([, value]) => !!value).map(([label]) => label)
  const missingInformation = available.filter(([, value]) => !value).map(([label]) => label)
  const collection = sourceMetadata.collectionName
    ? `合集为“${sourceMetadata.collectionName}”`
    : '合集无或未获取'
  return {
    ...report,
    metadataAnalysis: `已获取：${present.length ? present.join('、') : '无'}；${collection}。`,
    missingInformation
  }
}

/** 生成可编辑的报告属性：保留用户已填内容；已匹配标签可合入，新标签必须另行人工确认。 */
export function createReportAttributes(item, report, schema = filterSchema) {
  let attributes = mergeAttributes(createEmptyAttributes(schema), item.attributes || {})
  ;(report.suggestions || []).forEach((suggestion) => {
    const field = getFieldDef(suggestion.dimensionKey, suggestion.fieldKey, schema)
    if (!field) return
    const current = attributes[suggestion.dimensionKey]?.[suggestion.fieldKey]
    const pending = new Set([...(suggestion.newValues || []), ...(suggestion.uncertainValues || [])])
    let next = suggestion.value
    if (field.widget === 'chips' && field.multi) {
      const existing = Array.isArray(current) ? current : isUnlabeled(current) ? [] : [current]
      const matched = (Array.isArray(suggestion.value) ? suggestion.value : suggestion.value ? [suggestion.value] : [])
        .filter((value) => !pending.has(value))
      next = [...new Set([...existing, ...matched])]
    } else if (field.widget === 'chips') {
      next = pending.has(suggestion.value) || !isUnlabeled(current) ? current : suggestion.value
    } else if (field.widget === 'keyvalue') {
      next = { ...(suggestion.value || {}), ...(!isUnlabeled(current) ? current : {}) }
    } else if (!isUnlabeled(current)) {
      next = current
    }
    attributes = mergeAttributes(attributes, {
      [suggestion.dimensionKey]: { [suggestion.fieldKey]: next }
    })
  })
  return attributes
}

/** 从 AI 报告中提取新标签与歧义匹配，供确认页逐项裁决。 */
export function createTagDecisions(report, schema = filterSchema) {
  const decisions = []
  const seen = new Set()
  ;(report.suggestions || []).forEach((suggestion) => {
    const field = getFieldDef(suggestion.dimensionKey, suggestion.fieldKey, schema)
    if (!field?.collection) return
    const dimension = schema.dimensions.find((item) => item.key === suggestion.dimensionKey)
    const base = {
      dimensionKey: suggestion.dimensionKey,
      fieldKey: suggestion.fieldKey,
      dimensionLabel: dimension?.label || suggestion.dimensionKey,
      fieldLabel: field.label,
      collection: field.collection
    }
    // 新标签：确认是否创建
    ;(suggestion.newValues || []).forEach((value) => {
      const id = `new.${suggestion.dimensionKey}.${suggestion.fieldKey}.${value}`
      if (seen.has(id)) return
      seen.add(id)
      decisions.push({
        ...base,
        id,
        kind: 'new',
        value,
        candidates: [],
        action: '',
        targetDimensionKey: '',
        targetFieldKey: '',
        targetCollection: '',
        addedTarget: false
      })
    })
    // 歧义匹配：已有标签但置信度不足，需用户从候选中选择或拒绝
    ;(suggestion.uncertainValues || []).forEach((value) => {
      const id = `ambig.${suggestion.dimensionKey}.${suggestion.fieldKey}.${value}`
      if (seen.has(id)) return
      seen.add(id)
      const options = field.options || []
      decisions.push({
        ...base,
        id,
        kind: 'ambiguous',
        value,
        candidates: [...new Set([value, ...options.filter((opt) => opt !== value)])].slice(0, 8),
        action: '',
        targetDimensionKey: '',
        targetFieldKey: '',
        targetCollection: '',
        addedTarget: false
      })
    })
  })
  return decisions
}

/** 所有可接收新标签的大类及动态字段，包含运行时加入的“包装风格”等自定义大类。 */
export function listNewTagDimensions(schema = filterSchema) {
  return schema.dimensions
    .map((dimension) => ({
      ...dimension,
      fields: dimension.fields.filter((field) => field.widget === 'chips' && field.collection)
    }))
    .filter((dimension) => dimension.fields.length)
}

/** 只批准人工接受的原标签或拒绝后手动填写的新标签；歧义匹配选择已有标签及拒绝均不新建选项。 */
export function approvedNewCollectionOptions(decisions) {
  return decisions
    .filter((decision) =>
      ['create', 'manual'].includes(decision.action) &&
      decision.targetCollection &&
      (decision.action !== 'manual' || String(decision.manualValue || '').trim())
    )
    .map((decision) => ({
      collection: decision.targetCollection,
      dimensionKey: decision.targetDimensionKey,
      fieldKey: decision.targetFieldKey,
      value: decision.action === 'manual' ? String(decision.manualValue).trim() : decision.value
    }))
}

/** 确认入库时才收集需要永久加入 collection 的新选项。 */
export function collectNewCollectionOptions(attributes, { schema = filterSchema, collections = {} } = {}) {
  const additions = []
  flattenFields(schema).forEach((field) => {
    if (!field.collection) return
    const raw = attributes?.[field.dimensionKey]?.[field.key]
    const values = Array.isArray(raw) ? raw : isUnlabeled(raw) ? [] : [raw]
    const existing = collections[field.collection] || []
    values.forEach((value) => {
      const cleaned = text(value, 40)
      if (cleaned && !canonicalOption(cleaned, existing)) {
        additions.push({ collection: field.collection, value: cleaned })
      }
    })
  })
  return additions.filter((item, index, list) =>
    list.findIndex((other) => other.collection === item.collection && other.value === item.value) === index
  )
}

function safeMetadata(item) {
  const content = item.content || {}
  const link = text(content.url || (/^https?:\/\//i.test(content.src || '') ? content.src : ''), 2000)
  const source = content.sourceMetadata
  if (source) {
    const isLocal = source.platform === '本地视频'
    return {
      link,
      platform: text(source.platform, 40),
      title: text((isLocal ? item.title : source.title) || source.title || item.title || source.fileName, 1000),
      rawText: text(source.rawText, 12000),
      fileName: text(source.fileName, 500),
      fileSize: Math.max(0, Number(source.fileSize) || 0),
      mimeType: text(source.mimeType, 100),
      width: Math.max(0, Number(source.width) || 0),
      height: Math.max(0, Number(source.height) || 0),
      duration: Math.max(0, Number(source.duration) || 0),
      middleFrameTime: Math.max(0, Number(source.middleFrameTime) || 0),
      hasMiddleFrame: !!source.hasMiddleFrame,
      tags: stringList(source.tags, 30),
      author: text(source.author, 200),
      description: text(source.description, 4000),
      note: isLocal ? text(item.note, 4000) : '',
      audio: text(source.audio, 500),
      comments: (Array.isArray(source.comments) ? source.comments : []).slice(0, 5).map((comment) => ({
        text: text(comment?.text, 500),
        author: text(comment?.author, 100),
        likes: Math.max(0, Number(comment?.likes) || 0)
      })),
      collectionName: text(source.collectionName, 500)
    }
  }
  return {
    title: text(item.title, 1000),
    type: item.type,
    note: text(item.note, 4000),
    text: text(content.body, 12000),
    link
  }
}

/** 本地与平台视频共用：核验未知游戏/IP；存在角色分类时，游戏已知也继续核验人物实体。 */
export function buildGameSearchQuery(item, collections = {}, schema = filterSchema) {
  const source = item.content?.sourceMetadata
  if (!source) return ''
  const options = collections.games || []
  const tags = stringList(source.tags, 12)
  const isLocal = source.platform === '本地视频'
  const title = text((isLocal ? item.title : source.title) || source.title || source.fileName, 1000)
  const knownByTopic = tags.some((tag) => canonicalOption(tag, options))
  const haystack = normalizeOptionText([title, source.title, source.fileName, source.description, source.rawText, ...tags].filter(Boolean).join(' '))
  const knownByText = options.some((option) =>
    !isGenericGameOption(option) && optionAliases(option).some((alias) => alias.length >= 2 && haystack.includes(alias))
  )
  const hasCharacterFields = flattenFields(schema).some((field) =>
    field.widget === 'chips' && field.collection && /人物|角色/i.test(`${field.dimensionLabel} ${field.label}`)
  )
  if ((knownByTopic || knownByText) && !hasCharacterFields) return ''
  const topics = tags.filter((tag) => !isCampaignTopic(tag) && !isGenericGameOption(tag))
  const subject = text([...topics, title || source.fileName].filter(Boolean).join(' '), 140)
  const entityType = hasCharacterFields ? '游戏 人物 角色 正式名称' : '游戏 正式名称'
  return subject ? text(`${subject} ${entityType}`, 180) : ''
}

/**
 * 对原文明示的角色做漏报复核。已有角色直接匹配，新角色仍须用户确认后才入库。
 * 只提取角色展示、CV 署名、完整角色称谓和“游戏名 + 角色名”话题等明确证据，避免把普通话题当人物。
 */
export function supplementExplicitRoleSuggestions(report, item, { schema = filterSchema, collections = {} } = {}) {
  const source = item.content?.sourceMetadata
  if (!source || !Array.isArray(report?.suggestions)) return report
  const gameOptions = (collections.games || []).filter((option) => !isGenericGameOption(option))
  const corpus = [source.title || item.title, source.fileName, source.description, source.rawText]
    .filter(Boolean).join('\n')
  const candidates = []

  function addCandidate(value) {
    let candidate = text(value, 40).replace(/^[\s《》「」『』【】"'“”‘’|｜—–-]+|[\s《》「」『』【】"'“”‘’|｜—–-]+$/g, '')
    // “绝区零洛克茜角色展示”这类连写标题，去掉已识别的游戏前缀，保留角色实体。
    const game = gameOptions.find((option) => optionAliases(option).some((alias) =>
      alias.length >= 2 && normalizeOptionText(candidate).startsWith(alias)
    ))
    if (game) {
      const alias = optionAliases(game).find((value) => normalizeOptionText(candidate).startsWith(value))
      const suffix = candidate.slice(alias.length).trim()
      if (suffix.length >= 2) candidate = suffix
    }
    if (candidate.length >= 2 && candidate.length <= 20 && !isCampaignTopic(candidate) && !canonicalOption(candidate, gameOptions)) {
      candidates.push(candidate)
    }
  }

  const explicitPatterns = [
    /(?:^|[》」』\s|｜—–-])([\p{Script=Han}A-Za-z0-9]{2,20})\s*角色(?:展示|演示|预告|PV)/giu,
    /(?:^|[\s，。！？!?；;|｜—–-])([\p{Script=Han}A-Za-z0-9]{2,20})\s*CV\s*[：:]/giu,
    // “不可售影像丨克拉蕾”这类“栏目/企划丨角色”标题，提取全角竖线后的角色名；半角 | 多为副标题，不提取。
    /(?:影像|展示|演示|预告|档案|特辑|纪录|幕后|访谈|PV)\s*[丨｜]\s*([\p{Script=Han}A-Za-z0-9]{2,12})/giu
  ]
  explicitPatterns.forEach((pattern) => {
    for (const match of corpus.matchAll(pattern)) addCandidate(match[1])
  })
  const pairs = corpus.match(/[\p{Script=Han}A-Za-z0-9]{2,12}[·•][\p{Script=Han}A-Za-z0-9]{2,12}/gu) || []
  pairs.forEach((pair) => pair.split(/[·•]/).forEach(addCandidate))
  stringList(source.tags, 30).forEach((tag) => {
    const game = gameOptions.find((option) => optionAliases(option).some((alias) => alias.length >= 2 && normalizeOptionText(tag).startsWith(alias)))
    if (!game) return
    const alias = optionAliases(game).find((value) => normalizeOptionText(tag).startsWith(value))
    addCandidate(tag.slice(alias.length))
  })

  const fields = flattenFields(schema).filter((field) =>
    field.widget === 'chips' && field.collection && /人物|角色/i.test(`${field.dimensionLabel} ${field.label}`)
  )
  fields.forEach((field) => {
    const options = collections[field.collection] || field.options || []
    const values = [...new Set(candidates)]
    if (!values.length) return
    let suggestion = report.suggestions.find((entry) => entry.dimensionKey === field.dimensionKey && entry.fieldKey === field.key)
    if (!suggestion) {
      suggestion = { dimensionKey: field.dimensionKey, fieldKey: field.key, value: [], newValues: [], uncertainValues: [], reason: '', confidence: 0.95 }
      report.suggestions.push(suggestion)
    }
    if (!Array.isArray(suggestion.value)) suggestion.value = suggestion.value ? [suggestion.value] : []
    if (!Array.isArray(suggestion.newValues)) suggestion.newValues = []
    values.forEach((candidate) => {
      const value = canonicalOption(candidate, options) || candidate
      if (suggestion.value.some((existing) => normalizeOptionText(existing) === normalizeOptionText(value))) return
      suggestion.value.push(value)
      if (!canonicalOption(value, options)) suggestion.newValues.push(value)
    })
    if (suggestion.value.length) suggestion.reason = text(suggestion.reason || `原文明示角色名称：${suggestion.value.join('、')}`, 500)
  })
  return report
}

/** 提示词完全由运行时 Schema 和 collection 生成，自定义分类也会自动进入分析范围。 */
export function buildTaggingPrompts(item, { schema = filterSchema, collections = {} } = {}) {
  const source = item.content?.sourceMetadata
  const fields = flattenFields(schema)
    .filter((field) => !source || field.widget === 'chips')
    .map((field) => ({
      dimensionKey: field.dimensionKey,
      dimensionLabel: field.dimensionLabel,
      fieldKey: field.key,
      fieldLabel: field.label,
      widget: field.widget,
      multi: !!field.multi,
      options: field.options || collections[field.collection] || [],
      canCreateOption: !!field.collection
    }))
  const systemPrompt = source
    ? '你是游戏买量素材的实体识别与打标助手。结合给定文字、视频中点画面和必要的轻量联网结果直接提取结论，不进行逐步推理，只输出合法 JSON。'
    : [
      '你是 FPS 游戏买量创意素材的内容分析与打标助手。',
      '只依据用户提供的资料作判断，不得编造画面、投放效果或素材中不存在的事实。',
      '这是结构化信息提取任务，直接给出结论，不进行长篇推理。',
      '只输出一个合法 JSON 对象，不输出 Markdown、解释前缀或思考过程。'
    ].join('\n')
  const task = source ? [
    source.platform === '本地视频'
      ? '结合素材标题、本地文件名、时长、分辨率、文件大小、用户备注和随附的中点画面提取摘要与标签，并结合联网证据识别相关游戏/IP及匹配标签；没有作者、平台话题、评论或音轨资料时不得编造，画面只能证明该帧可见内容，不得声称观看了完整视频。'
      : '结合标题、视频标签、发布人、简介、音频、前 5 条评论、合集名称和随附的视频中点画面提取摘要与标签；画面只能证明该帧可见内容，不得声称观看了完整视频。',
    '先完整阅读并理解 rawText、标题、简介和全部话题，再逐一遍历 Schema 字段。rawText 是用户复制的完整原文，其他字段可能由网页解析得到；不得因识别出游戏或已有标签就停止分析，也不得漏掉原文中的角色等其他实体。',
    '先剥离分享噪声再理解内容：开头的数字与字母口令、时间、纯链接、"复制此链接""打开搜索观看"等引导文案都不是素材内容，不参与打标，也不得作为标签或摘要依据。',
    '对剩余内容做完整语义理解，而不是只抓关键词：识别栏目/系列/企划名（如"某某影像""某某展示"等标题前缀和结尾系列口号）、角色名称、角色台词及其体现的人设与气质（如严谨、从容、张扬、治愈）、标题中"丨、|、—、《》"等分隔符后的实体名称。',
    '逐个判断话题归属：游戏/IP 话题、角色话题（常见"游戏名+角色名"写法）、活动/合集/衍生话题分别处理；活动合集话题既不是游戏名也不是人物，不得当作角色或游戏标签。',
    '把上述理解结论用于匹配所有语义相符的字段：角色名归入人物/角色字段；台词体现的人设、情绪、气质用于匹配情绪、风格、内容类型等字段；栏目与系列名仅在有语义对应的字段时使用。每个理解出的实体都要到当前 Schema 与 options 中逐一比对，而不是只匹配人物和游戏。',
    '游戏 / IP 先识别具体正式名称或常见别名，再与 options 做语义匹配：明显属于已有标签就原样自动匹配；没有匹配但名称明确时必须输出该具体名称作为新标签，不得用“其他”“未知”代替；完全无法识别才跳过游戏字段。',
    '标题、文件名、话题或画面中的具体游戏名即使不在 options 中也要保留。联网结果用于核验游戏与角色等实体的正式名称和别名，仅作辅助证据，与标题或画面冲突时不得强行匹配。不要输出搜索过程。',
    '“超创、创作计划、激励、征集、活动、挑战、赛事”等话题不是游戏名；“某游戏二创/攻略/解说/混剪”等衍生话题优先匹配该游戏已有选项。发布者名称不能仅凭名称中的“游戏”二字认定为作品名。',
    '完成初步识别后逐字段复核：每个有原文依据的实体必须归入语义最准确的字段；同一实体的别名合并，不得遗漏、错放或重复。动态 collection 确无合适选项时建议具体新标签，固定 options 不得创造新值；没有依据的字段直接跳过。',
    'gameIp 输出本次明确识别的游戏 / IP 正式名称，无明确游戏则为空字符串；summary 用 30-60 字概括主题和发布者；contentAnalysis 用 80-200 字完整写出理解结论：这是什么内容（如某游戏某角色的影像短片）、栏目或系列名、角色及台词体现的人设气质、各话题分别属于游戏/角色/活动合集、哪些内容属于口令噪声或引导文案已忽略，以及关键画面依据；commentAnalysis 用不超过 60 字概括评论反馈，无评论则返回空字符串。',
    'suggestions 只包含有依据的 chips 字段，每项输出 dimensionKey、fieldKey、values、confidence。confidence 为 0-1 的数字，表示你对该匹配的确定程度：完全确定给 0.9-1.0，比较确定给 0.7-0.89，不确定给 0.4-0.69，猜测给 0.1-0.39。当你对某个已有标签匹配不确定时（confidence < 0.7），额外输出 alternatives 数组，列出其他可能的已有标签候选，供用户裁决。不要输出 reason、missingInformation 或 warnings。'
  ] : [
    '请按 Schema 分析素材并给出打标报告。图片若来自视频首帧，只能描述首帧可见内容，不能声称分析了完整视频。',
    'summary 概述素材；contentAnalysis 分析可见内容；没有评论资料时 commentAnalysis 返回空字符串。',
    'metadataAnalysis 简述资料完整性，missingInformation 只列真正影响打标的缺失信息。'
  ]
  const rules = [
    ...task,
    '先根据 dimensionLabel 与 fieldLabel 的分类语义识别内容实体，再到 options 中匹配；不要只检索已有标签。canCreateOption=true 的字段即使 options 为空，只要素材中的具体实体明确符合该分类，也必须输出对应的新标签建议，交由用户决定是否新增，不得因没有已有选项而跳过。此规则适用于所有自定义分类。',
    '例如资料明确提到“知更鸟”，且存在“人物 → 主要角色”字段时，应把“知更鸟”作为该字段的新标签建议，即使该字段 options 为空。仅输出有明确文字或画面依据的实体，不根据分类名称凭空编造。',
    'chips 字段优先从 options 中原样选择语义相符的已有标签，values 必须保留选项原文。含义相同但表述不同时选择已有标签，不要创造同义词。',
    '仅当 canCreateOption=true、证据明确且没有合适已有标签时，才可建议简洁的新标签。固定 options 不能创造选项，证据不足的字段直接跳过，不要为了填满而猜测。',
    ...(!source ? ['每条 reason 必须引用具体标题、话题、简介、音频或评论依据，不超过 80 字。'] : [])
  ]
  const outputFormat = source ? `{
  "gameIp": "明确识别的游戏/IP正式名称，无则为空字符串",
  "summary": "30-60字摘要",
  "contentAnalysis": "80-200字完整理解结论：内容类型、栏目系列、角色人设、话题归属、已忽略的噪声及画面依据",
  "commentAnalysis": "不超过60字评论反馈，无评论则为空字符串",
  "suggestions": [
    { "dimensionKey": "维度key", "fieldKey": "字段key", "values": ["已有选项原文或必要的新标签"], "confidence": 0.95, "alternatives": ["不确定时的其他候选标签"] }
  ]
}` : `{
  "summary": "素材内容概述",
  "contentAnalysis": "内容主题与创意表达分析",
  "commentAnalysis": "前5条评论反馈摘要",
  "metadataAnalysis": "七类资料实际获取情况",
  "suggestions": [
    {
      "dimensionKey": "Schema中的维度key",
      "fieldKey": "Schema中的字段key",
      "values": ["chips字段的已有选项原文或必要的新标签"],
      "value": "单选、键值对象或长文本字段使用此属性",
      "reason": "可核查的具体打标依据",
      "confidence": 0.0
    }
  ],
  "missingInformation": ["确实缺失的指定资料"],
  "warnings": ["资料冲突或分析限制"]
}`
  const prompt = `${rules.map((rule, index) => `${index + 1}. ${rule}`).join('\n')}

只输出以下 JSON，不要输出其他内容：
${outputFormat}

Schema 字段及当前选项：
${JSON.stringify(fields)}

本次允许使用的素材资料：
${JSON.stringify(safeMetadata(item))}`
  return { systemPrompt, prompt }
}

/** 按 content 对象缓存准备任务；内容变更后自动使用新对象，旧缓存可被垃圾回收。 */
const analysisImageCache = new WeakMap()

/** 读取本地中点帧并压缩；重试复用已准备好的图片，不重复读取或解析视频。 */
export async function prepareAnalysisImage(item) {
  const content = item.content || {}
  if (analysisImageCache.has(content)) return analysisImageCache.get(content)

  const preparation = (async () => {
    const candidate = item.type === 'video' ? content.poster : item.type === 'link' ? content.cover : content.src
    if (!candidate) return ''
    if (/^https?:\/\//i.test(candidate)) return candidate

    let source = candidate
    if (!/^data:image\/(jpeg|png|webp);base64,/i.test(source)) {
      if (typeof window === 'undefined' || !window.museElectron?.readAssetFile) return ''
      const buffer = await window.museElectron.readAssetFile(candidate)
      if (!buffer) return ''
      source = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('中点画面读取失败'))
        reader.readAsDataURL(new Blob([buffer], { type: 'image/jpeg' }))
      })
    }
    if (typeof document === 'undefined') return source

    return new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => {
        const maxEdge = 960
        const width = image.naturalWidth || 1
        const height = image.naturalHeight || 1
        // 本地截帧已经按 AI 输入尺寸输出，无需再次画布编码。
        if (Math.max(width, height) <= maxEdge && /^data:image\/jpeg;base64,/i.test(source)) {
          resolve(source)
          return
        }
        const scale = Math.min(1, maxEdge / Math.max(width, height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.76))
      }
      image.onerror = () => reject(new Error('封面读取失败，请重新选择图片'))
      image.src = source
    })
  })()

  analysisImageCache.set(content, preparation)
  try {
    return await preparation
  } catch (error) {
    analysisImageCache.delete(content)
    throw error
  }
}

export default {
  getHunyuanSettings,
  saveHunyuanSettings,
  resetHunyuanUsage,
  refreshTimiaiModels,
  isTimiaiBaseUrl,
  modelsForBaseUrl,
  onHunyuanProgress,
  requestHunyuan,
  testHunyuanConnection,
  buildTaggingPrompts,
  buildGameSearchQuery,
  supplementExplicitRoleSuggestions,
  normalizeTaggingReport,
  completeLinkReport,
  createReportAttributes,
  createTagDecisions,
  listNewTagDimensions,
  approvedNewCollectionOptions,
  collectNewCollectionOptions,
  prepareAnalysisImage
}
