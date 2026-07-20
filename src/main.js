/**
 * 应用入口（阶段2）
 * 注入设计 Token → 引入全局样式 → 初始化 Pinia → 挂载 App（画廊主视图）。
 * 阶段1的数据层验证页仍保留在 /src/verify，可按需单独挂载，不影响主应用。
 */

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { applyDesignTokens } from './config/designTokens.js'
import './styles/global.css'
import App from './App.vue'

applyDesignTokens()

const app = createApp(App)
app.use(createPinia())
app.mount('#app')
