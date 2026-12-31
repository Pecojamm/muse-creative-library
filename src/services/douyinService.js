/**
 * douyinService —— 抖音链接资料解析（Electron 桌面版专用）
 *
 * 只采集 AI 打标需要的资料：标题、话题、作者、简介、音频、前 5 条评论、合集。
 * 素材封面优先沿用平台原始视频封面；主进程提取的中点画面保留作备用和 AI 分析资料。
 */

import { isUsablePlatformCoverUrl, selectPlatformCover } from '../utils/videoCover.js'

export function canFetchDouyin() {
  return typeof window !== 'undefined' && !!window.museElectron?.fetchDouyinInfo
}

export function splitTitleAndTags(text) {
  const tags = []
  if (!text) return { title: '', tags }
  const tagMatches = text.match(/#\s*[^\s#，,。！!？?/]+/g) || []
  tagMatches.forEach((tag) => {
    const clean = tag.replace(/^#\s*/, '').trim()
    if (clean) tags.push(clean)
  })
  let title = text
  tagMatches.forEach((tag) => { title = title.replace(tag, ' ') })
  title = title.replace(/\s{2,}/g, ' ').trim()
  title = title.replace(/[-_—|]\s*抖音\s*$/, '').trim()
  return { title, tags }
}

function cleanComments(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  return value.slice(0, 5).map((comment) => ({
    text: String(comment?.text || '').trim().slice(0, 500),
    author: String(comment?.author || '').trim().slice(0, 100),
    likes: Number.isFinite(Number(comment?.likes)) ? Number(comment.likes) : 0
  })).filter((comment) => {
    if (!comment.text || seen.has(comment.text)) return false
    seen.add(comment.text)
    return true
  })
}

export async function fetchDouyinMetadata(url, opts = {}) {
  const { downloadCover = true } = opts
  if (!canFetchDouyin()) return { ok: false, error: '当前环境不支持联网解析' }
  if (!url || !/douyin\.com/i.test(url)) return { ok: false, error: '不是抖音链接' }

  try {
    const res = await window.museElectron.fetchDouyinInfo(url)
    if (!res.ok) return { ok: false, error: res.error || '页面抓取失败' }

    let title = res.title || ''
    let tags = Array.isArray(res.tags) ? res.tags.filter(Boolean) : []
    const split = splitTitleAndTags(title)
    tags = [...new Set([...tags, ...split.tags])]
    title = split.title

    const result = {
      ok: true,
      url: res.finalUrl || url,
      title,
      description: String(res.description || res.title || '').trim(),
      tags,
      cover: isUsablePlatformCoverUrl(res.cover) ? res.cover : '',
      coverLocal: res.coverLocal || '',
      middleFrameLocal: res.middleFrameLocal || '',
      middleFrameTime: Number(res.middleFrameTime || 0),
      middleFrameError: res.middleFrameError || '',
      author: res.author || '',
      audio: res.audio || '',
      comments: cleanComments(res.comments),
      collectionName: res.collectionName || '',
      duration: Number(res.duration || 0),
      source: res.source || '',
      coverError: ''
    }

    if (downloadCover && !result.coverLocal && result.cover && window.museElectron.downloadCover) {
      try {
        const downloaded = await window.museElectron.downloadCover(result.cover, `douyin-${Date.now()}`)
        if (downloaded.ok && downloaded.localPath) {
          result.coverLocal = downloaded.localPath
        } else {
          result.coverError = downloaded.error || result.middleFrameError || '默认封面下载失败'
        }
      } catch (error) {
        result.coverError = error?.message || result.middleFrameError || '默认封面下载失败'
        console.warn('默认封面下载失败，保留远程 URL：', error)
      }
    }
    if (!result.coverLocal && result.middleFrameLocal) {
      result.coverLocal = selectPlatformCover(result)
      result.coverError = ''
    } else if (!result.coverLocal) {
      result.coverError = result.middleFrameError || '未获取到可用封面'
    }
    return result
  } catch (error) {
    return { ok: false, error: error?.message || '解析过程出错' }
  }
}

export default { canFetchDouyin, splitTitleAndTags, fetchDouyinMetadata }
