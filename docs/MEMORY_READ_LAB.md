# 第三阶段 · 8086 最小模式存储器读实验

## Windows 验收步骤

1. 打开 0.3.0 版，进入「完整连接」。图中共有 11 个器件、74 条独立电气网络。点 U1 的第 16 脚 AD0，检查器应列出 U3 的第 1 脚 DI0 和 U6 的第 1 脚 A0。
2. 展开 `AD[15:0]`，切换地址、数据、控制等图层。点 U3 的第 19 脚 DO0，应看到网络 LA0 与 U9 的第 2 脚 1B。拖动 U3、缩放或平移后，再次核对对端。位置本地保存，可用「恢复布局」还原。
3. 进入「真实引脚」，从检查器选择任一器件。点击引脚可查看有意留空或网络、端点、方向、电平和相应资料。方向标记为 IN、OUT、I/O、PWR、ANA。低有效引脚有空心圆。
4. 保持偶地址预置，点「执行指令」后停在 T1。点击「单步」检查 T2、T3、T4，也可点击具体时相或播放。T3 图中应只有该字节参与的 AD、D 和 U6 路径；两片 8286 的使能和方向输入仍共享。
5. T4 后核对 `1000:0100 → 1000:0102` 和 `AL=5Ah`。切换奇地址并执行，应看到 U11、U7、D8–D15，最终 `AL=A5h`。

| 预置 | 物理地址 | 片内地址 | A0 | BHE# | 片选低 | AL |
|---|---|---|---|---|---|---|
| DS=1000h，BX=0030h | 10030h | 0018h | 0 | 1 | U10 | 5Ah |
| DS=1000h，BX=0031h | 10031h | 0018h | 1 | 0 | U11 | A5h |

## 器件与原始资料

| 位号 | 器件 | 接线作用和依据 |
|---|---|---|
| U1 | Intel 8086 DIP-40 | 最小模式、控制线、地址/状态和字节选择。Intel 手册图 2-1、图 4-7、图 4-12、附录 B-1。 |
| U2 | Intel 8284 DIP-18 | 外部频率、时钟、复位、READY。Intel 手册第 4-10 页与附录 B-63–B-68。原版第 15 脚为 TNK。 |
| U3、U4、U5 | Intel 8282 DIP-20 | 低 8 位、中 8 位、高 4 位和 BHE# 锁存。Intel 手册图 4-12、附录 B-59–B-62。 |
| U6、U7 | Intel 8286 DIP-20 | 低、高字节非反相双向缓冲。Intel 手册图 4-12、附录 B-71–B-74。 |
| U8 | TI SN74HCT138N PDIP-16 | 译码 A19:A16 和 M/IO。TI 数据手册第 4 节和表 7-1。 |
| U9 | TI SN74HCT32N PDIP-14 | 与低有效地址组信号合成两路低有效片选。TI 数据手册第 4 节和第 7 节。 |
| U10、U11 | Hitachi HM62256BLP-7 DP-28 | 两片 32 KiB × 8 位 SRAM。Hitachi ADE-203-135F Rev. 6.0，第 2 页 DP-28 封装，第 5 页读写与输入门限。 |

