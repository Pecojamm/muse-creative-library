/**
 * Node 端验证入口：`npm run verify`
 * 在 Node 环境注入 fake-indexeddb 作为 IndexedDB 实现，然后跑共用验证逻辑，
 * 把结果以清晰文字打印到终端。让你无需开浏览器即可看到跑通结果。
 */

import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { _resetDBForTest } from '../src/services/db.js'
import { runVerification } from '../src/verify/runVerification.js'
import { recoverItemCover } from '../src/services/coverRecoveryService.js'
import { parseSearchTerms, matchesAnySearchTerm, searchItems } from '../src/services/filterService.js'
import hunyuanProtocol from '../electron/hunyuanProtocol.cjs'
import webSearch from '../electron/webSearch.cjs'
import '../src/verify/updateVerification.mjs'

let iconAssetsPassed = false
try {
  const iconAssets = {
    'claude-color.svg': 'Claude',
    'openai.svg': 'OpenAI',
    'gemini-color.svg': 'Gemini',
    'deepseek-color.svg': 'DeepSeek',
    'zhipu-color.svg': 'Zhipu',
    'kimi-color.svg': 'Kimi',
    'qwen-color.svg': 'Qwen',
    'hunyuan-color.svg': 'Hunyuan'
  }
  for (const [filename, title] of Object.entries(iconAssets)) {
    const svg = await readFile(new URL(`../src/assets/model-icons/${filename}`, import.meta.url), 'utf8')
    assert.match(svg, /^<svg\b[^>]*viewBox="0 0 24 24"/)
    assert.ok(svg.includes(`<title>${title}</title>`), `${title} SVG 品牌标识缺失`)
    assert.ok(svg.includes('<path'), `${title} SVG 原始路径缺失`)
  }
  const iconComponent = await readFile(new URL('../src/components/ModelBrandIcon.vue', import.meta.url), 'utf8')
  for (const filename of Object.keys(iconAssets)) {
    assert.ok(iconComponent.includes(`../assets/model-icons/${filename}?raw`), `${filename} 未接入图标组件`)
  }
  assert.ok(!iconComponent.includes('PALETTE'), '仍有手绘图标配色表')
  iconAssetsPassed = true
  console.log('八套标准品牌 SVG 路径、配色资源与组件映射验证通过')
} catch (error) {
  console.error(`标准品牌 SVG 验证失败：${error.message}`)
}

_resetDBForTest()

assert.deepEqual(parseSearchTerms('三角洲行动；无畏契约'), ['三角洲行动', '无畏契约'])
assert.deepEqual(parseSearchTerms('三角洲行动;无畏契约 和平精英'), ['三角洲行动', '无畏契约', '和平精英'])
assert.equal(matchesAnySearchTerm('三角洲行动', '三角洲行动；无畏契约'), true)
assert.equal(matchesAnySearchTerm('无畏契约', '三角洲行动；无畏契约'), true)
assert.equal(matchesAnySearchTerm('和平精英', '三角洲行动；无畏契约'), false)
assert.deepEqual(searchItems([
  { title: 'A', attributes: { ownership: { game: ['三角洲行动', '无畏契约'] } } },
  { title: 'B', attributes: { ownership: { game: ['三角洲行动'] } } }
], '三角洲行动；无畏契约').map((item) => item.title), ['A'])
console.log('多标签分号解析、标签匹配与素材搜索验证通过')

const GREEN = '\x1b[32m'
const RED = '\x1b[31m'
const DIM = '\x1b[2m'
const BOLD = '\x1b[1m'
const RESET = '\x1b[0m'

const { passed, total, cases } = await runVerification()

