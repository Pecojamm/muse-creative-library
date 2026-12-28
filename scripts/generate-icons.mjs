import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas, loadImage } from 'canvas'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'public')
const svgPath = path.join(publicDir, 'assets', 'muse-icon.svg')
const svg = await readFile(svgPath)
const image = await loadImage(svg)

async function renderPng(size) {
  const canvas = createCanvas(size, size)
  const context = canvas.getContext('2d')
  context.clearRect(0, 0, size, size)
  context.drawImage(image, 0, 0, size, size)
  return canvas.toBuffer('image/png')
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = await Promise.all(sizes.map(renderPng))
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)

let offset = header.length + sizes.length * 16
const entries = []
for (let index = 0; index < sizes.length; index += 1) {
  const size = sizes[index]
  const data = images[index]
  const entry = Buffer.alloc(16)
  entry.writeUInt8(size === 256 ? 0 : size, 0)
  entry.writeUInt8(size === 256 ? 0 : size, 1)
  entry.writeUInt8(0, 2)
  entry.writeUInt8(0, 3)
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(data.length, 8)
  entry.writeUInt32LE(offset, 12)
  entries.push(entry)
  offset += data.length
}

await Promise.all([
  writeFile(path.join(publicDir, 'favicon.ico'), Buffer.concat([header, ...entries, ...images])),
  writeFile(path.join(publicDir, 'muse-icon.png'), await renderPng(512))
])

console.log(`Icons generated from ${path.relative(root, svgPath)}: ICO (${sizes.join('/')} px), PNG (512 px)`)
