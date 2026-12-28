<script setup>
/**
 * MatrixView —— 矩阵视图
 *
 * 上方：3 种最适合 FPS 买量素材库的可视化图表（热力图、堆积条形图、环形占比图）
 * 下方：完整矩阵表格，点击单元格打开素材抽屉
 */
import { ref, computed } from 'vue'
import { useLibraryStore } from '../stores/libraryStore.js'
import { filterSchema } from '../config/filterSchema.js'
import { getItemTagValues } from '../services/filterService.js'
import MasonryGrid from './MasonryGrid.vue'

const store = useLibraryStore()

const fieldOptions = computed(() => {
  const list = []
  filterSchema.dimensions.forEach((dim) => {
    dim.fields.forEach((field) => {
      if (field.widget === 'chips') {
        list.push({
          key: `${dim.key}.${field.key}`,
          dimKey: dim.key,
          fieldKey: field.key,
          label: `${dim.label} · ${field.label}`
        })
      }
    })
  })
  return list
})

function fieldByKey(key) {
  return fieldOptions.value.find((field) => field.key === key)
}

const rowField = computed(() => fieldByKey(store.matrixRows) || fieldOptions.value[0])
const colField = computed(() => {
  const col = fieldByKey(store.matrixCols) || fieldOptions.value[1] || fieldOptions.value[0]
  if (col?.key === rowField.value?.key) return fieldOptions.value.find((f) => f.key !== col.key) || col
  return col
})

const activeCell = ref(null)

function tagValuesOf(item, fieldDef) {
  return getItemTagValues(item, fieldDef.dimKey, fieldDef.fieldKey)
}

function valuesOf(fieldDef, items) {
  const set = new Set()
  items.forEach((item) => tagValuesOf(item, fieldDef).forEach((value) => set.add(value)))
  return [...set].sort((a, b) => {
    if (a === '未标注') return 1
    if (b === '未标注') return -1
    return a.localeCompare(b, 'zh-CN')
  })
}

const rowValues = computed(() => valuesOf(rowField.value, store.filtered))
const colValues = computed(() => valuesOf(colField.value, store.filtered))

function cellItems(rowVal, colVal) {
  return store.filtered.filter((item) => {
    return tagValuesOf(item, rowField.value).includes(rowVal) && tagValuesOf(item, colField.value).includes(colVal)
  })
}

function countFor(fieldDef, value, items) {
  return items.filter((item) => tagValuesOf(item, fieldDef).includes(value)).length
}

function setRow(key) {
  store.matrixRows = key
  activeCell.value = null
}
function setCol(key) {
  store.matrixCols = key
  activeCell.value = null
}

function openCell(rowVal, colVal) {
  activeCell.value = { rowVal, colVal, items: cellItems(rowVal, colVal) }
}

const countMatrix = computed(() => {
  const m = {}
  rowValues.value.forEach((rv) => {
    m[rv] = {}
    colValues.value.forEach((cv) => {
      m[rv][cv] = cellItems(rv, cv).length
    })
  })
  return m
})

const maxCount = computed(() => {
  let max = 0
  Object.values(countMatrix.value).forEach((row) => {
    Object.values(row).forEach((c) => {
      if (c > max) max = c
    })
  })
  return max || 1
})

function heatOpacity(count) {
  if (count === 0) return 0
  return 0.15 + (count / maxCount.value) * 0.85
}

const rowTotal = computed(() => {
  const t = {}
  rowValues.value.forEach((rv) => {
    t[rv] = colValues.value.reduce((sum, cv) => sum + countMatrix.value[rv][cv], 0)
  })
  return t
})

const colTotal = computed(() => {
  const t = {}
  colValues.value.forEach((cv) => {
    t[cv] = rowValues.value.reduce((sum, rv) => sum + countMatrix.value[rv][cv], 0)
  })
  return t
})

const grandTotal = computed(() => rowValues.value.reduce((sum, rv) => sum + rowTotal.value[rv], 0))

// 图表 1：热力图数据（行×列的交叉计数）
const heatmapData = computed(() => {
  return rowValues.value.map((rv) => ({
    row: rv,
    cells: colValues.value.map((cv) => ({ col: cv, count: countMatrix.value[rv][cv] }))
  }))
})

// 图表 2：堆积条形图数据（每行的各列数量占比）
const stackedData = computed(() => {
  return rowValues.value.map((rv) => {
    const segments = colValues.value.map((cv) => ({ col: cv, count: countMatrix.value[rv][cv] }))
    const total = segments.reduce((s, seg) => s + seg.count, 0) || 1
    return { row: rv, total, segments }
  })
})

