# Muse 最初版本 · 开发起点说明

这是 Muse 创意素材库的**最初版本**源码存档，作为项目版本历史的起点上传。

- **最初开发日期：2026-07-20**（源码文件最早时间戳）
- **第一版源码存档：2026-07-21**（`muse-current.zip`，本仓库最初版本即由此提取）
- **版本号**：0.1.0（阶段1：数据层与配置）
- **制作者**：PecoXu
- **技术栈**：Vue 3 + Vite + Pinia + IndexedDB（纯前端，无后端服务）

## 本版包含

- Schema 驱动的数据底座：`src/config/filterSchema.js`（5 维度 18 字段），筛选栏、素材护照、入库问卷三处 UI 全部动态生成
- 极简黑白灰设计系统：`src/config/designTokens.js`
- 数据层与筛选服务：`src/services/db.js`、`filterService.js`、`storageService.js`
- 画廊视图与入库向导雏形、数据层自动验证 `src/verify`

## 本版尚无

Electron 桌面打包、AI 自动打标、抖音/B 站链接解析、本地视频入库、备份迁移等均为后续版本迭代加入。

---

Muse 是一款本地优先的桌面创意素材库，帮助游戏营销与内容创作者收集、理解和整理视频灵感。素材与标签数据保存在本机，让每一份创意都能被快速找到。

Muse is a local-first desktop library that helps game marketers and content creators collect, understand, and organize video inspiration. Your assets and tags stay on your computer, so every idea remains organized and easy to find.
