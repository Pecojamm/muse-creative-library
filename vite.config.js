import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// file:// 协议下加载本地静态文件不支持 CORS，
// Vite 默认给 <script>/<link> 加的 crossorigin 属性会导致浏览器直接拦截资源，
// 页面因此白屏。这里用插件在构建产物里去掉该属性。
function stripCrossOrigin() {
  return {
    name: 'strip-crossorigin',
    transformIndexHtml(html) {
      return html.replace(/\s+crossorigin(="[^"]*")?/g, '')
    }
  }
}

export default defineConfig({
  plugins: [vue(), stripCrossOrigin()],
  base: './',
  server: {
    port: 10902,
    host: '0.0.0.0',
    allowedHosts: true,
    watch: {
      // Electron 测试配置的 Cookie 数据库被系统独占，不能交给 Vite 监听。
      ignored: ['**/.ui-test-profile/**']
    }
  }
})
