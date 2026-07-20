<script setup>
/**
 * 阶段1 验证结果页（仅验证用途，非业务界面）
 * 严格使用 §1.1 黑白灰设计 Token，零彩色（成功/失败标记用近黑与灰表达）。
 */
import { ref, onMounted } from 'vue'

const props = defineProps({ runVerification: { type: Function, required: true } })

const loading = ref(true)
const result = ref({ passed: 0, total: 0, cases: [] })

async function run() {
  loading.value = true
  result.value = await props.runVerification()
  loading.value = false
}

onMounted(run)
</script>

<template>
  <main class="wrap">
    <header class="head">
      <h1>Muse · 阶段1 数据层验证</h1>
      <p class="sub">极简黑白灰 · Schema 驱动 · IndexedDB storageService（真实浏览器 IndexedDB）</p>
    </header>

    <div v-if="loading" class="loading">正在运行验证…</div>

    <template v-else>
      <div class="summary" :data-ok="result.passed === result.total">
        结果：{{ result.passed }}/{{ result.total }} 通过
        <span v-if="result.passed === result.total">· 全部通过</span>
        <span v-else>· 有失败</span>
      </div>

      <ul class="cases">
        <li v-for="c in result.cases" :key="c.name" class="case">
          <span class="mark" :data-ok="c.ok">{{ c.ok ? '✓' : '✗' }}</span>
          <div class="body">
            <div class="name">{{ c.name }}</div>
            <div v-if="c.detail" class="detail">{{ c.detail }}</div>
          </div>
        </li>
      </ul>

      <button class="btn" @click="run">重新运行</button>
    </template>
  </main>
</template>

<style scoped>
.wrap {
  max-width: 820px;
  margin: 0 auto;
  padding: var(--pad-content);
  font-family: var(--font-family);
  color: var(--text-primary);
  background: var(--bg);
  line-height: var(--lh-body);
}
.head h1 {
  font-size: var(--fs-title);
  line-height: var(--lh-title);
  margin: 0 0 4px;
}
.sub {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  margin: 0 0 20px;
}
.loading {
  color: var(--text-secondary);
  font-size: var(--fs-body);
}
.summary {
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--radius-card);
  padding: 12px 16px;
  font-size: var(--fs-body);
  margin-bottom: 16px;
}
.cases {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.case {
  display: flex;
  gap: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: 12px 16px;
  background: var(--bg);
}
.mark {
  font-weight: 700;
  width: 18px;
  flex: none;
  text-align: center;
  color: var(--text-secondary);
}
.mark[data-ok='true'] {
  color: var(--text-primary);
}
.name {
  font-size: var(--fs-body);
}
.detail {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  margin-top: 2px;
  word-break: break-all;
}
.btn {
  margin-top: 20px;
  border: 1px solid var(--border);
  background: var(--accent);
  color: var(--bg);
  border-radius: var(--radius-control);
  padding: 8px 16px;
  font-size: var(--fs-body);
  cursor: pointer;
  transition: background var(--transition);
}
.btn:hover {
  background: var(--accent-hover);
}
</style>
