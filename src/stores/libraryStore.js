/**
 * libraryStore —— 集中状态管理（Pinia）
 *
 * 职责：持有全量素材、动态选项集合、当前筛选条件；派生出筛选结果与计数。
 * 红线呼应：
 *  - 筛选/计数一律复用 /services/filterService，不在此新增数据逻辑（§1.5 视图只改呈现）。
 *  - 完全按 [维度key,字段key] 操作 criteria，不写死任何维度。
 *  - 读写素材/选项一律走 storageService，不直接碰 IndexedDB。
 */

import { defineStore } from 'pinia'
import storage from '../services/storageService.js'
import * as viewService from '../services/viewService.js'
import { filterItems, countOptions, summarize, searchItems } from '../services/filterService.js'
import { filterSchema, flattenFields } from '../config/filterSchema.js'
import customSchemaService from '../services/customSchemaService.js'
import { getSetting } from '../services/settingsService.js'
import { createView } from '../models/View.js'

// Schema 中所有"多选标签"字段，用于加载时把历史遗留的单值归一化为数组。
// 动态计算：自定义分类 merge 进 Schema 后也要被覆盖到，不能在模块加载时固化。
function multiChipFields() {
  return flattenFields(filterSchema).filter((f) => f.widget === 'chips' && f.multi)
}

/**
 * 多选化兼容：历史上 game/side 等字段以单值（字符串）存储，
 * Schema 改为 multi:true 后，编辑器按数组渲染，单值会显示为未选中。
 * 加载时统一包成数组（仅内存层归一化，下次保存时自然落库为新形态）。
 */
function normalizeMultiValues(item) {
  if (!item?.attributes) return item
  let changed = false
  multiChipFields().forEach((f) => {
    const dim = item.attributes[f.dimensionKey]
    const v = dim?.[f.key]
    if (v != null && v !== '' && !Array.isArray(v)) {
      dim[f.key] = [v]
      changed = true
    }
  })
  return changed ? JSON.parse(JSON.stringify(item)) : item
}

