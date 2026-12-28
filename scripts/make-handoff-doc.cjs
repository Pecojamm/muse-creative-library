const fs = require('fs')
const path = require('path')
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, BorderStyle, WidthType, ShadingType,
  LevelFormat
} = require('docx')

const border = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' }
const borders = { top: border, bottom: border, left: border, right: border }

function cell(text, opts = {}) {
  const children = [new Paragraph({
    spacing: { before: 0, after: 0 },
    children: [new TextRun({ text, bold: opts.bold, size: 21, font: 'Arial' })]
  })]
  return new TableCell({
    borders,
    shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    width: { size: opts.width || 4500, type: WidthType.DXA },
    children
  })
}

function headRow(cols) {
  return new TableRow({
    children: cols.map((c) => cell(c.label, { bold: true, fill: 'EAEAEA', width: c.width }))
  })
}

function dataRow(cells) {
  return new TableRow({
    children: cells.map((c, i) => cell(c.label, { width: c.width }))
  })
}

function h1(text) {
  return new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text, bold: true, size: 32, font: 'Arial' })] })
}
function h2(text) {
  return new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text, bold: true, size: 28, font: 'Arial' })] })
}
function p(text, opts = {}) {
  return new Paragraph({ spacing: { before: 80, after: 80 }, children: [new TextRun({ text, size: 22, font: 'Arial', ...opts })] })
}
function bullet(text) {
  return new Paragraph({
    numbering: { reference: 'bullets', level: 0 },
    spacing: { before: 40, after: 40 },
    children: [new TextRun({ text, size: 22, font: 'Arial' })]
  })
}
function code(text) {
  return new Paragraph({
    spacing: { before: 60, after: 60 },
    shading: { fill: 'F5F5F5', type: ShadingType.CLEAR },
    children: [new TextRun({ text, font: 'Consolas', size: 18 })]
  })
}

