const { BrowserWindow, ipcMain, net, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')

const DOUYIN_UA = process.platform === 'darwin'
  ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

/** 隐藏解析窗口只读网页：禁止外部协议、新窗口，并强制静音。 */
function guardHiddenWindow(win) {
  win.webContents.setAudioMuted(true)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const blockExternalProtocol = (event, targetUrl) => {
    const url = targetUrl || event.url || ''
    if (!/^https?:\/\//i.test(url)) event.preventDefault()
  }
  win.webContents.on('will-frame-navigate', blockExternalProtocol)
  win.webContents.on('will-navigate', blockExternalProtocol)
  win.webContents.on('will-redirect', blockExternalProtocol)

  // 在页面任何脚本运行前拦截 window.open 和自定义协议链接；frame 事件负责最终兜底。
  try {
    win.webContents.debugger.attach('1.3')
    win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const allowed = (url) => /^(https?:|about:|blob:|data:)/i.test(String(url || ''))
        const nativeOpen = window.open
        window.open = function(url, ...args) {
          if (url && !allowed(url)) return null
          return nativeOpen.call(this, url, ...args)
        }
        const nativeAnchorClick = HTMLAnchorElement.prototype.click
        HTMLAnchorElement.prototype.click = function() {
          if (!allowed(this.href)) return
          return nativeAnchorClick.call(this)
        }
        const block = (event) => {
          const anchor = event.target?.closest?.('a[href]')
          if (!anchor || allowed(anchor.href)) return
          event.preventDefault()
          event.stopImmediatePropagation()
        }
        document.addEventListener('click', block, true)
        document.addEventListener('auxclick', block, true)
      })()`
    })
  } catch (error) {
    if (!String(error?.message || '').includes('Already attached')) {
      console.warn('隐藏窗口协议拦截脚本注入失败：', error?.message || error)
    }
  }
}

/** 此函数会被序列化到抖音页面执行，不能引用 Node 或模块外部变量。 */
function extractPageMetadata() {
  const diag = {
    hasRenderData: !!document.getElementById('RENDER_DATA'),
    bodyTextLen: document.body ? document.body.innerText.trim().length : 0,
    scriptCount: document.querySelectorAll('script').length,
    metaCount: document.querySelectorAll('meta').length,
    title: document.title || '',
    url: location.href
  }
  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  const unique = (list) => [...new Set(list.map(clean).filter(Boolean))]
  let aweme = null
  let commentLists = []
  let parsedData = false

  function looksLikeComment(value) {
    return !!(
      value && typeof value === 'object' &&
      typeof (value.text || value.content || value.comment) === 'string' &&
      (value.user || value.nickname) &&
      (value.cid || value.comment_id || value.commentId || value.create_time != null ||
        value.createTime != null || value.digg_count != null || value.diggCount != null)
    )
  }

  function inspect(root) {
    const seen = new Set()
    let visits = 0
    function walk(value, depth, key) {
      if (!value || typeof value !== 'object' || depth > 16 || seen.has(value) || visits > 60000) return
      seen.add(value)
      visits++
      if (!aweme && typeof value.desc === 'string' && value.video) aweme = value
      if (Array.isArray(value)) {
        const comments = value.filter(looksLikeComment)
        if (comments.length) {
          const normalizedKey = String(key || '').toLowerCase()
          const isReply = /reply|replys|replies/.test(normalizedKey)
          const isCommentList = /comment/.test(normalizedKey)
          commentLists.push({ list: comments, score: (isCommentList ? 2 : 0) + (isReply ? -2 : 0) })
        }
      }
      for (const childKey of Object.keys(value)) walk(value[childKey], depth + 1, childKey)
    }
    walk(root, 0, '')
  }

  for (const id of ['RENDER_DATA', '_ROUTER_DATA', 'SIGI_STATE']) {
    const element = document.getElementById(id)
    if (!element || !element.textContent) continue
    try {
      const source = element.textContent
      const decoded = id === 'RENDER_DATA' ? decodeURIComponent(source) : source
      inspect(JSON.parse(decoded))
      parsedData = true
    } catch (error) {
      diag[id + 'Error'] = error.message
    }
  }

  // 抖音分享页将完整 awemeInfo 放在渲染节点的 JSON 属性中。
  const videoInfoNode = document.querySelector('#video-info-render[data-video-info], [data-video-info]')
  let foundInVideoInfo = false
  if (!aweme && videoInfoNode) {
    try {
      const source = videoInfoNode.getAttribute('data-video-info') || ''
      inspect(JSON.parse(/^%7B/i.test(source) ? decodeURIComponent(source) : source))
      foundInVideoInfo = !!aweme
    } catch (error) {
      diag.videoInfoError = error.message
    }
  }

  // 部分新版页面只在 React 渲染属性中保留 awemeInfo。
  const foundInEmbeddedData = !!aweme
  const detail = document.querySelector('[data-e2e="video-detail"]')
  if (detail) {
    for (const key of Object.keys(detail)) {
      if (!key.startsWith('__reactFiber') && !key.startsWith('__reactProps')) continue
      if (key.startsWith('__reactProps')) inspect(detail[key])
      if (!key.startsWith('__reactFiber')) continue
      let fiber = detail[key]
      for (let index = 0; fiber && index < 12 && !aweme; index++, fiber = fiber.return) {
        inspect(fiber.memoizedProps)
        if (!aweme) inspect(fiber.memoizedState)
      }
    }
  }
  diag.hasComponentData = !!aweme && !foundInEmbeddedData

  const commentRoot = document.querySelector('[data-e2e="comment-list"]')
  if (commentRoot) {
    for (const key of Object.keys(commentRoot)) {
      if (!key.startsWith('__reactFiber') && !key.startsWith('__reactProps')) continue
      if (key.startsWith('__reactProps')) inspect(commentRoot[key])
      if (!key.startsWith('__reactFiber')) continue
      let fiber = commentRoot[key]
      for (let index = 0; fiber && index < 12; index++, fiber = fiber.return) {
        inspect(fiber.memoizedProps)
        inspect(fiber.memoizedState)
      }
    }
  }

  function readComment(comment) {
    const likes = Number(comment.digg_count ?? comment.diggCount ?? comment.like_count ?? comment.likeCount ?? 0)
    return {
      text: clean(comment.text || comment.content || comment.comment).slice(0, 500),
      author: clean(comment.user?.nickname || comment.userInfo?.nickname || comment.nickname || '').slice(0, 100),
      likes: Number.isFinite(likes) ? likes : 0
    }
  }

  let comments = []
  if (commentLists.length) {
    commentLists.sort((a, b) => b.score - a.score || b.list.length - a.list.length)
    comments = commentLists[0].list.slice(0, 5).map(readComment).filter((item) => item.text)
  }

  if (!comments.length) {
    let nodes = Array.from(document.querySelectorAll('[data-e2e="comment-item"]'))
    if (!nodes.length) nodes = Array.from(document.querySelectorAll('[class*="comment-item"]'))
    const existing = new Set(comments.map((item) => item.text))
    for (const node of nodes) {
      const explicitContent = node.querySelector('[data-e2e="comment-content"], [class*="comment-content"]')
      const leaves = Array.from(node.querySelectorAll('div, p, span'))
        .filter((element) => !element.children.length)
        .map((element) => clean(element.innerText))
        .filter((value) => value && value !== '...' && !/^\d+$/.test(value) && !/分享|回复|展开.*回复/.test(value))
      const explicitAuthor = node.querySelector('[data-e2e="comment-username"], [class*="nickname"], [class*="author"]')
      const author = clean(explicitAuthor?.innerText || leaves[0] || '').slice(0, 100)
      const content = clean(explicitContent?.innerText || '') || leaves.sort((a, b) => b.length - a.length)[0] || ''
      const value = clean(content).slice(0, 500)
      if (!value || existing.has(value)) continue
      existing.add(value)
      comments.push({ text: value, author, likes: 0 })
      if (comments.length >= 5) break
    }
  }

  function meta(key) {
    const element = document.querySelector('meta[property="' + key + '"], meta[name="' + key + '"]')
    return element ? element.getAttribute('content') || '' : ''
  }

  if (aweme) {
    const video = aweme.video || {}
    const coverList = video.origin_cover?.url_list || video.origin_cover?.urlList || video.originCover?.urlList || []
    const normalCoverList = video.cover?.url_list || video.cover?.urlList || []
    const dynamicCoverList = video.dynamic_cover?.url_list || video.dynamic_cover?.urlList || []
    const domPoster = clean(
      document.querySelector('video')?.poster ||
      detail?.querySelector('img')?.src ||
      document.querySelector('[data-e2e="video-detail"] img')?.src ||
      meta('og:image') || ''
    )
    const isVideoCover = (value) => {
      const url = clean(value)
      return /^https?:\/\//i.test(url) && !/user_declaration|user-declaration|default[_-]avatar|avatar[_-]default/i.test(url)
    }
    const cover = [...coverList, ...normalCoverList, ...dynamicCoverList, video.poster, domPoster]
      .map(clean).find(isVideoCover) || ''
    const music = aweme.music || aweme.musicInfo || video.music || video.musicInfo || {}
    const musicTitle = clean(music.title || music.music_name || music.musicName || music.song_name || music.songName || '')
    const musicAuthor = clean(music.author || music.author_name || music.authorName || music.singer || '')
    const rawDuration = Number(video.duration || aweme.duration || 0)
    const author = aweme.author || aweme.authorInfo || {}
    const textExtra = aweme.text_extra || aweme.textExtra || []
    const mix = aweme.mix_info || aweme.mixInfo || {}
    const collection = aweme.collection_info || aweme.collectionInfo || {}
    const series = aweme.series_info || aweme.seriesInfo || {}
    const collectionName = clean(
      mix.mix_name || mix.mixName || collection.collection_name || collection.collectionName ||
      collection.name || series.series_name || series.seriesName || ''
    )
    return {
      ok: true,
      source: foundInVideoInfo ? 'video_info' : diag.hasComponentData ? 'component_data' : 'render_data',
      diag,
      title: clean(aweme.desc || video.desc || aweme.itemTitle || ''),
      description: clean(aweme.desc || video.desc || aweme.caption || ''),
      tags: unique(textExtra.map((tag) => tag.hashtag_name || tag.hashtagName || tag.tagName || tag.name)),
      cover,
      author: clean(author.nickname || author.unique_id || author.uniqueId || ''),
      audio: unique([musicTitle, musicAuthor]).join(' — '),
      comments: comments.slice(0, 5),
      collectionName,
      duration: rawDuration > 1000 ? Math.round(rawDuration / 100) / 10 : rawDuration,
      finalUrl: location.href
    }
  }

  const ogTitle = meta('og:title') || meta('twitter:title') || ''
  const ogDesc = meta('og:description') || meta('twitter:description') || ''
  const ogImg = meta('og:image') || meta('twitter:image') || ''
  const pageTitle = document.title || ''
  const bodyText = document.body ? document.body.innerText : ''
  const isVerifyPage =
    /验证码|安全验证|滑块|拖动.*验证|拖动滑块/.test(pageTitle) ||
    /验证码中间页/.test(bodyText) ||
    /\/verify\b|challenge|sec_sdk/.test(location.href)
  if (isVerifyPage) {
    return {
      ok: false,
      source: 'verify_page',
      diag,
      error: '抖音触发了安全验证（验证码页），本次联网解析失败，已保留离线解析结果。稍后重试通常可恢复。'
    }
  }
  if (ogTitle || ogDesc || pageTitle) {
    return {
      ok: true,
      source: 'og_meta',
      diag,
      title: ogTitle || ogDesc || pageTitle,
      description: ogDesc || ogTitle || pageTitle,
      tags: [],
      cover: ogImg,
      author: '',
      audio: '',
      comments: comments.slice(0, 5),
      collectionName: '',
      duration: 0,
      finalUrl: location.href
    }
  }
  return { ok: false, error: '未能从页面提取到视频信息', diag }
}

function saveCover(buffer, fileName, getAssetBasePath) {
  const coversDir = path.join(getAssetBasePath(), 'covers')
  fs.mkdirSync(coversDir, { recursive: true })
  const safeName = String(fileName || `cover-${Date.now()}`).replace(/[\\/:*?"<>|]/g, '_')
  const target = path.join(coversDir, safeName + '.jpg')
  fs.writeFileSync(target, buffer)
  return target
}

/** 暂停并静音页面视频，seek 到时长中点，只截取视频区域。 */
async function captureMiddleFrame(win, getAssetBasePath, platform = 'douyin') {
  try {
    const state = await win.webContents.executeJavaScript(`(async () => {
      let video = null
      for (let attempt = 0; attempt < 20 && !video; attempt++) {
        const player = document.querySelector('[data-e2e="player-container"]')
        const videos = Array.from((player || document).querySelectorAll('video'))
        videos.forEach((item) => { item.muted = true; item.volume = 0; item.autoplay = false; item.pause() })
        video = videos.find((item) => item.videoWidth > 0) || videos[0] || null
        if (!video) await new Promise((resolve) => setTimeout(resolve, 200))
      }
      if (!video) return { ok: false, error: '页面未提供可截取的视频' }
      video.muted = true
      const waitFor = (name, timeout) => new Promise((resolve) => {
        let done = false
        const finish = () => { if (!done) { done = true; video.removeEventListener(name, finish); resolve(true) } }
        video.addEventListener(name, finish, { once: true })
        setTimeout(finish, timeout)
      })
      video.muted = true
      video.volume = 0
      video.autoplay = false
      video.controls = false
      if (video.readyState < 1) {
        const waiting = waitFor('loadedmetadata', 3500)
        video.load()
        await waiting
      }
      if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration <= 0) {
        return { ok: false, error: '未读取到视频时长或画面尺寸' }
      }
      const target = Math.max(0, Math.min(video.duration / 2, video.duration - 0.05))
      const seeking = waitFor('seeked', 4000)
      video.currentTime = target
      await seeking
      video.pause()
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      try {
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88)
        return {
          ok: true,
          dataUrl,
          duration: video.duration,
          currentTime: video.currentTime,
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight
        }
      } catch (error) {
        // 跨域画布受限时才使用下面的原生区域截图兜底。
      }
      const aspect = video.videoWidth / video.videoHeight
      let width = Math.min(window.innerWidth, 960)
      let height = width / aspect
      if (height > window.innerHeight) { height = window.innerHeight; width = height * aspect }
      const left = (window.innerWidth - width) / 2
      const top = (window.innerHeight - height) / 2
      const restoreState = {
        parent: video.parentNode,
        next: video.nextSibling,
        videoCss: video.style.cssText,
        htmlCss: document.documentElement.style.cssText,
        bodyCss: document.body.style.cssText,
        hidden: []
      }
      document.body.appendChild(video)
      Array.from(document.body.children).forEach((element) => {
        if (element === video) return
        restoreState.hidden.push({ element, css: element.style.cssText })
        element.style.setProperty('display', 'none', 'important')
      })
      document.documentElement.style.cssText = 'background:#000;overflow:hidden;'
      document.body.style.cssText = 'margin:0;padding:0;background:#000;overflow:hidden;'
      video.style.cssText = 'position:fixed;left:' + left + 'px;top:' + top + 'px;width:' + width + 'px;height:' + height + 'px;object-fit:fill;z-index:2147483647;background:#000;margin:0;padding:0;visibility:visible;display:block;'
      window.__museRestoreCapture = () => {
        restoreState.hidden.forEach(({ element, css }) => { element.style.cssText = css })
        if (restoreState.parent) restoreState.parent.insertBefore(video, restoreState.next)
        video.style.cssText = restoreState.videoCss
        document.documentElement.style.cssText = restoreState.htmlCss
        document.body.style.cssText = restoreState.bodyCss
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return {
        ok: true,
        rect: { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) },
        duration: video.duration,
        currentTime: video.currentTime,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight
      }
    })()`)
    if (!state?.ok) return { ok: false, error: state?.error || '视频中间帧定位失败' }
    if (state.dataUrl) {
      const data = state.dataUrl.replace(/^data:image\/\w+;base64,/, '')
      const localPath = saveCover(Buffer.from(data, 'base64'), `${platform}-middle-${Date.now()}`, getAssetBasePath)
      return { ok: true, localPath, duration: state.duration, currentTime: state.currentTime }
    }
    let image
    try {
      image = await win.webContents.capturePage(state.rect)
    } finally {
      await win.webContents.executeJavaScript(`(() => {
        if (window.__museRestoreCapture) window.__museRestoreCapture()
        delete window.__museRestoreCapture
      })()`).catch(() => {})
    }
    if (image.isEmpty()) return { ok: false, error: '视频中间帧截图为空' }
    const localPath = saveCover(image.toJPEG(88), `${platform}-middle-${Date.now()}`, getAssetBasePath)
    return { ok: true, localPath, duration: state.duration, currentTime: state.currentTime }
  } catch (error) {
    return { ok: false, error: error?.message || '视频中间帧截图失败' }
  }
}

function fetchDouyinPage(url, getAssetBasePath) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 720,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        backgroundThrottling: false,
        paintWhenInitiallyHidden: true
      }
    })
    guardHiddenWindow(win)
    win.webContents.setUserAgent(DOUYIN_UA)

    let settled = false
    const redirects = []
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (!win.isDestroyed()) win.destroy()
      resolve(result)
    }
    win.webContents.on('did-redirect-navigation', (_, navUrl) => redirects.push(navUrl))
    const timeout = setTimeout(() => finish({ ok: false, error: '页面加载超时（22s）', redirects }), 22000)

    win.webContents.once('dom-ready', async () => {
      try {
        await new Promise((resolveWait) => setTimeout(resolveWait, 900))
        const extraction = win.webContents.executeJavaScript(`(${extractPageMetadata.toString()})()`)
        let result = await extraction
        for (let attempt = 0; attempt < 12 && !result.ok; attempt++) {
          await new Promise((resolveWait) => setTimeout(resolveWait, 500))
          result = await win.webContents.executeJavaScript(`(${extractPageMetadata.toString()})()`)
        }
        const commentsReady = result.comments?.length
          ? Promise.resolve(true)
          : win.webContents.executeJavaScript(`(async () => {
            for (let attempt = 0; attempt < 10; attempt++) {
              if (document.querySelector('[data-e2e="comment-item"]')) return true
              await new Promise((resolve) => setTimeout(resolve, 200))
            }
            return false
          })()`)
        const poster = await captureMiddleFrame(win, getAssetBasePath)
        await commentsReady
        if (!result.ok || result.source === 'og_meta' || !result.comments?.length) {
          const enriched = await win.webContents.executeJavaScript(`(${extractPageMetadata.toString()})()`)
          if (enriched.ok && (!result.ok || (enriched.comments?.length || 0) >= (result.comments?.length || 0))) result = enriched
          else if (!result.ok) result = enriched
        }
        if (!result.ok) return finish({ ...result, redirects })
        if (poster.ok) {
          result.middleFrameLocal = poster.localPath
          if (!result.duration) result.duration = poster.duration || 0
          result.middleFrameTime = poster.currentTime
        } else {
          result.middleFrameError = poster.error
        }
        finish({ ...result, redirects })
      } catch (error) {
        finish({ ok: false, error: '页面数据提取失败：' + (error?.message || '未知错误'), redirects })
      }
    })
    win.webContents.on('did-fail-load', (_, code, desc) => {
      if (code !== -3) finish({ ok: false, error: `页面加载失败（${code}: ${desc}）`, redirects })
    })
    win.loadURL(url)
  })
}

async function downloadCover(url, fileName, getAssetBasePath) {
  if (!url) return { ok: false, error: '封面 URL 为空' }
  const controller = new AbortController()
  const requestTimer = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await net.fetch(url, {
      headers: { 'User-Agent': DOUYIN_UA, Referer: 'https://www.douyin.com/' },
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const buffer = Buffer.from(await response.arrayBuffer())
    const image = nativeImage.createFromBuffer(buffer)
    if (image.isEmpty()) throw new Error('封面图片无法解码')
    const { width, height } = image.getSize()
    if (width < 160 || height < 160) throw new Error(`封面尺寸过小（${width}×${height}），已按占位图处理`)
    const localPath = saveCover(image.toJPEG(86), fileName, getAssetBasePath)
    return { ok: true, localPath }
  } catch (error) {
    console.warn('封面 HTTP 下载失败，改用页面读取：', error?.message || error)
  } finally {
    clearTimeout(requestTimer)
  }

  return new Promise((resolve) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false }
    })
    guardHiddenWindow(win)
    win.webContents.setUserAgent(DOUYIN_UA)
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (!win.isDestroyed()) win.destroy()
      resolve(result)
    }
    const timeout = setTimeout(() => finish({ ok: false, error: '封面下载超时' }), 12000)
    win.webContents.on('did-finish-load', async () => {
      try {
        const base64 = await win.webContents.executeJavaScript(`(() => {
          const img = document.querySelector('img')
          if (!img) return null
          const width = img.naturalWidth || img.width
          const height = img.naturalHeight || img.height
          if (width < 160 || height < 160) throw new Error('封面尺寸过小，已按占位图处理')
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          canvas.getContext('2d').drawImage(img, 0, 0)
          return canvas.toDataURL('image/jpeg', 0.85)
        })()`)
        if (!base64) return finish({ ok: false, error: '页面中未找到图片' })
        const data = base64.replace(/^data:image\/\w+;base64,/, '')
        const target = saveCover(Buffer.from(data, 'base64'), fileName, getAssetBasePath)
        finish({ ok: true, localPath: target })
      } catch (error) {
        finish({ ok: false, error: '封面处理失败：' + (error?.message || '未知错误') })
      }
    })
    win.webContents.on('did-fail-load', (_, code) => {
      if (code !== -3) finish({ ok: false, error: `封面加载失败（${code}）` })
    })
    win.loadURL(url)
  })
}

function registerDouyinIpc({ getAssetBasePath }) {
  ipcMain.handle('muse:fetchDouyinInfo', async (_, url) => {
    if (!url || typeof url !== 'string') return { ok: false, error: '链接为空' }
    const trimmed = url.trim()
    if (!/^https?:\/\/[^\s]*douyin\.com/i.test(trimmed)) return { ok: false, error: '不是抖音链接' }
    return fetchDouyinPage(trimmed, getAssetBasePath)
  })
  ipcMain.handle('muse:downloadCover', async (_, { url, fileName }) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return { ok: false, error: '封面 URL 不受支持' }
    return downloadCover(url, fileName, getAssetBasePath)
  })
}

module.exports = { registerDouyinIpc, fetchDouyinPage, guardHiddenWindow, captureMiddleFrame, extractPageMetadata, downloadCover }
