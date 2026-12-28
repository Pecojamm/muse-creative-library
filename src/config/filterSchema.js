/**
 * filterSchema —— 系统中枢（功能设计文档 §3.2）
 *
 * ★ 第一优先级红线：Schema 驱动，禁止写死。
 *   这份配置同时决定「入库问卷有几步 · 筛选栏有几维 · 护照有几行」。
 *   往某维度 fields 里加一条，例如：
 *     { key:'pace', label:'节奏快慢', widget:'chips', multi:true, collection:'paces' }
 *   → 筛选栏 / 素材护照 / 入库问卷三处自动多出，无需改任何其他代码。
 *
 * 字段说明：
 *   - dimensions[].key    维度键，对应 Item.attributes 下的一级键
 *   - dimensions[].label  维度显示名
 *   - dimensions[].color  维度主题色（仅用于圆点/chip 点缀，见红线2）
 *   - fields[].key        字段键，对应 attributes[维度key] 下的二级键
 *   - fields[].label      字段显示名（筛选器/问卷/护照标题）
 *   - fields[].widget     渲染控件：chips | keyvalue | textarea（映射到控件注册表）
 *   - fields[].multi      是否多选（true=值为数组，false=单值）
 *   - fields[].collection 动态可增选项集合名（选项存储在 storageService，可 +新增选项）
 *   - fields[].options    固定枚举选项（写死在 Schema 里的相对稳定枚举，不走 collection）
 *
 * 本文件属于 /config「可能会变的东西」，与业务逻辑隔离。
 */

// §3.2 五大维度完整配置（原样，不精简任何字段）
export const filterSchema = {
  dimensions: [
    {
      key: 'belong',
      label: '归属',
      color: '#7F77DD',
      fields: [
        { key: 'game', label: '游戏 / IP', widget: 'chips', multi: true, collection: 'games' },
        { key: 'side', label: '己方/竞品', widget: 'chips', multi: true, options: ['己方', '竞品'] },
        { key: 'season', label: '赛季口径', widget: 'chips', multi: true, collection: 'seasons' }
      ]
    },
    {
      key: 'theme',
      label: '题材',
      color: '#1D9E75',
      fields: [
        { key: 'genre', label: '题材类型', widget: 'chips', multi: true, collection: 'genres' }
      ]
    },
    {
      key: 'form',
      label: '形式手法',
      color: '#BA7517',
      fields: [
        { key: 'transition', label: '转场手法', widget: 'chips', multi: true, collection: 'transitions' },
        { key: 'camera', label: '运镜', widget: 'chips', multi: true, collection: 'cameras' },
        { key: 'structure', label: '结构模板', widget: 'chips', multi: true, collection: 'structures' },
        { key: 'artstyle', label: '画风', widget: 'chips', multi: true, collection: 'artstyles' },
        { key: 'pace', label: '节奏快慢', widget: 'chips', multi: true, collection: 'paces' }
      ]
    },
    {
      key: 'meta',
      label: '元数据',
      color: '#D4537E',
      fields: [
        { key: 'type', label: '素材类型', widget: 'chips', multi: false, options: ['image', 'video', 'link', 'text'] },
        { key: 'hook', label: '钩子类型', widget: 'chips', multi: true, collection: 'hooks' },
        { key: 'selling', label: '卖点', widget: 'chips', multi: true, collection: 'sellings' },
        { key: 'cta', label: 'CTA', widget: 'chips', multi: true, collection: 'ctas' },
        { key: 'reusable', label: '可复用度', widget: 'chips', multi: true, options: ['高', '中', '低'] }
      ]
    },
    {
      key: 'effect',
      label: '效果复盘',
      color: '#639922',
      fields: [
        { key: 'platform', label: '投放平台', widget: 'chips', multi: true, collection: 'platforms' },
        { key: 'perf', label: '效果分级', widget: 'chips', multi: true, options: ['爆款', '达标', '一般', '已淘汰'] },
        { key: 'metrics', label: '核心数据', widget: 'keyvalue', multi: false },
        { key: 'learning', label: '迭代结论', widget: 'textarea', multi: false }
      ]
    }
  ]
}

/**
 * collection 的初始选项（来源 §3.3 归类标准表）。
 * 这些是「动态可增删」的，首装时写入 storageService，之后用户可在问卷里 +新增选项。
 * 未在此列出的 collection（如 seasons/cameras/hooks/...）初始为空，用户按需新增。
 */
export const initialCollections = {
  games: ['三角洲行动', '瓦罗兰特(无畏契约)', '逆战未来', 'CF'],
  genres: ['节奏混剪', '武器皮肤', '剧情致敬', '热梗', 'CP', '歌曲改编', '技术展示'],
  transitions: ['伪3D', '图层分层', '抠图小人', '叠加转场', '滑动菜单'],
  structures: ['吸睛开头+热梗', '情感锚点+混剪'],
  artstyles: ['飞天小女警', '蜡笔小新'],
  sellings: ['新地图', '新角色', '新玩法', '新机制'],
  ctas: ['立即下载', '预约'],
  platforms: ['抖音', 'B站', '巨量千川', 'ADX'],
  // 以下 collection 在 §3.3 标注「按实际补充/可增」，初始留空
  seasons: [],
  cameras: [],
  hooks: [],
  paces: ['快节奏', '慢节奏', '快慢结合']
}

