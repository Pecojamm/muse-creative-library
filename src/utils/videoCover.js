/** 平台视频原始封面优先，中点画面仅在原始封面不可用时兜底。 */
export function isUsablePlatformCoverUrl(value) {
  const url = String(value || '').trim()
  if (!/^https?:\/\//i.test(url)) return false
  return !/(?:user_declaration|user-declaration|default[_-]avatar|avatar[_-]default)/i.test(url)
}

export function selectPlatformCover(result = {}) {
  return result.coverLocal || result.middleFrameLocal || ''
}
