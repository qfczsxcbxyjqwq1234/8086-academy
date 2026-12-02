# 8086 Academy 0.6.1 技术交接

核对日期为 2026-12-01，面向在新对话中接手的 GPT-6.2 Astra。项目是 Windows x64 本地教学应用，连接可编辑的 8086 汇编、CPU 和内存观察、板级电路模型与课程。此次工作以当前源码、发布产物和重新执行的现有测试为依据。

## 源码基线

| 项目 | 实际观察 |
| --- | --- |
| 版本 | package.json、Rust Cargo.toml、tauri.conf.json 均为 0.6.1 |
| Git 分支与提交 | 当前 Academy 目录及其上级无可用 Git 仓库。四项 Git 查询均报告目录不属于仓库，无法给出分支、HEAD 或可信的提交号 |
| 暂存、未提交、未跟踪 | 无 Git 索引可比对，状态未知。以文件哈希比对现存发布源码确定可移交范围 |
| 发布源码一致性 | 审计前 364 个发布映射文件逐字节一致，改动、缺失和额外源码文件均为 0。比对排除构建缓存和发布包独有的证据及 JWasm 上游归档 |
| 审计写入 | 项目内新增本组六份 Markdown。独立证据与源码快照放在与项目同级的 work 和 outputs |
| EasyCPU 与 MartyPC | EasyCPU 是同级独立仓库，main / ac8c4ba82dbfda9457b2c946bfdebe5e4cfe3c62。内置 MartyPC 上游提交为 05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44，两者均不能用作 Academy 的提交号 |
| 发布源码锚点 | outputs/phase61/8086-Academy-Phase61-Source.zip，SHA-256 为 ecf7a1f42786bca2250cacd1f27c88ca17729010383fe785baabc22a38fc3427 |
| 可执行文件锚点 | 本次 Windows 测试来自原 0.6.1 便携包，主程序 SHA-256 为 660f5cbac969ee77d43d0c7a8f02cc4021b69ee2d3d83d22599fd3fe1aeeae15。现存 NSIS 发布包与 target 下的安装包一致 |

交接包位于同级 outputs/astra-handoff。源码主体保留原发布的相对路径、锁文件、可重跑的测试、MartyPC 源和补丁、JWasm 资源及许可证，并附本组文档及上游 JWasm 源码归档。以旁附清单验证内容。测试和日志区分本次证据和历史文档。取得原 Academy Git 元数据或可信标签后，才能建立提交级出处。

## 从研究到 0.6.1

