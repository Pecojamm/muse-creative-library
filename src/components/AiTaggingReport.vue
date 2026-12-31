<script setup>
/**
 * AiTaggingReport —— 混元打标报告确认层
 * 展示模型依据、缺失信息和风险提示；所有标签均可在入库前修改。
 * 此组件不直接写素材或 collection，确认动作交由父组件统一执行。
 */
import { computed, ref } from 'vue'
import { filterSchema, getFieldDef } from '../config/filterSchema.js'
import { useLibraryStore } from '../stores/libraryStore.js'
import { approvedNewCollectionOptions, createTagDecisions, listNewTagDimensions } from '../services/hunyuanService.js'
import { useAssetPreview } from '../services/assetPreviewService.js'
import FieldEditor from './FieldEditor.vue'

const props = defineProps({
  report: { type: Object, required: true },
  attributes: { type: Object, required: true },
  item: { type: Object, required: true },
  saving: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'retry', 'confirm'])
const store = useLibraryStore()
const draftAttributes = ref(JSON.parse(JSON.stringify(props.attributes)))
const tagDecisions = ref(createTagDecisions(props.report, filterSchema))
const sourceMetadata = computed(() => props.report.sourceMetadata || props.item.content?.sourceMetadata || null)
const isLocalVideo = computed(() => sourceMetadata.value?.platform === '本地视频')
const reportCoverSource = computed(() => {
  const content = props.item.content || {}
  if (props.item.type === 'video') return content.poster || ''
  if (props.item.type === 'image') return content.src || ''
  return content.cover || content.favicon || ''
})
const {
  previewUrl: reportCoverUrl,
  previewError: reportCoverError,
  markPreviewError: markReportCoverError
} = useAssetPreview(reportCoverSource)

function formatDuration(value) {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return '未获取'
  const minutes = Math.floor(seconds / 60)
  const remaining = Math.round(seconds % 60)
  return minutes ? `${minutes} 分 ${remaining} 秒` : `${remaining} 秒`
}

function formatFileSize(value) {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes <= 0) return '未获取'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const suggestionMap = computed(() => {
  const map = {}
  props.report.suggestions.forEach((suggestion) => {
    map[`${suggestion.dimensionKey}.${suggestion.fieldKey}`] = suggestion
  })
  return map
})

const reportDimensions = computed(() => {
  const visibleFields = new Set(Object.keys(suggestionMap.value))
  tagDecisions.value.forEach((decision) => {
    if (['create', 'manual', 'existing'].includes(decision.action) && decision.targetDimensionKey && decision.targetFieldKey) {
      visibleFields.add(`${decision.targetDimensionKey}.${decision.targetFieldKey}`)
    }
  })
  return filterSchema.dimensions
    .map((dimension) => ({
      ...dimension,
      fields: dimension.fields.filter((field) => visibleFields.has(`${dimension.key}.${field.key}`))
    }))
    .filter((dimension) => dimension.fields.length)
})

const newTagDimensions = computed(() => listNewTagDimensions(filterSchema))

const matchedTagCount = computed(() => props.report.suggestions.reduce((total, suggestion) => {
  const values = Array.isArray(suggestion.value) ? suggestion.value : [suggestion.value]
  const pending = new Set(suggestion.newValues || [])
  return total + values.filter((value) => typeof value === 'string' && !pending.has(value)).length
}, 0))
const newTagCount = computed(() => tagDecisions.value.filter((decision) =>
  decision.kind === 'new' && ['create', 'manual'].includes(decision.action) && decision.targetCollection
).length)
const finalMatchedTagCount = computed(() => matchedTagCount.value + tagDecisions.value.filter((decision) =>
  decision.action === 'existing' && decision.existingValue
).length)
const unresolvedTagCount = computed(() => tagDecisions.value.filter((decision) =>
  !decision.action ||
  (decision.kind === 'new' && ['create', 'manual'].includes(decision.action) && (!decision.targetDimensionKey || !decision.targetFieldKey)) ||
  (decision.action === 'manual' && !decision.manualValue?.trim()) ||
  (decision.action === 'existing' && (!decision.targetFieldKey || !decision.existingValue))
).length)

function fieldForReport(dimKey, field) {
  const base = field.options || store.optionsOf(field.collection)
  const raw = draftAttributes.value[dimKey]?.[field.key]
  const current = Array.isArray(raw) ? raw : raw ? [raw] : []
  return { ...field, options: [...new Set([...base, ...current])] }
}

