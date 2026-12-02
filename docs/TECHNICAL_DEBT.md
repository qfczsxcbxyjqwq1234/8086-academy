# 8086 Academy 0.6.1 技术债务与 Astra 审查顺序

此次为只读检查。下列条目区分已观察事实、源码推断和仍需测量的风险，未对执行逻辑或硬件定义作修复。

## 优先审查的五个问题

| 优先级 | 问题、证据与建议验证 |
| --- | --- |
| P0 · Intel8086 语义和总线事件 | 原生 step 之后才检查未配置设备和部分 PPI 错误。界面停止时可已有真实 CPU/总线变化。周期提取需要 T3，并将观察窗口归于某条指令。已有隔离、奇地址字与基础状态测试。建议用精确寄存器/标志真值、fetch/data 分类以及坏端口前后状态验证字宽 I/O、段边界、REP、复杂栈和 IVT 行为。核对补丁与固定上游差异。 [执行与事件](../src-tauri/src/workbench.rs) · [核心补丁](../third-party/martypc/ACADEMY_PATCH.md) |
| P0 · 当前板型、引脚和波形的一致性 | 最大模式联合波形按 profile 显示，标准工作台的独立「总线时序」调用 BusPanel 时未传 profile/circuit。BusPanel 依赖默认最小板、硬编码最小模式信号和标题。PPI 独立台的波形也沿默认板路径。静态调用链可确认，现有 E2E 重点在联合台，建议先在最大板读写后切至此标签复现，再核对 Intel 8086/8288 及 8255A 参考和 ERC 覆盖。 [Workspace.tsx](../src/workbench/Workspace.tsx#L618) · [BoardPanel.tsx](../src/workbench/BoardPanel.tsx#L72) · [硬件来源](PHASE61_HARDWARE_WORKBENCH.md) |
| P0 · 本地文件和第三方子进程 | JWasm 受输入大小、任务目录、4 秒时限和汇编入口筛查约束，仍以当前用户账户启动，安全边界需专项审查。输出在读取后再做大小校验。Win32 保存直接写目标，不具备原子替换。PowerPoint 子进程等待无显式上限，课件定位实测经历一次超时、一次成功，原因尚未确认。审查二进制来源、临时目录、受控输出读和 IPC 参数限额，以及 COM 时限与本地资料的权限和迁移。没有对输入做攻击验证。 [汇编器](../src-tauri/src/assembler.rs) · [本地文件命令](../src-tauri/src/local_files.rs) |
| P1 · 真实状态、回放与 Rust/React 合约 | 原生一步先提交，全工具工作台随后可冻结 before、浏览 T1–T4 再展示 after。原生 Probe、当前历史 Entry、选中事件、回放记录和时钟在 Workspace 管理。优先做暂停/复位/换板/切历史等组合竞态的文档化契约，检查内存窗口来源和恢复路径，防止 UI 同时把历史寄存器与实时内存呈现为单一历史状态。 [Workspace.tsx](../src/workbench/Workspace.tsx) · [timeline.ts](../src/workbench/timeline.ts) |
| P1 · 性能与硬件扩展 | 每条指令复制整个 1 MiB 初始 RAM 来找写前内容，前端选中访问会生成整条事件的四阶段，再选单帧。SVG 拖动会重算相关布局和路由，静止时动画由 WebView2 时钟执行。Profile 拓扑、译码和 native 设备路由横跨 Rust 与 TS。先按纯 CPU、奇地址访问、总线展开拖动和长运行建立指标，再比较轻量写记录、事件缓存、板型统一契约与扩展外设方案。现阶段无 CPU/内存剖析数据。 [原生执行热点](../src-tauri/src/workbench.rs#L196) · [工作台帧选择](../src/workbench/Workspace.tsx#L151) · [画布](../src/circuit/CircuitCanvas.tsx) · [硬件配置](../src/circuit/profiles.ts) |

## 其他已知范围与债务

| 优先级 | 范围 | 真实状态与待验证事项 |
| --- | --- | --- |
| P1 | 8086 板级保真 | 核心禁用等待状态，板级时序限制在 T1–T4，真实 READY/Tw 仅有独立教学示意。最大模式没有原生 8288、仲裁和 DMA，不能用视觉波形验证这些行为。1 MiB 原生内存与 64 KiB 板上 SRAM 窗口有意处于不同层级，需保留“地址不在此板”场景 |
| P1 | 8255A 和可扩展硬件 | Mode 0 已端到端验证，BSR 有代码而无专门的真实断言。Mode 1/2、8253、组合板、任意硬件配置编辑器待实现。板型切换与装载、I/O 端口覆写、重叠解析需要共用契约。静态推荐是启发式源码扫描，不能代替原生观察或控制流分析 |
| P1 | 课程数据与学习兼容 | 现有 0.5 学习键兼容过程已测。题目 ID 由 lesson ID 和其在全量题数组中的索引生成，经重排会错绑持久记录。导入、破损存储及跨机迁移需覆盖。前两章已正式建设，后八章、465 候选和缺失的教材题文留待逐项核验 |
| P2 | 组件复杂度与重复 | Workspace 同时承担会话、存储、硬件、布局与回放并渲染双视图。BoardPanel 和特殊固定实验有并行呈现逻辑。早期通用 EmulatorAdapter 的测试不替代当前 Tauri 直连的 IPC 测试。抽离模块前先固定语义并保留现有回归 |
| P2 | 打包与第三方维护 | 前端构建输出主 JS 4,423.54 kB（gzip 1,092.59 kB）并警告分块。这是尺寸观察，未测启动时延。Rust 有 vendored 两项未用导入与 binrw 0.14.1 未来不兼容警告。检查双锁、补丁重基、JWasm 发布源码和第三方声明。安装包未签名，安装向导/升级/跨机尚无本次证据 |
| P2 | 回归与可重复交接 | 当前没有 Academy Git 元数据；现有发布源码以完整文件哈希比对。默认 npm 只命名两套测试，汇总和桌面场景需显式运行。Playwright、私有全文、原 PPT 与 Office 需另提供。建议固定可自动化的发布来源、环境矩阵与最小公开测试夹具 |

[P0/P1 关联架构](ARCHITECTURE_MAP.md) · [独立测试记录](TEST_STATUS.md) · [功能状态](PHASE61_TECHNICAL_STATUS.md)