| 阶段 | 目标、决策与实际交付 | 关键入口和当时验证 | 留下的范围 |
| --- | --- | --- | --- |
| 第一阶段，约 0.1 | 研究 EasyCPU 的汇编、CPU、调试和外设分工。建立课件顺序、页码溯源、Web/Tauri 与双图形视图的方向 | 同级 outputs/PROJECT_AUDIT.md 与独立 EasyCPU。历史记载 36 项上游测试通过。未找到独立的 0.1.0 Academy 发布包 | EasyCPU 课程语义差距促成重新选型 |
| 0.2.0 | 比较 EasyCPU、MartyPC、PCjs、8086tiny 等。固定 MartyPC Intel8086 模式，先验证课程状态和总线观测。Windows Tauri、Monaco、SVG 与本地课节形成技术原型 | [选型](EMULATOR_COMPARISON.md) · [指令计划](INSTRUCTION_TEST_PLAN.md) · [桌面验证](DESKTOP_VALIDATION.md)。历史 60 个状态用例和 6 个汇编拒绝用例分开统计 | 通用汇编装载、可持续执行会话和完整板级联动在后续实现 |
| 0.3.0 | 建立第一张最小模式多芯片图。11 器件、74 单信号电气网络。按引脚追踪、展开总线和独立几何布局，区分奇偶 SRAM | [板级设计](MEMORY_READ_LAB.md)，src/circuit 和 src-tauri/src/memory_lab.rs。历史 Windows 见偶地址 10030h 读 5Ah、奇地址 10031h 读 A5h，后续仍有固定读实验回归 | 聚焦预置 MOV AL,[BX] 与教学时序 |
| 0.4.0 | 用 JWasm 2.21 接入 MASM 风格 Flat/MZ 装载，加入持久 MartyPC 会话、编辑器、断点、状态、真实 RAM/栈与 LPT。建立课件代码库 | [工作台设计](PROGRAMMABLE_WORKBENCH.md)，src/workbench、src-tauri/src/{assembler,workbench}.rs、tests/phase4-check.mjs。历史验证默认读改写、修改源码、编译诊断及课件回源 | 557 个候选中 48 项当时实跑。DOS/BIOS、动态源码映射和复杂程序范围受限 |
| 0.5.0 | 建成学习首页、课程中心、复习中心和本地学习档案。在十份 1,132 页索引上发布第一章 15 节、82 页映射、30 道自查题、11 个实验入口和 3 道原生判分题 | [学习体验](LEARNING_EXPERIENCE.md) · [0.5 验收](PHASE5_ACCEPTANCE.md)，src/learning、tests/phase5-check.mjs。历史 3 道汇编题共 9 组真值输入 | 其余章以导读和页索引为主 |
| 0.6.0 | 第二章 20 节、121 页映射、40 道自查题、9 个实验入口和 1 道原生判分题。推出四区域工作台及汇编/电路两种单步 | [课程覆盖](FULL_COURSE_COVERAGE.md) · [0.6 验收](PHASE6_ACCEPTANCE.md)，chapter-two.json、Workspace.tsx、timeline.ts、tests/{phase6,joint}-check.mjs。历史包含 DS/ES 例题、奇地址字和学习档案兼容 | 此时 49 条实跑、43 条依赖环境、465 条待核验。教材第 55 页题目正文待取得 |
| 0.6.1 | 同网表路由的方向粒子、T1–T4 执行记录重放、四种可保存布局、独立最大模式板模型与 8255A 字节外设。课程数据沿用 0.6 | [硬件与工作台](PHASE61_HARDWARE_WORKBENCH.md) · [原验收](PHASE61_ACCEPTANCE.md)，src/circuit/{profiles,propagation}.ts、SignalMotion.tsx、src-tauri/src/ppi.rs。当前复测详见独立测试记录 | 最大模式仍是单主控教学时序，8255A 握手模式、8253、组合板与安装升级矩阵留待后续 |

## 接手时先建立的边界

- 真实执行由 Intel8086 模式的 MartyPC 完成。寄存器、标志、RAM/栈、实际映射 I/O 和记录到的核心周期是模拟器的可观察数据。SVG 引脚值、板级 T1–T4、传播和 CPU 内部路径是按事件生成的教学显示。
- 标准台和联合台共享同一实际 CPU 会话。一次原生指令是原子的，电路逐拍浏览由前端遮住结果再提交。历史可看而没有原生逆执行。切换板型重新装载当前程序。
- 最小、最大与 8255A 三套板的电气拓扑可分别实例化。最大模式的 8288 沿板级模型解释，不作为原生设备单独运行。8255A 的 Mode 0/BSR 通过原生总线注册的设备处理，LED 是端口逻辑示意。
- 老师的资料仍为本地资料。公开仓库或对外发布前要单独审查课程摘录与代码授权，完整 PPT、私有全文索引和学习档案按单独授权传递。

## 阅读顺序与补件

| 用途 | 文档 |
| --- | --- |
| 从源码到 Windows 验证 | [快速接手](HANDOFF_QUICK_START.md) |
| IPC、执行、课程与 SVG 调用图 | [架构图](ARCHITECTURE_MAP.md) |
| 每项能力的实际边界 | [功能状态](PHASE61_TECHNICAL_STATUS.md) |
| Astra 的 P0/P1/P2 审查清单 | [技术债务](TECHNICAL_DEBT.md) |
| 本次实测计数、失败及历史区别 | [测试状态](TEST_STATUS.md) |

Astra 首先需要完整源码快照及校验清单。Windows 实机复现还需要原便携包或本地构建环境。只有在核验课程原页或扩展剩余章节时，才需要在用户控制下访问 ACADEMY_COURSE_DIR 指向的课件目录、私有 PPT-index.local.json 和本机 PowerPoint。真正的 Academy Git 提交历史需要另外交接。
