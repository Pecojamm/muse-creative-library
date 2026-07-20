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
        { key: 'game', label: '游戏', widget: 'chips', multi: false, collection: 'games' },
        { key: 'side', label: '己方/竞品', widget: 'chips', multi: false, options: ['己方', '竞品'] },
        { key: 'season', label: '赛季口径', widget: 'chips', multi: false, collection: 'seasons' }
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
        { key: 'cta', label: 'CTA', widget: 'chips', multi: false, collection: 'ctas' },
        { key: 'reusable', label: '可复用度', widget: 'chips', multi: false, options: ['高', '中', '低'] }
      ]
    },
    {
      key: 'effect',
      label: '效果复盘',
      color: '#639922',
      fields: [
        { key: 'platform', label: '投放平台', widget: 'chips', multi: true, collection: 'platforms' },
        { key: 'perf', label: '效果分级', widget: 'chips', multi: false, options: ['爆款', '达标', '一般', '已淘汰'] },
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

export default filterSchema