// 图表 3：环形图数据（行维度整体占比）
const doughnutData = computed(() => {
  const data = rowValues.value.map((rv) => ({ label: rv, value: countFor(rowField.value, rv, store.filtered) }))
  const total = data.reduce((s, d) => s + d.value, 0) || 1
  let acc = 0
  return data.map((d) => {
    const start = (acc / total) * Math.PI * 2
    acc += d.value
    const end = (acc / total) * Math.PI * 2
    const largeArc = end - start > Math.PI ? 1 : 0
    return { ...d, start, end, largeArc, percent: Math.round((d.value / total) * 100) }
  })
})

function polarToCartesian(cx, cy, r, angle) {
  return {
    x: cx + r * Math.cos(angle),
    y: cy + r * Math.sin(angle)
  }
}

function arcPath(cx, cy, rOuter, rInner, start, end) {
  const startOuter = polarToCartesian(cx, cy, rOuter, end)
  const endOuter = polarToCartesian(cx, cy, rOuter, start)
  const startInner = polarToCartesian(cx, cy, rInner, end)
  const endInner = polarToCartesian(cx, cy, rInner, start)
  const largeArc = end - start > Math.PI ? 1 : 0
  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 0 ${endOuter.x} ${endOuter.y}`,
    `L ${endInner.x} ${endInner.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 1 ${startInner.x} ${startInner.y}`,
    'Z'
  ].join(' ')
}
</script>

<template>
  <div class="matrix-view">
    <div class="matrix-bar">
      <div class="matrix-selects">
        <span class="matrix-label">行</span>
        <select :value="rowField.key" @change="setRow($event.target.value)">
          <option v-for="opt in fieldOptions" :key="opt.key" :value="opt.key">{{ opt.label }}</option>
        </select>
        <span class="matrix-label">列</span>
        <select :value="colField.key" @change="setCol($event.target.value)">
          <option v-for="opt in fieldOptions" :key="opt.key" :value="opt.key">{{ opt.label }}</option>
        </select>
      </div>
      <span class="matrix-count">共 {{ store.filtered.length }} 条</span>
    </div>

    <!-- 上方可视化图表区 -->
    <div class="charts-area">
      <!-- 图表 1：热力图 -->
      <section class="chart-card">
        <header class="chart-head">
          <h5 class="chart-title">交叉密度 · 热力图</h5>
          <span class="chart-sub">颜色深浅代表素材数量</span>
        </header>
        <div class="chart-body heatmap-chart">
          <div class="heatmap-y">
            <span v-for="rv in rowValues" :key="rv" class="y-label">{{ rv }}</span>
          </div>
          <div class="heatmap-grid">
            <div class="heatmap-x">
              <span v-for="cv in colValues" :key="cv" class="x-label">{{ cv }}</span>
            </div>
            <div class="heatmap-rows">
              <div v-for="(row, ri) in heatmapData" :key="ri" class="heatmap-row">
                <div
                  v-for="cell in row.cells"
                  :key="cell.col"
                  class="heat-cell-mini"
                  :style="{ opacity: heatOpacity(cell.count) }"
                  :title="`${row.row} × ${cell.col}: ${cell.count}`"
                ></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 图表 2：堆积条形图 -->
      <section class="chart-card">
        <header class="chart-head">
          <h5 class="chart-title">组成结构 · 堆积条形图</h5>
          <span class="chart-sub">每行中各列的占比</span>
        </header>
        <div class="chart-body stacked-chart">
          <div v-for="d in stackedData" :key="d.row" class="stacked-row">
            <span class="stacked-label" :title="d.row">{{ d.row }}</span>
            <div class="stacked-bar" :style="{ '--bar-opacity': d.total > 0 ? 1 : 0.3 }">
              <div
                v-for="(seg, si) in d.segments"
                :key="seg.col"
                class="stacked-segment"
                :style="{
                  width: `${(seg.count / d.total) * 100}%`,
                  opacity: 0.25 + si * 0.18
                }"
                :title="`${seg.col}: ${seg.count}`"
              ></div>
            </div>
            <span class="stacked-value">{{ d.total }}</span>
          </div>
        </div>
      </section>

      <!-- 图表 3：环形占比图 -->
      <section class="chart-card doughnut-card">
        <header class="chart-head">
          <h5 class="chart-title">整体分布 · 环形图</h5>
          <span class="chart-sub">{{ rowField.label }}</span>
        </header>
        <div class="chart-body doughnut-chart">
          <svg v-if="doughnutData.length" viewBox="0 0 120 120" class="doughnut-svg">
            <g transform="translate(60,60)">
              <path
                v-for="(d, i) in doughnutData"
                :key="i"
                :d="arcPath(0, 0, 50, 30, d.start - Math.PI / 2, d.end - Math.PI / 2)"
                fill="var(--accent)"
                :opacity="0.25 + i * 0.15"
                stroke="var(--surface)"
                stroke-width="2"
              />
              <text text-anchor="middle" dominant-baseline="middle" class="doughnut-center">
                <tspan x="0" dy="-6">{{ grandTotal }}</tspan>
                <tspan x="0" dy="14" class="doughnut-unit">总计</tspan>
              </text>
            </g>
          </svg>
          <div class="doughnut-legend">
            <div v-for="(d, i) in doughnutData" :key="i" class="legend-item">
              <span class="legend-dot" :style="{ opacity: 0.25 + i * 0.15 }"></span>
              <span class="legend-label" :title="d.label">{{ d.label }}</span>
              <span class="legend-value">{{ d.value }} ({{ d.percent }}%)</span>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 下方矩阵表格 -->
    <div class="matrix-table-wrap">
      <table class="matrix-table">
        <thead>
          <tr>
            <th class="corner">{{ rowField.label }} \ {{ colField.label }}</th>
            <th v-for="cv in colValues" :key="cv">{{ cv }}</th>
            <th class="subtotal-head">小计</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="rv in rowValues" :key="rv">
            <th class="row-header">{{ rv }}</th>
            <td
              v-for="cv in colValues"
              :key="cv"
              class="heat-cell"
              :class="[`heat-${Math.ceil((countMatrix[rv][cv] / maxCount) * 4)}`].filter(Boolean)"
              @click="openCell(rv, cv)"
            >
              {{ countMatrix[rv][cv] }}
            </td>
            <td class="subtotal-cell">{{ rowTotal[rv] }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th class="subtotal-head">小计</th>
            <td v-for="cv in colValues" :key="cv" class="subtotal-cell">{{ colTotal[cv] }}</td>
            <td class="grand-total">{{ grandTotal }}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <!-- 单元格详情抽屉 -->
    <Transition name="drawer-fade" appear>
      <div v-if="activeCell" class="cell-drawer" @click.self="activeCell = null">
        <div class="cell-panel">
          <header class="cell-head">
            <h4>
              {{ rowField.label }} = {{ activeCell.rowVal }} · {{ colField.label }} = {{ activeCell.colVal }}
            </h4>
            <button class="btn icon" @click="activeCell = null">×</button>
          </header>
          <div class="cell-body">
            <MasonryGrid v-if="activeCell.items.length" :items="activeCell.items" :max-columns="1" :gap="12" @open="store.openPassport" />
            <div v-else class="cell-empty">无素材</div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.matrix-view {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.matrix-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--pad-content);
  border-bottom: 1px solid var(--border);
  flex: none;
}
.matrix-selects {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.matrix-label {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}
.matrix-bar select {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 0 var(--space-3);
  height: var(--control-height);
  font-size: var(--fs-body);
}
.matrix-count {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
}

/* 上方图表区 */
.charts-area {
  flex: none;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-4);
  padding: var(--space-4) var(--pad-content);
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
}
.chart-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  min-width: 280px;
}
.chart-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}
.chart-title {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
  color: var(--text-primary);
}
.chart-sub {
  font-size: var(--fs-meta);
  color: var(--text-secondary);
  white-space: nowrap;
}
.chart-body {
  flex: 1;
  min-height: 180px;
  display: flex;
}

/* 1. 热力图 */
.heatmap-chart {
  gap: var(--space-2);
}
.heatmap-y {
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  padding-top: 24px;
  min-width: 64px;
}
.y-label {
  font-size: 11px;
  color: var(--text-secondary);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  height: 24px;
  line-height: 24px;
}
.heatmap-grid {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.heatmap-x {
  display: flex;
  justify-content: space-around;
  height: 24px;
}
.x-label {
  flex: 1;
  min-width: 0;
  font-size: 10px;
  line-height: 1.2;
  color: var(--text-secondary);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transform: rotate(-45deg);
  transform-origin: left bottom;
  padding-left: 4px;
  margin-top: 4px;
}
.heatmap-rows {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-around;
}
.heatmap-row {
  display: flex;
  justify-content: space-around;
  gap: 2px;
  height: 22px;
}
.heat-cell-mini {
  flex: 1;
  background: var(--accent);
  border-radius: 2px;
  min-width: 8px;
}

/* 2. 堆积条形图 */
.stacked-chart {
  flex-direction: column;
  justify-content: space-around;
  gap: var(--space-2);
}
.stacked-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.stacked-label {
  width: 90px;
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  flex: none;
}
.stacked-bar {
  flex: 1;
  height: 18px;
  background: var(--border);
  border-radius: 4px;
  display: flex;
  overflow: hidden;
  opacity: var(--bar-opacity);
}
.stacked-segment {
  height: 100%;
  background: var(--accent);
  transition: width var(--transition);
}
.stacked-value {
  width: 32px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-primary);
  text-align: right;
  flex: none;
}

/* 3. 环形图 */
.doughnut-card {
  min-width: 300px;
}
.doughnut-chart {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.doughnut-svg {
  width: 120px;
  height: 120px;
  flex: none;
}
.doughnut-center {
  font-size: 18px;
  font-weight: 700;
  fill: var(--text-primary);
}
.doughnut-unit {
  font-size: 10px;
  font-weight: 400;
  fill: var(--text-secondary);
}
.doughnut-legend {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  max-height: 150px;
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}
.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
}
.legend-label {
  flex: 1;
  min-width: 0;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.legend-value {
  margin-left: auto;
  color: var(--text-primary);
  white-space: nowrap;
}

/* 下方矩阵表格 */
.matrix-table-wrap {
  flex: 1;
  overflow: auto;
  padding: var(--space-4) var(--pad-content) var(--space-6);
  min-width: 0;
}
.matrix-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: var(--fs-body);
  background: var(--surface);
  border: 1px solid var(--border);
}
.matrix-table th,
.matrix-table td {
  border: 1px solid var(--border);
  padding: var(--space-3) var(--space-2);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.matrix-table th {
  background: var(--bg);
  font-weight: 600;
  color: var(--text-primary);
}
.row-header {
  text-align: left;
  width: 180px;
  max-width: 180px;
}
.corner {
  text-align: left;
  width: 180px;
  max-width: 180px;
}
.heat-cell {
  cursor: pointer;
  font-weight: 600;
  transition: background var(--transition), color var(--transition), opacity var(--transition);
}
.heat-cell:hover {
  opacity: 0.85;
}
.heat-0 {
  background: var(--bg);
  color: var(--text-secondary);
  font-weight: 400;
  cursor: default;
}
.heat-1 {
  background: var(--surface);
  color: var(--text-primary);
}
.heat-2 {
  background: var(--border);
  color: var(--text-primary);
}
.heat-3 {
  background: var(--text-secondary);
  color: var(--bg);
}
.heat-4 {
  background: var(--text-primary);
  color: var(--bg);
}
.subtotal-head {
  color: var(--text-secondary);
  font-size: var(--fs-meta);
}
.subtotal-cell {
  background: var(--bg);
  color: var(--text-primary);
  font-weight: 600;
}
.grand-total {
  background: var(--border);
  color: var(--text-primary);
  font-weight: 700;
}

.cell-drawer {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  display: flex;
  justify-content: flex-end;
  z-index: 60;
}
.drawer-fade-enter-active,
.drawer-fade-leave-active {
  transition: opacity var(--transition);
}
.drawer-fade-enter-active .cell-panel,
.drawer-fade-leave-active .cell-panel {
  transition: transform var(--transition);
  will-change: transform;
}
.drawer-fade-enter-from,
.drawer-fade-leave-to {
  opacity: 0;
}
.drawer-fade-enter-from .cell-panel,
.drawer-fade-leave-to .cell-panel {
  transform: translateX(24px);
}
.cell-panel {
  width: 420px;
  max-width: 90vw;
  height: 100%;
  background: var(--surface);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}
.cell-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}
.cell-head h4 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 600;
}
.cell-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
}
.cell-empty {
  padding: 40px 0;
  text-align: center;
  color: var(--text-secondary);
}
.btn.icon {
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  border-radius: var(--radius-control);
  padding: 2px 10px;
  font-size: 18px;
  cursor: pointer;
}

@media (max-width: 1100px) {
  .charts-area {
    grid-template-columns: 1fr;
  }
}
</style>
