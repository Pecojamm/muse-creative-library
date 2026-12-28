/**
 * View —— 已存视图模型（阶段4）
 *
 * 视图中只保存：
 *   - 当前激活视图类型
 *   - 当前筛选条件 criteria
 *   - 看板/矩阵的字段配置
 * 不保存素材列表本身，因为列表会随数据更新而变。
 */

export function createView(overrides = {}) {
  return {
    id: overrides.id || cryptoId(),
    name: overrides.name || '未命名视图',
    viewType: overrides.viewType || 'gallery',
    criteria: structuredClone(overrides.criteria || {}),
    boardField: overrides.boardField || null,
    matrixRows: overrides.matrixRows || null,
    matrixCols: overrides.matrixCols || null,
    createdAt: overrides.createdAt || Date.now(),
    updatedAt: Date.now()
  }
}

function cryptoId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}