function valueOf(dimKey, fieldKey) {
  return draftAttributes.value[dimKey]?.[fieldKey]
}

function setValue(dimKey, fieldKey, value) {
  if (!draftAttributes.value[dimKey]) draftAttributes.value[dimKey] = {}
  draftAttributes.value[dimKey][fieldKey] = value
}

function hasFieldValue(decision, value) {
  const current = valueOf(decision.dimensionKey, decision.fieldKey)
  return Array.isArray(current) ? current.includes(value) : current === value
}

function removeFieldValue(decision, value) {
  const field = getFieldDef(decision.dimensionKey, decision.fieldKey, filterSchema)
  const current = valueOf(decision.dimensionKey, decision.fieldKey)
  if (field?.multi) {
    setValue(decision.dimensionKey, decision.fieldKey,
      (Array.isArray(current) ? current : []).filter((item) => item !== value))
  } else if (current === value) {
    setValue(decision.dimensionKey, decision.fieldKey, null)
  }
}

function addFieldValue(decision, value) {
  const field = getFieldDef(decision.dimensionKey, decision.fieldKey, filterSchema)
  const current = valueOf(decision.dimensionKey, decision.fieldKey)
  if (field?.multi) {
    const values = Array.isArray(current) ? current : current ? [current] : []
    setValue(decision.dimensionKey, decision.fieldKey, [...new Set([...values, value])])
  } else {
    setValue(decision.dimensionKey, decision.fieldKey, value)
  }
}

function targetOfDecision(decision) {
  return {
    dimensionKey: decision.targetDimensionKey,
    fieldKey: decision.targetFieldKey
  }
}

function decisionValue(decision) {
  return decision.action === 'manual' ? decision.manualValue?.trim() || '' : decision.value
}

function undoDecision(decision) {
  if (decision.addedTarget && ['create', 'manual'].includes(decision.action)) {
    removeFieldValue(targetOfDecision(decision), decisionValue(decision))
  } else if (decision.addedTarget && decision.action === 'existing') {
    removeFieldValue(targetOfDecision(decision), decision.existingValue)
  }
  decision.addedTarget = false
}

function setCreateTarget(decision, dimensionKey, fieldKey) {
  undoDecision(decision)
  const dimension = newTagDimensions.value.find((item) => item.key === dimensionKey)
  const field = dimension?.fields.find((item) => item.key === fieldKey)
  decision.targetDimensionKey = dimensionKey || ''
  decision.targetFieldKey = field ? fieldKey : ''
  decision.targetCollection = field?.collection || ''
  if (!field || !['create', 'manual'].includes(decision.action) || !decisionValue(decision)) return
  const target = targetOfDecision(decision)
  decision.addedTarget = !hasFieldValue(target, decisionValue(decision))
  addFieldValue(target, decisionValue(decision))
}

function chooseCreate(decision) {
  if (decision.action === 'create') return
  undoDecision(decision)
  decision.action = 'create'
  decision.existingValue = ''
  if (decision.kind === 'ambiguous') {
    // 歧义匹配：接受即选择该候选标签，不创建新选项
    decision.action = 'existing'
    decision.existingValue = decision.value
    decision.targetDimensionKey = decision.dimensionKey
    decision.targetFieldKey = decision.fieldKey
    decision.targetCollection = decision.collection
    decision.addedTarget = !hasFieldValue(targetOfDecision(decision), decision.value)
    addFieldValue(targetOfDecision(decision), decision.value)
    return
  }
  setCreateTarget(decision, decision.dimensionKey, decision.fieldKey)
}

function chooseReject(decision) {
  undoDecision(decision)
  decision.action = 'reject'
  decision.manualValue = ''
  decision.existingValue = ''
  decision.targetDimensionKey = decision.dimensionKey
  decision.targetFieldKey = decision.fieldKey
  decision.targetCollection = decision.collection
}

function chooseIgnore(decision) {
  undoDecision(decision)
  decision.action = 'ignore'
  decision.manualValue = ''
  decision.existingValue = ''
  decision.targetDimensionKey = ''
  decision.targetFieldKey = ''
  decision.targetCollection = ''
}

