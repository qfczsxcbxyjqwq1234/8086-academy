# 8086 Academy 技术架构

## 第四阶段 · 可编程工作台

JS 界面通过 Tauri IPC 操作持续执行会话。Rust 工作线程串行处理编译装载、单步、重置和读状态。JWasm 的实际平面程序或 MZ 映像及列表输入装载器。MartyPC 的指令、周期和 RAM 输出供状态面板与时间轴读取。原始周期旁边有独立的最小模式教学模型，通过网络 ID 驱动第三阶段电路图。课程列表将原始摘录、来源与实验配置传给同一套编译和装载入口。[使用与验收](PROGRAMMABLE_WORKBENCH.md)

## 第三阶段 · 原生执行与电路工作台

React 实现三视图及统一检查器。三视图共享同一份器件库、板级网表、引脚索引和选中状态。布局只含器件位号与坐标。改坐标后根据端点重新计算 SVG 走线。点击按网表查询，图层过滤和总线折叠只影响显示。每条总线的每一位都有独立的网络和端点。

```mermaid
flowchart LR
  Chip["器件库与可验证网表"] --> Index["引脚 → 网络 → 对端"]
  Index --> UI["完整连接 / 真实引脚 / 动态总线"]
  Layout["器件坐标"] --> UI
  Engine["Tauri · MartyPC Intel8086"] --> Capture["操作数读观测"]
  Capture --> UI
  Capture --> Timing["Intel 最小模式教学时相"]
  Index --> Timing
  Timing --> UI
```

当前 IPC 适配入口为 `nativeExperiment.ts`，调用 `execute_memory_read` 后只返回当前实验的寄存器、字节、读事件和观测。第二阶段的通用接口和回归套件保留，用于后续更一般的程序会话。阶段切换与暂停控制前端回放，CPU 执行已在原生侧完成。详见[第三阶段实验说明](MEMORY_READ_LAB.md)。

## 第二阶段验证结构

本阶段包含三个可独立运行的部分。React 负责本地课节、Monaco 编辑和两个 SVG 视图。Tauri 负责 Windows 窗口与安装包。执行核心在命令行验证程序中接入适配器，避免预览界面把板级教学相位与某个执行器的即时状态混在一起。

```mermaid
flowchart LR
    Host["Windows Tauri / 现代浏览器"] --> UI["React 工作台"]
    UI --> Local["本地课节与页码"]
    UI --> Editor["Monaco 与本地 Worker"]
    UI --> Pin["SVG 引脚图"]
    UI --> Board["SVG 教学接线图"]
    Suite["课程指令测试"] --> Adapter["SessionAdapter"]
    Adapter --> NASM["NASM 测试用汇编服务"]
    Adapter --> PCjs["PCjs 测试后端"]
    Suite --> Marty["MartyPC 原生对照进程"]
```

两个 SVG 是独立组件。引脚图的信号数据位于 `src/diagrams/pins8086.ts`，教学接线图包含单独的板级路径与阶段数据。课节使用本地静态模块，来源指向老师课件第2章的相应幻灯片。桌面版使用与 Web 预览相同的静态构建产物。

## Emulator Adapter

通用接口与实现位于 `src/emulator/adapter.ts`。提供通用程序会话的核心需要实现 `EmulatorBackend`，汇编器通过独立 `AssemblerService` 注入。PCjs 后端在测试目录中按真实机器码执行。MartyPC 对照程序直接使用 Rust 公开 API。

| 方法 | 输入、返回值与行为 |
| --- | --- |
| `assemble(source)` | 异步返回能力状态和诊断。成功时返回机器码、入口和可选源码映射。保留当前已加载程序。 |
| `load(program)`, `reset()` | 装载保存输入副本。复位重建核心和程序初始状态，递增会话 ID，清除事件游标。 |
| `step()` | 从 ready 或 paused 前进一步，产生实际前后寄存器和 FLAGS 快照以及后端提供的事件。遇到 `HLT` 进入 halted。 |
| `run({maxSteps,batchSize})`, `pause()` | 有界批量执行，批次之间让出调度。暂停和复位令在途循环退出，旧循环不会推进新会话。 |
| `getRegisters()`, `getFlags()` | 返回 16 位架构寄存器和 FLAGS 字。当前指令的有效标志位集合只有在后端可提供时才包含。 |
| `getMemory(address,count)`, `getStack(count)` | 读取指定范围及从 SS:SP 开始的栈字窗口。后端规定合法地址和数量，视图读取不进入执行事件。 |
| `getExecutionState()` | 返回会话、步数和运行、暂停、停止或错误状态。 |
| `getExecutionEvents(after?)` | 返回会话、步序号和事件序号。游标过旧或来自其他会话时返回 `gap`，客户端可重新读取当前快照。 |

能力值采用 `{supported: true, value}` 或 `{supported: false, reason}`。事件覆盖现状通过 `eventSupport` 暴露。例如 PCjs 测试后端支持内存与端口逻辑访问，`bus` 和独立 `interrupt` 事件为不可用。空事件数组表示在已声明可用的能力下本步没有事件。段址、寄存器和指令索引有各自的类型和显示含义。

| 事件 | 保留字段 |
| --- | --- |
| `instruction` | 前后寄存器、前后 FLAGS 能力值。每步结束写入时间线。 |
| `memory` | 访问方向、20 位物理地址、宽度与数值。 |
| `port` | 端口地址、方向、宽度与数值。 |
| `interrupt` | 向量和来源，来源需由后端确认。 |
| `bus` | 取指、内存读写、I/O 或中断响应类型，附地址以及可用的拍序号、宽度和数值。仅接收后端实际采集的总线记录。 |

按类型区分逻辑访问与总线周期。一次奇地址字访问是一个架构操作，可对应两个 8086 物理传输。若未来使用 MartyPC 的周期记录，桥接只在 `T1` 锁存阶段确认地址，再找同一事务的数据有效相位，按 CPU 模式及高低字节组选通解码数据。教学接线图继续使用单独的教学场景数据，界面标示“执行事件”和“教学相位”。

## 下一阶段的集成边界

- **汇编与执行。** 先接原生 Rust 核心。原型的 NASM 进程只消费自编测试源，任意用户源码的包含文件与外部工具调用隔离属于下一阶段。课堂 MASM 伪指令另行定义来源映射和诊断。
- **桌面和 Web。** 把平台调用限制在独立接口。原生进程使用 Tauri 命令通道后仍返回相同的事件类型。将来评估 WASM 编译、Worker 的依赖和事件吞吐。
- **教学内容。** 继续使用课件原顺序、本地文件标识和原始页码。发布产物装入批准的自编内容与矢量图。

课程顺序和原文件清单见第一阶段 `PROJECT_AUDIT.md`。[Tauri 进程架构](https://v2.tauri.app/concept/architecture/) [Monaco Editor](https://github.com/microsoft/monaco-editor)
