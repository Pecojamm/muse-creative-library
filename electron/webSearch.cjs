/** 轻量网页证据检索：只提取公开搜索结果的标题、链接和摘要，不加载浏览器页面。 */
const { net } = require('electron')

const SEARCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const evidenceCache = new Map()

function cleanText(value, maxLength) {
  return String(value || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

/** 搜狗结果内嵌结构包含直接 URL，可避免跟踪跳转和整页正文请求。 */
function parseSogouResults(html, limit = 3) {
  const results = []
  const seen = new Set()
  const pattern = /\{"url":"((?:\\.|[^"\\])*)","title":"((?:\\.|[^"\\])*)","content":"((?:\\.|[^"\\])*)","showUrl":"((?:\\.|[^"\\])*)"/g
  for (const match of String(html || '').matchAll(pattern)) {
    try {
      const item = JSON.parse(match[0] + '}')
      const url = cleanText(item.url, 2000)
      const name = cleanText(item.title, 120)
      const snippet = cleanText(item.content, 240)
      if (!/^https?:\/\//i.test(url) || !name || !snippet || seen.has(url)) continue
      seen.add(url)
      results.push({ url, name, snippet, site: cleanText(item.showUrl, 100) })
      if (results.length >= limit) break
    } catch {
      // 单个结果格式变化不影响其他结果。
    }
  }
  return results
}

async function fetchWebEvidence(query, timeoutMs = 8000) {
  const keyword = cleanText(query, 160)
  if (!keyword) return []
  const cached = evidenceCache.get(keyword)
  if (cached && Date.now() - cached.createdAt < 10 * 60 * 1000) return cached.results
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await net.fetch(`https://www.sogou.com/web?query=${encodeURIComponent(keyword)}`, {
      headers: { 'User-Agent': SEARCH_UA, Accept: 'text/html' },
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`轻量联网搜索失败（HTTP ${response.status}）`)
    const html = await response.text()
    const results = parseSogouResults(html)
    evidenceCache.set(keyword, { createdAt: Date.now(), results })
    if (evidenceCache.size > 30) evidenceCache.delete(evidenceCache.keys().next().value)
    return results
  } finally {
    clearTimeout(timer)
  }
}

module.exports = { fetchWebEvidence, parseSogouResults }
