<script setup>
/**
 * ItemPassport —— 素材护照（功能设计文档 §1.6）
 *
 * 单条素材的"全貌档案"：上方内容预览，下方按 5 维度分区展示所有标签字段。
 * ★ Schema 驱动：维度分区、字段行全部遍历 filterSchema 生成，不写死。
 *   新增字段配置 → 护照对应维度区自动多出一行可编辑项。
 * 未标注字段显示灰色"未标注"提示（§1.6）。
 * 每个字段就地可编辑（复用 FieldEditor），编辑后"保存"落库。
 *
 * 颜色红线：护照本体黑白灰；维度标题圆点、选中 chip 圆点用维度色点缀；内容预览是素材本身。
 */
import { ref, computed, watch } from 'vue'
import { filterSchema } from '../config/filterSchema.js'
import { isUnlabeled } from '../models/Item.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import FieldEditor from './FieldEditor.vue'

const props = defineProps({
  item: { type: Object, required: true }
})
const emit = defineEmits(['close', 'saved'])

const store = useLibraryStore()

// 编辑副本（深拷贝，避免直接改 store 中的对象）
const draft = ref(clone(props.item))
watch(
  () => props.item,
  (v) => (draft.value = clone(v))
)
function clone(obj) {
  return JSON.parse(JSON.stringify(obj))
}

const dimensions = computed(() => filterSchema.dimensions)

// 读/写某字段值（按 维度key/字段key，不写死）
function valueOf(dimKey, fieldKey) {
  return draft.value.attributes?.[dimKey]?.[fieldKey]
}
function setValue(dimKey, fieldKey, val) {
  if (!draft.value.attributes[dimKey]) draft.value.attributes[dimKey] = {}
  draft.value.attributes[dimKey][fieldKey] = val
}
function unlabeled(dimKey, fieldKey) {
  return isUnlabeled(valueOf(dimKey, fieldKey))
}

const editing = ref(false)
const saving = ref(false)

async function save() {
  saving.value = true
  const saved = await store.saveItem({ ...draft.value, draft: false })
  saving.value = false
  editing.value = false
  emit('saved', saved)
}

const cover = computed(() => {
  const c = props.item.content || {}
  return c.src || c.poster || c.cover || ''
})
const typeLabel = computed(
  () => ({ image: '图片', video: '视频', link: '链接', text: '文字' }[props.item.type] || props.item.type)
)

function fmtDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
</script>

