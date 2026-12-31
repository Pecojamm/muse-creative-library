/**
 * 腾讯混元桌面端桥接：密钥加密、HY4 流式请求与本地 Token 用量。
 * 渲染进程不能读取明文密钥；API 配置集中在设置页，打标向导只发起调用。
 */
const { app, ipcMain, net, safeStorage } = require('electron')
const path = require('path')
const fs = require('fs')
const {
  estimateTokens,
  readStreamChunk,
  createSseParser,
  normalizeUsage,
  needsExpandedOutput,
  webSearchControls,
  completionControls,
  emptyResponseError
} = require('./hunyuanProtocol.cjs')
const { fetchWebEvidence } = require('./webSearch.cjs')

const DEFAULT_BASE_URL = 'https://tokenhub.tencentmaas.com/v1'
const TOKENLINK_BASE_URL = 'https://tokenlink.woa.com/openapi/v1'
const TIMIAI_BASE_URL = 'http://api.timiai.woa.com/ai_api_manage/llmproxy'
const DEFAULT_MODEL = 'hy4-flash'
const DEFAULT_TIMIAI_MODEL = 'claude-sonnet-4.6'
const DEFAULT_TOKEN_BUDGET = 1000000
const REQUEST_TIMEOUT = 90000

/** 每个接入渠道的协议差异集中在此，避免散落在请求逻辑里。 */
const CHANNELS = {
  [DEFAULT_BASE_URL]: {
    id: DEFAULT_BASE_URL,
    name: '普通混元 API',
    chatPath: '/chat/completions',
    modelsPath: '/models',
    defaultModel: DEFAULT_MODEL,
    allowedModels: ['hy4', 'hy4-flash'],
    fetchModelList: false,
    completionControls: true,
    supportsNativeWebSearch: true
  },
  [TOKENLINK_BASE_URL]: {
    id: TOKENLINK_BASE_URL,
    name: 'TokenLink',
    chatPath: '/chat/completions',
    modelsPath: '/models',
    defaultModel: DEFAULT_MODEL,
    allowedModels: ['hy4', 'hy4-flash'],
    fetchModelList: false,
    completionControls: true,
    supportsNativeWebSearch: false
  },
  [TIMIAI_BASE_URL]: {
    id: TIMIAI_BASE_URL,
    name: 'TIMI AI',
    // 网关的 OpenAI 兼容端点不带 /v1 前缀；模型列表走 /v1/models。
    chatPath: '/chat/completions',
    modelsPath: '/v1/models',
    defaultModel: DEFAULT_TIMIAI_MODEL,
    allowedModels: null,
    fetchModelList: true,
    completionControls: false,
    supportsNativeWebSearch: false
  }
}
const ALLOWED_BASE_URLS = Object.keys(CHANNELS)
const TIMIAI_TEXT_MODEL_HINTS = [
  /^claude-/, /^gpt-/, /^glm-/, /^deepseek-/, /^kimi-/, /^qwen/, /^gemini-/,
  /^hy4/, /^minimax-/, /^mimo-/, /^jev-/, /^yuanbao/, /^default$/
]
const committedRequests = new Set()

function channelFor(baseUrl) {
  return CHANNELS[normalizeBaseUrl(baseUrl)] || CHANNELS[DEFAULT_BASE_URL]
}

function configPath() {
  return path.join(app.getPath('userData'), 'muse-hunyuan.json')
}

function readConfig() {
  try {
    if (fs.existsSync(configPath())) {
      return JSON.parse(fs.readFileSync(configPath(), 'utf-8'))
    }
  } catch (error) {
    console.warn('读取混元配置失败：', error)
  }
  return {}
}

function writeConfig(config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true })
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf-8')
}

function decryptApiKey(config) {
  if (!config.apiKeyEncrypted || !safeStorage.isEncryptionAvailable()) return ''
  try {
    return safeStorage.decryptString(Buffer.from(config.apiKeyEncrypted, 'base64'))
  } catch (error) {
    console.warn('解密混元 API Key 失败：', error)
    return ''
  }
}

function normalizeModel(value, baseUrl = DEFAULT_BASE_URL) {
  const model = String(value || '').trim()
  const channel = channelFor(baseUrl)
  if (channel.allowedModels) {
    return channel.allowedModels.includes(model) ? model : channel.defaultModel
  }
  return model || channel.defaultModel
}