console.log(`\n${BOLD}Muse 阶段1 · 数据层验证${RESET}\n`)
cases.forEach((c) => {
  const mark = c.ok ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`
  console.log(`${mark} ${c.name}`)
  if (c.detail) console.log(`   ${DIM}${c.detail}${RESET}`)
})
console.log(
  `\n${BOLD}结果：${passed}/${total} 通过${RESET}${passed === total ? `  ${GREEN}全部通过 ✅${RESET}` : `  ${RED}有失败 ❌${RESET}`}\n`
)

// 主进程协议验证：不访问真实 API，不消耗 Token。
const {
  createSseParser,
  readStreamChunk,
  normalizeUsage,
  estimateTokens,
  needsExpandedOutput,
  webSearchControls,
  completionControls,
  emptyResponseError
} = hunyuanProtocol
let protocolPassed = 0
const protocolTotal = 10
try {
  const events = []
  const parser = createSseParser((data) => events.push(data))
  parser.push('data: {"choices":[{"delta":{"content":"你","reasoning_content":"分析"}}],"model":"hy4"}\r')
  parser.push('\n\r\ndata: {"choices":[],"usage":{"prompt_tokens":12,')
  parser.push('"completion_tokens":8,"total_tokens":20}}\n\ndata: [DONE]\n\n')
  parser.end()
  assert.equal(events.length, 3)
  const first = readStreamChunk(JSON.parse(events[0]))
  assert.equal(first.content, '你')
  assert.equal(first.reasoning, '分析')
  assert.equal(first.model, 'hy4')
  protocolPassed++
  console.log(`${GREEN}✓${RESET} SSE 跨分片 / CRLF / [DONE] 解析`)

  const usage = normalizeUsage(JSON.parse(events[1]).usage)
  assert.deepEqual(
    { prompt: usage.promptTokens, completion: usage.completionTokens, total: usage.totalTokens },
    { prompt: 12, completion: 8, total: 20 }
  )
  assert.equal(normalizeUsage({}), null)
  protocolPassed++
  console.log(`${GREEN}✓${RESET} API usage 输入 / 输出 / 总 Token 规整`)

  assert.equal(estimateTokens(''), 0)
  assert.equal(estimateTokens('abcd'), 1)
  assert.equal(estimateTokens('中文'), 2)
  assert.ok(estimateTokens('HY4 中文') >= 3)
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 流式 Token 实时估算（等待最终 usage 校准）`)

  const truncated = readStreamChunk({
    choices: [{ delta: { content: '', reasoning_content: '内部分析' }, finish_reason: 'length' }]
  })
  assert.equal(truncated.finishReason, 'length')
  assert.equal(truncated.reasoning, '内部分析')
  assert.equal(truncated.content, '')
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 正式回答 / 思考内容 / 结束原因分离`)

  assert.equal(needsExpandedOutput(truncated), true)
  assert.equal(needsExpandedOutput({ content: '{"suggestions":[', finishReason: 'length' }), true)
  assert.equal(needsExpandedOutput({ content: '', finishReason: 'stop' }), false)
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 空报告与不完整 JSON 截断均触发扩额重试`)

  assert.match(emptyResponseError(truncated, true), /扩大上限后仍未生成打标报告/)
  assert.match(emptyResponseError({ content: '{"suggestions":[', finishReason: 'length' }, true), /内容仍不完整/)
  assert.match(emptyResponseError({ reasoning: '内部分析', finishReason: 'stop' }), /仅返回了思考过程/)
  assert.match(emptyResponseError({ finishReason: 'content_filter' }), /内容安全限制/)
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 空响应诊断区分截断、纯思考与安全拦截`)

  const controls = completionControls({ disableThinking: true, jsonMode: true })
  assert.equal(controls.reasoning_effort, 'no_think')
  assert.equal(controls.thinking.type, 'disabled')
  assert.equal(controls.response_format.type, 'json_object')
  assert.equal(controls.temperature, 0)
  assert.deepEqual(completionControls(), {})
  protocolPassed++
  console.log(`${GREEN}✓${RESET} HY4 no_think / thinking.disabled / JSON 输出参数`)

  assert.deepEqual(webSearchControls({ webSearch: true }), {
    web_search_options: { enable: true, search_source: 'lite' }
  })
  assert.deepEqual(webSearchControls(), {})
  protocolPassed++
  console.log(`${GREEN}✓${RESET} TokenHub 轻量联网按需开启`)

  const searchChunk = readStreamChunk({
    choices: [{ delta: { search_results: [{ url: 'https://example.com/game', name: '游戏官网' }] } }]
  })
  assert.equal(searchChunk.searchResults.length, 1)
  assert.equal(searchChunk.searchResults[0].name, '游戏官网')
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 联网搜索引用流式解析`)

  const webResults = webSearch.parseSogouResults('<div>{"url":"https:\\/\\/example.com\\/game","title":"疯狂水世界","content":"海上生存手游","showUrl":"example.com"}</div>')
  assert.equal(webResults.length, 1)
  assert.equal(webResults[0].url, 'https://example.com/game')
  assert.equal(webResults[0].name, '疯狂水世界')
  protocolPassed++
  console.log(`${GREEN}✓${RESET} 轻量网页标题 / 直接链接 / 摘要解析`)
} catch (error) {
  console.error(`${RED}✗${RESET} 混元协议验证：${error.message}`)
}
console.log(`\n${BOLD}主进程协议：${protocolPassed}/${protocolTotal} 通过${RESET}\n`)

