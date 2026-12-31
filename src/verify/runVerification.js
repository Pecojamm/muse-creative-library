/**
 * 阶段1 验证逻辑（共用）——被 Node 脚本和浏览器页面共同调用。
 *
 * 逐条证明阶段1目标：
 *  1) schema 能读取（维度/字段数量）
 *  2) Item 按 attributes 落库（写入后读回结构一致）
 *  3) service 读写正常（collection 初始化 + +新增选项）
 *  4) 交叉筛选交集查询可用（三角洲 × 飞天小女警 等场景）
 *  5) 未标注筛选可用
 *  6) Schema 驱动自证：模拟新增字段后，attributes/筛选自动识别（无需改其他代码）
 *
 * 返回结构化结果 { passed, total, cases:[{name, ok, detail}] }，两端统一展示。
 */

import { filterSchema, flattenFields } from '../config/filterSchema.js'
import { createEmptyAttributes, getAttrValue } from '../models/Item.js'
import { seedItems } from '../config/seedData.js'
import storage from '../services/storageService.js'
import { filterItems, countOptions, summarize, UNLABELED } from '../services/filterService.js'
import {
  DEFAULT_HUNYUAN_MODEL,
  DEFAULT_HUNYUAN_BASE_URL,
  TIMI_AI_BASE_URL,
  DEFAULT_TIMI_AI_MODEL,
  HUNYUAN_MODELS,
  HUNYUAN_BASE_URLS,
  isTimiaiBaseUrl,
  modelsForBaseUrl,
  buildGameSearchQuery,
  buildTaggingPrompts,
  completeLinkReport,
  collectNewCollectionOptions,
  createReportAttributes,
  createTagDecisions,
  listNewTagDimensions,
  approvedNewCollectionOptions,
  normalizeTaggingReport,
  supplementExplicitRoleSuggestions
} from '../services/hunyuanService.js'
import { isDirectPreviewSource } from '../services/assetPreviewService.js'
import { isBilibiliUrl } from '../services/bilibiliService.js'
import { getModelIcon } from '../services/modelIconService.js'
import { isUsablePlatformCoverUrl, selectPlatformCover } from '../utils/videoCover.js'
import { buildMasonryLayout } from '../utils/masonryLayout.js'
import { parseSharedText } from '../utils/urlUtils.js'