- [Intel 8086 Family User’s Manual (October 1979)，书号 9800722-03](https://bitsavers.trailing-edge.com/components/intel/8086/9800722-03_The_8086_Family_Users_Manual_Oct79.pdf) · [检索镜像](https://manuals.plus/m/717194ec03520d6499a40523abdfd4ed15a2b8ccc45a21c653e2b443c248664c)
- [TI SNx4HCT138](https://www.ti.com/lit/ds/symlink/sn74hct138.pdf) · [TI SNx4HCT32](https://www.ti.com/lit/ds/symlink/sn74hct32.pdf)
- [Hitachi HM62256B Series 原厂资料镜像](https://dtsheet.com/doc/466943/hitachi-hm62256blfp-7t)
- [MartyPC 固定提交](https://github.com/dbalsom/martypc/tree/05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44)

## 板级连接

图以 Intel 图 4-12 的缓冲最小模式为骨架。U8、U9 和具体 SRAM 由各原厂脚位、逻辑真值及 Intel 的偶/奇组规则推导，构成此实验板独有的 64 KiB 窗口。

- U1 通过 MN/MX=1 固定为最小模式。U2 输出 CLK、RESET、READY 至 U1。U2 的 F/C=1，板外 15 MHz TTL 进入 EFI，分频后 CLK 为 5 MHz。CSYNC 固定低，RDY1 高且使能，RDY2 低且禁用。板外有低有效复位输入。X1、X2、TNK 留空。
- AD0–AD7 到 U3 DI 和 U6 A，AD8–AD15 到 U4 DI 和 U7 A。A16/S3–A19/S6 与 BHE#/S7 到 U5 DI0–DI4。三片 8282 的 STB 接 ALE，OE# 固定为低。ALE 的下降沿保留地址和 BHE#。
- U8 的 A、B、C 接 LA16、LA17、LA18，G2A# 接 LA19，G2B# 为 0，G1 接 M/IO。Y1# 选择物理 `10000h–1FFFFh`。U9 产生 `CS_LO# = MEMSEL# OR LA0`、`CS_HI# = MEMSEL# OR LBHE#`。两个存储体的 A0–A14 接 LA1–LA15。
- 两片 8286 的 A 侧是 CPU 复用总线，B 侧是分离的数据总线。OE# 接 DEN#，T 接 DT/R（接收为 0）。U10 接 D0–D7，U11 接 D8–D15。两个 SRAM 的 OE# 与 WE# 分别接 RD#、WR#。
- +5 V 和 GND 使用同名电源标签。路由受器件位置阻挡时允许以同名标签表示同一网络。每个电气端点都保留在网表里。网线交叉处没有同网络结点时视为未连接。留空的引脚有明确理由。

## 执行与教学模型

原生程序在 MartyPC Intel8086 模式初始化程序、寄存器和两处 RAM 内容。CPU 真正执行机器码 `8A 07`，筛出操作数读周期的 T1–T4，返回该周期的地址、核心数据总线、读命令和前后寄存器。原始观测区域显示每一拍的核心状态，周期级 MEMR 事件独立显示。

教学波形的相对阶段来自 Intel 图 4-7。T1 展示地址和 ALE，T2 展示读控制与接收方向，T3 展示数据与采样，T4 展示控制和输出释放。波形边沿的水平位置无比例。最小模式电平、8282 锁存状态、8286 和片选是结合本板网表推导的教学状态。另一字节 SRAM 不驱动；其对应 CPU 数据位不作有效位解释。T4 之后锁存地址可保持，片选可继续低，RD# 释放后 SRAM 已停止驱动。

该实验以数字逻辑和无等待读周期为范围。时钟、带条件的复位及供电源按板外接口表示。程序与存储器由软件初始化，板级图未包含启动 ROM、电源去耦、布板约束或探针测量。写入、等待状态、外部中断和任意汇编程序执行属于后续独立验收范围。

## 实现位置

| 路径 | 责任 |
|---|---|
| `src/circuit/parts.ts` | 器件库，封装、引脚、电气属性、原始资料 |
| `src/circuit/board.ts` | 位号与网表、总线位组、译码函数、板级 ERC |
| `src/circuit/model.ts` | 通用模式、端点到网络索引、通用 ERC |
| `src/circuit/layout.ts` | 独立布局、引脚锚点与布线路径 |
| `src/circuit/CircuitCanvas.tsx` | 分层画布、展开位线、选中节点、缩放和移动 |
| `src-tauri/src/memory_lab.rs` | Intel8086 原生执行与核心周期观测 |
| `src/circuit/nativeExperiment.ts` | 前端到原生读实验的适配入口 |
| `src/circuit/experiment.ts` | 从观测到每拍教学状态和活动网络 |
| `tests/circuit.test.ts`、`tests/native-check.ps1` | ERC 与两组实验验收 |

## 交付验证

Windows x64 Release 和 NSIS 均构建成功。安装包通过 7-Zip 完整性校验，包内程序和第三方声明成功解包。实际测试运行了包内 EXE，在 WebView2 158.0.4370.45 回环代理环境中验证三视图、两组真实读结果与正常关窗。源码包中的 `evidence/` 含记录和截图。NSIS 未执行写入系统的安装流程，安装包未签名。直接运行版使用现有 WebView2，缺少运行时时需要先安装。
