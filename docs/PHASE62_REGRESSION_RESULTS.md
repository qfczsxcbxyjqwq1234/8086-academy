# 8086 Academy 0.6.2 回归与 Windows 实测

2026-12-02 · Windows x64，Intel Core i5-10400，WebView2 158.0.4370.45，Node 24.21.0。Rust 按锁文件离线构建。桌面通过 Playwright Core 驱动真实 release WebView2，应用使用隔离的用户数据目录，调试限回环。课程原件走本机 Office。

## 验证结果

| 项目 | 结果 |
|---|---|
| 0.6.1 原生反例 | 在 0.6.1 快照上先运行 4 个新增测试，全部按预期失败，分别命中 REP 结束、REP 源码行、PTR 分类和奇端口 I/O 值。旧程序中也能看到最大板切到独立波形后的模式差异 |
| 0.6.2 Rust | **16/16**。原有 8 项及 8 项新增覆盖，目录入口缺少环境输入时会提前返回。另以明确的候选文件重跑该入口，ch2-31-1 和 ch2-31-2 均 passed |
| 前端与课程数据 | **15/15**。原 13 项及 2 条新增时序/传播测试。覆盖 T2 普通写未生效、提前写生效但无连线、T3 选中 SRAM 粒子、PPI 低字节和 CS# 独立资格 |
| 生产构建 | TypeScript 检查、Vite 生产构建及 Tauri Windows x64 release 成功。保留已有主块尺寸、vendored 未用导入与 binrw 未来不兼容警告 |
| Windows | **8 个场景通过**，详情见下表。验证的是用于便携包的 EXE，产品版本与文件版本均为 0.6.2 |
| NSIS | Windows x64 安装包成功构建，Authenticode 为 NotSigned。主程序经过桌面用例，未实跑安装向导或升级 |

## 新增用例

- **REP。** CX=0/1/3、映像末尾、紧邻的两条 REP、重新设 CX 后重复及后续 INC/HLT。逐步比较 CX、SI、DI、写入字节、源码行和程序结束状态。Windows 从 REP 所在行断点继续，在第 1 次迭代后点击暂停，CX 保持为 2，继续复制到 CX=0 才命中下一源码行的断点。
- **PTR。** MOV BYTE PTR [BX],5Ah、MOV AL,BYTE PTR [BX]、MOV WORD PTR [BX],1234h 和 MOV DX,WORD PTR [BX]。包含 DB、DW、无空格的代码标签、跳过嵌入数据及实际跳入数据的拒绝路径。断言原机器码、映射行号、寄存器和 10030h/10031h 的实际字节。
- **I/O。** 有/无外设的奇偶端口、字节 IN/OUT、对齐字 IN/OUT、跨奇地址拆分的字 OUT、8255A 明确拒绝模式字。比较逻辑值、有效数据通道、结果分类、AX、IP 和真实设备锁存。Windows 独立页显示 0300h 低通道响应、0301h 高通道未接入。
- **回放与硬件。** Windows 以最大板执行带 PTR 的写入，联合 T1 切至独立页保持 T1 和 MWTC#/AMWC#，切回验证 T2/T3 激活与 SRAM 数据粒子、提交前后 RAM 的 5Ah/5Bh、重置及切回最小板。原有联合回归继续检查分隔线、预取、栈、只读快照和旧线路。
- **原子保存、子进程与 RAM。** Windows 单测创建/替换中文名文件并尝试替换被占用的目标，确认原文件完整且无残留暂存文件。尺寸限制测试验证恰好到限额和超限。真实 JWasm 用于全部原生程序测试。奇地址交换与栈用例核对写入顺序；同地址连续写入从 34h → AAh → BBh，保留两笔旧值。

## Windows 端到端

| 场景 | 实测范围 |
|---|---|
| phase62-check | 最大板同拍切页、普通写 T3 与数据粒子、RAM 提交、Reset、重新初始化、REP 断点与暂停续跑、8255A 字 I/O 两通道 |
| phase61-check | 真实读改写、奇地址字、动态路径、暂停单帧、8288、8255A 及自定义板 |
| phase61-restore | 独立进程恢复四个布局分隔线和自定义板“课堂 8255” |
| joint-check | 联合四区域、回放、内存/CPU 状态与布局 |
| workbench-check | 固定读实验、电路追踪、封装和数据路径 |
| phase4-check | 编辑和汇编、LPT、栈、文件导入、暂停、错误提示和课件例题 |
| phase5-check | 1,132 页索引、第一章、本地进度与判分、PowerPoint 第 25 页 |
| phase6-check | 旧档案兼容、第二章、段超越、三组原生判分及实际定位 PowerPoint 第 31 页 |

过程记录：布局恢复脚本第一次运行缺少前一场景生成的 `phase61.json`，修正隔离目录的输入传递后复跑成功。另一次中间构建的 PPI 实时标签改名导致既有检索失败，恢复实时场景的原标签后复跑。测试及 Windows 打包在修复合并后做完整回归，针对性 Rust/TypeScript 测试按问题运行。私有课件索引只放在测试用 EXE 目录，未进入任何交付包。另解压最终交付的便携 ZIP，在没有私有索引的副本复跑 phase62-check，专项通过，进程正常退出。

## 性能复测

沿用审计的两个短循环。每轮 32 批×256 步，丢弃前两批，按批次均值计算中位数。一条 INC AX/JMP 循环从 0.6.1 的 **291.94/294.58 µs** 降为 0.6.2 的 **5.58/5.62 µs**。奇地址 XCHG AX,[BX]/JMP 循环从 **291.36/297.54 µs** 降为 **8.94/8.85 µs**。这是本机同类 release 进程内测量，未包含 JSON、Tauri IPC 或渲染。普通查看在代码路径上只生成一帧，未另发布 WebView 端到端加速比。

## 复跑命令

```powershell
npm.cmd ci
node --experimental-strip-types --test tests/adapter.test.ts tests/circuit.test.ts tests/propagation.test.ts tests/learning-content.test.mjs tests/phase62-timing.test.ts
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
npm.cmd run tauri -- build --ci --bundles nsis
```

桌面从源码包的 `tests/native-check.ps1` 传入 release EXE、Playwright Core 目录、独立证据目录与测试文件名。布局复查同时复用上一场景的 WebView profile 和 `phase61.json`。Office 两个回归还需本机课件与索引。
