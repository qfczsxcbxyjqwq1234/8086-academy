# 8086 Academy 0.6.1 测试与验证状态

本次在 Windows 11 Pro x64 上以原有用例复测，日期 2026-12-01。测试脚本、业务源码和网表保持原发布内容。Windows 桌面测试在发布便携包的提取副本运行，WebView2 158.0.4370.45，仅允许回环，独立配置目录。Rust 与前端测试基于当前源码。

## 实际执行结果

| 类别 | 路径与命令 | 本次结果 |
| --- | --- | --- |
| Rust | src-tauri/src/{workbench,memory_lab}.rs 内联测试。cargo test --release --locked --manifest-path src-tauri/Cargo.toml | 8 通过，0 失败。其一为需环境输入的目录验证入口，默认早返回 |
| 课程目录原生验证 | 同一 Cargo 命令追加 classroom_catalog_verification -- --nocapture，并设置 ACADEMY_CANDIDATES 到现存 work/phase6-native-candidates.json、ACADEMY_VERIFIED 到独立证据文件 | 1 个既有测试入口复跑通过，内含 2 个候选输入，结果记录均 passed。是前一行入口的带数据复跑，不是新增独立测试 |
| 前端与数据 | node --experimental-strip-types --test tests/adapter.test.ts tests/circuit.test.ts tests/propagation.test.ts tests/learning-content.test.mjs | 13 通过，0 失败。分布 3 / 5 / 3 / 2 |
| 前端构建 | npm.cmd run build -- --outDir &lt;隔离输出目录&gt; --emptyOutDir false | tsc 检查与 Vite 生产构建成功，9.72 秒。主块 4,423.54 kB / gzip 1,092.59 kB，出现分块警告 |
| Windows 桌面 | tests/native-check.ps1 调度 7 个不同脚本，见下表 | 首轮 6 通过、1 超时。第二章脚本在新的隔离配置复跑通过，最终 7 个场景均有通过证据，共尝试 8 次 |
| 发布包检查 | 校验原便携包主程序和 NSIS SHA-256，检查 Authenticode | 便携 EXE 与基线一致且通过实际 Windows 启停。NSIS 与本地发布产物逐字节相同，未签名。SHA-256 为 b5e9bf76f4256671dd27a9f06228b8faa97d965cbb0923e2f1b6ff4241d83218。本次未重新打包或运行安装和升级向导 |

本地 Rust 输出另有 vendored marty_core 未用导入、binrw 0.14.1 未来兼容性警告。没有把静态证据当成性能测量，也未把 49 个代码库历史实跑条目计入此次独立测试数。

## Windows 桌面场景

| 脚本 | 本次内容 | 结果 |
| --- | --- | --- |
| [phase61-check.mjs](../tests/phase61-check.mjs) | MOV 与 ADD 的内部路径；10030h 读得 5Ah；WR# 及 5Ah 到 5Bh；10031h/10032h 两笔奇地址字；拖动 SRAM 更新 SVG 路径、暂停单帧；8288 MRDC#/MWTC#；8255A 0320h PA=5Ah / PB=3Ch，0321h 未配置 | 通过 |
| [phase61-restore.mjs](../tests/phase61-restore.mjs) | 关闭窗口后启动新进程，复用隔离 WebView 配置，检查调试预设、四个分隔线比例及自定义板持久恢复 | 通过 |
| [joint-check.mjs](../tests/joint-check.mjs) | 四区域联合台、默认隐藏取指、逐拍读写、奇地址字、寄存器内部路径、ALU 及布局 | 通过 |
| [phase6-check.mjs](../tests/phase6-check.mjs) | 0.5 学习档案、第二章 20 节与 40 题、原件第 31 页经 COM 确认、显式 ES 与 DS 运行结果、等待拍教学图，3 组原生判分 | 首轮在等待原页定位状态时超时，脚本第 61 行。复跑通过 |
| [phase5-check.mjs](../tests/phase5-check.mjs) | 首页、课程、第一章、原页与已核例题、学习持久化和复习，验证离线 | 通过 |
| [phase4-check.mjs](../tests/phase4-check.mjs) | Monaco 修订、错误行、断点、运行/暂停、寄存器/FLAGS、RAM/堆栈、LPT、课程例题及旧保存样本 | 通过 |
| [workbench-check.mjs](../tests/workbench-check.mjs) | 固定读实验、真实 DIP、独立位线、网络追踪、布局和数据通路 | 通过 |

首轮课件定位前已加载内文并通过学习兼容检查。复跑在独立新配置，提取目录有同版私有索引，实际 PowerPoint、原件和脚本保持原样。COM 脚本证明第 31 页定位成功。一次重试不足以归因初次超时。证据中记录了首轮错误和复跑通过。测试未重做对用户文件写入的原生保存对话框自动化，Phase 4 的加载使用已有的保存样本。

## 核心覆盖与保留边界

- Rust 覆盖可编辑程序到字节与地址、MZ/缺 DOS 中断、LPT 和栈、8255A 原生端口、单指令观察窗口、第二章段读与固件无关的奇偶字节。默认套件不会重复跑早期 MartyPC/NASM 比较的全部 60 个用例。早期验证入口位于 tests/instructions 与 tests/marty-probe。
- 前端覆盖适配器能力、可取消单步与历史窗口，电气结构/ERC、移动元件不改连线、奇偶选路、双向共享路由、8288 和 8255A 部分布线。课程用例确认 1,132 页物理顺序与已建设的 203 页映射。
- 本次未实测 8255A BSR 专项真值、握手模式、原生 Tw/仲裁、复杂 REP/IRQ、独立最大模式时序页、字宽 I/O 边界、安装升级矩阵或低性能设备帧率等。详见 [技术债务](TECHNICAL_DEBT.md)。
- 现存历史结果另存于 [0.3–0.6 进度](PROGRESS.md)、[0.5 验收](PHASE5_ACCEPTANCE.md)、[0.6 验收](PHASE6_ACCEPTANCE.md) 与 [0.6.1 原验收](PHASE61_ACCEPTANCE.md)。它们用于说明历史，不计入本次跑数。

## 复跑依赖和证据

桌面脚本从应用发布目录启动只有探测端口和代理限制的 WebView。需要 Playwright Core 与相应 Windows 运行时。课程原页脚本还依赖本机 Office 和受控的课件目录（ACADEMY_COURSE_DIR）。phase61-restore.mjs 与 phase61-check.mjs 使用同一隔离配置。证据包收录简明日志、状态 JSON 与源码哈希，不收录 PowerPoint、课件截图、完整私有索引、测试 WebView 档案或个人学习记录。 [命令和目录](HANDOFF_QUICK_START.md)