/* ----------------------------- Schema 遍历工具 ----------------------------- */
/* 供筛选栏 / 护照 / 问卷共用，保证三处都靠遍历 Schema 生成，杜绝写死。 */

/** 展平所有字段，附带其所属维度信息（含维度 color，用于点缀色） */
export function flattenFields(schema = filterSchema) {
  const list = []
  schema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      list.push({
        ...field,
        dimensionKey: dim.key,
        dimensionLabel: dim.label,
        dimensionColor: dim.color
      })
    })
  })
  return list
}

/** 按 [维度key, 字段key] 定位字段定义 */
export function getFieldDef(dimensionKey, fieldKey, schema = filterSchema) {
  const dim = schema.dimensions.find((d) => d.key === dimensionKey)
  if (!dim) return null
  return dim.fields.find((f) => f.key === fieldKey) || null
}

/** 收集 Schema 中引用到的所有 collection 名，用于初始化存储 */
export function listReferencedCollections(schema = filterSchema) {
  const set = new Set()
  flattenFields(schema).forEach((f) => {
    if (f.collection) set.add(f.collection)
  })
  return [...set]
}

/** 问卷步骤 = 维度列表（Schema 有几维，问卷就有几步，§5） */
export function getWizardSteps(schema = filterSchema) {
  return schema.dimensions.map((dim) => ({
    key: dim.key,
    label: dim.label,
    color: dim.color,
    fields: dim.fields
  }))
}

/* --------------------------- 自定义分类扩展（用户可增删） --------------------------- */
/* 内置维度/字段永远保留；用户自定义的维度（一级）与字段（二级）以 custom:true 标记，
 * 持久化在 storageService 的 customSchema 中，启动时由 store.init 调用
 * applyCustomSchema 合并进本 Schema——筛选栏 / 问卷 / 护照自动生效，零写死。
 */

// 记录内置维度的原始定义（颜色/字段），用于 merge 前复位，保证幂等
const builtinSnapshot = filterSchema.dimensions.map((dim) => ({
  key: dim.key,
  color: dim.color,
  fieldKeys: dim.fields.map((f) => f.key)
}))

/**
 * 把用户自定义分类合并进 filterSchema（幂等：可重复调用）。
 * @param {{dimensions?: Array, fieldExtensions?: Object, colorOverrides?: Object}} custom
 */
export function applyCustomSchema(custom = {}) {
  const { dimensions = [], fieldExtensions = {}, colorOverrides = {}, dimensionOrder = [] } = custom

  // 1. 复位：移除上次 merge 进来的自定义维度/字段，恢复内置维度原始颜色
  filterSchema.dimensions = filterSchema.dimensions.filter((d) => !d.custom)
  filterSchema.dimensions.forEach((dim) => {
    const builtin = builtinSnapshot.find((b) => b.key === dim.key)
    if (builtin) {
      dim.color = builtin.color
      dim.fields = dim.fields.filter((f) => builtin.fieldKeys.includes(f.key))
    }
  })

  // 2. 应用内置维度颜色覆盖（用户指定一级大标题颜色）
  filterSchema.dimensions.forEach((dim) => {
    if (colorOverrides[dim.key]) dim.color = colorOverrides[dim.key]
  })

  // 3. 追加挂在内置维度下的自定义二级字段
  filterSchema.dimensions.forEach((dim) => {
    const extra = fieldExtensions[dim.key]
    if (Array.isArray(extra)) {
      extra.forEach((field) => {
        if (!dim.fields.some((f) => f.key === field.key)) {
          dim.fields.push({ ...field, custom: true })
        }
      })
    }
  })

  // 4. 追加用户自定义一级维度（连带其二级字段）
  dimensions.forEach((dim) => {
    if (!dim || !dim.key) return
    const color = colorOverrides[dim.key] || dim.color || '#808080'
    filterSchema.dimensions.push({
      ...dim,
      color,
      custom: true,
      fields: Array.isArray(dim.fields) ? dim.fields.map((f) => ({ ...f, custom: true })) : []
    })
  })

  // 5. 应用一级分类自定义顺序：dimensionOrder 中列出的按序排前，未列出的保持当前相对顺序排后。
  //    Schema 顺序即筛选栏 / 入库问卷 / 素材护照 / 标签管理的统一顺序。
  if (Array.isArray(dimensionOrder) && dimensionOrder.length > 0) {
    const rank = new Map(dimensionOrder.map((key, idx) => [key, idx]))
    filterSchema.dimensions = filterSchema.dimensions
      .map((dim, idx) => ({ dim, idx }))
      .sort((a, b) => {
        const ra = rank.has(a.dim.key) ? rank.get(a.dim.key) : dimensionOrder.length + a.idx
        const rb = rank.has(b.dim.key) ? rank.get(b.dim.key) : dimensionOrder.length + b.idx
        return ra - rb
      })
      .map((entry) => entry.dim)
  }
}

export default filterSchema
