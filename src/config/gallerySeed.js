/**
 * 画廊演示种子（阶段2）—— 生成较多素材以体现瀑布流与筛选/角标效果。
 * 说明：这是演示数据，并非硬编码业务逻辑；所有值均取自 filterSchema 的合法选项。
 * 图片统一用本地 80x80 小占位图，避免加载远程大图导致预览卡死。
 */

const games = ['三角洲行动', '瓦罗兰特(无畏契约)', '逆战未来', 'CF']
const sides = ['己方', '竞品']
const genres = ['节奏混剪', '武器皮肤', '剧情致敬', '热梗', 'CP', '歌曲改编', '技术展示']
const artstyles = ['飞天小女警', '蜡笔小新']
const transitions = ['伪3D', '图层分层', '抠图小人', '叠加转场', '滑动菜单']
const platforms = ['抖音', 'B站', '巨量千川', 'ADX']
const perfs = ['爆款', '达标', '一般', '已淘汰']
const sellings = ['新地图', '新角色', '新玩法', '新机制']
const ctas = ['立即下载', '预约']
const reusables = ['高', '中', '低']
const tinyImages = ['/assets/thumb-a.png', '/assets/thumb-b.png', '/assets/thumb-c.png']

function pick(arr, i) {
  return arr[i % arr.length]
}
function maybe(arr, i, gap) {
  // 制造部分"未标注"：每隔 gap 条留空，用于验证未标注筛选与角标
  return i % gap === 0 ? [] : [pick(arr, i)]
}

export function buildGallerySeed(count = 40) {
  const list = []
  for (let i = 0; i < count; i++) {
    const thumb = pick(tinyImages, i)
    const type = pick(['image', 'video', 'link', 'text'], i)
    const game = pick(games, i)
    const art = pick(artstyles, i)
    list.push({
      type,
      title: `${game} · ${pick(genres, i)} #${i + 1}`,
      content:
        type === 'image'
          ? { src: thumb, width: 80, height: 80, palette: [] }
          : type === 'video'
            ? { src: '', poster: thumb, duration: 15 + (i % 40) }
            : type === 'link'
              ? { url: 'https://example.com/' + i, favicon: '', cover: thumb, siteName: pick(platforms, i), excerpt: '演示链接摘要' }
              : { body: `演示文案 #${i + 1}`, kind: 'quote', colors: [] },
      attributes: {
        belong: { game, side: pick(sides, i), season: null },
        theme: { genre: maybe(genres, i, 5) },
        form: {
          artstyle: maybe([art], i, 4),
          transition: maybe(transitions, i, 3),
          camera: [],
          structure: []
        },
        meta: {
          type,
          selling: maybe(sellings, i, 4),
          cta: i % 3 === 0 ? null : pick(ctas, i),
          reusable: pick(reusables, i),
          hook: []
        },
        effect: {
          platform: maybe(platforms, i, 3),
          perf: i % 4 === 0 ? null : pick(perfs, i),
          metrics: {},
          learning: ''
        }
      }
    })
  }
  return list
}

export default buildGallerySeed
