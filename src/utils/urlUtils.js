/**
 * 从一段文本中提取第一个 http(s) URL
 * 支持被中文、emoji、特殊符号包裹的链接，例如：
 * "2.56 C@U.Lw Lws:/ :4pm 01/04 ... https://v.douyin.com/MM9mG2ntLOA/ 复制此链接..."
 */
export function extractFirstUrl(text) {
  if (typeof text !== 'string') return null
  const clean = text.replace(/\u200B/g, '').replace(/\r?\n/g, ' ')
  // 匹配 http:// 或 https:// 开头，直到遇到空白或常见中文标点为止
  const match = clean.match(/https?:\/\/[^\s\u3000\u3001-\u3003\uff0c\uff01\uff1f\uff1b\uff1a\u201c\u201d\u2018\u2019\uff08\uff09\u3010\u3011\u300a\u300b\u3008\u3009]+/i)
  if (!match) return null
  let url = match[0]
  // 去除尾部可能残留的英文标点（保留 URL 允许的路径符号）
  url = url.replace(/[.,;:!?)+\]}$]+$/, '')
  return url || null
}

/**
 * 从抖音等 App 分享出来的整段文案中，离线解析出标题与话题标签（不发起任何网络请求）。
 * 典型输入形如：
 * "0.23 :5pm j@p.Qx 08/19 YmD:/ 快看，这里有一只落单的包匪 # cs # 搞笑 # 抽象 # 整活
 *  https://v.douyin.com/fbRjhoEbj5g/ 复制此链接，打开Dou音搜索，直接观看视频！"
 *
 * 解析思路：
 *  1. 标题 = 位于「设备噪声前缀」与「第一个 #标签 或 链接」之间的那一段中文/正文文字。
 *  2. 标签 = 所有 "#xxx" 形式的片段（抖音分享文案里标签常写成 "# xxx"，中间可能带空格）。
 * 解析失败时各字段返回空值，不抛异常——纯粹是"锦上添花"，从不阻塞正常粘贴流程。
 */
export function parseSharedText(text) {
  const empty = { url: '', title: '', tags: [], rawText: '' }
  if (typeof text !== 'string' || !text.trim()) return empty

  const raw = text.replace(/​/g, '').trim()
  const url = extractFirstUrl(raw)

  // 话题标签：形如 "# cs"、"#搞笑"、"#抽象"（可能没有空格），只取纯文字/数字部分
  const tagMatches = raw.match(/#\s*[^\s#，,。！!？?/]+/g) || []
  const tags = tagMatches
    .map((t) => t.replace(/^#\s*/, '').trim())
    .filter(Boolean)

  // 标题：从整段文案里剥离「设备/时间噪声前缀」「标签」「链接及其后的引导文案」，剩下的即标题
  let title = raw
  if (url) title = title.slice(0, title.indexOf(url))
  tagMatches.forEach((t) => {
    title = title.replace(t, ' ')
  })
  // 设备噪声前缀（时间戳/账号符号等）几乎不含中文，标题正文通常以中文开头：
  // 定位首个中文字符的位置，直接从那里截断，比正则硬剥前缀更稳健
  const firstCJK = title.search(/[\u4e00-\u9fa5]/)
  if (firstCJK > 0) title = title.slice(firstCJK)
  title = title.replace(/\s{2,}/g, ' ').trim()
  // 兜底：若清洗过度导致标题为空，退化为"去掉链接后的整段原文"
  if (!title) {
    title = raw
      .replace(url || '', '')
      .replace(/#\s*[^\s#，,。！!？?/]+/g, '')
      .trim()
  }

  return { url: url || '', title, tags, rawText: raw }
}
