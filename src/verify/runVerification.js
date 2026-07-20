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
    dimCount === 5 && fieldCount === 17,
    `维度=${dimCount}（期望5），字段=${fieldCount}（期望17：归属3+题材1+形式4+元数据5+效果4）`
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

  // —— 11) Schema 驱动自证：临时给 form 加一条 pace 字段 ——
  const injected = JSON.parse(JSON.stringify(filterSchema))
  injected.dimensions
    .find((d) => d.key === 'form')
    .fields.push({ key: 'pace', label: '节奏快慢', widget: 'chips', multi: true, collection: 'paces' })
  const emptyAttrs = createEmptyAttributes(injected)
  const paceFieldRecognized = flattenFields(injected).some((f) => f.key === 'pace')
  const emptyHasPace = Array.isArray(emptyAttrs.form.pace) // 空 attributes 自动多出 form.pace
  // 对现有素材（无 pace）用 pace 未标注筛选，应全部命中（都未标注）
  const rPace = filterItems(all, { form: { pace: [UNLABELED] } })
  check(
    '11. Schema 驱动自证：新增字段自动被识别 + 历史素材自动归入未标注',
    paceFieldRecognized && emptyHasPace && rPace.length === all.length,
    `识别新字段=${paceFieldRecognized}, 空容器含pace=${emptyHasPace}, 历史未标注命中=${rPace.length}/${all.length}`
  )

  const passed = cases.filter((c) => c.ok).length
  return { passed, total: cases.length, cases }
}

export default runVerification