function normalizeBaseUrl(value, strict = false) {
  let baseUrl = String(value || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  baseUrl = baseUrl.replace(/\/chat\/completions$/i, '')
  if (ALLOWED_BASE_URLS.includes(baseUrl)) return baseUrl
  if (strict) throw new Error('API 地址不受支持，请选择普通混元 API、TokenLink 或 TIMI AI')
  return DEFAULT_BASE_URL
}

function normalizeBudget(value) {
  const number = Math.floor(Number(value))
  if (!Number.isFinite(number)) return DEFAULT_TOKEN_BUDGET
  return Math.min(1000000000000, Math.max(1000, number))
}

function currentPeriod() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function emptyUsage() {
  return {
    period: currentPeriod(),
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    requestCount: 0,
    byModel: {},
    updatedAt: ''
  }
}

function usageFromConfig(config) {
  const stored = config.usage
  if (!stored || stored.period !== currentPeriod()) return emptyUsage()
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0))
  const byModel = {}
  Object.entries(stored.byModel || {}).forEach(([model, item]) => {
    byModel[model] = {
      promptTokens: count(item?.promptTokens),
      completionTokens: count(item?.completionTokens),
      totalTokens: count(item?.totalTokens),
      requestCount: count(item?.requestCount)
    }
  })
  return {
    period: stored.period,
    promptTokens: count(stored.promptTokens),
    completionTokens: count(stored.completionTokens),
    totalTokens: count(stored.totalTokens),
    requestCount: count(stored.requestCount),
    byModel,
    updatedAt: stored.updatedAt || ''
  }
}

function publicSettings() {
  const config = readConfig()
  const apiKey = decryptApiKey(config)
  const baseUrl = normalizeBaseUrl(config.baseUrl)
  return {
    supported: true,
    model: normalizeModel(config.model, baseUrl),
    baseUrl,
    tokenBudget: normalizeBudget(config.tokenBudget),
    usage: usageFromConfig(config),
    hasApiKey: !!apiKey,
    apiKeyPreview: apiKey ? `•••• ${apiKey.slice(-4)}` : '',
    timiaiModels: Array.isArray(config.timiaiModels) ? config.timiaiModels : []
  }
}

function saveSettings(payload = {}) {
  const config = readConfig()
  const previousBaseUrl = normalizeBaseUrl(config.baseUrl)
  const baseUrl = normalizeBaseUrl(payload.baseUrl, true)
  const channel = channelFor(baseUrl)
  const switchingChannel = previousBaseUrl !== baseUrl

  // 切换渠道时忽略旧渠道的模型名，回落到新渠道默认模型。
  const requestedModel = switchingChannel
    ? channel.defaultModel
    : (payload.model || config.model || channel.defaultModel)
  config.baseUrl = baseUrl
  config.model = normalizeModel(requestedModel, baseUrl)
  config.tokenBudget = normalizeBudget(payload.tokenBudget)

  if (payload.clearApiKey) {
    delete config.apiKeyEncrypted
  } else {
    const apiKey = String(payload.apiKey || '').trim()
    if (apiKey) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('当前系统无法使用安全存储，请稍后再试')
      }
      config.apiKeyEncrypted = safeStorage.encryptString(apiKey).toString('base64')
    }
  }
  writeConfig(config)
  return publicSettings()
}

function resetUsage() {
  const config = readConfig()
  config.usage = emptyUsage()
  writeConfig(config)
  return publicSettings()
}

function rememberRequest(requestId) {
  if (committedRequests.has(requestId)) return false
  committedRequests.add(requestId)
  if (committedRequests.size > 500) {
    committedRequests.delete(committedRequests.values().next().value)
  }
  return true
}

function recordUsage(model, rawUsage, requestId) {
  const usage = normalizeUsage(rawUsage)
  if (!usage || !rememberRequest(requestId)) return null
  const config = readConfig()
  const stats = usageFromConfig(config)
  stats.promptTokens += usage.promptTokens
  stats.completionTokens += usage.completionTokens
  stats.totalTokens += usage.totalTokens
  stats.requestCount += 1
  const modelStats = stats.byModel[model] || {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    requestCount: 0
  }
  modelStats.promptTokens += usage.promptTokens
  modelStats.completionTokens += usage.completionTokens
  modelStats.totalTokens += usage.totalTokens
  modelStats.requestCount += 1
  stats.byModel[model] = modelStats
  stats.updatedAt = new Date().toISOString()
  config.usage = stats
  writeConfig(config)
  return stats
}

function cleanText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength)
}

