/**
 * 生成 3 张极小的占位 PNG，避免工程预览因加载远程大图而卡死。
 * 图片只有 80x80 像素，颜色分别为灰、浅灰、深灰，符合黑白灰设计 Token。
 */
import { createCanvas } from 'canvas'
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(__dirname, '../public/assets')

const specs = [
  { name: 'thumb-a.png', color: '#CCCCCC', label: 'A' },
  { name: 'thumb-b.png', color: '#888888', label: 'B' },
  { name: 'thumb-c.png', color: '#444444', label: 'C' }
]

for (const spec of specs) {
  const canvas = createCanvas(80, 80)
  const ctx = canvas.getContext('2d')

  // 背景色
  ctx.fillStyle = spec.color
  ctx.fillRect(0, 0, 80, 80)

  // 中心文字
  ctx.fillStyle = '#FFFFFF'
  ctx.font = 'bold 32px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(spec.label, 40, 40)

  // 细边框
  ctx.strokeStyle = '#222222'
  ctx.lineWidth = 2
  ctx.strokeRect(0, 0, 80, 80)

  const buf = canvas.toBuffer('image/png')
  writeFileSync(resolve(outDir, spec.name), buf)
  console.log(`Generated ${spec.name} (${buf.length} bytes)`)
}

console.log('Done.')
