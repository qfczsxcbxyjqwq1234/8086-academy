# 8086 Academy 0.6.2 正确性修复报告

2026-12-02 · Windows x64

本次从 Astra 的 0.6.1 源码快照建立独立开发副本。版本号在前端、Rust、Tauri 配置和锁文件中更新为 0.6.2。Windows 可执行文件的 FileVersion 和 ProductVersion 也为 0.6.2。以下路径相对于交付源码包根目录。

| 项目 | 0.6.1 的实际表现 | 0.6.2 修复与涉及文件 |
|---|---|---|
| REP 执行位置 | 映像末尾的 REP MOVSB 在 CX=3 时只复制一个字节就报告完成；后续迭代可能标到下一源码行 | 以 MartyPC 的重复状态维护指令起点和逻辑指令 ID。每次原生步记录迭代号和是否继续，下一源码行与结束判定只在核心退出重复时推进。真实 IP 仍作为寄存器显示。零计数记录为零次完成。自动运行及电路播放只在新指令边界检查该行的断点；汇编单步保留一轮迭代，以便暂停观察。日志标示迭代及完成状态。见 `src-tauri/src/workbench.rs`、`src/workbench/{types.ts,Workspace.tsx,timeline.ts}` |
| BYTE PTR / WORD PTR | 合法的指令已经汇编装载，listing 却将前两个词中的宽度声明符当成数据定义 | 在 JWasm 原始 listing 的指令行内解析标签、定义指令和 PTR 操作数的位置。保留原机器码、地址与源码行映射，明确的数据定义仍会阻止执行。见 `src-tauri/src/assembler.rs` |
| 字节与字 I/O | 奇端口 IN 的 AL 收到 FFh，访问值却为 00h；字 OUT 已改变 8255A 低字节锁存器，但事件汇总为未接入 | 保留原始核心周期样本。在访问归一化中按核心约定读取标量 IN 结果，为每个有效字节附上端口、D7–D0 或 D15–D8、数值、设备和响应结果。对齐字仍为一个总线周期，奇地址字保留两个周期及其顺序。原生先执行 I/O、再返回状态，故停止信息明确区分未接入、外设拒绝、核心板外端口和部分提交，已提交的 CPU/设备变化照常返回。时序页、访问记录和粒子使用相同事件。见 `workbench.rs`、vendored `bus/io.rs`、`src/workbench/{types.ts,StatePanels.tsx,bus.ts,BoardPanel.tsx}` |
| 8288 最大模式写时序 | 普通 MWTC# 沿用提前写的 T2 下降沿。波形、引脚状态和粒子可能各自推导 | 共用分相位命令定义。AMWC#/AIOWC# 从 T2 生效，MWTC#/IOWC# 到 T3 才生效。SRAM WE# 实接 U20.9，提前写 U20.8 留空。T2 仍可展示 CPU 到 8286 的写数据，T3 才沿选中的 SRAM 写入路径传播。PPI 的 CS# 在 T4 保留锁存地址与 I/O 资格成立的条件。见 `src/workbench/{bus.ts,BoardPanel.tsx}`、`src/circuit/propagation.ts`；实线端点由测试复核。[Intel 8086 图 231455-16](https://www.lo-tech.co.uk/downloads/manuals/intel/8086-datasheet.pdf#page=23) · [Intel 8288 引脚图](https://www.ndr-nkc.de/download/datenbl/i8288.pdf#page=1) |
| 板型与回放游标 | 最大板切独立时序页变为最小模式，一条正在回放的记录可能从 T1 跳到 T3 | 当前硬件配置、Entry、访问索引和阶段由 Workspace 管理。独立页和联合页读取同一个推导帧，切页不改变执行或暂停状态。回放显示本步执行前状态，提交后刷新 CPU、RAM 和外设；浏览历史时明确标示历史寄存器、实时内存/栈/外设。暂停结算已经送到核心的那一步；只读取内存的在途回放跳拍可取消。切板重新编译并初始化，重置回到本次装载初始状态。见 `src/workbench/{Workspace.tsx,timeline.ts,BoardPanel.tsx,StatePanels.tsx,HardwareLab.tsx}` |
| 文件保存 | 旧实现直接覆盖目标，写失败可能留下不完整文件 | 在同目录独占创建暂存文件，完整写入并刷盘，然后用 Windows 同卷替换提交；替换失败清理暂存文件。原生测试验证新建、替换和目标占用。见 `src-tauri/src/local_files.rs` |
| JWasm 子进程 | 继承父环境，输出先全文读入再判断大小，发布版包含开发资源查找回退 | 清空继承环境，显式传递系统根目录和任务临时目录，关闭标准输入。Windows Job Object 限一个进程及 128 MiB 进程提交内存，保留 4 秒限时，监视输出并在读取时硬限制日志、listing 和映像大小。发布版只从资源或同目录取 JWasm。组任务并不等于文件系统沙箱，剩余边界见对应报告。见 `assembler.rs`、`workbench.rs`、`src-tauri/Cargo.toml` |
| RAM 与帧生成 | 每步先复制 1 MiB；查看一帧时先生成该条记录全部帧 | 通过 vendored 总线的常规 RAM 写入路径记录真实旧值和新值。回放反向应用有序写入记录；逐周期对不上时保留写入记录并避免杜撰该周期的旧值。处理器、ROM 与 MMIO 原有执行路径保留。普通查看只计算选中阶段，重放再生成需要的阶段，直接共享给所有视图。见 `workbench.rs`、vendored `bus/{mod.rs,memory.rs}`、`src/workbench/{timeline.ts,Workspace.tsx}` |

新增测试为 `src-tauri/src/phase62_tests.rs`、`tests/phase62-timing.test.ts` 和 `tests/phase62-check.mjs`，另在文件服务及汇编服务模块增加两项测试。变更后的 vendored 行为记录在 `third-party/martypc/ACADEMY_PATCH.md`。本次继续使用原有四区域工作台、逐脚网表和课程/本地存储键。实际通过项、重跑记录与性能数据见 [回归结果](PHASE62_REGRESSION_RESULTS.md)。部署和安全边界见 [剩余问题](PHASE62_REMAINING_ISSUES.md)。
