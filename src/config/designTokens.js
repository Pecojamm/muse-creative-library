/**
 * 设计 Token —— 严格对应功能设计文档 §1.1 / §1.2 / §1.3
 *
 * 红线：极简黑白灰，界面本身零彩色。
 * 这 8 个色值即文档 §1.1 表格原样，界面配色只允许从这里取。
 * 维度主题色（圆点/chip 点缀用）不在这里，而在 filterSchema 每个维度的 color 字段，
 * 以保证"颜色只出现在①素材内容②维度标签点缀"这条红线。
 *
 * 本文件属于 /config「可能会变的东西」，与业务逻辑隔离。
 */

// §1.1 色彩 Token（8 个，原样）
export const colorTokens = {
  '--bg': '#FFFFFF', // 页面主背景
  '--surface': '#F7F7F5', // 卡片/面板背景
  '--border': '#E8E8E6', // 分隔线、卡片描边
  '--text-primary': '#1A1A1A', // 主文字
  '--text-secondary': '#8A8A88', // 次要文字、元信息
  '--accent': '#1A1A1A', // 强调色（按钮/激活态，用近黑而非彩色）
  '--accent-hover': '#000000', // 交互悬停
  '--overlay': 'rgba(0,0,0,0.04)' // 悬浮/选中蒙层
}

// §1.2 排版
export const typographyTokens = {
  '--font-family':
    '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  '--fs-title': '20px', // 标题
  '--fs-card-title': '14px', // 卡片标题
  '--fs-body': '14px', // 正文
  '--fs-meta': '12px', // 元信息
  '--lh-body': '1.6', // 正文行高
  '--lh-title': '1.3' // 标题行高
}

// §1.2 留白 + §1.3 组件基调（圆角/阴影/动效）
export const layoutTokens = {
  '--gap-card': '16px', // 卡片间距
  '--pad-content': '24px', // 内容区左右留白（≥24px）
  '--radius-card': '8px', // 卡片圆角
  '--radius-control': '6px', // 按钮/输入框圆角
  '--shadow-hover': '0 4px 16px rgba(0,0,0,0.06)', // 仅悬停阴影，默认无阴影
  '--transition': '175ms ease' // 150–200ms ease
}

// 汇总为一份可直接注入 :root 的扁平 Token 表
export const designTokens = {
  ...colorTokens,
  ...typographyTokens,
  ...layoutTokens
}

/**
 * 把设计 Token 注入到 document 根节点的 CSS 变量。
 * 界面层（阶段2起）统一 var(--xxx) 引用，改一处全站生效（§6 设计 Token 集中管理）。
 */
export function applyDesignTokens(root = document.documentElement) {
  Object.entries(designTokens).forEach(([key, value]) => {
    root.style.setProperty(key, value)
  })
}

export default designTokens
