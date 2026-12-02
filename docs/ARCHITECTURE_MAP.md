# 8086 Academy 0.6.1 架构图

## 应用入口与运行链

~~~mermaid
flowchart LR
  Main["src/main.tsx · React"] --> Learning["LearningApp · 课程、复习、实验导航"]
  Learning --> Workspace["Workspace · Monaco、布局、回放"]
  Learning --> Review["Review · 真值判分"]
  Workspace --> Bridge["bridge.ts · Tauri invoke"]
  Bridge --> Tauri["main.rs · 挂载命令"]
  Review --> Tauri
  Tauri --> Worker["Workbench · 单线程会话"]
  Worker --> JWasm["assembler.rs · 原生子进程"]
  JWasm --> Image["Flat/MZ Image + SourcePoint"]
  Image --> Marty["Bench · MartyPC Intel8086"]
  Marty --> PPI["ppi.rs · 8255A 字节端口"]
  Marty --> IPC["Build / Probe / Step / Entry / Access"]
  IPC --> Workspace
  Workspace --> Timeline["timeline.ts · 真实记录 + 教学阶段"]
  Timeline --> SVG["BoardPanel · 当前网表、线路和粒子"]
  Tauri --> Files["local_files.rs · Windows 保存与课件回源"]
~~~

| 层 | 关键文件与责任 |
| --- | --- |
| 入口、路由与原生 IPC | [main.tsx](../src/main.tsx) 启动 LearningApp。 [LearningApp.tsx](../src/learning/LearningApp.tsx) 管理首页、课程、复习和实验入口，交接 ExperimentTarget 给工作台。 [main.rs](../src-tauri/src/main.rs) 注册 execute_memory_read、bench_compile、bench_step、bench_probe、bench_reset、grade_course_program、save_source、open_course_page、local_course_transcript |
| 前端桥和 DTO | [bridge.ts](../src/workbench/bridge.ts) 提供输入与返回的薄 invoke 层。 [types.ts](../src/workbench/types.ts) 对应 Rust Setup、Probe、Build、Step、Entry、Access。进程内队列与回放细节不通过通用适配器暴露。 [emulator](../src/emulator/) 的早期接口和内存适配器有独立单测 |
| 编辑与实际执行 | [AssemblyEditor.tsx](../src/AssemblyEditor.tsx) 配置 Monaco、汇编语法、编辑器标记和装饰。 [Workspace.tsx](../src/workbench/Workspace.tsx) 管理源码、源行断点、编译诊断、运行与暂停、内存地址、历史、当前板及工作区视图。 [StatePanels.tsx](../src/workbench/StatePanels.tsx) 展示寄存器、FLAGS、RAM、栈与访问 |
| 原生会话 | [workbench.rs](../src-tauri/src/workbench.rs) 的 Workbench::start 启动一个线程，持有 Option&lt;Bench&gt;，对 std MPSC 的 Compile/Step/Probe/Reset 串行处理，以 Tokio oneshot 回复 Result。前端用 runId、busyRef 和停止条件控制执行循环。命令、汇编、CPU 状态错误映射为原生结果或诊断；没有原生后台连续运行命令。原生判分、文件操作在各自阻塞任务中执行 |
| 本地原件、保存与导入 | [local_files.rs](../src-tauri/src/local_files.rs) 中源文件保存通过 Win32 对话框和用户选定位置，课件回源用 PowerShell/PowerPoint COM 只读打开。限定 PPT 基名、目录和正页号。私有全文索引可从 EXE 同目录读取，或由 [Sources.tsx](../src/learning/Sources.tsx) 本地导入。文件、服务缺失与系统错误回传到 UI |

## JWasm 从文本到加载

[assembler.rs](../src-tauri/src/assembler.rs) 在独立临时任务目录写 source.asm，调用固定随包的 JWasm 2.21。入口依据源码模式整理 .8086、Flat 的 ORG/END 或 MZ，调用 -bin/-mz 与 8086 目标参数，输出 source.img 和 source.lst。输入文本上限 96,000 字节、6,000 行，外部子进程等待上限 4 秒。解析行诊断并减去自动补入的行。汇编失败保留诊断，临时任务目录由所有者析构清理。

