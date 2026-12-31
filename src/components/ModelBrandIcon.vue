<script setup>
/**
 * 模型品牌标准 SVG 图标。
 *
 * SVG 取自 Lobe Icons 的品牌资源库，原始路径、渐变和品牌色均保留，
 * 资源随应用本地打包，不依赖网络。OpenAI / Kimi 的单色部分使用
 * currentColor，让同一官方标识在浅色和深色主题下都清晰可见。
 * 来源：https://github.com/lobehub/lobe-icons
 * 许可证：public/licenses/lobe-icons.txt
 */
import { computed } from 'vue'
import claudeSvg from '../assets/model-icons/claude-color.svg?raw'
import openaiSvg from '../assets/model-icons/openai.svg?raw'
import geminiSvg from '../assets/model-icons/gemini-color.svg?raw'
import deepseekSvg from '../assets/model-icons/deepseek-color.svg?raw'
import zhipuSvg from '../assets/model-icons/zhipu-color.svg?raw'
import moonshotSvg from '../assets/model-icons/kimi-color.svg?raw'
import qwenSvg from '../assets/model-icons/qwen-color.svg?raw'
import hunyuanSvg from '../assets/model-icons/hunyuan-color.svg?raw'

const props = defineProps({
  brand: { type: String, default: 'generic' },
  size: { type: [Number, String], default: 20 }
})

function innerSvg(source) {
  return source.replace(/^<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '')
}

const ICONS = Object.fromEntries(Object.entries({
  claude: claudeSvg,
  openai: openaiSvg,
  gemini: geminiSvg,
  deepseek: deepseekSvg,
  zhipu: zhipuSvg,
  moonshot: moonshotSvg,
  qwen: qwenSvg,
  hunyuan: hunyuanSvg
}).map(([brand, source]) => [brand, innerSvg(source)]))

const content = computed(() => ICONS[props.brand] || '')
const px = computed(() => `${Number(props.size) || 20}px`)
</script>

<template>
  <svg
    v-if="content"
    class="model-brand-icon"
    :width="px"
    :height="px"
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-hidden="true"
    v-html="content"
  />
  <svg
    v-else
    class="model-brand-icon generic-icon"
    :width="px"
    :height="px"
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="2.3" />
    <path d="M12 6.2a5.8 5.8 0 1 0 0 11.6 5.8 5.8 0 0 0 0-11.6Zm0 2.1a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4Z" fill-rule="evenodd" />
  </svg>
</template>

<style scoped>
.model-brand-icon {
  display: block;
  flex: none;
  color: var(--text-primary);
}
</style>
