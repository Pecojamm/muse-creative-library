<script setup>
/**
 * FieldEditor —— 单个字段的可编辑控件（素材护照 §1.6 与 入库问卷 §5 共用）
 *
 * ★ Schema 驱动核心：仅依据 field.widget / field.multi / field.collection|options 渲染，
 *   不针对任何具体字段写死分支。新增字段配置后，护照/问卷自动获得对应可编辑控件。
 *
 * 支持的 widget（控件注册表）：
 *   - chips     ：离散选项多/单选；选项来自 field.options 或 collection；支持"+新增选项"（§5）
 *   - keyvalue  ：若干「键: 值」行（如效果核心数据）
 *   - textarea  ：多行文本（如迭代结论）
 *
 * 颜色红线：控件本体黑白灰，仅 chips 选中态圆点用维度色 dotColor 点缀。
 */
import { ref, computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'

const props = defineProps({
  field: { type: Object, required: true }, // { key,label,widget,multi,collection,options }
  modelValue: { default: null }, // 当前值：chips→数组/单值；keyvalue→对象；textarea→字符串
  dotColor: { type: String, default: '' }, // 维度点缀色
  // AI 报告中仅暂存新选项，待用户确认入库时再统一写入 collection
  deferCollectionWrites: { type: Boolean, default: false },
  allowAddOption: { type: Boolean, default: true }
})
const emit = defineEmits(['update:modelValue'])

const store = useLibraryStore()

/* ------------------------------ chips ------------------------------ */
const options = computed(() => {
  const base = props.field.options || store.optionsOf(props.field.collection)
  return [...base]
})

function isChipSelected(opt) {
  const v = props.modelValue
  return props.field.multi ? Array.isArray(v) && v.includes(opt) : v === opt
}

function toggleChip(opt) {
  if (props.field.multi) {
    const cur = Array.isArray(props.modelValue) ? props.modelValue : []
    const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt]
    emit('update:modelValue', next)
  } else {
    emit('update:modelValue', props.modelValue === opt ? null : opt)
  }
}

// +新增选项（§5）：写入 collection（永久可用），并直接选中
const adding = ref(false)
const newOption = ref('')
async function confirmAddOption() {
  const v = newOption.value.trim()
  if (!v) {
    adding.value = false
    return
  }
  if (props.field.collection && !props.deferCollectionWrites) {
    await store.addOptionTo(props.field.collection, v)
  }
  // 选中新值
  if (props.field.multi) {
    const cur = Array.isArray(props.modelValue) ? props.modelValue : []
    if (!cur.includes(v)) emit('update:modelValue', [...cur, v])
  } else {
    emit('update:modelValue', v)
  }
  newOption.value = ''
  adding.value = false
}

// 是否允许新增（仅 collection 型字段，固定枚举 options 不允许增）
const canAddOption = computed(() => !!props.field.collection && props.allowAddOption)

/* ---------------------------- keyvalue ----------------------------- */
const kvRows = computed(() => {
  const obj = props.modelValue && typeof props.modelValue === 'object' ? props.modelValue : {}
  return Object.entries(obj).map(([k, v]) => ({ k, v }))
})
function updateKv(rows) {
  const obj = {}
  rows.forEach((r) => {
    if (r.k.trim()) obj[r.k.trim()] = r.v
  })
  emit('update:modelValue', obj)
}
function editKvKey(idx, k) {
  const rows = kvRows.value.map((r, i) => (i === idx ? { ...r, k } : r))
  updateKv(rows)
}
function editKvVal(idx, v) {
  const rows = kvRows.value.map((r, i) => (i === idx ? { ...r, v } : r))
  updateKv(rows)
}
function addKvRow() {
  updateKv([...kvRows.value, { k: '新指标', v: '' }])
}
function removeKvRow(idx) {
  updateKv(kvRows.value.filter((_, i) => i !== idx))
}

/* ---------------------------- textarea ----------------------------- */
function onText(e) {
  emit('update:modelValue', e.target.value)
}
</script>

<template>
  <div class="field-editor">
    <!-- chips -->
    <div v-if="field.widget === 'chips'" class="chips">
      <button
        v-for="opt in options"
        :key="opt"
        type="button"
        class="chip"
        :class="{ on: isChipSelected(opt) }"
        @click="toggleChip(opt)"
      >
        <span v-if="isChipSelected(opt)" class="dot" :style="{ background: dotColor }"></span>
        {{ opt }}
      </button>

      <!-- +新增选项 -->
      <template v-if="canAddOption">
        <span v-if="adding" class="add-box">
          <input
            v-model="newOption"
            class="add-input"
            placeholder="新选项名"
            autofocus
            @keydown.enter.prevent="confirmAddOption"
            @keydown.esc="adding = false"
          />
          <button type="button" class="add-ok" @click="confirmAddOption">加入</button>
        </span>
        <button v-else type="button" class="chip add" @click="adding = true">+ 新增选项</button>
      </template>
    </div>

    <!-- keyvalue -->
    <div v-else-if="field.widget === 'keyvalue'" class="kv">
      <div v-for="(row, idx) in kvRows" :key="idx" class="kv-row">
        <input class="kv-key" :value="row.k" placeholder="指标" @input="editKvKey(idx, $event.target.value)" />
        <input class="kv-val" :value="row.v" placeholder="数值" @input="editKvVal(idx, $event.target.value)" />
        <button type="button" class="kv-del" title="删除" @click="removeKvRow(idx)">×</button>
      </div>
      <button type="button" class="kv-add" @click="addKvRow">+ 添加一行</button>
    </div>

    <!-- textarea -->
    <textarea
      v-else-if="field.widget === 'textarea'"
      class="ta"
      :value="modelValue || ''"
      rows="3"
      placeholder="填写…"
      @input="onText"
    ></textarea>

    <!-- 未知 widget 兜底 -->
    <div v-else class="unknown">暂不支持的控件类型：{{ field.widget }}</div>
  </div>
</template>

<style scoped>
.field-editor {
  width: 100%;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  border-radius: 999px;
  padding: 4px 12px;
  font-size: var(--fs-meta);
  cursor: pointer;
  transition: background-color var(--transition), color var(--transition), border-color var(--transition);
}
.chip:hover {
  border-color: var(--text-secondary);
  color: var(--text-primary);
}
.chip.on {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}
.chip.add {
  border-style: dashed;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.add-box {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.add-input {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 4px 8px;
  font-size: var(--fs-meta);
  width: 120px;
}
.add-ok {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: var(--bg);
  border-radius: var(--radius-control);
  padding: 4px 10px;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.kv {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.kv-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.kv-key,
.kv-val {
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 6px 8px;
  font-size: var(--fs-meta);
}
.kv-key {
  width: 40%;
}
.kv-val {
  flex: 1;
}
.kv-del {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: 16px;
  cursor: pointer;
  line-height: 1;
}
.kv-add,
.chip.add {
  color: var(--text-secondary);
}
.kv-add {
  align-self: flex-start;
  border: 1px dashed var(--border);
  background: none;
  border-radius: var(--radius-control);
  padding: 4px 10px;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.ta {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 8px;
  font-size: var(--fs-body);
  font-family: inherit;
  resize: vertical;
}
.unknown {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-style: italic;
}
</style>
