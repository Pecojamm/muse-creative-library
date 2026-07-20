/**
 * 种子数据（阶段1验证用）—— 覆盖 §3.4 的"三角洲 × 飞天小女警"交叉场景。
 *
 * 用途：证明 schema 能读取、Item 按 attributes 落库、service 读写正常、交叉筛选可用。
 * 注意：这只是验证数据，不是硬编码业务逻辑；界面阶段用户会自己录入。
 */

export const seedItems = [
  {
    type: 'video',
    title: '三角洲·飞天小女警混剪·抖音爆款',
    content: { src: '/assets/thumb-a.png', poster: '', duration: 32 },
    attributes: {
      belong: { game: '三角洲行动', side: '己方', season: null },
      theme: { genre: ['节奏混剪', '热梗'] },
      form: { artstyle: ['飞天小女警'], transition: ['伪3D'], camera: [], structure: [] },
      meta: { type: 'video', selling: ['新地图'], cta: '立即下载', reusable: '高', hook: [] },
      effect: { platform: ['抖音'], perf: '爆款', metrics: { 播放量: '210w' }, learning: '' }
    },
    note: '目标交叉命中：游戏=三角洲 且 画风=飞天小女警'
  },
  {
    type: 'video',
    title: '三角洲·蜡笔小新画风·B站达标',
    content: { src: '/assets/thumb-b.png', poster: '', duration: 28 },
    attributes: {
      belong: { game: '三角洲行动', side: '己方', season: null },
      theme: { genre: ['剧情致敬'] },
      form: { artstyle: ['蜡笔小新'], transition: ['图层分层'], camera: [], structure: [] },
      meta: { type: 'video', selling: ['新角色'], cta: '预约', reusable: '中', hook: [] },
      effect: { platform: ['B站'], perf: '达标', metrics: {}, learning: '' }
    },
    note: '同游戏但画风不同：验证画风维度收窄'
  },
  {
    type: 'image',
    title: '瓦罗兰特·飞天小女警海报',
    content: { src: '/assets/thumb-c.png', width: 80, height: 80, palette: [] },
    attributes: {
      belong: { game: '瓦罗兰特(无畏契约)', side: '竞品', season: null },
      theme: { genre: ['武器皮肤'] },
      form: { artstyle: ['飞天小女警'], transition: [], camera: [], structure: [] },
      meta: { type: 'image', selling: [], cta: null, reusable: '低', hook: [] },
      effect: { platform: [], perf: null, metrics: {}, learning: '' }
    },
    note: '同画风但不同游戏：验证游戏维度收窄；且 effect 大量未标注'
  },
  {
    type: 'link',
    title: '（未归类草稿）某抖音链接',
    content: { url: 'https://example.com/x', favicon: '', cover: '', siteName: '抖音', excerpt: '' },
    attributes: {
      // 几乎全空，用于验证"未标注"筛选
      belong: { game: null, side: null, season: null },
      theme: { genre: [] },
      form: { artstyle: [], transition: [], camera: [], structure: [] },
      meta: { type: 'link', selling: [], cta: null, reusable: null, hook: [] },
      effect: { platform: [], perf: null, metrics: {}, learning: '' }
    },
    note: '几乎全部未标注：验证 §1.4-D 未标注筛选与草稿',
    draft: true
  }
]

export default seedItems