export async function runVerification() {
  const cases = []
  const check = (name, ok, detail = '') => cases.push({ name, ok: !!ok, detail })

  // 干净起步
  await storage.resetAll()
  await storage.ensureInitialized()

  // —— 1) schema 能读取 ——
  const dimCount = filterSchema.dimensions.length
  const fieldCount = flattenFields().length
  check(
    '1. Schema 可读取（5 维度 · 全字段）',
    dimCount === 5 && fieldCount === 18,
    `维度=${dimCount}（期望5），字段=${fieldCount}（期望18：归属3+题材1+形式5+元数据5+效果4）`
  )

  // —— 2) service 读写 + collection 初始化 ——
  const games = await storage.getCollection('games')
  check(
    '2. collection 初始化（§3.3 初始选项写入）',
    games.includes('三角洲行动') && games.includes('CF'),
    `games=${JSON.stringify(games)}`
  )

  // —— 3) +新增选项写入 collection ——
  await storage.addOption('artstyles', '海绵宝宝')
  const artstyles = await storage.getCollection('artstyles')
  check(
    '3. +新增选项落库（§5）',
    artstyles.includes('海绵宝宝') && artstyles.includes('飞天小女警'),
    `artstyles=${JSON.stringify(artstyles)}`
  )

  // —— 4) Item 按 attributes 落库 ——
  for (const s of seedItems) await storage.saveItem(s)
  const all = await storage.getAllItems()
  const one = all.find((i) => i.title.includes('飞天小女警混剪'))
  check(
    '4. Item 按 attributes 落库（写入后读回结构一致）',
    all.length === seedItems.length &&
      getAttrValue(one, 'form', 'artstyle').includes('飞天小女警') &&
      getAttrValue(one, 'belong', 'game') === '三角洲行动',
    `落库=${all.length} 条；样本 form.artstyle=${JSON.stringify(getAttrValue(one, 'form', 'artstyle'))}`
  )

  // —— 5) 交叉筛选：单维度 画风=飞天小女警 ——
  const r1 = filterItems(all, { form: { artstyle: ['飞天小女警'] } })
  check(
    '5. 单维度筛选 画风=飞天小女警',
    r1.length === 2,
    `命中 ${r1.length} 条（期望2：三角洲混剪 + 瓦罗兰特海报）`
  )

  // —— 6) 跨维度交集：游戏=三角洲 × 画风=飞天小女警 ——
  const r2 = filterItems(all, {
    belong: { game: ['三角洲行动'] },
    form: { artstyle: ['飞天小女警'] }
  })
  const s2 = summarize(r2, { belong: { game: ['三角洲行动'] }, form: { artstyle: ['飞天小女警'] } })
  check(
    '6. 跨维度交集 三角洲 × 飞天小女警（§3.4 核心场景）',
    r2.length === 1 && r2[0].title.includes('混剪') && s2.usedConditions === 2,
    `命中 ${r2.length} 条（期望1）· 已用 ${s2.usedConditions} 个条件`
  )

  // —— 7) 三重收窄：再加 伪3D 转场 ——
  const r3 = filterItems(all, {
    belong: { game: ['三角洲行动'] },
    form: { artstyle: ['飞天小女警'], transition: ['伪3D'] }
  })
  check('7. 多重收窄 +伪3D转场', r3.length === 1, `命中 ${r3.length} 条（期望1）`)

  // —— 8) 效果反查：题材=节奏混剪 × 平台=抖音 × 效果=爆款 ——
  const r4 = filterItems(all, {
    theme: { genre: ['节奏混剪'] },
    effect: { platform: ['抖音'], perf: ['爆款'] }
  })
  check('8. 效果反查 节奏混剪 × 抖音 × 爆款', r4.length === 1, `命中 ${r4.length} 条（期望1）`)

  // —— 9) 未标注筛选：effect.platform 未标注 ——
  const r5 = filterItems(all, { effect: { platform: [UNLABELED] } })
  check(
    '9. 未标注筛选 effect.platform（§1.4-D）',
    r5.length === 2,
    `命中 ${r5.length} 条（期望2：瓦罗兰特海报 + 草稿链接）`
  )

  // —— 10) 数量角标计数 ——
  const counts = countOptions(all, 'form', 'artstyle')
  check(
    '10. 选项数量角标计数（§1.4-A）',
    counts['飞天小女警'] === 2 && counts['蜡笔小新'] === 1 && counts[UNLABELED] === 1,
    `飞天小女警=${counts['飞天小女警']}, 蜡笔小新=${counts['蜡笔小新']}, 未标注=${counts[UNLABELED]}`
  )

  // —— 11) Schema 驱动自证：临时给 form 加一条全新的 mood 字段（pace 已是正式字段，不再用它自证）——
  const injected = JSON.parse(JSON.stringify(filterSchema))
  injected.dimensions
    .find((d) => d.key === 'form')
    .fields.push({ key: 'mood', label: '情绪基调', widget: 'chips', multi: true, collection: 'moods' })
  const emptyAttrs = createEmptyAttributes(injected)
  const moodFieldRecognized = flattenFields(injected).some((f) => f.key === 'mood')
  const emptyHasMood = Array.isArray(emptyAttrs.form.mood) // 空 attributes 自动多出 form.mood
  // 对现有素材（无 mood）用 mood 未标注筛选，应全部命中（都未标注）
  const rMood = filterItems(all, { form: { mood: [UNLABELED] } })
  check(
    '11. Schema 驱动自证：新增字段自动被识别 + 历史素材自动归入未标注',
    moodFieldRecognized && emptyHasMood && rMood.length === all.length,
    `识别新字段=${moodFieldRecognized}, 空容器含mood=${emptyHasMood}, 历史未标注命中=${rMood.length}/${all.length}`
  )

  // —— 12) 混元 JSON 报告：只接受 Schema 字段与固定枚举，动态新标签先标记 ——
  const aiContent = `\`\`\`json
  {"summary":"测试报告","suggestions":[
    {"dimensionKey":"belong","fieldKey":"game","values":["三角洲行动","新IP"],"confidence":0.9},
    {"dimensionKey":"meta","fieldKey":"type","values":["video"]},
    {"dimensionKey":"meta","fieldKey":"reusable","values":["极高"]},
    {"dimensionKey":"unknown","fieldKey":"bad","values":["bad"]}
  ]}\`\`\``
  const aiReport = normalizeTaggingReport(aiContent, { collections: await storage.getAllCollections() })
  const aiGame = aiReport.suggestions.find((s) => s.dimensionKey === 'belong' && s.fieldKey === 'game')
  check(
    '12. 混元报告结构化解析 + 非法字段/固定枚举拦截',
    aiReport.suggestions.length === 2 &&
      aiGame?.value.join('|') === '三角洲行动|新IP' &&
      aiGame?.newValues.includes('新IP') &&
      aiReport.warnings.length === 2,
    `有效建议=${aiReport.suggestions.length}，安全提示=${aiReport.warnings.length}`
  )

  // —— 13) 报告合并保留用户已有标签；新标签在人工决策前不进入属性或选项库 ——
  const beforeAiOptions = await storage.getCollection('games')
  const aiAttributes = createReportAttributes({ attributes: { belong: { game: ['CF'] } } }, aiReport)
  const additions = collectNewCollectionOptions(aiAttributes, { collections: await storage.getAllCollections() })
  const afterAiOptions = await storage.getCollection('games')
  check(
    '13. 已匹配标签自动合并，未匹配标签保持待确认',
    aiAttributes.belong.game.join('|') === 'CF|三角洲行动' &&
      additions.length === 0 &&
      JSON.stringify(beforeAiOptions) === JSON.stringify(afterAiOptions),
    `合并=${aiAttributes.belong.game.join('|')}，待批准新增=${JSON.stringify(additions)}`
  )

  // —— 14) 自定义 Schema 自动进入混元提示词，无硬编码分类 ——
  const aiPrompts = buildTaggingPrompts(
    { title: '测试素材', type: 'image', attributes: emptyAttrs },
    { schema: injected, collections: { moods: ['紧张'] } }
  )
  check(
    '14. 混元提示词随自定义 Schema 动态生成',
    aiPrompts.prompt.includes('"fieldKey":"mood"') && aiPrompts.prompt.includes('紧张'),
    `包含自定义字段=${aiPrompts.prompt.includes('mood')}，包含动态选项=${aiPrompts.prompt.includes('紧张')}`
  )

  // —— 15) 混元 / TokenLink / TIMI AI 三渠道与各自模型白名单 ——
  check(
    '15. HY4 模型白名单与三接入渠道（含 TIMI AI 模型列表）',
    DEFAULT_HUNYUAN_MODEL === 'hy4-flash' &&
      HUNYUAN_MODELS.map((item) => item.id).join('|') === 'hy4|hy4-flash' &&
      HUNYUAN_BASE_URLS.map((item) => item.id).join('|') ===
        'https://tokenhub.tencentmaas.com/v1|https://tokenlink.woa.com/openapi/v1|http://api.timiai.woa.com/ai_api_manage/llmproxy' &&
      isTimiaiBaseUrl(TIMI_AI_BASE_URL) &&
      !isTimiaiBaseUrl(DEFAULT_HUNYUAN_BASE_URL) &&
      modelsForBaseUrl(DEFAULT_HUNYUAN_BASE_URL).length === 2 &&
      modelsForBaseUrl(TIMI_AI_BASE_URL, ['custom-text-model']).some((item) => item.id === 'custom-text-model') &&
      modelsForBaseUrl(TIMI_AI_BASE_URL, [DEFAULT_TIMI_AI_MODEL]).filter((item) => item.id === DEFAULT_TIMI_AI_MODEL).length === 1,
    `接入入口=${HUNYUAN_BASE_URLS.map((item) => item.label).join('、')}，TIMI AI 模型数=${modelsForBaseUrl(TIMI_AI_BASE_URL).length}`
  )

  // —— 16) 已有标签的括号别名、大小写与全半角可自动归一到库内原文 ——
  const aliasReport = normalizeTaggingReport(JSON.stringify({
    suggestions: [{ dimensionKey: 'belong', fieldKey: 'game', values: ['无畏契约', '瓦罗兰特'] }]
  }), { collections: await storage.getAllCollections() })
  const aliasGame = aliasReport.suggestions[0]
  check(
    '16. AI 标签别名自动匹配 Muse 已有标签',
    aliasGame?.value.length === 1 &&
      aliasGame.value[0] === '瓦罗兰特(无畏契约)' &&
      aliasGame.newValues.length === 0,
    `匹配=${JSON.stringify(aliasGame?.value)}，未匹配=${JSON.stringify(aliasGame?.newValues)}`
  )

  // —— 17) 未匹配标签默认不批准；点击添加并选定大类后才进入写入清单 ——
  const decisions = createTagDecisions(aiReport)
  const defaultApproved = approvedNewCollectionOptions(decisions)
  decisions[0].action = 'create'
  const incompleteApproved = approvedNewCollectionOptions(decisions)
  decisions[0].targetDimensionKey = 'belong'
  decisions[0].targetFieldKey = 'game'
  decisions[0].targetCollection = 'games'
  const createApproved = approvedNewCollectionOptions(decisions)
  decisions[0].action = 'reject'
  const rejectedApproved = approvedNewCollectionOptions(decisions)
  decisions[0].action = 'ignore'
  const ignoredApproved = approvedNewCollectionOptions(decisions)
  decisions[0].action = 'existing'
  decisions[0].existingValue = 'CF'
  const mappedApproved = approvedNewCollectionOptions(decisions)
  decisions[0].action = 'manual'
  decisions[0].manualValue = '  手动新IP  '
  const manualApproved = approvedNewCollectionOptions(decisions)
  check(
    '17. 新标签接受、拒绝、忽略、归入已有标签及手动新增规则',
    decisions.length === 1 && decisions[0].value === '新IP' &&
      defaultApproved.length === 0 && incompleteApproved.length === 0 &&
      createApproved.length === 1 && createApproved[0].collection === 'games' &&
      rejectedApproved.length === 0 && ignoredApproved.length === 0 && mappedApproved.length === 0 &&
      manualApproved.length === 1 && manualApproved[0].value === '手动新IP',
    `默认=${defaultApproved.length}，接受=${createApproved.length}，拒绝=${rejectedApproved.length}，忽略=${ignoredApproved.length}，归类=${mappedApproved.length}，手动=${JSON.stringify(manualApproved)}`
  )

  // —— 18) 衍生话题归入已有游戏，创作计划不直接识别为游戏 ——
  const evidenceReport = normalizeTaggingReport(JSON.stringify({
    contentAnalysis: '根据话题可确认是三角洲行动衍生内容。',
    commentAnalysis: '评论集中讨论游戏角色。',
    suggestions: [{
      dimensionKey: 'belong', fieldKey: 'game',
      values: ['三角洲二创', 'Pixmax超创计划'], confidence: 0.9
    }]
  }), { collections: await storage.getAllCollections() })
  const evidenceGame = evidenceReport.suggestions.find((item) => item.fieldKey === 'game')
  check(
    '18. 衍生话题匹配已有游戏，创作计划不误建游戏',
    evidenceGame?.value.join('|') === '三角洲行动' &&
      evidenceGame.newValues.length === 0 &&
      evidenceReport.contentAnalysis.includes('衍生内容') &&
      evidenceReport.commentAnalysis.includes('游戏角色') &&
      evidenceReport.warnings.some((item) => item.includes('Pixmax超创计划')),
    `游戏=${JSON.stringify(evidenceGame?.value)}，提示=${JSON.stringify(evidenceReport.warnings)}`
  )

  // —— 19) 链接分析只使用指定七类资料，不把旧标签交给模型 ——
  const linkPrompt = buildTaggingPrompts({
    title: '测试视频', type: 'video',
    attributes: { belong: { game: ['旧错误游戏'] } },
    content: {
      src: 'https://www.douyin.com/video/test',
      sourceMetadata: {
        title: '完整标题', tags: ['三角洲二创', 'Pixmax超创计划'], author: '测试作者',
        description: '完整简介', audio: '测试音频',
        comments: Array.from({ length: 12 }, (_, index) => ({ text: `评论${index + 1}`, author: '用户' })),
        collectionName: '测试合集'
      }
    }
  }, { collections: await storage.getAllCollections() })
  check(
    '19. AI 链接打标输入完整且不受旧标签污染',
    ['完整标题', '三角洲二创', '测试作者', '完整简介', '测试音频', '评论5', '测试合集'].every((value) => linkPrompt.prompt.includes(value)) &&
      !linkPrompt.prompt.includes('评论6') &&
      !linkPrompt.prompt.includes('旧错误游戏') &&
      !linkPrompt.prompt.includes('existingAttributes') &&
      linkPrompt.prompt.includes('contentAnalysis') && linkPrompt.prompt.includes('commentAnalysis'),
    '七类资料齐全；评论只保留前 5 条；旧标签未传入模型'
  )

  const completedLinkReport = completeLinkReport(normalizeTaggingReport(JSON.stringify({
    summary: '测试摘要', contentAnalysis: '测试内容', commentAnalysis: '测试评论', suggestions: []
  })), { title: '标题', author: '作者', tags: [], description: '', audio: '', comments: [], collectionName: '' })
  check(
    '20. 链接轻量提示词与本地资料完整性',
    !linkPrompt.prompt.includes('"widget":"keyvalue"') &&
      !linkPrompt.prompt.includes('"widget":"textarea"') &&
      linkPrompt.prompt.includes('中点画面') &&
      linkPrompt.prompt.includes('gameIp') &&
      completedLinkReport.metadataAnalysis.includes('视频标题') &&
      completedLinkReport.missingInformation.includes('评论') &&
      !completedLinkReport.missingInformation.includes('合集名称'),
    '仅发送 chips 字段；结合中点画面；缺失项本地生成；可选合集不计为缺失'
  )

  // —— 21) 具体游戏/IP 优先于“其他”，已有名称仍自动归一 ——
  const gameCollections = await storage.getAllCollections()
  gameCollections.games = [...gameCollections.games, '其他']
  const newGameReport = normalizeTaggingReport(JSON.stringify({
    gameIp: '疯狂水世界',
    suggestions: [{ dimensionKey: 'belong', fieldKey: 'game', values: ['其他'] }]
  }), { collections: gameCollections })
  const newGame = newGameReport.suggestions.find((item) => item.fieldKey === 'game')
  const existingGameReport = normalizeTaggingReport(JSON.stringify({
    gameIp: '无畏契约',
    suggestions: [{ dimensionKey: 'belong', fieldKey: 'game', values: ['其他'] }]
  }), { collections: gameCollections })
  const existingGame = existingGameReport.suggestions.find((item) => item.fieldKey === 'game')
  check(
    '21. 新游戏/IP 不被“其他”吞掉，已有游戏自动匹配',
    newGame?.value.join('|') === '疯狂水世界' &&
      newGame.newValues.join('|') === '疯狂水世界' &&
      existingGame?.value.join('|') === '瓦罗兰特(无畏契约)' &&
      existingGame.newValues.length === 0,
    `新游戏=${JSON.stringify(newGame?.value)}，已有匹配=${JSON.stringify(existingGame?.value)}`
  )

  const unknownQuery = buildGameSearchQuery({
    content: { sourceMetadata: { title: '肥吒闹海', tags: ['益世界游戏', '疯狂水世界'] } }
  }, gameCollections)
  const knownQuery = buildGameSearchQuery({
    content: { sourceMetadata: { title: '三角洲混剪', tags: ['三角洲二创'] } }
  }, gameCollections)
  check(
    '22. 只有未知游戏/IP触发轻量联网，已有匹配直接跳过',
    unknownQuery.includes('疯狂水世界') && knownQuery === '',
    `未知查询=${unknownQuery}；已有游戏查询=${knownQuery || '已跳过'}`
  )

  // —— 23) 新标签目标由 Schema 生成，支持跨大类及运行时“包装风格” ——
  const packagingSchema = JSON.parse(JSON.stringify(filterSchema))
  packagingSchema.dimensions.push({
    key: 'packaging', label: '包装风格', custom: true,
    fields: [{ key: 'visual', label: '视觉包装', widget: 'chips', multi: true, collection: 'visualPackages' }]
  })
  const targetDimensions = listNewTagDimensions(packagingSchema)
  decisions[0].targetDimensionKey = 'packaging'
  decisions[0].targetFieldKey = 'visual'
  decisions[0].targetCollection = 'visualPackages'
  const movedTag = approvedNewCollectionOptions(decisions)[0]
  check(
    '23. 新标签可并入任意已有大类及自定义包装风格',
    targetDimensions.some((item) => item.key === 'belong') &&
      targetDimensions.some((item) => item.key === 'theme') &&
      targetDimensions.some((item) => item.key === 'packaging') &&
      movedTag?.collection === 'visualPackages' && movedTag.dimensionKey === 'packaging',
    `可选大类=${targetDimensions.map((item) => item.label).join('、')}；目标=${JSON.stringify(movedTag)}`
  )

  // —— 24) 空自定义分类也按分类语义建议新标签，不要求预先存在候选值 ——
  const characterSchema = JSON.parse(JSON.stringify(filterSchema))
  characterSchema.dimensions.push({
    key: 'character', label: '人物', custom: true,
    fields: [{ key: 'main', label: '主要角色', widget: 'chips', multi: true, collection: 'mainCharacters', custom: true }]
  })
  const characterPrompt = buildTaggingPrompts({
    title: '纯手搓！挑战真人还原知更鸟名场面', type: 'video',
    content: { sourceMetadata: { platform: '抖音', tags: ['知更鸟'], title: '纯手搓！挑战真人还原知更鸟名场面' } }
  }, { schema: characterSchema, collections: { mainCharacters: [] } })
  const characterReport = normalizeTaggingReport(JSON.stringify({
    suggestions: [{ dimensionKey: 'character', fieldKey: 'main', values: ['知更鸟'] }]
  }), { schema: characterSchema, collections: { mainCharacters: [] } })
  const characterDecision = createTagDecisions(characterReport, characterSchema)[0]
  characterDecision.action = 'create'
  characterDecision.targetDimensionKey = characterDecision.dimensionKey
  characterDecision.targetFieldKey = characterDecision.fieldKey
  characterDecision.targetCollection = characterDecision.collection
  const characterAddition = approvedNewCollectionOptions([characterDecision])[0]
  check(
    '24. 空自定义分类按语义主动建议新标签并归入原分类',
    characterPrompt.prompt.includes('即使 options 为空') &&
      characterPrompt.prompt.includes('知更鸟') &&
      characterPrompt.prompt.includes('主要角色') &&
      characterReport.suggestions[0]?.newValues.join('|') === '知更鸟' &&
      characterAddition?.collection === 'mainCharacters' && characterAddition.value === '知更鸟',
    `建议=${JSON.stringify(characterReport.suggestions)}；确认入库=${JSON.stringify(characterAddition)}`
  )

  // —— 25) Windows/UNC 本地封面需解析，远程与 Base64 可直接显示 ——
  check(
    '25. 本地中点帧路径进入资产读取，不再被卡片白名单拦截',
    !isDirectPreviewSource('G:\\MuseLibrary\\covers\\middle.jpg') &&
      !isDirectPreviewSource('G:/MuseLibrary/covers/middle.jpg') &&
      !isDirectPreviewSource('\\\\server\\covers\\middle.jpg') &&
      isDirectPreviewSource('data:image/jpeg;base64,abc') &&
      isDirectPreviewSource('https://example.com/cover.jpg'),
    'Windows 反斜杠/正斜杠和 UNC 均识别为待解析本地资产'
  )

  // —— 25) B 站短链与完整视频链接进入解析，非官方域名拒绝 ——
  check(
    '25. B 站视频链接安全识别',
    isBilibiliUrl('https://b23.tv/abc') &&
      isBilibiliUrl('https://www.bilibili.com/video/BV1GJ411x7h7/') &&
      isBilibiliUrl('https://m.bilibili.com/video/av170001') &&
      !isBilibiliUrl('https://evilbilibili.com/video/BV1GJ411x7h7/'),
    '支持 b23.tv、bilibili.com 及其子域名'
  )

  // —— 26) 本地视频标题、文件元数据与中点画面进入 AI，并可自动联网识别 ——
  const localSource = {
    platform: '本地视频', title: '旧文件名标题', fileName: '未知游戏_实机演示.mp4',
    fileSize: 5242880, mimeType: 'video/mp4', width: 1920, height: 1080,
    duration: 32, middleFrameTime: 16, hasMiddleFrame: true, tags: [], comments: []
  }
  const localItem = {
    title: '未知游戏实机演示', type: 'video', note: '封面出现角色选择界面',
    content: { src: 'G:/private/video.mp4', sourceMetadata: localSource }
  }
  const localPrompt = buildTaggingPrompts(localItem, { collections: await storage.getAllCollections() })
  const localQuery = buildGameSearchQuery(localItem, {})
  const localKnownQuery = buildGameSearchQuery({
    ...localItem, title: '三角洲行动实机演示'
  }, gameCollections)
  const localReport = completeLinkReport(normalizeTaggingReport({ summary: '测试', suggestions: [] }), localSource)
  check(
    '26. 本地视频标题、元数据、封面与自动联网打标',
    localPrompt.prompt.includes('本地视频') &&
      localPrompt.prompt.includes('"title":"未知游戏实机演示"') &&
      localPrompt.prompt.includes('"fileName":"未知游戏_实机演示.mp4"') &&
      localPrompt.prompt.includes('"fileSize":5242880') &&
      localPrompt.prompt.includes('"width":1920') &&
      localPrompt.prompt.includes('"duration":32') &&
      localPrompt.prompt.includes('"middleFrameTime":16') &&
      localPrompt.prompt.includes('封面出现角色选择界面') &&
      !localPrompt.prompt.includes('G:/private') &&
      localQuery.includes('未知游戏实机演示') &&
      localKnownQuery === '' &&
      localReport.missingInformation.length === 0 &&
      localReport.metadataAnalysis.includes('未读取完整音轨或评论'),
    `本地查询=${localQuery}；已有匹配=${localKnownQuery || '跳过'}；不发送本地绝对路径`
  )

  // —— 27) 完整分享原文与角色漏报复核：游戏已知也不能跳过人物识别 ——
  const sharedText = '8.23 04/29 mQk:/ T@l.cA :4pm 艾尔妲·挽昼 —— 欢迎来到罗斯凯利法！—— # 绝区零 # 绝区零挽昼 # 绝区零艾尔妲 # 罗斯凯利法 https://v.douyin.com/vKQaKxwpOX4/ 复制此链接，打开Dou音搜索，直接观看视频！'
  const shared = parseSharedText(sharedText)
  const roleItem = {
    title: shared.title,
    type: 'video',
    content: {
      sourceMetadata: {
        platform: '抖音', title: shared.title, rawText: shared.rawText,
        description: shared.rawText, tags: shared.tags
      }
    }
  }
  const roleCollections = { ...gameCollections, mainCharacters: [] }
  const rolePrompt = buildTaggingPrompts(roleItem, { schema: characterSchema, collections: roleCollections })
  const roleQuery = buildGameSearchQuery(roleItem, roleCollections, characterSchema)
  const roleReport = supplementExplicitRoleSuggestions(normalizeTaggingReport({ suggestions: [] }, {
    schema: characterSchema, collections: roleCollections
  }), roleItem, { schema: characterSchema, collections: roleCollections })
  const roleSuggestion = roleReport.suggestions.find((entry) => entry.fieldKey === 'main')
  check(
    '27. 完整理解分享原文，游戏已知仍核验角色并补齐漏报建议',
    shared.rawText === sharedText &&
      rolePrompt.prompt.includes('复制此链接') &&
      rolePrompt.prompt.includes('逐字段复核') &&
      roleQuery.includes('人物 角色') &&
      roleSuggestion?.newValues.includes('艾尔妲') &&
      roleSuggestion.newValues.includes('挽昼') &&
      roleSuggestion.newValues.length === 2,
    `角色建议=${JSON.stringify(roleSuggestion?.newValues)}；查询=${roleQuery}`
  )

  // —— 28) 歧义匹配进入人工裁决，不自动填入属性 ——
  const ambiguousContent = JSON.stringify({
    suggestions: [{
      dimensionKey: 'belong', fieldKey: 'game',
      values: ['三角洲行动'], confidence: 0.5,
      alternatives: ['CF']
    }]
  })
  const ambiguousReport = normalizeTaggingReport(ambiguousContent, { collections: await storage.getAllCollections() })
  const ambiguousSuggestion = ambiguousReport.suggestions[0]
  const ambiguousDecisions = createTagDecisions(ambiguousReport)
  const ambiguousAttrs = createReportAttributes({}, ambiguousReport)
  const ambiguousApproved = approvedNewCollectionOptions(ambiguousDecisions)
  check(
    '28. 低置信度已有标签进入歧义裁决，不自动填入',
    ambiguousSuggestion.uncertainValues.includes('三角洲行动') &&
      ambiguousSuggestion.uncertainValues.includes('CF') &&
      ambiguousDecisions.length === 2 &&
      ambiguousDecisions.every((d) => d.kind === 'ambiguous') &&
      ambiguousDecisions[0].candidates.length > 0 &&
      ambiguousApproved.length === 0 &&
      (!ambiguousAttrs.belong?.game || (Array.isArray(ambiguousAttrs.belong.game) && ambiguousAttrs.belong.game.length === 0)),
    `歧义值=${JSON.stringify(ambiguousSuggestion.uncertainValues)}；决策=${ambiguousDecisions.length}；属性=${JSON.stringify(ambiguousAttrs.belong?.game)}`
  )

  // 高置信度匹配仍自动填入
  const certainContent = JSON.stringify({
    suggestions: [{
      dimensionKey: 'belong', fieldKey: 'game',
      values: ['三角洲行动'], confidence: 0.95
    }]
  })
  const certainReport = normalizeTaggingReport(certainContent, { collections: await storage.getAllCollections() })
  const certainDecisions = createTagDecisions(certainReport)
  const certainAttrs = createReportAttributes({}, certainReport)
  check(
    '29. 高置信度匹配仍自动填入，无需人工裁决',
    certainReport.suggestions[0].uncertainValues.length === 0 &&
      certainDecisions.length === 0 &&
      certainAttrs.belong.game.includes('三角洲行动'),
    `确定匹配=${JSON.stringify(certainAttrs.belong.game)}；决策数=${certainDecisions.length}`
  )

  // —— 30) 角色展示标题、CV 与游戏前缀话题：新角色和已有角色都不能漏报 ——
  const roleDisplayText = '4.84 YZm:/ R@x.sr 10/21 :3pm 《绝区零》洛克茜角色展示 | 神秘负棺人 严格来说…这种事不在我的工作范畴之内… 我不过是… 想要回家… 睡个好觉——！ 洛克茜CV：刘一蕾 —— 欢迎来到罗斯凯利法！—— # 绝区零 # 她与她的隐秘往事 # 绝区零洛克茜 https://v.douyin.com/b16l3Ynt-rk/ 复制此链接，打开Dou音搜索，直接观看视频！'
  const roleDisplayShared = parseSharedText(roleDisplayText)
  const roleDisplayItem = {
    title: roleDisplayShared.title, type: 'video',
    content: { sourceMetadata: {
      platform: '抖音', title: roleDisplayShared.title, rawText: roleDisplayShared.rawText,
      description: roleDisplayShared.rawText, tags: roleDisplayShared.tags
    } }
  }
  const newRoleDisplayReport = supplementExplicitRoleSuggestions(normalizeTaggingReport({ suggestions: [] }, {
    schema: characterSchema, collections: roleCollections
  }), roleDisplayItem, { schema: characterSchema, collections: roleCollections })
  const newRoleDisplayValues = newRoleDisplayReport.suggestions.find((entry) => entry.fieldKey === 'main')?.newValues || []
  const existingRoleCollections = { ...roleCollections, mainCharacters: ['洛克茜'] }
  const existingRoleDisplayReport = supplementExplicitRoleSuggestions(normalizeTaggingReport({ suggestions: [] }, {
    schema: characterSchema, collections: existingRoleCollections
  }), roleDisplayItem, { schema: characterSchema, collections: existingRoleCollections })
  const existingRoleSuggestion = existingRoleDisplayReport.suggestions.find((entry) => entry.fieldKey === 'main')
  const existingRoleAttributes = createReportAttributes({}, existingRoleDisplayReport, characterSchema)
  check(
    '30. 角色展示原文完整识别，新角色待确认、已有角色直接匹配',
    newRoleDisplayValues.length === 1 && newRoleDisplayValues[0] === '洛克茜' &&
      existingRoleSuggestion?.value.includes('洛克茜') &&
      existingRoleSuggestion.newValues.length === 0 &&
      existingRoleAttributes.character.main.includes('洛克茜'),
    `新角色=${JSON.stringify(newRoleDisplayValues)}；已有角色=${JSON.stringify(existingRoleSuggestion?.value)}`
  )

  // —— 31) 模型品牌小 icon 自动识别（标准品牌 SVG 按品牌区分） ——
  const iconCases = [
    ['hy4-flash', 'HY4-flash', 'hunyuan'],
    ['claude-sonnet-4.6', 'Claude Sonnet 4.6', 'claude'],
    ['gpt-5.4', 'GPT-5.4', 'openai'],
    ['deepseek-v4-pro', 'DeepSeek V4 Pro', 'deepseek'],
    ['glm-5.4', 'GLM-5.4', 'zhipu'],
    ['kimi-k2.6', 'Kimi K2.6', 'moonshot'],
    ['qwen3.5-plus', 'Qwen3.5 Plus', 'qwen'],
    ['gemini-3.1-pro-preview-stb', 'Gemini 3.1 Pro', 'gemini'],
    ['custom-text-model', '', 'generic']
  ]
  const iconLabels = iconCases.map(([id, label, expected]) =>
    `${id}→${getModelIcon(id, label).brand}${getModelIcon(id, label).brand === expected ? '' : '(期望' + expected + ')'}`)
  check(
    '31. 模型按品牌自动匹配标准 SVG 小 icon',
    iconCases.every(([id, label, expected]) => getModelIcon(id, label).brand === expected) &&
      getModelIcon('hy4-flash').label.includes('混元'),
    iconLabels.join('，')
  )

  // —— 32) 抖音 / B站统一沿用平台原始视频封面，中点帧只兜底 ——
  const originalCover = selectPlatformCover({ coverLocal: 'original.jpg', middleFrameLocal: 'middle.jpg' })
  const fallbackCover = selectPlatformCover({ coverLocal: '', middleFrameLocal: 'middle.jpg' })
  const declarationIcon = 'https://p26-safelight.byteimg.com/tos-cn-i-t3x0yrcw7c/user_declaration_16_16_true.png~tplv-t3x0yrcw7c-3.png'
  check(
    '32. 平台原始视频封面优先，无效声明图标被过滤',
    originalCover === 'original.jpg' &&
      fallbackCover === 'middle.jpg' &&
      selectPlatformCover({}) === '' &&
      isUsablePlatformCoverUrl('https://example.com/video-cover.jpg') &&
      !isUsablePlatformCoverUrl(declarationIcon) &&
      !isUsablePlatformCoverUrl(''),
    `原始封面=${originalCover}；备用封面=${fallbackCover}；声明图标不会进入下载流程`
  )

  // —— 33) 不同列数下均保持固定间距，不为对齐列底拉散卡片 ——
  const masonryItems = [100, 200, 150, 120, 180, 140].map((height, index) => ({ id: `card-${index}`, height }))
  const compactMasonryLayout = buildMasonryLayout({
    items: masonryItems,
    columns: 3,
    colWidth: 200,
    gap: 10,
    getHeight: (item) => item.height,
    minHeight: 300
  })
  const compactMasonryColumns = [0, 1, 2].map((col) =>
    compactMasonryLayout.positions.filter((position) => position.col === col))
  check(
    '33. 画廊所有列保持固定间距且卡片尺寸不被拉伸',
    compactMasonryLayout.totalHeight === 360 &&
      compactMasonryLayout.positions.slice(0, 3).every((position) => position.top === 0) &&
      compactMasonryColumns.every((column) => column.every((position, index) =>
        index === 0 || position.top === column[index - 1].top + column[index - 1].height + 10
      )) &&
      compactMasonryLayout.positions.every((position) => position.height === position.item.height),
    '每列相邻卡片间距固定为 10px，短列自然结束'
  )

  // —— 34) 低缩放内容不足一屏时保持紧凑间距，不被视口高度强行拉开 ——
  const compactItems = Array.from({ length: 39 }, (_, index) => ({ id: `compact-${index}`, height: 60 + index % 5 * 20 }))
  const compactLayout = buildMasonryLayout({
    items: compactItems,
    columns: 13,
    colWidth: 90,
    gap: 10,
    getHeight: (item) => item.height,
    minHeight: 800
  })
  const compactColumns = Array.from({ length: 13 }, (_, col) =>
    compactLayout.positions.filter((position) => position.col === col))
  check(
    '34. 低缩放与高分辨率下卡片保持正常间距',
    compactLayout.totalHeight === 800 &&
      compactColumns.every((column) => column.every((position, index) =>
        index === 0
          ? position.top === 0
          : position.top === column[index - 1].top + column[index - 1].height + 10
      )) &&
      compactLayout.positions.every((position) => position.height === position.item.height),
    '39 张卡片 / 13 列 / 800px 视口：卡片间距固定为 10px，画布仍填满视口'
  )

  const passed = cases.filter((c) => c.ok).length
  return { passed, total: cases.length, cases }
}

export default runVerification
