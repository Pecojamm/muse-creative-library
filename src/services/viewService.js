/**
 * viewService —— 已存视图持久化门面
 *
 * 职责：把 View 模型的序列化/反序列化封装起来，store 只需调用语义方法。
 * 当前底层走 storageService（IndexedDB），未来可无缝切换云端。
 */
import storage from './storageService.js'
import { createView } from '../models/View.js'

export async function getAllViews() {
  const rows = await storage.getAllViews()
  return rows.map((r) => createView(r))
}

export async function saveView(viewLike) {
  const view = createView(viewLike)
  await storage.saveView(view)
  return view
}

export async function deleteView(id) {
  return storage.deleteView(id)
}