export const useLibraryStore = defineStore('library', {
  state: () => ({
    items: [], // 全量素材
    collections: {}, // { collectionName: [选项...] }
    defaultTags: {}, // 默认标签配置：{ "dimKey.fieldKey": "标签值" }，新建素材时自动预填
    criteria: {}, // { dimKey: { fieldKey: [值...] } }
    searchQuery: '', // 关键词搜索（跨视图共享）
    views: [], // 已存视图（阶段4）
    activeViewId: null, // 当前激活的已存视图 id
    currentView: 'gallery', // gallery | focus | board | matrix（阶段4）
    boardField: null, // 看板分组字段 key：dimKey.fieldKey
    matrixRows: null, // 矩阵行字段 key
    matrixCols: null, // 矩阵列字段 key
    galleryZoom: 100, // 首屏前预取，避免画廊挂载后改列宽
    loading: false,
    ready: false,
    // Schema 版本号：自定义分类（一级/二级）增删或改色后 +1，驱动正在打开的视图重取 Schema
    schemaVersion: 0,
    // 阶段4：批量管理
    batchMode: false,
    selectedIds: new Set(),
    // 跨视图共享的素材护照
    activePassportItem: null
  }),

  getters: {
    // 当前筛选结果：先按维度条件筛选，再按关键词搜索
    filtered(state) {
      const byCriteria = filterItems(state.items, state.criteria)
      return searchItems(byCriteria, state.searchQuery)
    },
    // 结果摘要：{ total, usedConditions }（§1.4-A）
    summary(state) {
      return summarize(filterItems(state.items, state.criteria), state.criteria)
    },
    // 每个字段的选项计数（§1.4-A 数量角标）。
    // 联动计数：对某字段计数时，排除该字段自身的已选条件，用其余条件过滤后的集合计数，
    // 从而准确"预判点下去有多少结果"。
    counts(state) {
      void state.schemaVersion // 分类体系变更后重算（filterSchema 非响应式，靠版本号建立依赖）
      const result = {}
      filterSchema.dimensions.forEach((dim) => {
        dim.fields.forEach((field) => {
          const others = {}
          Object.entries(state.criteria).forEach(([dk, fields]) => {
            Object.entries(fields || {}).forEach(([fk, values]) => {
              if (dk === dim.key && fk === field.key) return // 排除自身
              if (!others[dk]) others[dk] = {}
              others[dk][fk] = values
            })
          })
          const base = filterItems(state.items, others)
          result[`${dim.key}.${field.key}`] = countOptions(base, dim.key, field.key)
        })
      })
      return result
    },
    // 已选条件展开为面包屑数组：[{ dimKey, fieldKey, value, dimColor, fieldLabel }]
    activeChips(state) {
      void state.schemaVersion // 维度颜色/分类变更后重算
      const chips = []
      const dimColorMap = {}
      filterSchema.dimensions.forEach((d) => (dimColorMap[d.key] = d.color))
      Object.entries(state.criteria).forEach(([dimKey, fields]) => {
        Object.entries(fields || {}).forEach(([fieldKey, values]) => {
          ;(values || []).forEach((value) => {
            chips.push({ dimKey, fieldKey, value, dimColor: dimColorMap[dimKey] })
          })
        })
      })
      return chips
    }
  },

  actions: {
    async init() {
      this.loading = true
      // 先把用户自定义分类合并进 Schema，再做存储初始化——
      // 这样自定义字段的 collection 也会被 ensureInitialized 一并建记录。
      await customSchemaService.refreshSchema()
      await storage.ensureInitialized()
      const [, views, galleryZoom] = await Promise.all([
        this.reload(),
        viewService.getAllViews(),
        getSetting('galleryZoom', 100)
      ])
      this.views = views
      const savedZoom = Number(galleryZoom)
      this.galleryZoom = Number.isFinite(savedZoom) ? savedZoom : 100
      this.ready = true
      this.loading = false
    },

    async reload() {
      const [items, collections, defaultTags] = await Promise.all([
        storage.getAllItems(),
        storage.getAllCollections(),
        storage.getDefaultTags()
      ])
      this.items = items.map(normalizeMultiValues)
      this.collections = collections
      this.defaultTags = defaultTags
    },

    /** 每次 AI 打标前重新遍历最新分类与标签；不读取全量素材，避免增加明显等待。 */
    async refreshTaggingContext() {
      await customSchemaService.refreshSchema()
      this.collections = await storage.getAllCollections()
      this.schemaVersion++
      return { schema: filterSchema, collections: this.collections }
    },

    // 读取某 collection 的选项（筛选栏 chips 选项来源之一）
    optionsOf(collectionName) {
      return this.collections[collectionName] || []
    },

    /** 切换某字段某个值的选中态（多选 push/remove；单选替换） */
    toggleCriterion(dimKey, fieldKey, value, multi = true) {
      if (!this.criteria[dimKey]) this.criteria[dimKey] = {}
      const cur = this.criteria[dimKey][fieldKey] || []
      const exists = cur.includes(value)

      let next
      if (multi) {
        next = exists ? cur.filter((v) => v !== value) : [...cur, value]
      } else {
        next = exists ? [] : [value]
      }

      if (next.length === 0) {
        delete this.criteria[dimKey][fieldKey]
        if (Object.keys(this.criteria[dimKey]).length === 0) delete this.criteria[dimKey]
      } else {
        this.criteria[dimKey][fieldKey] = next
      }
    },

    isSelected(dimKey, fieldKey, value) {
      return !!this.criteria[dimKey]?.[fieldKey]?.includes(value)
    },

    /** 一键清空某个维度（类别）下的所有选中条件，不影响其它类别 */
    clearDimension(dimKey) {
      if (this.criteria[dimKey]) delete this.criteria[dimKey]
    },

    /** 移除单个面包屑条件 */
    removeCriterion(dimKey, fieldKey, value) {
      this.toggleCriterion(dimKey, fieldKey, value, true)
    },

    clearAll() {
      this.criteria = {}
      this.activeViewId = null
    },

    setSearchQuery(query) {
      this.searchQuery = query
    },

    clearSearch() {
      this.searchQuery = ''
    },

    /** 保存（新建/更新）一条素材，落库后本地增量更新（避免每次保存都全量重查，提升响应速度） */
    async saveItem(itemLike) {
      const saved = await storage.saveItem(itemLike)
      const idx = this.items.findIndex((it) => it.id === saved.id)
      if (idx >= 0) {
        this.items.splice(idx, 1, saved)
      } else {
        this.items.push(saved)
      }
      return saved
    },

    /** 删除一条素材（本地增量移除，避免全量重查） */
    async removeItem(id) {
      await storage.deleteItem(id)
      this.items = this.items.filter((it) => it.id !== id)
    },

    openPassport(item) {
      this.activePassportItem = item
    },
    closePassport() {
      this.activePassportItem = null
    },

    /** 向某 collection 追加新选项（§5 +新增选项：当场加、永久可用），并刷新本地选项 */
    async addOptionTo(collectionName, value) {
      const options = await storage.addOption(collectionName, value)
      this.collections = { ...this.collections, [collectionName]: options }
      return options
    },

    /* ------------------------------ 阶段4：视图 ------------------------------ */

    setView(viewType) {
      this.currentView = viewType
    },

    async saveCurrentView(name) {
      const view = createView({
        name,
        viewType: this.currentView,
        criteria: this.criteria,
        boardField: this.boardField,
        matrixRows: this.matrixRows,
        matrixCols: this.matrixCols
      })
      const saved = await viewService.saveView(view)
      this.views.push(saved)
      this.activeViewId = saved.id
      return saved
    },

    async loadView(view) {
      this.currentView = view.viewType || 'gallery'
      this.criteria = view.criteria ? JSON.parse(JSON.stringify(view.criteria)) : {}
      this.boardField = view.boardField || null
      this.matrixRows = view.matrixRows || null
      this.matrixCols = view.matrixCols || null
      this.activeViewId = view.id || null
    },

    async deleteViewById(id) {
      await viewService.deleteView(id)
      this.views = this.views.filter((v) => v.id !== id)
      if (this.activeViewId === id) this.activeViewId = null
    },

    /* ------------------------------ 阶段4：批量管理 ------------------------------ */

    toggleSelection(id) {
      if (this.selectedIds.has(id)) this.selectedIds.delete(id)
      else this.selectedIds.add(id)
    },

    isBatchSelected(id) {
      return this.selectedIds.has(id)
    },

    clearSelection() {
      this.selectedIds.clear()
    },

    async batchSetField(dimKey, fieldKey, value, action = 'append') {
      const fieldDef = filterSchema.dimensions
        .find((d) => d.key === dimKey)
        ?.fields.find((f) => f.key === fieldKey)
      if (!fieldDef) return

      for (const id of this.selectedIds) {
        const item = this.items.find((it) => it.id === id)
        if (!item) continue
        const cloned = JSON.parse(JSON.stringify(item))
        if (!cloned.attributes[dimKey]) cloned.attributes[dimKey] = {}
        const cur = cloned.attributes[dimKey][fieldKey]
        const isArr = Array.isArray(cur)

        if (action === 'clear') {
          delete cloned.attributes[dimKey][fieldKey]
          if (Object.keys(cloned.attributes[dimKey]).length === 0) {
            delete cloned.attributes[dimKey]
          }
        } else if (action === 'remove') {
          if (isArr) {
            cloned.attributes[dimKey][fieldKey] = cur.filter((v) => v !== value)
          } else if (cur === value) {
            delete cloned.attributes[dimKey][fieldKey]
            if (Object.keys(cloned.attributes[dimKey]).length === 0) {
              delete cloned.attributes[dimKey]
            }
          }
        } else if (action === 'replace') {
          cloned.attributes[dimKey][fieldKey] = fieldDef.multi ? [value] : value
        } else {
          // append
          if (fieldDef.multi) {
            const arr = isArr ? [...cur] : cur != null && cur !== '' ? [cur] : []
            if (!arr.includes(value)) arr.push(value)
            cloned.attributes[dimKey][fieldKey] = arr
          } else {
            cloned.attributes[dimKey][fieldKey] = value
          }
        }
        await storage.saveItem(cloned)
      }
      await this.reload()
    },

    async batchDelete() {
      for (const id of this.selectedIds) {
        await storage.deleteItem(id)
      }
      this.selectedIds.clear()
      await this.reload()
    },

    /* ------------------------------ 标签管理 ------------------------------ */

    /** 读取某字段当前指定的默认标签（无则返回 null） */
    defaultOf(dimKey, fieldKey) {
      return this.defaultTags[`${dimKey}.${fieldKey}`] || null
    },

    /**
     * 指定/取消某字段的默认标签。
     * @param {string|null} value 标签值；传 null 表示"不指定默认标签"
     */
    async setDefaultTag(dimKey, fieldKey, value) {
      const key = `${dimKey}.${fieldKey}`
      const next = { ...this.defaultTags }
      if (value == null || value === '') {
        delete next[key]
      } else {
        next[key] = value
      }
      this.defaultTags = await storage.setDefaultTags(next)
    },

    /** 内部用：重命名/合并/删除标签后同步修正默认标签配置，避免悬空引用 */
    async syncDefaultTag(dimKey, fieldKey, oldValue, newValue) {
      const key = `${dimKey}.${fieldKey}`
      if (this.defaultTags[key] !== oldValue) return
      const next = { ...this.defaultTags }
      if (newValue == null) delete next[key]
      else next[key] = newValue
      this.defaultTags = await storage.setDefaultTags(next)
    },

    /**
     * 重命名某字段下的一个标签值：
     *  - 更新 collection 中选项名
     *  - 同步更新所有素材中该字段对应的标签值
     */
    async renameTag(dimKey, fieldKey, collectionName, oldValue, newValue) {
      const options = await storage.getCollection(collectionName)
      const nextOptions = options.map((v) => (v === oldValue ? newValue : v))
      await storage.setCollection(collectionName, nextOptions)

      for (const item of this.items) {
        const raw = item.attributes?.[dimKey]?.[fieldKey]
        let changed = false
        let nextValue = raw
        if (Array.isArray(raw)) {
          nextValue = raw.map((v) => (v === oldValue ? newValue : v))
          changed = JSON.stringify(nextValue) !== JSON.stringify(raw)
        } else if (raw === oldValue) {
          nextValue = newValue
          changed = true
        }
        if (changed) {
          const cloned = JSON.parse(JSON.stringify(item))
          if (!cloned.attributes[dimKey]) cloned.attributes[dimKey] = {}
          cloned.attributes[dimKey][fieldKey] = nextValue
          await storage.saveItem(cloned)
        }
      }
      await this.reload()
      await this.syncDefaultTag(dimKey, fieldKey, oldValue, newValue)
    },

    /**
     * 合并某字段下的一个标签到另一个标签：
     *  - 从 collection 中移除旧标签
     *  - 将所有素材中的旧标签值替换为目标标签值
     */
    async mergeTag(dimKey, fieldKey, collectionName, oldValue, targetValue) {
      const options = await storage.getCollection(collectionName)
      if (!options.includes(targetValue)) {
        options.push(targetValue)
      }
      const nextOptions = options.filter((v) => v !== oldValue)
      await storage.setCollection(collectionName, nextOptions)

      for (const item of this.items) {
        const raw = item.attributes?.[dimKey]?.[fieldKey]
        let changed = false
        let nextValue = raw
        if (Array.isArray(raw)) {
          nextValue = raw
            .filter((v) => v !== oldValue)
          if (raw.includes(oldValue) && !nextValue.includes(targetValue)) {
            nextValue.push(targetValue)
          }
          changed = JSON.stringify(nextValue) !== JSON.stringify(raw)
        } else if (raw === oldValue) {
          nextValue = targetValue
          changed = true
        }
        if (changed) {
          const cloned = JSON.parse(JSON.stringify(item))
          if (!cloned.attributes[dimKey]) cloned.attributes[dimKey] = {}
          cloned.attributes[dimKey][fieldKey] = nextValue
          await storage.saveItem(cloned)
        }
      }
      await this.reload()
      await this.syncDefaultTag(dimKey, fieldKey, oldValue, targetValue)
    },

    /**
     * 删除某字段下的一个标签：
     *  - 从 collection 中移除该选项
     *  - 从所有素材的对应字段中移除该标签值
     */
    async deleteTag(dimKey, fieldKey, collectionName, value) {
      const options = await storage.getCollection(collectionName)
      const nextOptions = options.filter((v) => v !== value)
      await storage.setCollection(collectionName, nextOptions)

      for (const item of this.items) {
        const raw = item.attributes?.[dimKey]?.[fieldKey]
        let changed = false
        let nextValue = raw
        if (Array.isArray(raw)) {
          nextValue = raw.filter((v) => v !== value)
          changed = nextValue.length !== raw.length
        } else if (raw === value) {
          nextValue = null
          changed = true
        }
        if (changed) {
          const cloned = JSON.parse(JSON.stringify(item))
          if (!cloned.attributes[dimKey]) cloned.attributes[dimKey] = {}
          cloned.attributes[dimKey][fieldKey] = nextValue
          await storage.saveItem(cloned)
        }
      }
      await this.reload()
      await this.syncDefaultTag(dimKey, fieldKey, value, null)
    },

    /* --------------------------- 自定义分类（一级/二级） --------------------------- */

    /** 新增一级分类（维度），label + 颜色 */
    async addDimensionCategory(label, color) {
      await customSchemaService.addDimension(label, color)
      this.schemaVersion++
      await this.reload()
    },

    /** 在指定一级分类下新增二级分类 */
    async addFieldCategory(dimKey, label) {
      await customSchemaService.addField(dimKey, label)
      this.schemaVersion++
      await this.reload()
    },

    /** 修改一级分类的标签颜色 */
    async setDimensionColor(dimKey, color) {
      await customSchemaService.setDimensionColor(dimKey, color)
      this.schemaVersion++
    },

    /**
     * 上移/下移一级分类：Schema 顺序即筛选栏 / 入库问卷 / 护照的统一顺序。
     * @param {string} dimKey 目标维度 key
     * @param {-1|1} direction -1 上移，1 下移
     */
    async moveDimension(dimKey, direction) {
      const keys = filterSchema.dimensions.map((d) => d.key)
      const idx = keys.indexOf(dimKey)
      const target = idx + direction
      if (idx < 0 || target < 0 || target >= keys.length) return
      ;[keys[idx], keys[target]] = [keys[target], keys[idx]]
      await customSchemaService.setDimensionOrder(keys)
      this.schemaVersion++
    },

    /** 内部用：删除字段分类后清理素材数据 / collection / 默认标签 / 筛选条件引用 */
    async purgeFieldData(dimKey, field) {
      const fieldKey = field.key
      // 筛选条件残留清理：避免按已不存在的字段继续过滤
      if (this.criteria[dimKey]?.[fieldKey]) {
        const next = { ...this.criteria, [dimKey]: { ...this.criteria[dimKey] } }
        delete next[dimKey][fieldKey]
        if (Object.keys(next[dimKey]).length === 0) delete next[dimKey]
        this.criteria = next
      }
      for (const item of this.items) {
        const dimAttrs = item.attributes?.[dimKey]
        if (dimAttrs && fieldKey in dimAttrs) {
          const cloned = JSON.parse(JSON.stringify(item))
          delete cloned.attributes[dimKey][fieldKey]
          if (Object.keys(cloned.attributes[dimKey]).length === 0) {
            delete cloned.attributes[dimKey]
          }
          await storage.saveItem(cloned)
        }
      }
      if (field.collection) {
        await storage.deleteCollection(field.collection)
      }
      const tagKey = `${dimKey}.${fieldKey}`
      if (this.defaultTags[tagKey] != null) {
        const next = { ...this.defaultTags }
        delete next[tagKey]
        this.defaultTags = await storage.setDefaultTags(next)
      }
    },

    /** 删除一个二级分类（仅自定义）：连带清理所有素材上已打的该字段值 */
    async removeFieldCategory(dimKey, fieldKey) {
      const field = await customSchemaService.removeField(dimKey, fieldKey)
      await this.purgeFieldData(dimKey, field)
      this.schemaVersion++
      await this.reload()
    },

    /** 删除一个一级分类（仅自定义维度）：连带清理其下所有二级分类的数据 */
    async removeDimensionCategory(dimKey) {
      const dim = await customSchemaService.removeDimension(dimKey)
      for (const field of dim.fields || []) {
        await this.purgeFieldData(dimKey, field)
      }
      this.schemaVersion++
      await this.reload()
    }
  }
})

export default useLibraryStore
