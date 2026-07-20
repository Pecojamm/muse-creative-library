<script setup>
/**
 * AddWizard —— 问卷式入库向导（功能设计文档 §5）
 *
 * ★ Schema 驱动：问卷步骤 = Schema 维度（getWizardSteps）。
 *   新增维度 → 问卷自动多一步；某维度新增字段 → 该步自动多一个提问。
 * §5 三要素：
 *   - +新增选项：在 FieldEditor 内就地新增，写入 collection，永久可用
 *   - 跳过：当前维度整步不填，直接下一步（保持未标注）
 *   - 存草稿：任意步随时把已填内容存为草稿（draft=true），之后可在护照继续补全
 *
 * 颜色红线：向导本体黑白灰；步骤维度圆点/选中 chip 圆点用维度色点缀。
 */
import { ref, computed } from 'vue'
import { getWizardSteps } from '../config/filterSchema.js'
import { createItem, createEmptyAttributes } from '../models/Item.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import FieldEditor from './FieldEditor.vue'

const emit = defineEmits(['close', 'saved'])
const store = useLibraryStore()

// 维度步骤（Schema 驱动）；第 0 步是"基本信息"，之后每个维度一步
const dimSteps = computed(() => getWizardSteps())
const totalSteps = computed(() => dimSteps.value.length + 1) // +1 = 基本信息步

const stepIndex = ref(0) // 0=基本信息；1..N=各维度
const saving = ref(false)

// 草稿态素材（用工厂打底，保证 attributes 结构完整、随 Schema 生成）
const form = ref(
  createItem({
    type: 'image',
    title: '',
    content: { src: '' },
    attributes: createEmptyAttributes()
  })
)

const typeOptions = [
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'link', label: '链接' },
  { key: 'text', label: '文字' }
]

// 当前维度步（stepIndex>=1 时）
const currentDim = computed(() => (stepIndex.value >= 1 ? dimSteps.value[stepIndex.value - 1] : null))

function valueOf(dimKey, fieldKey) {
  return form.value.attributes?.[dimKey]?.[fieldKey]
}
function setValue(dimKey, fieldKey, val) {
  if (!form.value.attributes[dimKey]) form.value.attributes[dimKey] = {}
  form.value.attributes[dimKey][fieldKey] = val
}

// 内容字段：随 type 变化的主字段（简化，只暴露最关键的一个内容入口）
function setContentField(patch) {
  form.value.content = { ...form.value.content, ...patch }
}

const isFirst = computed(() => stepIndex.value === 0)
const isLast = computed(() => stepIndex.value === totalSteps.value - 1)

function next() {
  if (!isLast.value) stepIndex.value++
}
function prev() {
  if (!isFirst.value) stepIndex.value--
}
// 跳过：维度步不填，直接下一步（保持未标注）
function skip() {
  next()
}

async function finish() {
  saving.value = true
  const saved = await store.saveItem({ ...form.value, draft: false })
  saving.value = false
  emit('saved', saved)
}

async function saveDraft() {
  saving.value = true
  const saved = await store.saveItem({ ...form.value, draft: true })
  saving.value = false
  emit('saved', saved)
}
</script>

