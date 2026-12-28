/** 混元流式协议纯函数：便于独立验证 SSE 分片与 Token 估算。 */

function estimateTokens(value) {
  const text = String(value || '')
  if (!text) return 0
  let ascii = 0
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) <= 0x7f) ascii++
  }
  return Math.max(1, Math.ceil((text.length - ascii) + ascii / 4))
}

function contentText(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((part) => part?.text || '').join('')
  return ''
}

/** 从流式 chunk 中取正式回答、思考文本与联网引用；思考不进入最终报告。 */
function readStreamChunk(data) {
  const choice = data?.choices?.[0] || {}
  const delta = choice.delta || {}
  const searchResults = delta.search_results || choice.message?.search_results || data?.search_results || []
  return {
    content: contentText(delta.content),
    reasoning: contentText(delta.reasoning_content),
    finishReason: choice.finish_reason || '',
    refusal: contentText(choice.refusal || delta.refusal),
    searchResults: Array.isArray(searchResults) ? searchResults : [],
    usage: data?.usage || null,
    model: data?.model || '',
    requestId: data?.id || ''
  }
}

function needsExpandedOutput({ finishReason }) {
  return finishReason === 'length'
}

/** TokenHub 轻量联网由模型按需调用，不为每个素材强制增加搜索耗时。 */
function webSearchControls({ webSearch = false } = {}) {
  return webSearch ? { web_search_options: { enable: true, search_source: 'lite' } } : {}
}

/** HY4 默认 reasoning_effort=high；仅 thinking.disabled 在部分入口不足以关闭推理。 */
function completionControls({ disableThinking = false, jsonMode = false } = {}) {
  return {
    ...(disableThinking ? {
      thinking: { type: 'disabled' },
      reasoning_effort: 'no_think'
    } : {}),
    ...(jsonMode ? {
      response_format: { type: 'json_object' },
      temperature: 0
    } : {})
  }
}

function emptyResponseError({ content = '', reasoning = '', finishReason = '', refusal = '' }, retried = false) {
  if (finishReason === 'length') {
    if (String(content || '').trim()) {
      return retried
        ? '打标报告两次均达到输出上限，内容仍不完整，请重试或减少需要分析的分类字段'
        : '打标报告达到输出上限，内容不完整，请重新分析'
    }
    if (String(reasoning || '').trim()) {
      return retried
        ? '模型思考内容已占满输出额度，扩大上限后仍未生成打标报告，请重试或切换 HY4-flash'
        : '模型返回了思考但未生成打标报告，请重新分析'
    }
    return retried
      ? 'AI 两次均未在输出额度内生成打标报告，请重试'
      : 'AI 输出达到 Token 上限，未生成打标报告，请重新分析'
  }
  if (refusal || finishReason === 'content_filter') {
    return '模型未返回可入库内容，可能触发内容安全限制，请更换素材后重试'
  }
  if (String(reasoning || '').trim()) {
    return '模型仅返回了思考过程，未生成打标报告，请重试或切换 HY4-flash'
  }
  return 'AI 未返回分析内容，请重新尝试'
}

/** SSE 事件可能跨任意网络分片；按空行组包，并兼容多行 data 与 CRLF。 */
function createSseParser(onData) {
  let buffer = ''

  function consumeBlock(block) {
    if (!block.trim()) return
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
      .trim()
    if (data) onData(data)
  }

  return {
    push(chunk) {
      buffer += String(chunk || '')
      let match
      while ((match = buffer.match(/\r?\n\r?\n/))) {
        const index = match.index
        const block = buffer.slice(0, index)
        buffer = buffer.slice(index + match[0].length)
        consumeBlock(block)
      }
    },
    end() {
      if (buffer.trim()) consumeBlock(buffer)
      buffer = ''
    }
  }
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') return null
  const number = (value) => Math.max(0, Math.floor(Number(value) || 0))
  const promptTokens = number(usage.prompt_tokens)
  const completionTokens = number(usage.completion_tokens)
  const totalTokens = number(usage.total_tokens) || promptTokens + completionTokens
  if (!totalTokens && !promptTokens && !completionTokens) return null
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    raw: usage
  }
}

module.exports = {
  estimateTokens,
  readStreamChunk,
  createSseParser,
  normalizeUsage,
  needsExpandedOutput,
  webSearchControls,
  completionControls,
  emptyResponseError
}