/** 网关把业务错误放在 HTTP 200 的 JSON 里，需与标准 OpenAI 错误体一起识别。 */
function extractResponseError(data) {
  if (!data || typeof data !== 'object') return ''
  const detail = cleanText(data?.error?.message || data?.message, 300)
  if (data.error || /当前APIKey无权限|请求模型不存在|API调用失败/.test(detail)) return detail
  return ''
}

function isTextModelId(id) {
  return TIMIAI_TEXT_MODEL_HINTS.some((pattern) => pattern.test(id))
}

/** 拉取网关可用模型并缓存；仅保留适合文本对话的模型 id。 */
async function fetchTimiaiModels(apiKey, channel) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await net.fetch(`${channel.id}${channel.modelsPath}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: controller.signal
    })
    const bodyText = await response.text()
    let data = {}
    try { data = JSON.parse(bodyText) } catch { /* 保留原始错误 */ }
    if (!response.ok) {
      throw new Error(extractResponseError(data) || `${channel.name} 模型列表请求失败（HTTP ${response.status}）`)
    }
    const embedded = extractResponseError(data)
    if (embedded) throw new Error(embedded)
    const ids = (Array.isArray(data.data) ? data.data : [])
      .map((item) => cleanText(item?.id || item?.model, 120))
      .filter((id) => id && isTextModelId(id))
    if (!ids.length) throw new Error(`${channel.name} 未返回可用文本模型`)
    return [...new Set(ids)]
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error(`${channel.name} 模型列表请求超时，请检查办公网络`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function refreshTimiaiModels() {
  const config = readConfig()
  const apiKey = decryptApiKey(config)
  if (!apiKey) throw new Error('请先填写并保存 API Key，再刷新模型列表')
  const channel = CHANNELS[TIMIAI_BASE_URL]
  const models = await fetchTimiaiModels(apiKey, channel)
  config.timiaiModels = models
  writeConfig(config)
  return { models }
}

function normalizeSearchResults(value) {
  const seen = new Set()
  return (Array.isArray(value) ? value : []).reduce((results, item) => {
    const url = cleanText(item?.url, 2000)
    if (!/^https?:\/\//i.test(url) || seen.has(url) || results.length >= 6) return results
    seen.add(url)
    results.push({
      url,
      name: cleanText(item?.name || item?.site || url, 200),
      site: cleanText(item?.site, 100),
      snippet: cleanText(item?.snippet, 500)
    })
    return results
  }, [])
}

function requestMessages(payload, webEvidence = []) {
  const basePrompt = cleanText(payload.prompt, 60000)
  if (!basePrompt) throw new Error('分析内容为空')
  const evidence = webEvidence.slice(0, 3).map((item) => ({
    name: item.name,
    url: item.url,
    site: item.site,
    snippet: item.snippet
  }))
  const prompt = evidence.length
    ? `${basePrompt}\n\n以下是本次轻量联网获取的公开网页证据，只用于核验实体名称与别名；可能与素材无关，必须结合原始资料和中点画面判断，不得照抄广告或下载信息：\n${JSON.stringify(evidence)}`
    : basePrompt
  const systemPrompt = cleanText(payload.systemPrompt, 6000)
  const images = Array.isArray(payload.imageUrls) ? payload.imageUrls.slice(0, 2) : []
  images.forEach((url) => {
    if (typeof url !== 'string' || !/^https:\/\/|^data:image\/(jpeg|png|webp);base64,/i.test(url)) {
      throw new Error('图片格式不受支持，请使用 JPG、PNG、WebP 或公网 HTTPS 图片')
    }
    if (url.startsWith('data:') && url.length > 14000000) {
      throw new Error('图片过大，请压缩后再分析')
    }
  })

  const content = images.length
    ? [
        { type: 'text', text: prompt },
        ...images.map((url) => ({ type: 'image_url', image_url: { url } }))
      ]
    : prompt
  const messages = []
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
  messages.push({ role: 'user', content })
  return messages
}

function apiError(status, data, channel) {
  const detail = cleanText(data?.error?.message || data?.message, 300)
  if (status === 401 || status === 403) {
    if (/无权限|不存在模型|请求模型不存在/.test(detail)) return detail
    return `API Key 无效或没有所选服务的调用权限，请检查 ${channel.name} 密钥与模型开通状态`
  }
  if (status === 429) return '请求过于频繁或账户额度不足，请稍后重试并检查所选服务额度'
  if (status === 404) return `模型或接口不可用，请检查 ${channel.name} 的 API 地址与模型名称`
  if (status === 502 || status === 503) return detail || `${channel.name} 服务暂不可用，请稍后重试`
  return `${channel.name} 请求失败（HTTP ${status}）${detail ? `：${detail}` : ''}`
}

function sendProgress(event, payload) {
  if (!event.sender.isDestroyed()) {
    event.sender.send('muse:hunyuanProgress', payload)
  }
}

const activeRequests = new Map()

function requestKey(event, requestId) {
  return `${event.sender.id}:${requestId}`
}

async function requestHunyuan(event, payload = {}) {
  const config = readConfig()
  const apiKey = decryptApiKey(config)
  const baseUrl = normalizeBaseUrl(config.baseUrl)
  const channel = channelFor(baseUrl)
  const model = normalizeModel(payload.model || config.model || channel.defaultModel, baseUrl)
  const requestId = cleanText(payload.requestId, 100) || `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  if (!apiKey) return { ok: false, error: '尚未配置 API Key，请先到设置中填写', requestId }

  const controller = new AbortController()
  const key = requestKey(event, requestId)
  const activeRequest = { controller, cancelled: false }
  activeRequests.set(key, activeRequest)
  const timeoutMs = Math.min(REQUEST_TIMEOUT, Math.max(10000, Number(payload.timeoutMs) || REQUEST_TIMEOUT))
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let retried = false
  const webSearchRequested = payload.webSearch === true
  let webSearchEnabled = webSearchRequested
  let webSearchFallback = ''
  let nativeSearchResults = []

  function commitUsage(rawUsage, attempt) {
    if (!rawUsage) return null
    const stats = recordUsage(model, rawUsage, attempt === 1 ? requestId : `${requestId}-retry`)
    if (stats) sendProgress(event, { type: 'committed', requestId, model, stats, usage: rawUsage, attempt })
    return stats
  }

  function failure(message) {
    sendProgress(event, { type: 'failed', requestId, model, error: message })
    return { ok: false, error: message, requestId }
  }

  async function requestCompletion(maxTokens, attempt) {
    sendProgress(event, {
      type: 'started',
      requestId,
      model,
      attempt,
      maxTokens,
      stats: usageFromConfig(readConfig()),
      tokenBudget: normalizeBudget(config.tokenBudget)
    })
    const response = await net.fetch(`${channel.id}${channel.chatPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({
        model,
        messages: requestMessages(payload, nativeSearchResults),
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        ...(channel.supportsNativeWebSearch ? webSearchControls({
          webSearch: webSearchEnabled && !nativeSearchResults.length
        }) : {}),
        ...(channel.completionControls ? completionControls(payload) : {})
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      const bodyText = await response.text()
      let data = {}
      try { data = JSON.parse(bodyText) } catch { /* 保留 HTTP 错误 */ }
      throw new Error(apiError(response.status, data, channel))
    }

    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('text/event-stream')) {
      const bodyText = await response.text()
      let data = {}
      try { data = JSON.parse(bodyText) } catch { throw new Error(`${channel.name} 返回了无法解析的响应`) }
      const embedded = extractResponseError(data)
      if (embedded) throw new Error(embedded)
      const choice = data.choices?.[0] || {}
      const result = readStreamChunk({
        choices: [{ delta: choice.message, finish_reason: choice.finish_reason, refusal: choice.refusal }],
        usage: data.usage,
        model: data.model,
        id: data.id
      })
      commitUsage(data.usage, attempt)
      return {
        ...result,
        searchResults: [...nativeSearchResults, ...result.searchResults],
        requestId: data.id || requestId
      }
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let content = ''
    let reasoning = ''
    let finishReason = ''
    let refusal = ''
    let searchResults = [...nativeSearchResults]
    let latestUsage = null
    let responseModel = model
    let responseId = requestId
    let lastProgressAt = 0
    const emitStreaming = (force = false) => {
      const now = Date.now()
      if (!force && now - lastProgressAt < 60) return
      lastProgressAt = now
      sendProgress(event, {
        type: 'streaming',
        requestId,
        model: responseModel,
        attempt,
        outputCharacters: content.length,
        reasoningCharacters: reasoning.length,
        finishReason,
        estimatedCompletionTokens: estimateTokens(content + reasoning),
        usage: latestUsage,
        tokenBudget: normalizeBudget(config.tokenBudget)
      })
    }

    const parser = createSseParser((raw) => {
      if (raw === '[DONE]') return
      let data
      try { data = JSON.parse(raw) } catch { return }
      if (data.error) throw new Error(cleanText(data.error.message, 300) || `${channel.name} 流式响应异常`)
      const chunk = readStreamChunk(data)
      if (chunk.usage) latestUsage = chunk.usage
      if (chunk.model) responseModel = chunk.model
      if (chunk.requestId) responseId = chunk.requestId
      if (chunk.finishReason) finishReason = chunk.finishReason
      content += chunk.content
      reasoning += chunk.reasoning
      refusal += chunk.refusal
      searchResults = [...searchResults, ...chunk.searchResults]
      emitStreaming(!!chunk.usage || !!chunk.finishReason)
    })

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.end()
    emitStreaming(true)
    commitUsage(latestUsage, attempt)
    return {
      content,
      reasoning,
      finishReason,
      refusal,
      searchResults,
      usage: latestUsage,
      model: responseModel,
      requestId: responseId
    }
  }

  try {
    if (webSearchEnabled && !channel.supportsNativeWebSearch) {
      sendProgress(event, {
        type: 'searching',
        requestId,
        model,
        message: '正在轻量联网核验游戏与角色，随后开始 AI 打标'
      })
      try {
        nativeSearchResults = await fetchWebEvidence(payload.webSearchQuery)
        if (!nativeSearchResults.length) {
          webSearchEnabled = false
          webSearchFallback = '本次未获取到可用联网证据，已结合素材资料与中点画面完成分析'
        }
      } catch (error) {
        webSearchEnabled = false
        webSearchFallback = '轻量联网暂不可用，已结合素材资料与中点画面完成分析'
      }
    }
    let maxTokens = Math.min(8192, Math.max(32, Number(payload.maxTokens) || 4096))
    for (let attempt = 1; attempt <= 2; attempt++) {
      let result
      try {
        result = await requestCompletion(maxTokens, attempt)
      } catch (error) {
        const canFallback = webSearchEnabled && /web.?search|联网|搜索|plugin|插件/i.test(error?.message || '')
        if (!canFallback) throw error
        webSearchEnabled = false
        webSearchFallback = '联网搜索当前不可用，本次已结合素材资料与中点画面完成分析'
        result = await requestCompletion(maxTokens, attempt)
      }
      if (payload.allowOutputRetry !== false && needsExpandedOutput(result) && maxTokens < 8192) {
        retried = true
        maxTokens = 8192
        sendProgress(event, {
          type: 'retrying',
          requestId,
          model,
          attempt: attempt + 1,
          maxTokens,
          message: '模型输出被截断，正在扩大输出额度重试'
        })
        continue
      }
      if (!String(result.content || '').trim() || result.finishReason === 'length') {
        return failure(emptyResponseError(result, retried))
      }
      return {
        ok: true,
        content: result.content,
        model: result.model || model,
        usage: result.usage,
        searchResults: normalizeSearchResults(result.searchResults),
        webSearch: {
          requested: webSearchRequested,
          enabled: webSearchEnabled,
          fallback: webSearchFallback
        },
        requestId: result.requestId || requestId
      }
    }
    return failure('AI 输出重试未正常结束，请重新尝试')
  } catch (error) {
    const message = error?.name === 'AbortError'
      ? activeRequest.cancelled ? '已停止本次 AI 分析' : `${channel.name} 分析超时，请检查网络后重试`
      : cleanText(error?.message, 300) || `无法连接 ${channel.name} 服务，请检查网络`
    return { ...failure(message), cancelled: activeRequest.cancelled }
  } finally {
    clearTimeout(timer)
    if (activeRequests.get(key) === activeRequest) activeRequests.delete(key)
  }
}

function registerHunyuanIpc() {
  ipcMain.handle('muse:getHunyuanSettings', () => publicSettings())
  ipcMain.handle('muse:setHunyuanSettings', (_, payload) => saveSettings(payload))
  ipcMain.handle('muse:resetHunyuanUsage', () => resetUsage())
  ipcMain.handle('muse:refreshTimiaiModels', () => refreshTimiaiModels())
  ipcMain.handle('muse:hunyuanRequest', (event, payload) => requestHunyuan(event, payload))
  ipcMain.handle('muse:cancelHunyuanRequest', (event, payload = {}) => {
    const requestId = cleanText(payload.requestId, 100)
    const activeRequest = activeRequests.get(requestKey(event, requestId))
    if (!activeRequest) return { ok: false }
    activeRequest.cancelled = true
    activeRequest.controller.abort()
    return { ok: true }
  })
}

module.exports = { registerHunyuanIpc }
