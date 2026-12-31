/** B 站公开视频资料：公开 API 优先，页面仅用于提取中点画面。 */
const { BrowserWindow, ipcMain, net, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const { guardHiddenWindow, captureMiddleFrame } = require('./douyin.cjs')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

function isBilibiliUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase()
    return host === 'b23.tv' || host === 'bilibili.com' || host.endsWith('.bilibili.com')
  } catch {
    return false
  }
}

function videoKey(url) {
  const bvid = String(url).match(/\/(BV[0-9a-z]+)(?:[/?&#]|$)/i)?.[1]
  if (bvid) return { bvid }
  const aid = String(url).match(/\/av(\d+)(?:[/?&#]|$)/i)?.[1]
  return aid ? { aid } : null
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await net.fetch(url, {
      ...options,
      headers: { 'User-Agent': UA, Referer: 'https://www.bilibili.com/', ...options.headers },
      signal: controller.signal
    })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson(url) {
  const response = await fetchWithTimeout(url)
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.code !== 0) throw new Error(data.message || `B 站接口请求失败（HTTP ${response.status}）`)
  return data.data
}

async function resolvePageUrl(input) {
  if (videoKey(input)) return input
  const response = await fetchWithTimeout(input, { redirect: 'follow' })
  const finalUrl = response.url || input
  response.body?.cancel().catch(() => {})
  if (!videoKey(finalUrl)) throw new Error('未能从 B 站短链解析出视频 BV 号')
  return finalUrl
}

function cleanComments(replies) {
  return (Array.isArray(replies) ? replies : []).slice(0, 5).map((reply) => ({
    text: String(reply?.content?.message || '').trim().slice(0, 500),
    author: String(reply?.member?.uname || '').trim().slice(0, 100),
    likes: Math.max(0, Number(reply?.like) || 0)
  })).filter((reply) => reply.text)
}

async function downloadCover(url, getAssetBasePath) {
  if (!url) return { ok: false, error: 'B 站未提供默认封面' }
  try {
    const response = await fetchWithTimeout(url, {}, 10000)
    if (!response.ok) throw new Error(`封面下载失败（HTTP ${response.status}）`)
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length || buffer.length > 12 * 1024 * 1024) throw new Error('封面内容为空或图片过大')
    const image = nativeImage.createFromBuffer(buffer)
    if (image.isEmpty()) throw new Error('封面图片无法解码')
    const { width, height } = image.getSize()
    if (width < 160 || height < 160) throw new Error(`封面尺寸过小（${width}×${height}），已按占位图处理`)
    const coversDir = path.join(getAssetBasePath(), 'covers')
    fs.mkdirSync(coversDir, { recursive: true })
    const target = path.join(coversDir, `bilibili-${Date.now()}.jpg`)
    fs.writeFileSync(target, image.toJPEG(86))
    return { ok: true, localPath: target }
  } catch (error) {
    return { ok: false, error: error?.message || 'B 站封面下载失败' }
  }
}

function capturePageFrame(url, getAssetBasePath) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 720,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
        paintWhenInitiallyHidden: true
      }
    })
    guardHiddenWindow(win)
    win.webContents.setUserAgent(UA)
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (!win.isDestroyed()) win.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => finish({ ok: false, error: 'B 站中点画面获取超时' }), 16000)
    win.webContents.once('dom-ready', async () => {
      await new Promise((resolveWait) => setTimeout(resolveWait, 900))
      const result = await captureMiddleFrame(win, getAssetBasePath, 'bilibili')
      finish(result)
    })
    win.webContents.on('did-fail-load', (_, code, description) => {
      if (code !== -3) finish({ ok: false, error: `B 站页面加载失败：${description}` })
    })
    win.loadURL(url).catch((error) => finish({ ok: false, error: error?.message || 'B 站页面加载失败' }))
  })
}

async function fetchBilibiliInfo(input, getAssetBasePath) {
  try {
    const finalUrl = await resolvePageUrl(input)
    const key = videoKey(finalUrl)
    const query = key.bvid ? `bvid=${encodeURIComponent(key.bvid)}` : `aid=${encodeURIComponent(key.aid)}`
    const detail = await fetchJson(`https://api.bilibili.com/x/web-interface/view?${query}`)

    // 标签、评论属于补充资料，失败不阻塞标题、简介与画面分析。
    const [tagsResult, commentsResult] = await Promise.allSettled([
      fetchJson(`https://api.bilibili.com/x/tag/archive/tags?${query}`),
      detail.aid
        ? fetchJson(`https://api.bilibili.com/x/v2/reply?type=1&oid=${encodeURIComponent(detail.aid)}&sort=2&ps=5`)
        : Promise.resolve(null)
    ])
    const tags = tagsResult.status === 'fulfilled' && Array.isArray(tagsResult.value)
      ? [...new Set(tagsResult.value.map((tag) => String(tag?.tag_name || '').trim()).filter(Boolean))].slice(0, 30)
      : []
    const comments = commentsResult.status === 'fulfilled' ? cleanComments(commentsResult.value?.replies) : []

    // B 站 API 的 pic 可能是 HTTP 地址；下载与返回统一升级为 HTTPS，避免官方封面被错误跳过。
    const coverUrl = String(detail.pic || '').replace(/^http:\/\//i, 'https://')
    const [frame, downloaded] = await Promise.all([
      capturePageFrame(finalUrl, getAssetBasePath),
      downloadCover(coverUrl, getAssetBasePath)
    ])
    return {
      ok: true,
      finalUrl,
      title: String(detail.title || '').trim(),
      description: String(detail.desc || detail.title || '').trim(),
      tags,
      cover: coverUrl,
      middleFrameLocal: frame.ok ? frame.localPath : '',
      middleFrameTime: frame.ok ? frame.currentTime : 0,
      middleFrameError: frame.ok ? '' : frame.error,
      coverLocal: downloaded.ok ? downloaded.localPath : '',
      coverError: !frame.ok && !downloaded.ok ? downloaded.error || frame.error : '',
      author: String(detail.owner?.name || '').trim(),
      audio: '',
      comments,
      collectionName: String(detail.ugc_season?.title || '').trim(),
      duration: Number(detail.duration || 0),
      source: 'bilibili_public_api'
    }
  } catch (error) {
    return { ok: false, error: error?.message || 'B 站视频资料解析失败' }
  }
}

function registerBilibiliIpc({ getAssetBasePath }) {
  ipcMain.handle('muse:fetchBilibiliInfo', async (_, url) => {
    if (!isBilibiliUrl(url)) return { ok: false, error: '不是受支持的 B 站视频链接' }
    return fetchBilibiliInfo(url, getAssetBasePath)
  })
}

module.exports = { registerBilibiliIpc, fetchBilibiliInfo, isBilibiliUrl, videoKey }