- Flat 使用 listing 的起始地址或 0100h。MZ 校验头部和大小，按实际装载段施加重定位，设置 CS:IP、SS:SP。映像限 FF00h 字节，不提供加载 DOS 的运行环境。
- listing 通过偏移、固定列和源文本匹配组成 SourcePoint，附源码行和数据指示标志。落入数据、跳出已装载范围、缺少中断向量等条件可在执行前停止。宏展开、非线性代码与重定位的源行匹配需单独验收。
- 编辑器新建、用户选取文件、保存到指定路径与本地项目是独立入口。桥只传源码和初始化值，由后端复核上限与地址。 [汇编器实现](../src-tauri/src/assembler.rs) · [工作台装载与检查](../src-tauri/src/workbench.rs)

## MartyPC 与执行事件

Bench::new 用 CpuBuilder 固定 Intel8086，并初始化实际 1 MiB 总线、装载映像、寄存器与 RAM 种子。寄存器种子可设置 DS/ES 等，保护加载器的 CS 和已装载区。前端编译成功后持有原生 Probe。执行一次走 cpu.step(false) 与 step_finish，得到前后寄存器、FLAGS、内存窗口和实际 SS:SP 附近的栈。probe 读取 256 字节窗口与 12 个栈字。布置依赖初始条件的实验时，应明确区分 Setup、原文与运行后的 Probe。

Entry 含序号、前后寄存器、反汇编、机器码、listing 源码行和多个 Access。access_records 从核心 T1–T4 周期观测提炼访问、核心数据值、段、A0、BHE、访问前后内存字节和 recorded 原始窗口。支持区分指令预取、读写、端口读写，奇地址字可拆为两笔。原始 tick、状态、读写命令和地址是软件模拟核输出。边界和周期字段来自 [核心补丁说明](../third-party/martypc/ACADEMY_PATCH.md) · [Rust 访问提取](../src-tauri/src/workbench.rs)。

- I/O 实际连接可选原生 LPT 或 8255A。8255A 字节口设备用共享状态读写 Mode 0/BSR。缺设备或未实现端口行为由工作台停止并给状态，已完成的原生事件仍在记录中。
- 固定读实验保留独立原生场景与开箱证明。课程判分为每个用例创建独立 Bench，比较寄存器和目标内存；结果不会替换正在编辑的工作台会话。 [固定读实验](../src-tauri/src/memory_lab.rs) · [8255A 行为](../src-tauri/src/ppi.rs)

## 联合调试的两种单步

| 操作 | 原生与呈现 |
| --- | --- |
| 汇编单步或运行 | Workspace.executeOne 发送一步 IPC，更新 Entry、Probe、源行与历史。run 根据下一源行断点与令牌暂停，单次循环上限 2,000 条 |
| 电路单步 | 原生先完整执行，再由 prepareReplay 冻结 before 和 after，按每笔访问展开 T1、T2、T3、T4。阶段/周期单步更新游标，显示原指令和指令前寄存器。所有阶段结束后提交真实 after |
| 内存与栈 | 回放用记录的写差异还原指令前内存窗口，后方栈来自 before。结束时状态、日志和内存回到真实 after。历史选择属于浏览，内存窗口仍需看取值语境 |
| 模型来源 | TimelineEvent 区分 MartyPC 与教学时序模型，保留 observed 核心数据供对照。默认过滤 BIU 取指，勾选预取时可看。寄存器内部操作的示意路径来自指令分类，不强制显示外部 RAM |
| 状态变化 | 换板重新编译装载并清历史。Reset 以原会话的 Image/Setup 重新初始化。动画时钟与模拟器执行时钟独立；暂停一次在途 IPC 不会撤销已执行指令 |

更多边界详见 [Workspace](../src/workbench/Workspace.tsx) · [回放与事件](../src/workbench/timeline.ts) · [板级桥](../src/workbench/bus.ts)。

## 电路库、网络与 SVG

