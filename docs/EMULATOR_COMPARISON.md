# 8086 执行核心比较

2026-11-30 · Windows x64

**推荐 MartyPC `marty_core` 的 `Intel8086` 配置。** 本阶段直接编译原生 Rust 探针测试其真实模式。58 个共用状态用例通过，另外两个字节及字 IN 用开路端口变体验证。两类用例合计的 60 项总线检查全部通过。PCjs 保留为 JavaScript 交叉验证后端。下一阶段将 MartyPC 桥接到工作台，再验收可编程测试设备与实际课节的连续执行。

## 候选方案

| 候选 | 源码、许可证与维护 | 观察到的能力和取舍 |
| --- | --- | --- |
| **MartyPC** | 审计提交 `05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44`，2026-09-07，MIT。核心 crate 指向根许可，仓库有持续开发记录。 | `CpuBuilder` 明确构造 `Intel8086` 与 `Intel8088` 两种型号，BIU 提供总线宽度、队列及访问分支。`step/step_finish`、寄存器、FLAGS、内存与可选 `cpu_collect_cycle_states` 通过本机编译及验证。公开总线接口与内置 PC 设备有耦合，教学板卡、通用可注入端口和前端桥接仍需实现。 |
| **PCjs / PCx86** | 审计提交 `54a007708f5994d8400c6a1e4043bdc0f2826079`，2026-11-29，源码为 MIT，仓库许可证注明第三方历史程序与资产例外。 | `MODEL_8086`、20 位总线和字节取指实测可用。经薄桥接提供寄存器、内存、栈及访存和 I/O 逻辑事件，接口测试也验证可暂停和重置。58/60，`SHR/ROR` 单次 OF 不符。字访问有采用 8088 周期开销的源码注释，因此这里的访问事件只作逻辑层数据。 |
| **8086tiny 1.25** | 审计提交 `c79ca2a34d96931d55ef724c815b289d0767ae3a`，2014-03-19，MIT。默认分支此次取得的最后提交为该版。 | 原生 C 字节取指，指令表来自它自己的 BIOS，寄存器占用模拟内存中的保留区域。临时探针和 Windows MSVC 实测 53/60，检查状态和端口值。失败涉及 20 位回绕、除法回栈 IP、移位计数及标志、PUSH SP 和一个受外设实现影响的字节 IN。缺少适合课程界面直接消费的状态接口与标准化总线事件。 |
| **86Box** | 审计提交 `aea08648bc8bbd76cf3ffb2440f2e9c411bfb7b6`，2026-11-30。根许可文件是 GPL v2 文本。 | CPU 目录有 `CPU_8086` 配置和 808x 执行路径。此次进行了源码检查。独立嵌入需要拆分整机依赖、维护集成和处理分发许可。可供进一步交叉参考。 |
| **YJDoc2 8086-Emulator** | 审计提交 `dc9f831f400cad396f02c750d2b59dc8e8caebc8`，2023-03-13。crate 声明 `MIT OR Apache-2.0`，仓库有两份许可。 | 已检查 parser、interpreter 和 VM 源码。执行链以解析过的汇编为入口，适合教学层参考，缺少课程需要的真实机器码取指及芯片级事件证据。 |
| **EasyCPU** | 第一阶段固定在 `ac8c4ba82dbfda9457b2c946bfdebe5e4cfe3c62`，README 声明 MIT，版权行含占位。 | 保留 36 个已有测试的上游基线。已有源码步进和实用的外设示例。原版 IP 为指令索引，内存布局、FLAGS、字宽乘除和中断差异详见第一阶段审计。 |

源码核对位置包括各仓库的许可证与已固定的 CPU 实现。[MartyPC 构造器](https://github.com/dbalsom/martypc/blob/05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44/crates/lib/marty_core/src/cpu_common/builder.rs) [MartyPC 许可](https://github.com/dbalsom/martypc/blob/05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44/LICENSE) [PCjs CPU](https://github.com/jeffpar/pcjs/blob/54a007708f5994d8400c6a1e4043bdc0f2826079/machines/pcx86/modules/v2/cpux86.js) [PCjs 许可](https://github.com/jeffpar/pcjs/blob/54a007708f5994d8400c6a1e4043bdc0f2826079/LICENSE.txt) [8086tiny 源码与许可](https://github.com/adriancable/8086tiny/tree/c79ca2a34d96931d55ef724c815b289d0767ae3a) [86Box CPU](https://github.com/86Box/86Box/tree/aea08648bc8bbd76cf3ffb2440f2e9c411bfb7b6/src/cpu) [86Box 许可](https://github.com/86Box/86Box/blob/aea08648bc8bbd76cf3ffb2440f2e9c411bfb7b6/COPYING) [YJDoc2 源码与许可](https://github.com/YJDoc2/8086-Emulator/tree/dc9f831f400cad396f02c750d2b59dc8e8caebc8)

## 关键用例结果

| 用例 | MartyPC Intel8086 | PCjs | 8086tiny |
| --- | --- | --- | --- |
| `1000:0030` 的字节读，高地址及重叠段 | 通过，MEMR `10030h` 返回 `5Ah` | 通过 | 通过 |
| `FFFF:0021` 的 20 位地址回绕 | 通过，物理 `00011h` | 通过 | 数据读错 |
| BP 默认 SS、ES 段超越、LEA 双寄存器位移 | 通过 | 通过 | 通过 |
| 字节与字 MUL、IMUL、DIV、IDIV | 通过 | 通过 | 常规结果通过 |
| 除零及商溢出 | 通过，栈上 IP=`0102h` | 通过 | 栈上 IP 仍为 `0100h` |
| `SHR AL,1` 从 `80h` 到 `40h` 和 `ROR AL,1` 从 `01h` 到 `80h` | OF 均为 1，通过 | 两次 OF 均为 0 | 两条通过 |
| CL=0 保留状态，CL=32 仍执行移位 | 通过 | 通过 | 两条失败 |
| 8086 `PUSH SP`、近远转移及参数清理、INT/IRET | 通过 | 通过 | `PUSH SP` 栈字不符，其他所测通过 |
| IN/OUT 宽度和值 | 两种 OUT 通过，开路 IN 字节 `FFh`、字 `FFFFh` 通过 | 按指定设备值测了四条，均通过 | 字节 IN 用例未收到指定值 |

### 总线观测证据

- 偶地址字节读的 T1 采到 `MEMR 10030h`，同一事务 T3 采到 `005Ah`。
- 向奇地址 `10031h` 写 `1234h`，观测到两个 8 位传输。先在 `10031h` 的高数据线传 `34h`，再在 `10032h` 的低数据线传 `12h`。
- 对 `0300h` 执行 `OUT DX,AX`，观测到 `IOW` 及 16 位数据 `1234h`。
- `INT 60h` 的 IVT 读先出现在 `00180h` 和 `00182h`，随后观测 FLAGS、CS、IP 的栈写。实机样本用于校正事件先后。

事件校验消费 MartyPC 的原始周期记录，从 T1 的地址锁存及字节组选通信号、T3 的数据和低有效控制线核对读写。此探针关闭等待状态以匹配课程夹具，取指周期保存在原始数据中，未计入数据访存和 I/O 的比较。独立的中断来源事件、外部 IRQ、READY、实际硬件信号和 WASM 桥接需后续验收。[MartyPC 808x 周期源码](https://github.com/dbalsom/martypc/blob/05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44/crates/lib/marty_core/src/cpu_808x/cycle.rs) [实机数据](https://github.com/SingleStepTests/8086/tree/e71c68d215a6bb8c356bd4cb3842de3bef345ca9)
