/**
 * 已入库素材的封面恢复。
 * 只返回 content 补丁，不直接写存储；详情页保存成功后再替换活动素材。
 */
import { fetchDouyinMetadata } from './douyinService.js'
import { fetchBilibiliMetadata, isBilibiliUrl } from './bilibiliService.js'
import { captureVideoAnalysis, compressImageFile, readLocalAssetFile } from './fileAssetService.js'

function sourceUrlOf(item) {
  const content = item?.content || {}
  return content.src || content.url || content.sourceMetadata?.url || ''
}

function isLocalPath(value) {
  return typeof value === 'string' && (
    /^[a-zA-Z]:[\\/]/.test(value) || /^file:\/\//i.test(value) ||
    /^\\\\[^\\]+\\/.test(value) || /^\//.test(value)
  )
}

function localSourceOf(item) {
  const content = item?.content || {}
  return content.localPath || (isLocalPath(content.src) ? content.src : '')
}

async function downloadRemoteCover(url, item, downloadCover) {
  if (!url || !/^https?:\/\//i.test(url)) throw new Error('没有可重新下载的封面地址')
  const download = downloadCover || (typeof window !== 'undefined' ? window.museElectron?.downloadCover : null)
  if (!download) throw new Error('当前环境无法重新下载远程封面，请进入编辑手动上传')
  const result = await download(url, `cover-retry-${item.id}`)
  if (!result?.ok || !result.localPath) throw new Error(result?.error || '封面下载失败')
  return result.localPath
}

async function recoverPlatformVideo(item, url, dependencies) {
  const isBilibili = isBilibiliUrl(url)
  if (!isBilibili && !/douyin\.com/i.test(url)) return null
  const result = isBilibili
    ? await dependencies.fetchBilibili(url)
    : await dependencies.fetchDouyin(url)
  if (!result.ok) throw new Error(result.error || '视频资料重新获取失败')
  const recoveredCover = result.coverLocal || result.cover
  if (!recoveredCover) {
    throw new Error(result.coverError || result.middleFrameError || '仍未获取到可用封面')
  }
  const previousMetadata = item.content?.sourceMetadata || {}
  const sourceMetadata = {
    ...previousMetadata,
    url: result.url || url,
    duration: result.duration || previousMetadata.duration || 0,
    middleFrameTime: result.middleFrameTime || 0,
    hasMiddleFrame: !!result.middleFrameLocal,
    fetchedAt: new Date().toISOString()
  }
  if (item.type === 'link') {
    return { cover: recoveredCover, coverError: '', sourceMetadata }
  }
  return {
    poster: recoveredCover,
    duration: result.duration || item.content?.duration || 0,
    coverError: '',
    sourceMetadata
  }
}

/** 根据素材已有来源尝试恢复封面；无法恢复时抛出可供界面直接展示的原因。 */
export async function recoverItemCover(item, overrides = {}) {
  if (!item?.id) throw new Error('素材信息不完整，无法恢复封面')
  const dependencies = {
    fetchDouyin: fetchDouyinMetadata,
    fetchBilibili: fetchBilibiliMetadata,
    readLocalFile: readLocalAssetFile,
    captureVideo: captureVideoAnalysis,
    compressImage: compressImageFile,
    downloadCover: null,
    ...overrides
  }
  const content = item.content || {}
  const platformPatch = await recoverPlatformVideo(item, sourceUrlOf(item), dependencies)
  if (platformPatch) return platformPatch

  if (item.type === 'video') {
    const localPath = localSourceOf(item)
    if (!localPath) throw new Error('未找到本地视频或支持的平台链接，请进入编辑重新关联视频')
    const file = await dependencies.readLocalFile(localPath)
    const analysis = await dependencies.captureVideo(file)
    if (!analysis?.poster) throw new Error('视频中点画面截取失败')
    const previousMetadata = content.sourceMetadata || {}
    return {
      poster: analysis.poster,
      duration: analysis.duration || content.duration || 0,
      coverError: '',
      sourceMetadata: {
        ...previousMetadata,
        duration: analysis.duration || previousMetadata.duration || 0,
        middleFrameTime: analysis.middleFrameTime || 0,
        hasMiddleFrame: true,
        fetchedAt: new Date().toISOString()
      }
    }
  }

  if (item.type === 'image') {
    const localPath = localSourceOf(item)
    if (localPath) {
      const file = await dependencies.readLocalFile(localPath)
      return { src: await dependencies.compressImage(file), coverError: '' }
    }
    return { src: await downloadRemoteCover(content.src, item, dependencies.downloadCover), coverError: '' }
  }

  if (item.type === 'link') {
    const cover = await downloadRemoteCover(content.cover || content.favicon, item, dependencies.downloadCover)
    return { cover, coverError: '' }
  }

  throw new Error('该素材类型不支持自动生成封面')
}

export default { recoverItemCover }
