# 技术决策

## 第三阶段 · 网表和教学时序

第一块板以 Intel 图 4-12 为骨架，使用三片 8282、两片 8286、一片原版 8284、译码与片选逻辑，以及物理分开的偶、奇 SRAM。接线、位号和器件资料在[第三阶段实验说明](MEMORY_READ_LAB.md)。

电路由器件库、网络端点和布局数据驱动画布。网表先进行通用 ERC，再检查读周期关键引脚、数据位和固定电平。通用渲染器把总线束展开为独立网络，端点检查和移动使用同一份电路数据。

Windows 原生接口固定 Intel8086 并返回实际指令前后状态和操作数总线采样。T1–T4 的板级电平由教学模型推导，界面同时保留原始观测。第三阶段只接入固定读实验。通用汇编器与调试会话仍是独立开发项。

## 执行核心

**课程主核心优先采用 MartyPC 的 `marty_core`，CPU 类型固定为 `Intel8086`。** Rust 原生接口适合 Windows 桌面版。其独立 8086 配置、字节级解码、16 位 BIU、调试步进、寄存器、指令队列与周期记录可覆盖课程后续需求。先以课程用例和实机数据作为验收依据，限定已核对的能力。具体比较和开放的验证项见 [执行器比较](EMULATOR_COMPARISON.md)。

PCjs 担任 JavaScript 交叉验证后端。它通过了大部分课程状态及逻辑访问断言，单次 `SHR`、`ROR` 的 OF 结果与独立实机数据存在差异。EasyCPU 保留为旧实验回归基线，8086tiny 用作另一个机器码模型参考。许可证、外设和约束全部记录在比较表中。

## 桌面封装

**采用 Tauri 2 + React + TypeScript + Vite。** 第二阶段原型把静态课节、Monaco 和 SVG 一同打包，安装目标为 Windows x64 的 NSIS。WebView2 运行时策略、已验证的测试路径和安装边界记录于 [桌面验证](DESKTOP_VALIDATION.md)。Electron 保留为需要固定 Chromium 分发环境时的备选。[Tauri 安装器](https://v2.tauri.app/distribute/windows-installer/) [Electron 进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model)

## 汇编与图形

课程回归使用 NASM 的 `CPU 8086` 与 `BITS 16` 生成二进制。长远的课程输入需支持老师实际使用的汇编写法、源码映射及安全受限的汇编入口。先保持汇编器与执行核心可独立替换，接口见 [架构](ARCHITECTURE.md)。[NASM 文档](https://www.nasm.us/doc/)

第二阶段的两种 SVG 原型及分层策略见[图形规格](CHIP_VISUALIZATION_SPEC.md)。
