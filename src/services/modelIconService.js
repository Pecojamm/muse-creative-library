/**
 * modelIconService —— 模型品牌识别与小 icon 元数据
 *
 * 识别规则集中在此文件（属于 /services 逻辑层），不写死在视图组件里，
 * 便于 TIMI AI 后续上架新模型时自动获得对应的彩色 SVG 小 icon。
 * 图标本体为内联 SVG 组件 ModelBrandIcon，颜色仅用于模型品牌识别，
 * 不改变界面黑白灰基调。
 */
const BRANDS = [
  { key: 'hunyuan', label: '腾讯混元', pattern: /hunyuan|hy4|混元/ },
  { key: 'claude', label: 'Anthropic Claude', pattern: /claude|anthropic/ },
  { key: 'openai', label: 'OpenAI GPT', pattern: /openai|gpt|\bo[134]\b|codex/ },
  { key: 'deepseek', label: 'DeepSeek', pattern: /deepseek|深度求索/ },
  { key: 'zhipu', label: '智谱 GLM', pattern: /\bglm\b|zhipu|智谱/ },
  { key: 'moonshot', label: 'Moonshot Kimi', pattern: /kimi|moonshot|月之暗面/ },
  { key: 'qwen', label: '阿里通义千问', pattern: /qwen|tongyi|通义/ },
  { key: 'gemini', label: 'Google Gemini', pattern: /gemini|google/ },
  { key: 'generic', label: '通用模型', pattern: null }
]

/** 依据模型 id 与展示名识别品牌，返回稳定、可直接渲染的 icon 元数据。 */
export function getModelIcon(id, label = '') {
  const text = `${id || ''} ${label || ''}`.toLowerCase()
  const brand = BRANDS.find((item) => item.pattern && item.pattern.test(text)) || BRANDS[BRANDS.length - 1]
  return { brand: brand.key, label: brand.label }
}

export default { getModelIcon }