function chooseExistingValue(decision, value) {
  undoDecision(decision)
  decision.action = 'existing'
  decision.existingValue = value
  if (!value || !decision.targetFieldKey) return
  const target = targetOfDecision(decision)
  decision.addedTarget = !hasFieldValue(target, value)
  addFieldValue(target, value)
}

function applyManualTag(decision) {
  const value = decision.manualValue?.trim()
  if (!value || !decision.targetFieldKey) return
  undoDecision(decision)
  if (targetOptions(decision).includes(value)) {
    decision.action = 'existing'
    chooseExistingValue(decision, value)
    return
  }
  decision.action = 'manual'
  setCreateTarget(decision, decision.targetDimensionKey, decision.targetFieldKey)
}

function chooseCreateDimension(decision, dimensionKey) {
  const dimension = newTagDimensions.value.find((item) => item.key === dimensionKey)
  if (!dimension) return
  if (decision.action === 'existing') {
    undoDecision(decision)
    decision.action = 'reject'
    decision.existingValue = ''
  }
  const suggestedField = dimension.fields.find((field) =>
    dimensionKey === decision.dimensionKey && field.key === decision.fieldKey
  )
  const fieldKey = suggestedField?.key || (dimension.fields.length === 1 ? dimension.fields[0].key : '')
  setCreateTarget(decision, dimensionKey, fieldKey)
}

function chooseCreateField(decision, fieldKey) {
  if (decision.action === 'existing') {
    undoDecision(decision)
    decision.action = 'reject'
    decision.existingValue = ''
  }
  setCreateTarget(decision, decision.targetDimensionKey, fieldKey)
}

function targetOptions(decision) {
  return decision.targetCollection ? store.optionsOf(decision.targetCollection) : []
}

function createTargetFields(decision) {
  return newTagDimensions.value.find((item) => item.key === decision.targetDimensionKey)?.fields || []
}

function targetDimensionLabel(decision) {
  return newTagDimensions.value.find((item) => item.key === decision.targetDimensionKey)?.label || '未选择'
}

function targetFieldLabel(decision) {
  return createTargetFields(decision).find((item) => item.key === decision.targetFieldKey)?.label || '未选择'
}

function confirmReport() {
  if (unresolvedTagCount.value) return
  emit('confirm', {
    attributes: draftAttributes.value,
    newOptions: approvedNewCollectionOptions(tagDecisions.value)
  })
}

function confidenceLabel(value) {
  return value == null ? '未提供置信度' : `置信度 ${Math.round(value * 100)}%`
}