// 封面恢复验证：全部注入模拟依赖，不访问网络、不读取真实素材文件。
let coverPassed = 0
const coverTotal = 4
try {
  const biliItem = {
    id: 'bili-1', type: 'video',
    content: { src: 'https://www.bilibili.com/video/BV1xx411c7XX', poster: '', coverError: '截帧失败' }
  }
  const biliPatch = await recoverItemCover(biliItem, {
    fetchBilibili: async (url) => ({
      ok: true, url, coverLocal: 'G:/assets/images/bili-1.jpg', middleFrameLocal: 'G:/assets/images/bili-1.jpg',
      middleFrameTime: 12, duration: 24
    })
  })
  assert.equal(biliPatch.poster, 'G:/assets/images/bili-1.jpg')
  assert.equal(biliPatch.coverError, '')
  assert.equal(biliPatch.sourceMetadata.hasMiddleFrame, true)
  assert.equal(biliPatch.duration, 24)
  coverPassed++
  console.log(`${GREEN}✓${RESET} B 站封面恢复并保存来源与时长`)

  const douyinItem = {
    id: 'douyin-1', type: 'video',
    content: { src: 'https://v.douyin.com/test/', poster: 'old-cover.jpg', coverError: '旧错误' }
  }
  await assert.rejects(
    recoverItemCover(douyinItem, {
      fetchDouyin: async () => ({ ok: true, coverLocal: '', cover: '', coverError: '默认封面下载失败' })
    }),
    /默认封面下载失败/
  )
  assert.equal(douyinItem.content.poster, 'old-cover.jpg')
  assert.equal(douyinItem.content.coverError, '旧错误')
  coverPassed++
  console.log(`${GREEN}✓${RESET} 抖音重试失败保留旧封面与原素材`)

  let requestedPath = ''
  const localPatch = await recoverItemCover({
    id: 'local-1', type: 'video',
    content: {
      localPath: 'G:/assets/videos/local-1.mp4', coverError: '读取失败',
      sourceMetadata: { platform: '本地视频', title: '保留标题' }
    }
  }, {
    readLocalFile: async (path) => {
      requestedPath = path
      return { name: 'local-1.mp4', type: 'video/mp4' }
    },
    captureVideo: async (file) => {
      assert.equal(file.type, 'video/mp4')
      return { poster: 'data:image/jpeg;base64,new-cover', duration: 18, middleFrameTime: 9 }
    }
  })
  assert.equal(requestedPath, 'G:/assets/videos/local-1.mp4')
  assert.equal(localPatch.poster, 'data:image/jpeg;base64,new-cover')
  assert.equal(localPatch.sourceMetadata.title, '保留标题')
  assert.equal(localPatch.sourceMetadata.hasMiddleFrame, true)
  coverPassed++
  console.log(`${GREEN}✓${RESET} 本地视频重新读取并截取中点封面`)

  const imagePatch = await recoverItemCover({
    id: 'image-1', type: 'image',
    content: { src: 'https://example.com/cover.jpg', coverError: '远程封面失效' }
  }, {
    downloadCover: async (url, prefix) => {
      assert.equal(url, 'https://example.com/cover.jpg')
      assert.equal(prefix, 'cover-retry-image-1')
      return { ok: true, localPath: 'G:/assets/images/image-1.jpg' }
    }
  })
  assert.equal(imagePatch.src, 'G:/assets/images/image-1.jpg')
  assert.equal(imagePatch.coverError, '')
  coverPassed++
  console.log(`${GREEN}✓${RESET} 远程图片封面可重新下载并清除失败状态`)
} catch (error) {
  console.error(`${RED}✗${RESET} 封面恢复验证：${error.stack || error.message}`)
}
console.log(`\n${BOLD}封面恢复：${coverPassed}/${coverTotal} 通过${RESET}\n`)

process.exit(iconAssetsPassed && passed === total && protocolPassed === protocolTotal && coverPassed === coverTotal ? 0 : 1)
