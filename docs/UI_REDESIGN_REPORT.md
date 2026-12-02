# 8086 Academy 0.6.2 橙白桌面版

本版以 0.6.2 发布源码 ZIP 为基线，SHA-256 为 `a2581166f068a94cc313cfe56ca4a1314b6942dc50bcd1eaa41472a4db0d225d`。在独立源码目录实施，保留产品版本 0.6.2、Tauri 应用标识和已有用户档案键。交付文件名带 Orange，便于区分两套构建。

## 实际变化

| 区域 | 本次实现 |
|---|---|
| 主窗口 | 带图标的侧栏、当前页面面包屑、本地状态与统一 Windows 图标。进入调试后侧栏缩窄，给编辑器和电路腾出空间 |
| 学习首页 | 新的双栏课程封面和本地处理器插图。进度数据排成一行。没有学习记录时直接列出真实入门知识点和已有实验；有记录后恢复最近学习与实验入口 |
| 课程中心与阅读页 | 章节轨道、搜索框、进度、知识点行和阅读栏采用白底层次。原页、实验、随堂练习、笔记及收藏仍使用已有课程对象与持久化接口 |
| 联合调试 | 程序工具栏加入与导航一致的图标；Monaco 浅色主题区分指令、寄存器、字面量、注释、已执行行、下一行及断点 |
| 状态观察 | CPU 按寄存器用途分组。变化寄存器短暂闪亮后保留差异，写入单元格带橙色下划线。日志并列显示读写、预取、迭代完成或 I/O 异常，再从原有访问记录核查具体通道 |
| 电路与硬件 | 点阵画布、器件外框、网络和粒子适配浅底。DIP 保留深色材质与高对比编号。配置窗口把当前实验板、器件数和网络数置于待选配置上方，键盘可用 Escape 关闭 |
| 交互细节 | 统一焦点、选中、悬停、禁用、表单、状态、滚动条和弹窗遮罩。保留断点、拖动、分隔线、折叠、放大、全屏与布局恢复 |

首页插图为随包的 AI 生成产品视觉。电路画布、封装和波形继续由实际板型、网表、事件和回放阶段驱动。没有新增 npm 依赖。新增日志展示以 memo 复用同一事件的渲染，寄存器反馈使用 CSS 动画。性能部分做了生产构建和交互回归，本轮未建立性能提升百分比。

## 修改文件清单

路径相对源码根目录。源代码包也含下列新增报告和两个可复跑的 Windows 视觉场景。

| 分类 | 文件 |
|---|---|
| 窗口与品牌 | `index.html`、`src/main.tsx`、`src-tauri/icons/icon.ico` |
| 新增设计系统和资源 | `src/ui/tokens.css`、`src/ui/studio.css`、`src/ui/Icon.tsx`、`src/ui/brand.svg`、`src/ui/processor.jpg` |
| 课程与外壳 | `src/learning/LearningApp.tsx`、`src/learning/learning.css` |
| 编辑器与工作台 | `src/AssemblyEditor.tsx`、`src/workbench/Workspace.tsx`、`src/workbench/StatePanels.tsx`、`src/workbench/workspace.css`、`src/workbench/joint.css` |
| 电路呈现 | `src/circuit/CircuitCanvas.tsx`、`src/circuit/Inspector.tsx`、`src/circuit/workbench.css`、`src/circuit/propagation.ts`（图例颜色）、`src/workbench/BoardPanel.tsx`、`src/workbench/SignalControls.tsx`、`src/workbench/HardwareLab.tsx` |
| 新增测试 | `tests/ui-gallery.mjs`、`tests/ui-presentation.mjs` |
| 文档 | `README.md`、`docs/UI_REDESIGN_REPORT.md`、`docs/DESIGN_SYSTEM.md`、`docs/UI_REGRESSION_REPORT.md` |

## 验收与交付

联合调试的读改写验收中，程序执行到第六步，地址 10030h 的内存从 5Ah 变为 5Bh，日志记录 MEMW，电路标出写入路径。最终 Windows 版通过 8 组原有桌面场景、视觉状态与尺寸专项，同时生成八组前后对照。详见 [实测回归](UI_REGRESSION_REPORT.md) 与 [设计系统](DESIGN_SYSTEM.md)。

交付目录中的 `UI_COMPARISON.html` 可离线浏览对照图，也可解压 `UI_SCREENSHOTS.zip` 后打开其中的同名文件。便携 ZIP 含主程序、JWasm 和许可说明；解压后运行 academy8086.exe。已安装 WebView2 的机器可以离线运行。安装包未签名，原页定位仍需本机 PowerPoint、受控课件与私有索引。
