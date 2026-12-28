/**
 * 应用入口（阶段2）
 * 全局样式同步提供首屏 Token；Pinia 与主题初始化按职责分层。
 * 阶段1的数据层验证页仍保留在 /src/verify，可按需单独挂载，不影响主应用。
 */

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './styles/global.css'
import App from './App.vue'

const app = createApp(App)
app.use(createPinia())
app.mount('#app')
