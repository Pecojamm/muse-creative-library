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
import { filterItems, countOptions, summarize } from '../services/filterService.js'
import { filterSchema } from '../config/filterSchema.js'

export const useLibraryStore = defineStore('library', {
  state: () => ({
    items: [], // 全量素材
    collections: {}, // { collectionName: [选项...] }
    criteria: {}, // { dimKey: { fieldKey: [值...] } }
    loading: false,
    ready: false
  }),

  getters: {
    // 当前筛选结果（交集查询，实时派生）
    filtered(state) {
      return filterItems(state.items, state.criteria)
    },
    // 结果摘要：{ total, usedConditions }（§1.4-A）
    summary(state) {
      return summarize(filterItems(state.items, state.criteria), state.criteria)
    },
    // 每个字段的选项计数（§1.4-A 数量角标）。
    // 联动计数：对某字段计数时，排除该字段自身的已选条件，用其余条件过滤后的集合计数，
    // 从而准确"预判点下去有多少结果"。
    counts(state) {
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
      await storage.ensureInitialized()
      await this.reload()
      this.ready = true
      this.loading = false
    },

    async reload() {
      this.items = await storage.getAllItems()
      this.collections = await storage.getAllCollections()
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

    /** 移除单个面包屑条件 */
    removeCriterion(dimKey, fieldKey, value) {
      this.toggleCriterion(dimKey, fieldKey, value, true)
    },

    clearAll() {
      this.criteria = {}
    },

    /** 保存（新建/更新）一条素材，落库后刷新（§5 入库 / §1.6 护照编辑保存共用） */
    async saveItem(itemLike) {
      const saved = await storage.saveItem(itemLike)
      await this.reload()
      return saved
    },

    /** 删除一条素材 */
    async removeItem(id) {
      await storage.deleteItem(id)
      await this.reload()
    },

    /** 向某 collection 追加新选项（§5 +新增选项：当场加、永久可用），并刷新本地选项 */
    async addOptionTo(collectionName, value) {
      const options = await storage.addOption(collectionName, value)
      this.collections = { ...this.collections, [collectionName]: options }
      return options
    },

    /** 阶段2 演示用：补齐到至少 target 条素材（幂等：已够则跳过） */
    async seedIfEmpty(seedItems) {
      const all = await storage.getAllItems()
      if (all.length >= seedItems.length) return
      // 清掉旧的少量遗留，避免与演示数据结构/数量混淆
      for (const it of all) await storage.deleteItem(it.id)
      for (const s of seedItems) await storage.saveItem(s)
      await this.reload()
    }
  }
})

export default useLibraryStore