- [model.ts](../src/circuit/model.ts) 定义 Circuit、器件、引脚、单信号网络、终端、总线分组和来源，建立索引及 ERC。 [parts.ts](../src/circuit/parts.ts) 存器件资料。 [board.ts](../src/circuit/board.ts) 定义最小模式、地址译码、双 SRAM 和 A0/BHE 校验。
- [profiles.ts](../src/circuit/profiles.ts) 通过独立构建函数实例化三套图。最大模式基于共享部件构建独立连接端点，MN/MX# 接低，S2/S1/S0 输入 8288，ALE、MRDC#、MWTC# 等输出进入相关网络，8288 DEN 经 HCT04 改极性后进 8286。最小模式使用 CPU 对应输出。扩展 8255A 有 HCT688 和端口、选通端点。最大模式真实拓扑与实际原生 CPU 数据是两层，现时以单主控板级教学展示。
- [layout.ts](../src/circuit/layout.ts) 与 [interaction.ts](../src/circuit/interaction.ts) 负责几何与交互。 [CircuitCanvas.tsx](../src/circuit/CircuitCanvas.tsx) 读取网表、坐标、活动集合，按 plot 路径绘制组件、引脚、总线束和位线。移动器件修改布局，原端点身份不变。 [PackageView.tsx](../src/circuit/PackageView.tsx) 渲染 DIP， [Inspector.tsx](../src/circuit/Inspector.tsx) 用索引解析对端和网络。
- [experiment.ts](../src/circuit/experiment.ts) 与 [bus.ts](../src/workbench/bus.ts) 从一次 Access 生成教学阶段、选通、方向和目标。 [propagation.ts](../src/circuit/propagation.ts) 为当前网表活动网络确定源、目的端与顺序，重用同一 routeSpine。绘制粒子用 [SignalMotion.tsx](../src/circuit/SignalMotion.tsx) 的 SVG animateMotion。源端变动时重新路由，动画帧走 WebView2 时钟而无 React 帧循环。正常、慢、快与暂停只改变视觉；单帧推进 1/12 秒，重播置零。支持简化、关闭及系统减少动态效果。脉冲图例区分地址、控制、读、写、I/O 和内部活动。当前为数字逻辑传播教学。

## 布局、硬件和本地持久化

| 本地键 | 管理和数据 |
| --- | --- |
| academy8086.learning.v1 | [progress.ts](../src/learning/progress.ts)，阅读位置、已学、收藏、笔记、测验、近期活动 |
| academy8086.local-transcript.v1 | [Sources.tsx](../src/learning/Sources.tsx)，用户导入的全文索引 |
| academy8086.workbench.projects.v1 | Workspace，项目名和程序源码。初始化条件不随本地项目条目持久化 |
| academy8086.joint-layout.v1 | Workspace + [IdeLayout.tsx](../src/workbench/IdeLayout.tsx)，学习、编程、电路观察、调试，各自尺寸和折叠。旧版比例迁移。分隔线可拖或键盘操作，横向、纵向均有边界。内存、栈、访问记录共享区域，最大化后可回原布局 |
| academy8086.memory-board.layout.v1 | [BoardPanel.tsx](../src/workbench/BoardPanel.tsx)，板布图。按板 ID 区分扩展布局 |
| academy8086.hardware.v1 | [HardwareLab.tsx](../src/workbench/HardwareLab.tsx)，已激活与已存板。静态分析扫描源文的指令、显式或简单 DX 常量的端口，以及可能访存、中断；动态记录补充实际端口。板需用户确认，8255A 基址、名称和 PB 输入可改。无任意器件组合编辑器 |

## 课程架构与真实范围

[content/index.ts](../src/learning/content/index.ts) 聚合 outline、按物理页排序的 page-index、两章知识点 JSON、experiments、quizzes 和 assignments。知识点以稳定 lesson ID 引用章节、页区间、图页、实验 ID 和库条目 ID。实验可触发汇编、CPU、板、引脚或联合调试。 [course-library.json](../src/workbench/course-library.json) 保存已整理的本地原代码引用与核验状态。一键运行仅开放给匹配的实跑条目，未核片段保留出处与限制。

| 范围 | 当前数据 |
| --- | --- |
| 第一章《微型计算机概述》 | 15 节，82 个物理页映射，30 道自查题，11 个实验入口，3 道原生汇编题 |
| 第二章《8086 微处理器及其系统结构》 | 20 节，121 个物理页映射，40 道自查题，9 个实验入口，1 道原生汇编题。教材 55 页题干仍待原件 |
| 第三至第十章 | 章节导读、完整原页索引、部分代码库和已知例题；完整独立知识课、实验及题库未按前两章标准交付 |
| 课程库总数 | 十课件 1,132 页。557 个代码候选，49 实跑、43 依赖 DOS/BIOS 等环境、465 待核验。私有全文、原图、原件及学习记录在受控本地存储 |

可用 [覆盖地图](FULL_COURSE_COVERAGE.md) · [数据结构](CONTENT_SCHEMA.md) · [课程数据测试](../tests/learning-content.test.mjs) 继续建课。