<template>
  <div class="passport-mask" @click.self="emit('close')">
    <div class="passport" role="dialog" aria-modal="true">
      <!-- 头部 -->
      <header class="pp-head">
        <div class="pp-title-wrap">
          <span class="pp-type">{{ typeLabel }}</span>
          <h2 class="pp-title">{{ item.title || '未命名素材' }}</h2>
          <span v-if="item.draft" class="pp-draft">草稿</span>
        </div>
        <div class="pp-actions">
          <button v-if="!editing" class="btn ghost" @click="editing = true">编辑</button>
          <template v-else>
            <button class="btn ghost" @click="editing = false">取消</button>
            <button class="btn solid" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
          </template>
          <button class="btn icon" title="关闭" @click="emit('close')">×</button>
        </div>
      </header>

      <div class="pp-body">
        <!-- 内容预览（素材本身，允许彩色） -->
        <section class="pp-preview">
          <img v-if="cover" :src="cover" :alt="item.title" />
          <div v-else-if="item.type === 'text'" class="preview-text">{{ item.content?.body || '（无正文）' }}</div>
          <div v-else-if="item.type === 'link'" class="preview-link">
            <a :href="item.content?.url" target="_blank" rel="noreferrer">{{ item.content?.url || '（无链接）' }}</a>
          </div>
          <div v-else class="preview-empty">无预览</div>
        </section>

        <!-- 元信息 -->
        <div class="pp-meta">
          <span v-if="item.source">来源：{{ item.source }}</span>
          <span>收录于 {{ fmtDate(item.createdAt) }}</span>
          <span v-if="item.updatedAt !== item.createdAt">更新于 {{ fmtDate(item.updatedAt) }}</span>
        </div>
        <p v-if="item.note" class="pp-note">{{ item.note }}</p>

        <!-- 维度分区：遍历 Schema 生成（Schema 驱动） -->
        <section v-for="dim in dimensions" :key="dim.key" class="pp-dim">
          <h3 class="pp-dim-title">
            <span class="dot" :style="{ background: dim.color }"></span>{{ dim.label }}
          </h3>
          <div v-for="field in dim.fields" :key="field.key" class="pp-field">
            <div class="pp-field-label">{{ field.label }}</div>
            <div class="pp-field-value">
              <!-- 编辑态：统一用 FieldEditor -->
              <FieldEditor
                v-if="editing"
                :field="field"
                :dot-color="dim.color"
                :model-value="valueOf(dim.key, field.key)"
                @update:model-value="(v) => setValue(dim.key, field.key, v)"
              />
              <!-- 只读态 -->
              <template v-else>
                <span v-if="unlabeled(dim.key, field.key)" class="unlabeled">未标注</span>
                <template v-else>
                  <!-- chips / 单值 / 多值 -->
                  <template v-if="field.widget === 'chips'">
                    <span
                      v-for="v in (Array.isArray(valueOf(dim.key, field.key)) ? valueOf(dim.key, field.key) : [valueOf(dim.key, field.key)])"
                      :key="v"
                      class="tag"
                    >
                      <span class="dot" :style="{ background: dim.color }"></span>{{ v }}
                    </span>
                  </template>
                  <!-- keyvalue -->
                  <template v-else-if="field.widget === 'keyvalue'">
                    <span v-for="(v, k) in valueOf(dim.key, field.key)" :key="k" class="kv-chip">{{ k }}: {{ v }}</span>
                  </template>
                  <!-- textarea / 其他 -->
                  <span v-else class="text-val">{{ valueOf(dim.key, field.key) }}</span>
                </template>
              </template>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.passport-mask {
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
.passport {
  width: 100%;
  max-width: 720px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
}
.pp-head {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--radius-card) var(--radius-card) 0 0;
}
.pp-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.pp-type {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 2px 8px;
  flex: none;
}
.pp-title {
  margin: 0;
  font-size: var(--fs-card-title);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pp-draft {
  font-size: var(--fs-meta);
  color: var(--bg);
  background: var(--text-secondary);
  border-radius: var(--radius-control);
  padding: 2px 8px;
  flex: none;
}
.pp-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.btn {
  border-radius: var(--radius-control);
  padding: 6px 14px;
  font-size: var(--fs-body);
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.btn.ghost:hover {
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
.btn.icon {
  padding: 4px 10px;
  font-size: 18px;
  line-height: 1;
}
.pp-body {
  padding: 20px;
}
.pp-preview {
  margin-bottom: 16px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: var(--overlay-weak, var(--bg));
}
.pp-preview img {
  width: 100%;
  display: block;
}
.preview-text {
  padding: 24px;
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  color: var(--text-primary);
  background: var(--bg);
}
.preview-link {
  padding: 20px;
  background: var(--bg);
  word-break: break-all;
}
.preview-empty {
  padding: 40px;
  text-align: center;
  color: var(--text-secondary);
  background: var(--bg);
}
.pp-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  margin-bottom: 8px;
}
.pp-note {
  font-size: var(--fs-body);
  color: var(--text-primary);
  margin: 0 0 16px;
}
.pp-dim {
  padding: 12px 0;
  border-top: 1px solid var(--border);
}
.pp-dim-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: var(--fs-body);
  font-weight: 600;
}
.pp-field {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 12px;
  padding: 6px 0;
  align-items: start;
}
.pp-field-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  padding-top: 3px;
}
.pp-field-value {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.tag,
.kv-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-meta);
  color: var(--text-primary);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 10px;
}
.text-val {
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  color: var(--text-primary);
  white-space: pre-wrap;
}
.unlabeled {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  font-style: italic;
}
</style>