<template>
  <div class="wiz-mask" @click.self="emit('close')">
    <div class="wizard" role="dialog" aria-modal="true">
      <header class="wiz-head">
        <div class="wiz-title-wrap">
          <h2 class="wiz-title">添加素材</h2>
          <span class="wiz-progress">第 {{ stepIndex + 1 }} / {{ totalSteps }} 步</span>
        </div>
        <button class="btn icon" title="关闭" @click="emit('close')">×</button>
      </header>

      <!-- 步骤指示：基本信息 + 各维度（遍历生成） -->
      <div class="steps">
        <span class="step-pill" :class="{ on: stepIndex === 0 }">基本信息</span>
        <span
          v-for="(dim, i) in dimSteps"
          :key="dim.key"
          class="step-pill"
          :class="{ on: stepIndex === i + 1 }"
        >
          <span class="dot" :style="{ background: dim.color }"></span>{{ dim.label }}
        </span>
      </div>

      <div class="wiz-body">
        <!-- 第 0 步：基本信息 -->
        <div v-if="isFirst" class="basic">
          <label class="fld">
            <span class="fld-label">素材类型</span>
            <div class="type-row">
              <button
                v-for="t in typeOptions"
                :key="t.key"
                type="button"
                class="chip"
                :class="{ on: form.type === t.key }"
                @click="form.type = t.key"
              >{{ t.label }}</button>
            </div>
          </label>

          <label class="fld">
            <span class="fld-label">标题</span>
            <input v-model="form.title" class="input" placeholder="给这条素材起个名字" />
          </label>

          <label class="fld">
            <span class="fld-label">
              {{ form.type === 'link' ? '链接地址' : form.type === 'text' ? '正文内容' : '媒体地址（URL）' }}
            </span>
            <input
              v-if="form.type === 'link'"
              :value="form.content.url || ''"
              class="input"
              placeholder="https://…"
              @input="setContentField({ url: $event.target.value })"
            />
            <textarea
              v-else-if="form.type === 'text'"
              :value="form.content.body || ''"
              class="input"
              rows="4"
              placeholder="粘贴文案 / 金句…"
              @input="setContentField({ body: $event.target.value })"
            ></textarea>
            <input
              v-else
              :value="form.content.src || ''"
              class="input"
              placeholder="图片 / 视频 URL"
              @input="setContentField({ src: $event.target.value })"
            />
          </label>

          <label class="fld">
            <span class="fld-label">备注（可选）</span>
            <input v-model="form.note" class="input" placeholder="备注 / 灵感来源说明" />
          </label>
        </div>

        <!-- 维度步：遍历该维度字段，统一用 FieldEditor -->
        <div v-else class="dim-step">
          <h3 class="dim-title">
            <span class="dot" :style="{ background: currentDim.color }"></span>{{ currentDim.label }}
          </h3>
          <p class="dim-hint">按需填写，拿不准可留空或点"跳过这一步"，之后随时能在素材护照补全。</p>
          <div v-for="field in currentDim.fields" :key="field.key" class="fld">
            <span class="fld-label">{{ field.label }}</span>
            <FieldEditor
              :field="field"
              :dot-color="currentDim.color"
              :model-value="valueOf(currentDim.key, field.key)"
              @update:model-value="(v) => setValue(currentDim.key, field.key, v)"
            />
          </div>
        </div>
      </div>

      <!-- 底部操作：上一步 / 跳过 / 存草稿 / 下一步|完成 -->
      <footer class="wiz-foot">
        <button class="btn ghost" :disabled="isFirst" @click="prev">上一步</button>
        <div class="foot-right">
          <button class="btn ghost" :disabled="saving" @click="saveDraft">存草稿</button>
          <button v-if="!isFirst && !isLast" class="btn ghost" @click="skip">跳过这一步</button>
          <button v-if="!isLast" class="btn solid" @click="next">下一步</button>
          <button v-else class="btn solid" :disabled="saving" @click="finish">
            {{ saving ? '保存中…' : '完成入库' }}
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.wiz-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 40px 16px;
  z-index: 50;
  overflow-y: auto;
}
.wizard {
  width: 100%;
  max-width: 640px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
  display: flex;
  flex-direction: column;
}
.wiz-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
}
.wiz-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.wiz-title {
  margin: 0;
  font-size: var(--fs-card-title);
  font-weight: 600;
}
.wiz-progress {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.steps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border);
}
.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 10px;
}
.step-pill.on {
  color: var(--text-primary);
  border-color: var(--text-primary);
  font-weight: 600;
}
.wiz-body {
  padding: 20px;
  min-height: 220px;
}
.basic,
.dim-step {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.dim-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
}
.dim-hint {
  margin: -8px 0 0;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fld-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.input {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 8px 10px;
  font-size: var(--fs-body);
  font-family: inherit;
  width: 100%;
}
.type-row {
  display: flex;
  gap: 6px;
}
.chip {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  border-radius: 999px;
  padding: 5px 14px;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.chip.on {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.wiz-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 20px;
  border-top: 1px solid var(--border);
}
.foot-right {
  display: flex;
  gap: 8px;
}
.btn {
  border-radius: var(--radius-control);
  padding: 8px 16px;
  font-size: var(--fs-body);
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.btn.ghost:hover:not(:disabled) {
  border-color: var(--text-secondary);
}
.btn.solid {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.btn.solid:hover {
  background: var(--accent-hover);
}
.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.btn.icon {
  padding: 4px 10px;
  font-size: 18px;
  line-height: 1;
  border: none;
  background: none;
}
</style>