async function openWebSource(url) {
  if (window.museElectron?.openExternal) await window.museElectron.openExternal(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div class="report-mask" @click.self="emit('close')">
    <section class="report" role="dialog" aria-modal="true" aria-label="AI 打标报告">
      <header class="report-head">
        <div>
          <h2>AI 打标报告</h2>
          <p>{{ item.title || '未命名素材' }} · {{ report.model || 'hy4-flash' }}</p>
        </div>
        <button class="close" title="返回素材信息" @click="emit('close')">×</button>
      </header>

      <main class="report-body">
        <section v-if="reportCoverUrl && !reportCoverError" class="report-cover">
          <h3>素材封面</h3>
          <img
            :src="reportCoverUrl"
            :alt="`${item.title || '当前素材'}的封面预览`"
            @error="markReportCoverError"
          />
        </section>

        <section class="summary-block">
          <div class="stats">
            <span><strong>{{ matchedTagCount }}</strong> 个已有标签已匹配</span>
            <span><strong>{{ unresolvedTagCount }}</strong> 个标签待确认</span>
            <span><strong>{{ report.warnings.length }}</strong> 条提示</span>
          </div>
          <h3>分析摘要</h3>
          <p>{{ report.summary }}</p>
          <template v-if="report.contentAnalysis">
            <h3>内容与创意分析</h3>
            <p>{{ report.contentAnalysis }}</p>
          </template>
          <template v-if="report.commentAnalysis">
            <h3>前 5 条评论反馈</h3>
            <p>{{ report.commentAnalysis }}</p>
          </template>
          <template v-if="report.metadataAnalysis">
            <h3>资料完整性</h3>
            <p>{{ report.metadataAnalysis }}</p>
          </template>
        </section>

        <section v-if="sourceMetadata" class="source-block">
          <div class="section-title">
            <h3>{{ isLocalVideo ? '本地文件资料' : '链接原始资料' }}</h3>
            <span>{{ sourceMetadata.platform || '视频平台' }} · 视频时长 {{ formatDuration(sourceMetadata.duration) }}</span>
          </div>
          <dl v-if="isLocalVideo" class="source-grid">
            <div><dt>素材标题</dt><dd>{{ item.title || sourceMetadata.title || '未填写' }}</dd></div>
            <div><dt>文件名</dt><dd>{{ sourceMetadata.fileName || '未记录' }}</dd></div>
            <div><dt>分辨率</dt><dd>{{ sourceMetadata.width && sourceMetadata.height ? `${sourceMetadata.width} × ${sourceMetadata.height}` : '未获取' }}</dd></div>
            <div><dt>文件大小</dt><dd>{{ formatFileSize(sourceMetadata.fileSize) }}</dd></div>
            <div><dt>封面分析</dt><dd>{{ sourceMetadata.hasMiddleFrame ? '已提供中点画面供 AI 识别' : '未获取，本次仅依据文字资料' }}</dd></div>
            <div><dt>分析范围</dt><dd>不上传完整视频，不推断音轨或评论</dd></div>
          </dl>
          <template v-else>
            <dl class="source-grid">
              <div><dt>视频标题</dt><dd>{{ sourceMetadata.title || '未获取' }}</dd></div>
              <div><dt>发布人账号</dt><dd>{{ sourceMetadata.author || '未获取' }}</dd></div>
              <div><dt>视频标签</dt><dd>{{ sourceMetadata.tags?.length ? sourceMetadata.tags.map((tag) => '#' + tag).join('  ') : '未获取' }}</dd></div>
              <div><dt>使用的音频</dt><dd>{{ sourceMetadata.audio || '未获取' }}</dd></div>
              <div><dt>合集名称</dt><dd>{{ sourceMetadata.collectionName || '无合集或未获取' }}</dd></div>
              <div><dt>视频简介</dt><dd>{{ sourceMetadata.description || '未获取' }}</dd></div>
            </dl>
            <div class="source-comments">
              <h4>评论区前 {{ sourceMetadata.comments?.length || 0 }} 条</h4>
              <p v-if="!sourceMetadata.comments?.length" class="empty">页面未返回公开评论，本次不做观众反馈推断。</p>
              <ol v-else>
                <li v-for="(comment, index) in sourceMetadata.comments.slice(0, 5)" :key="index + comment.text">
                  <span>{{ comment.text }}</span>
                  <small>{{ comment.author || '用户' }}<template v-if="comment.likes"> · {{ comment.likes }} 赞</template></small>
                </li>
              </ol>
            </div>
          </template>
        </section>

        <section v-if="report.webSources?.length" class="web-block">
          <div class="section-title">
            <h3>游戏与角色联网核验</h3>
            <span>轻量搜索 · {{ report.webSources.length }} 条来源</span>
          </div>
          <ul>
            <li v-for="source in report.webSources" :key="source.url">
              <a :href="source.url" @click.prevent="openWebSource(source.url)">{{ source.name }}</a>
              <span v-if="source.site">{{ source.site }}</span>
            </li>
          </ul>
        </section>

        <section v-if="report.missingInformation.length || report.warnings.length" class="notes-block">
          <div v-if="report.missingInformation.length">
            <h3>仍需补充</h3>
            <ul>
              <li v-for="entry in report.missingInformation" :key="entry">{{ entry }}</li>
            </ul>
          </div>
          <div v-if="report.warnings.length">
            <h3>核对提示</h3>
            <ul>
              <li v-for="entry in report.warnings" :key="entry">{{ entry }}</li>
            </ul>
          </div>
        </section>

        <section v-if="tagDecisions.length" class="decision-block">
          <div class="section-title">
            <h3>待确认的标签</h3>
            <span>接受会添加标签，拒绝可改用其他标签，忽略仅跳过本次建议</span>
          </div>
          <div
            v-for="decision in tagDecisions"
            :key="decision.id"
            class="tag-decision"
            :class="{ unresolved: !decision.action, resolved: decision.action, ambiguous: decision.kind === 'ambiguous' }"
          >
            <div class="decision-copy">
              <span class="decision-path">{{ decision.kind === 'ambiguous' ? '歧义匹配' : 'AI 建议' }}：{{ decision.dimensionLabel }} / {{ decision.fieldLabel }}</span>
              <strong>“{{ decision.value }}”</strong>
              <span v-if="!decision.action && decision.kind === 'ambiguous'" class="decision-status">AI 不确定是否匹配，请确认或选择其他标签</span>
              <span v-else-if="!decision.action" class="decision-status">确认是否接受这个新标签</span>
              <span v-else-if="decision.action === 'ignore'" class="decision-status">
                已忽略，本次不处理“{{ decision.value }}”
              </span>
              <span v-else-if="decision.action === 'reject'" class="decision-status">
                已拒绝，不会填入“{{ decision.value }}”
              </span>
              <span v-else-if="decision.action === 'existing' && decision.kind === 'ambiguous'" class="decision-status">
                已确认匹配“{{ decision.existingValue }}”
              </span>
              <span v-else-if="decision.action === 'existing'" class="decision-status">
                已拒绝原建议，改用已有标签“{{ decision.existingValue }}”
              </span>
              <span v-else-if="decision.action === 'manual' && decision.targetFieldKey" class="decision-status">
                将手动添加“{{ decision.manualValue }}”到“{{ targetDimensionLabel(decision) }} / {{ targetFieldLabel(decision) }}”
              </span>
              <span v-else-if="decision.targetFieldKey" class="decision-status">
                将添加到“{{ targetDimensionLabel(decision) }} / {{ targetFieldLabel(decision) }}”
              </span>
              <span v-else class="decision-status">请选择该大类下的标签字段</span>
            </div>
            <div class="decision-actions">
              <button
                type="button"
                class="btn decision-create"
                :class="{ solid: decision.action === 'create' || (decision.kind === 'ambiguous' && decision.action === 'existing' && decision.existingValue === decision.value) }"
                @click="chooseCreate(decision)"
              >{{ decision.kind === 'ambiguous' ? '确认匹配' : '接受新标签' }}</button>
              <button
                type="button"
                class="btn decision-reject"
                :class="{ solid: ['reject', 'manual'].includes(decision.action) || (decision.action === 'existing' && !(decision.kind === 'ambiguous' && decision.existingValue === decision.value)) }"
                @click="chooseReject(decision)"
              >拒绝</button>
              <button
                type="button"
                class="btn decision-ignore"
                :class="{ solid: decision.action === 'ignore' }"
                @click="chooseIgnore(decision)"
              >忽略</button>
              <template v-if="['create', 'manual', 'reject'].includes(decision.action)">
                <label class="target-select">
                  <span>并入大类</span>
                  <select
                    :aria-label="`选择 ${decision.value} 的归入大类`"
                    :value="decision.targetDimensionKey"
                    @change="chooseCreateDimension(decision, $event.target.value)"
                  >
                    <option value="" disabled>选择已有大类</option>
                    <option v-for="dimension in newTagDimensions" :key="dimension.key" :value="dimension.key">
                      {{ dimension.label }}
                    </option>
                  </select>
                </label>
                <label v-if="createTargetFields(decision).length > 1" class="target-select">
                  <span>标签字段</span>
                  <select
                    :aria-label="`选择 ${decision.value} 的标签字段`"
                    :value="decision.targetFieldKey"
                    @change="chooseCreateField(decision, $event.target.value)"
                  >
                    <option value="" disabled>选择标签字段</option>
                    <option v-for="field in createTargetFields(decision)" :key="field.key" :value="field.key">
                      {{ field.label }}
                    </option>
                  </select>
                </label>
              </template>
            </div>
            <div v-if="decision.action === 'reject'" class="decision-reject-options">
              <template v-if="decision.kind === 'ambiguous' && decision.candidates.length">
                <p>AI 提供了以下候选，请选择正确的一个，或手动添加：</p>
                <div class="reject-option-row">
                  <label class="existing-tag-select">
                    <span>选择候选标签</span>
                    <select
                      :aria-label="`为 ${decision.value} 选择候选标签`"
                      @change="chooseExistingValue(decision, $event.target.value)"
                    >
                      <option value="">请选择</option>
                      <option v-for="candidate in decision.candidates" :key="candidate" :value="candidate">{{ candidate }}</option>
                    </select>
                  </label>
                </div>
              </template>
              <p v-else>可以不添加替代标签，或选择以下一种处理方式。</p>
              <div class="reject-option-row">
                <label class="manual-tag-input">
                  <span>手动添加新标签</span>
                  <input
                    v-model="decision.manualValue"
                    :aria-label="`手动替换 ${decision.value}`"
                    placeholder="输入标签名称"
                    maxlength="40"
                    @keydown.enter.prevent="applyManualTag(decision)"
                  />
                </label>
                <button
                  type="button"
                  class="btn"
                  :disabled="!decision.manualValue?.trim() || !decision.targetFieldKey"
                  @click="applyManualTag(decision)"
                >添加并归类</button>
              </div>
              <div v-if="decision.kind !== 'ambiguous'" class="reject-option-row">
                <label class="existing-tag-select">
                  <span>指定已有标签</span>
                  <select
                    :aria-label="`将 ${decision.value} 归入已有标签`"
                    :disabled="!targetOptions(decision).length"
                    @change="chooseExistingValue(decision, $event.target.value)"
                  >
                    <option value="">{{ targetOptions(decision).length ? '选择已有标签' : '该字段暂无已有标签' }}</option>
                    <option v-for="option in targetOptions(decision)" :key="option" :value="option">{{ option }}</option>
                  </select>
                </label>
              </div>
            </div>
          </div>
        </section>

        <section class="tags-block">
          <div class="section-title">
            <h3>建议标签</h3>
            <span>可直接修改，确认前不会保存</span>
          </div>
          <p v-if="!reportDimensions.length" class="empty">
            本次没有足够依据生成标签。请返回补充标题、文案、备注或封面后重新分析。
          </p>
          <div v-for="dimension in reportDimensions" :key="dimension.key" class="dimension">
            <h4><span class="dot" :style="{ background: dimension.color }"></span>{{ dimension.label }}</h4>
            <div v-for="field in dimension.fields" :key="field.key" class="report-field">
              <div class="field-head">
                <span>{{ field.label }}</span>
                <span>{{ confidenceLabel(suggestionMap[`${dimension.key}.${field.key}`].confidence) }}</span>
              </div>
              <FieldEditor
                :field="fieldForReport(dimension.key, field)"
                :dot-color="dimension.color"
                :model-value="valueOf(dimension.key, field.key)"
                :defer-collection-writes="true"
                :allow-add-option="false"
                @update:model-value="setValue(dimension.key, field.key, $event)"
              />
              <p v-if="suggestionMap[`${dimension.key}.${field.key}`].reason" class="reason">
                依据：{{ suggestionMap[`${dimension.key}.${field.key}`].reason }}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer class="report-foot">
        <span v-if="unresolvedTagCount">还有 {{ unresolvedTagCount }} 个新标签待接受、拒绝或完成归类。</span>
        <span v-else>已选择 {{ finalMatchedTagCount }} 个已有标签，将新建 {{ newTagCount }} 个标签；确认后才会写入。</span>
        <div class="actions">
          <button class="btn ghost" :disabled="saving" @click="emit('close')">返回修改</button>
          <button class="btn ghost" :disabled="saving" @click="emit('retry')">重新分析</button>
          <button class="btn solid" :disabled="saving || unresolvedTagCount > 0" @click="confirmReport">
            {{ saving ? '正在入库…' : '确认打标并入库' }}
          </button>
        </div>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.report-mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--overlay);
}
.report {
  width: min(820px, 100%);
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-hover);
}
.report-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 18px 22px;
  border-bottom: 1px solid var(--border);
}
.report-head h2 {
  margin: 0 0 5px;
  font-size: var(--fs-card-title);
}
.report-head p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  overflow-wrap: anywhere;
}
.close {
  border: 0;
  background: none;
  color: var(--text-primary);
  font-size: 22px;
  cursor: pointer;
}
.report-body {
  overflow-y: auto;
  padding: 20px 22px;
}
.report-cover {
  padding-bottom: 20px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border);
}
.report-cover h3 {
  margin: 0 0 10px;
  font-size: var(--fs-body);
}
.report-cover img {
  display: block;
  width: 100%;
  height: 240px;
  object-fit: contain;
  object-position: center;
  border: 0;
  border-radius: 0;
  outline: none;
  background: transparent;
  box-sizing: border-box;
}
.summary-block,
.source-block,
.web-block,
.notes-block,
.tags-block {
  padding-bottom: 20px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border);
}
.summary-block h3,
.notes-block h3,
.section-title h3 {
  margin: 14px 0 6px;
  font-size: var(--fs-body);
}
.summary-block p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  white-space: pre-wrap;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.stats span {
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.stats strong {
  color: var(--text-primary);
  font-weight: 600;
}
.notes-block {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 20px;
}
.source-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 18px;
  margin: 14px 0 0;
}
.source-grid div {
  min-width: 0;
}
.source-grid dt,
.source-comments h4 {
  margin: 0 0 4px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  font-weight: 400;
}
.source-grid dd {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.source-comments {
  margin-top: 16px;
}
.source-comments ol {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 8px 0 0;
  padding-left: 22px;
}
.source-comments li {
  padding-left: 3px;
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.source-comments li span,
.source-comments li small {
  display: block;
  overflow-wrap: anywhere;
}
.source-comments li small {
  margin-top: 2px;
  color: var(--text-secondary);
}
.web-block ul {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 10px 0 0;
  padding-left: 18px;
  font-size: var(--fs-meta);
}
.web-block a {
  color: var(--text-primary);
  text-decoration: underline;
  overflow-wrap: anywhere;
}
.web-block li span {
  margin-left: 6px;
  color: var(--text-secondary);
}
.notes-block h3 {
  margin-top: 0;
}
.notes-block ul {
  margin: 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.section-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.section-title h3 {
  margin-top: 0;
}
.section-title span,
.empty {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.decision-block {
  padding: 14px;
  margin-bottom: 20px;
  border: 1px solid var(--text-secondary);
  border-radius: var(--radius-control);
  background: var(--bg);
}
.decision-block .section-title h3 {
  margin: 0 0 4px;
}
.tag-decision {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 12px;
  margin-top: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
}
.tag-decision.unresolved {
  border: 2px solid var(--text-primary);
  padding: 11px;
}
.tag-decision.ambiguous {
  border-style: dashed;
}
.decision-copy {
  display: flex;
  flex: 1 1 220px;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.decision-copy strong {
  overflow-wrap: anywhere;
}
.decision-path,
.decision-status {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.decision-status {
  font-weight: 600;
  color: var(--text-primary);
}
.decision-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  flex: none;
}
.decision-create,
.decision-reject,
.decision-ignore {
  white-space: nowrap;
}
.decision-reject-options {
  flex: 1 0 100%;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.decision-reject-options > p {
  margin: 0 0 10px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.reject-option-row {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}
.reject-option-row + .reject-option-row {
  margin-top: 10px;
}
.manual-tag-input,
.existing-tag-select {
  display: flex;
  flex: 1 1 240px;
  flex-direction: column;
  gap: 5px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.manual-tag-input input,
.existing-tag-select select {
  width: 100%;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-primary);
  font: inherit;
  box-sizing: border-box;
}
.target-select {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.target-select select {
  max-width: 150px;
  padding: 7px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-primary);
  font: inherit;
}
.dimension + .dimension {
  margin-top: 20px;
}
.dimension h4 {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 12px;
  font-size: var(--fs-body);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.report-field {
  padding: 12px;
  margin-top: 10px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
}
.field-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  font-size: var(--fs-meta);
}
.field-head span:last-child {
  color: var(--text-secondary);
}
.reason,
.new-values {
  margin: 9px 0 0;
  color: var(--text-secondary);
  font-size: var(--fs-meta);
  line-height: var(--lh-body);
}
.report-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 22px;
  border-top: 1px solid var(--border);
}
.report-foot > span {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.actions {
  display: flex;
  gap: 8px;
  flex: none;
}
.btn {
  padding: 8px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text-primary);
  font-size: var(--fs-meta);
  cursor: pointer;
}
.btn.solid {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
@media (max-width: 700px) {
  .source-grid {
    grid-template-columns: 1fr;
  }
  .tag-decision,
  .decision-actions {
    align-items: stretch;
    flex-direction: column;
  }
  .target-select {
    justify-content: space-between;
  }
  .target-select select {
    max-width: none;
    flex: 1;
  }
  .report-foot {
    align-items: stretch;
    flex-direction: column;
  }
  .actions {
    flex-wrap: wrap;
  }
}
</style>
