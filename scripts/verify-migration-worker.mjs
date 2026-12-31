import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import JSZip from 'jszip'

const testRoot = await mkdtemp(path.join(tmpdir(), 'muse-migration-test-'))
const assetDir = path.join(testRoot, 'assets')
const targetPath = path.join(testRoot, 'migration.zip')
let heartbeat = null

try {
  await mkdir(path.join(assetDir, 'videos'), { recursive: true })
  await mkdir(path.join(assetDir, 'images'), { recursive: true })
  const media = Buffer.alloc(8 * 1024 * 1024)
  for (let i = 0; i < media.length; i++) media[i] = i % 251
  await writeFile(path.join(assetDir, 'videos', 'demo.mp4'), media)
  await writeFile(path.join(assetDir, 'images', 'cover.txt'), 'cover-data')

  const worker = new Worker(path.resolve('electron/migrationWorker.cjs'), {
    workerData: {
      backupJson: JSON.stringify({ version: 1, items: [{ id: 'demo' }], collections: {} }),
      assetDir,
      targetPath
    }
  })
  const progress = []
  let result = null
  let heartbeatCount = 0
  heartbeat = setInterval(() => { heartbeatCount++ }, 20)

  worker.on('message', (message) => {
    if (message.type === 'progress') progress.push(message)
    if (message.type === 'done') result = message.targetPath
    if (message.type === 'error') worker.emit('error', new Error(message.message))
  })
  const [exitCode] = await once(worker, 'exit')
  clearInterval(heartbeat)
  heartbeat = null

  assert.equal(exitCode, 0)
  assert.equal(result, targetPath)
  assert.ok(progress.some((item) => item.phase === 'scanning'))
  assert.ok(progress.some((item) => item.phase === 'compressing'))
  assert.ok(heartbeatCount > 0, '打包期间主线程应继续响应事件')

  const zip = await JSZip.loadAsync(await readFile(targetPath))
  const backup = JSON.parse(await zip.file('muse-backup.json').async('text'))
  assert.equal(backup.items[0].id, 'demo')
  assert.deepEqual(await zip.file('assets/videos/demo.mp4').async('nodebuffer'), media)
  assert.equal(await zip.file('assets/images/cover.txt').async('text'), 'cover-data')
  console.log(`迁移工作线程验证通过：${progress.length} 次进度更新，媒体内容与数据库完整，主线程保持响应`)
} finally {
  if (heartbeat) clearInterval(heartbeat)
  await rm(testRoot, { recursive: true, force: true })
}
