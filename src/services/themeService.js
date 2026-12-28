/**
 * themeService —— 日夜模式主题管理
 *
 * 主题偏好持久化到 IndexedDB 的 meta 表（key: 'theme'）。
 * 支持 'light' / 'dark' / 'system' 三种模式：
 *   - light：强制浅色
 *   - dark：强制深色
 *   - system：跟随系统偏好（默认）
 */

import * as db from './db.js'

const { STORES } = db

export const THEMES = {
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'system'
}

const LIGHT = {
  '--bg': '#FFFFFF',
  '--surface': '#F7F7F5',
  '--border': '#E8E8E6',
  '--text-primary': '#1A1A1A',
  '--text-secondary': '#8A8A88',
  '--accent': '#1A1A1A',
  '--accent-hover': '#000000',
  '--overlay': 'rgba(0,0,0,0.04)',
  '--overlay-strong': 'rgba(0,0,0,0.45)',
  '--shadow-hover': '0 2px 8px rgba(0,0,0,0.05)'
}

const DARK = {
  '--bg': '#121212',
  '--surface': '#1A1A1A',
  '--border': '#2A2A2A',
  '--text-primary': '#F0F0F0',
  '--text-secondary': '#8A8A8A',
  '--accent': '#F0F0F0',
  '--accent-hover': '#FFFFFF',
  '--overlay': 'rgba(255,255,255,0.06)',
  '--overlay-strong': 'rgba(0,0,0,0.65)',
  '--shadow-hover': '0 2px 8px rgba(0,0,0,0.25)'
}

const MEDIA_QUERY = '(prefers-color-scheme: dark)'

function resolveTheme(theme) {
  if (theme === THEMES.DARK) return true
  if (theme === THEMES.LIGHT) return false
  return window.matchMedia && window.matchMedia(MEDIA_QUERY).matches
}

let themeTransitionTimer = null

function apply(isDark, root = document.documentElement) {
  const tokens = isDark ? DARK : LIGHT
  Object.entries(tokens).forEach(([key, value]) => {
    root.style.setProperty(key, value)
  })
  root.classList.toggle('dark', isDark)
  window.dispatchEvent(new CustomEvent('muse-theme-change', { detail: { isDark } }))
}

export function applyTheme(theme, { animate = false, origin = null } = {}) {
  const root = document.documentElement
  const isDark = resolveTheme(theme)
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  clearTimeout(themeTransitionTimer)
  root.classList.remove('theme-transition')

  if (animate && !reduceMotion && typeof document.startViewTransition === 'function') {
    const x = Number.isFinite(origin?.x) ? origin.x : window.innerWidth - 44
    const y = Number.isFinite(origin?.y) ? origin.y : 28
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    root.style.setProperty('--theme-transition-x', `${x}px`)
    root.style.setProperty('--theme-transition-y', `${y}px`)
    root.style.setProperty('--theme-transition-radius', `${radius}px`)
    const transition = document.startViewTransition(() => apply(isDark, root))
    transition.finished.catch(() => {}).finally(() => {
      root.style.removeProperty('--theme-transition-x')
      root.style.removeProperty('--theme-transition-y')
      root.style.removeProperty('--theme-transition-radius')
    })
    return
  }

  if (animate && !reduceMotion) {
    root.classList.add('theme-transition')
    // 先提交过渡属性，再更新主题 Token，兼容不支持整页快照过渡的环境。
    void root.offsetWidth
  }

  apply(isDark, root)

  if (animate && !reduceMotion) {
    themeTransitionTimer = window.setTimeout(() => {
      root.classList.remove('theme-transition')
    }, 480)
  }
}

export async function getTheme() {
  const row = await db.get(STORES.META, 'theme')
  return row?.value || THEMES.SYSTEM
}

export async function setTheme(theme, { origin = null } = {}) {
  await db.put(STORES.META, { key: 'theme', value: theme })
  applyTheme(theme, { animate: true, origin })
  return theme
}

export async function initTheme() {
  const theme = await getTheme()
  applyTheme(theme)

  // system 模式下监听系统主题变化
  if (window.matchMedia) {
    const mq = window.matchMedia(MEDIA_QUERY)
    const handler = () => {
      getTheme().then((t) => {
        if (t === THEMES.SYSTEM) applyTheme(THEMES.SYSTEM, { animate: true })
      })
    }
    if (mq.addEventListener) {
      mq.addEventListener('change', handler)
    } else if (mq.addListener) {
      mq.addListener(handler)
    }
  }

  return theme
}

export default {
  THEMES,
  applyTheme,
  getTheme,
  setTheme,
  initTheme
}
