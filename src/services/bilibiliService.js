/** B 站链接资料解析，输出与抖音服务一致，供统一 AI 打标工作流使用。 */
import { selectPlatformCover } from '../utils/videoCover.js'

export function isBilibiliUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'b23.tv' || host === 'bilibili.com' || host.endsWith('.bilibili.com')
  } catch {
    return false
  }
}

export function canFetchBilibili() {
  return typeof window !== 'undefined' && !!window.museElectron?.fetchBilibiliInfo
}

export async function fetchBilibiliMetadata(url) {
  if (!canFetchBilibili()) return { ok: false, error: '当前环境不支持 B 站解析' }
  if (!isBilibiliUrl(url)) return { ok: false, error: '不是受支持的 B 站视频链接' }
  try {
    const res = await window.museElectron.fetchBilibiliInfo(url)
    if (!res.ok) return { ok: false, error: res.error || 'B 站页面抓取失败' }
    return {
      ok: true,
      url: res.finalUrl || url,
      title: String(res.title || '').trim(),
      description: String(res.description || res.title || '').trim(),
      tags: Array.isArray(res.tags) ? res.tags.filter(Boolean) : [],
      cover: res.cover || '',
      coverLocal: selectPlatformCover(res),
      middleFrameLocal: res.middleFrameLocal || '',
      middleFrameTime: Number(res.middleFrameTime || 0),
      middleFrameError: res.middleFrameError || '',
      coverError: res.coverError || '',
      author: res.author || '',
      audio: res.audio || '',
      comments: Array.isArray(res.comments) ? res.comments.slice(0, 5) : [],
      collectionName: res.collectionName || '',
      duration: Number(res.duration || 0),
      source: res.source || ''
    }
  } catch (error) {
    return { ok: false, error: error?.message || 'B 站解析过程出错' }
  }
}

export default { isBilibiliUrl, canFetchBilibili, fetchBilibiliMetadata }
