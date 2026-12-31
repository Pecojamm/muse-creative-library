/**
 * 计算紧凑瀑布流位置。所有分辨率与缩放比例都使用固定卡片间距，
 * 不为了对齐列底而拉散卡片；不足一屏时仅延展画布以承接滚动区域。
 */
export function buildMasonryLayout({ items, columns, colWidth, gap, getHeight, minHeight = 0 }) {
  const count = Math.max(1, columns)
  if (!colWidth || colWidth <= 0 || !items.length) return { positions: [], totalHeight: 0 }

  const colHeights = new Array(count).fill(0)
  const positions = []
  items.forEach((item, index) => {
    let col = 0
    for (let i = 1; i < count; i++) if (colHeights[i] < colHeights[col]) col = i
    const height = getHeight(item, colWidth)
    positions[index] = {
      item,
      index,
      col,
      top: colHeights[col],
      left: col * (colWidth + gap),
      height,
      width: colWidth
    }
    colHeights[col] = positions[index].top + height + gap
  })

  const naturalHeight = Math.max(...colHeights, 0)
  return { positions, totalHeight: Math.max(minHeight, naturalHeight) }
}