const doc = new Document({
  styles: {
    default: { document: { run: { font: 'Arial', size: 22 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 32, bold: true, font: 'Arial' }, paragraph: { spacing: { before: 240, after: 160 }, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 28, bold: true, font: 'Arial' }, paragraph: { spacing: { before: 200, after: 120 }, outlineLevel: 1 } }
    ]
  },
  numbering: {
    config: [{
      reference: 'bullets',
      levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }]
    }]
  },
  sections: [{
    properties: {
      page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } }
    },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [new TextRun({ text: 'Muse 创意灵感素材库', bold: true, size: 40, font: 'Arial' })]
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 400 },
        children: [new TextRun({ text: '阶段交接与继续开发指南', size: 28, font: 'Arial', color: '666666' })]
      }),
      p('文档用途：记录 Muse 项目已完成阶段、设计红线、文件结构和常用开发指令，方便在新 With 会话中快速接手。', { italic: true }),
      p('当前日期：2026-07-21'),
      p('项目路径：G:/WithProject'),

      h1('一、项目概述'),
      p('Muse 是一个面向广告/创意团队的灵感素材库，支持按 5 个业务维度对素材进行分类、筛选、入库、视图切换和批量管理。'),
      bullet('目标用户：创意、策划、投放团队'),
      bullet('核心能力：瀑布流浏览、多维筛选、Schema 驱动字段、问卷式入库、视图切换、批量管理'),
      bullet('技术栈：Vue 3 + Vite + Pinia + IndexedDB'),

      h1('二、开发红线（务必遵守）'),
      h2('1. Schema 驱动'),
      bullet('所有 UI 字段必须通过 src/config/filterSchema.js 描述，禁止写死维度键名'),
      bullet('新增字段只需改 filterSchema + initialCollections，UI 自动出现在筛选栏/护照/入库向导三处'),
      h2('2. 黑白灰设计'),
      bullet('组件本体只允许黑白灰，维度色点、选中态、主按钮可用 accent'),
      bullet('不要在卡片/面板大面积使用彩色背景'),
      h2('3. 分层清晰'),
      bullet('视图组件（views/、components/）只负责展示'),
      bullet('业务逻辑在 stores/libraryStore.js'),
      bullet('数据持久化通过 services/storageService.js'),

      h1('三、阶段进度'),
      new Table({
        width: { size: 9360, type: WidthType.DXA },
        columnWidths: [1200, 4200, 3960],
        rows: [
          headRow([{ label: '阶段', width: 1200 }, { label: '内容', width: 4200 }, { label: '状态', width: 3960 }]),
          dataRow([{ label: '阶段 1', width: 1200 }, { label: '地基：数据结构、验证脚本、本地存储、种子数据', width: 4200 }, { label: '已完成', width: 3960 }]),
          dataRow([{ label: '阶段 2', width: 1200 }, { label: '浏览与筛选：瀑布流、5 维度筛选栏、面包屑、计数联动、空态', width: 4200 }, { label: '已完成', width: 3960 }]),
          dataRow([{ label: '阶段 3', width: 1200 }, { label: '单条管理：素材护照（编辑保存）、问卷式入库向导、新增选项', width: 4200 }, { label: '已完成', width: 3960 }]),
          dataRow([{ label: '阶段 4', width: 1200 }, { label: '视图与快速调取：聚焦/看板/矩阵、命令面板 Ctrl+K、已存视图、批量管理', width: 4200 }, { label: '已完成', width: 3960 }])
        ]
      }),
      p('下一阶段建议（阶段 5）可围绕导入导出、拖拽排序、快捷键完善、云端同步等方向展开。'),

      h1('四、文件结构'),
      code('src/\n├── App.vue                    # 应用根组件，挂载命令面板/视图切换/批量工具\n├── components/\n│   ├── AddWizard.vue          # 问卷式入库向导\n│   ├── BatchToolbar.vue       # 批量操作栏\n│   ├── BoardView.vue          # 看板视图\n│   ├── CommandPalette.vue     # Ctrl+K 命令面板\n│   ├── FieldEditor.vue        # Schema 字段通用编辑控件\n│   ├── FilterSidebar.vue      # 5 维度筛选栏\n│   ├── FocusView.vue          # 单条聚焦视图\n│   ├── ItemCard.vue           # 瀑布流卡片\n│   ├── ItemPassport.vue       # 素材护照弹层\n│   ├── MasonryGrid.vue        # 瀑布流布局\n│   ├── MatrixView.vue         # 矩阵视图\n│   ├── SavedViews.vue         # 已存视图\n│   └── ViewSwitcher.vue       # 视图切换按钮\n├── config/\n│   ├── filterSchema.js        # Schema 配置（维度/字段/控件/选项集合）\n│   └── seedData.js            # 早期验证数据\n├── models/\n│   ├── Item.js                # 素材数据模型\n│   └── View.js                # 已存视图模型\n├── services/\n│   ├── filterService.js       # 筛选/计数/摘要逻辑\n│   ├── storageService.js      # IndexedDB 持久化\n│   └── viewService.js         # 视图持久化门面\n├── stores/\n│   └── libraryStore.js        # Pinia 状态中心\n├── views/\n│   └── GalleryView.vue        # 画廊主视图\n├── style.css                  # 全局变量与基础样式\n└── main.js                    # 入口'),

      h1('五、关键配置说明'),
      h2('filterSchema.js'),
      p('每个 dimension 包含：key、label、color、fields。字段对象包含 key、label、widget（chips/keyvalue/textarea 等）、collection、multi。'),
      h2('storageService.js'),
      p('IndexedDB 表：items、collections、views。提供 saveItem/deleteItem/getAllItems、addOption、saveView/deleteView 等方法。'),
      h2('libraryStore.js'),
      p('核心 state：items、collections、criteria、currentView、boardField、matrixRows/matrixCols、views、batchMode、selectedIds。'),

      h1('六、常用命令'),
      code('cd G:/WithProject'),
      code('npm install          # 首次或依赖变动后'),
      code('npm run dev          # 启动开发服务器，默认端口 10902'),
      code('npm run validate     # 运行数据层验证脚本'),
      p('注意：npm 脚本在 Windows PowerShell 执行策略较严时，使用 npm.cmd 运行。'),

      h1('七、继续开发提示'),
      bullet('每次新增功能前先确认是否已有同主题 memory，避免重复决策'),
      bullet('新增维度字段请同步更新 filterSchema.js 与 initialCollections（如需要）'),
      bullet('视图切换、命令面板、已存视图已实现，扩展新视图建议参考 BoardView/MatrixView 模式'),
      bullet('批量管理使用 Set 存储选中 ID，注意在切换视图/清空筛选后是否清空选中态'),
      bullet('图片占位策略：当前使用 public/ 下 3 张 80x80 PNG，未来替换为真实素材服务时统一改 cover 解析逻辑'),

      h1('八、已知注意事项'),
      bullet('原种子数据使用 picsum.photos 外部大图，已统一替换为本地小占位图'),
      bullet('App.vue 内置迁移逻辑：检测到旧大图路径会自动清空 IndexedDB 并重灌新种子'),
      bullet('命令面板 Ctrl+K 在 Windows 可能与浏览器默认快捷键冲突，已做 preventDefault'),
      bullet('Vite 预览端口固定 10902，启动前确认端口未被占用'),

      h1('九、快捷预览'),
      p('当前阶段 4 预览地址：'),
      p('https://aa4a44c4-10902p-devc.preview.with.woa.com/'),
      p('本地开发地址：'),
      p('http://localhost:10902/')
    ]
  }]
})

const out = path.resolve(__dirname, '../docs/Muse-Handoff-Guide.docx')
fs.mkdirSync(path.dirname(out), { recursive: true })
Packer.toBuffer(doc).then((buffer) => {
  fs.writeFileSync(out, buffer)
  console.log('handoff doc created:', out)
})
