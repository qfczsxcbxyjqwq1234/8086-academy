# 8086 Academy · 交互式微机原理学习平台

Windows x64 桌面应用。打开后进入学习首页。课程中心含全部 10 份课件索引和 35 个完整的第一、二章知识点，复习中心可用真实模拟器判分。

用 JWasm 将 MASM 风格的源码编译为 8086 程序，再由持续的 MartyPC 会话执行。操作数访存与 I/O 事件关联到总线时序。SRAM 电路沿用 11 个器件和 74 条网络。

- 默认程序将物理地址 10030h 的 5Ah 递增为 5Bh。编译并装载后可用 F9、运行或单步学习。可从全局导航打开实验工作台。
- 课程代码库支持按关键词、课件和页码查询本机例题。通过实跑的例题可直接运行，也可以载入编辑器修改。
- 从「总线时序」和「完整电路」检查访存路径。使用「固定读实验」复查上阶段的独立电路操作。

动态传播、可调布局、最大模式和 8255A 见[第六阶段续](docs/PHASE61_HARDWARE_WORKBENCH.md)。第六阶段见[课程覆盖清单](docs/FULL_COURSE_COVERAGE.md)及[Windows 验收](docs/PHASE6_ACCEPTANCE.md)。实验工作台可切换「联合调试」。第五阶段见[学习体验](docs/LEARNING_EXPERIENCE.md)与[验收](docs/PHASE5_ACCEPTANCE.md)。课件原页定位使用环境变量 ACADEMY_COURSE_DIR 指向的课件目录和 PowerPoint。私有 PPT-index.local.json 可放到 EXE 同目录，也可在原页弹窗导入。工作台使用与验收见[第四阶段工作台](docs/PROGRAMMABLE_WORKBENCH.md)，原始器件和接线规则见[第三阶段实验](docs/MEMORY_READ_LAB.md)。

0.6.2 的执行与硬件修复见[修复报告](docs/PHASE62_FIX_REPORT.md)、[实测回归](docs/PHASE62_REGRESSION_RESULTS.md)和[剩余问题](docs/PHASE62_REMAINING_ISSUES.md)。

橙白桌面版见[界面升级报告](docs/UI_REDESIGN_REPORT.md)、[设计系统](docs/DESIGN_SYSTEM.md)及[Windows 视觉回归](docs/UI_REGRESSION_REPORT.md)。

## 构建与验证

需要 Node 24、Windows x64 MSVC Rust 工具链、MSVC C++ 构建工具、Windows SDK 和 WebView2 Runtime。首次构建需要获取锁定的依赖。

    npm.cmd ci
    npm.cmd run test:circuit
    npm.cmd run test:adapter
    node --test tests/learning-content.test.mjs
    node --experimental-strip-types --test tests/propagation.test.ts
    npm.cmd run build
    cargo test --release --locked --manifest-path src-tauri/Cargo.toml
    npm.cmd run tauri -- build --bundles nsis

安装包位于 src-tauri/target/release/bundle/nsis。便携版应保留主程序和配套 JWasm.exe。已安装 WebView2 的 Windows 可离线运行。

    ./tests/native-check.ps1 -Executable ./src-tauri/target/release/academy8086.exe -PlaywrightDir <PlaywrightCore目录> -EvidenceDir <记录目录> -ValidationScript phase6-check.mjs

## 课件原页

「查看原页」通过本机 PowerPoint 打开原始课件，依赖环境变量 `ACADEMY_COURSE_DIR` 指向存放课件 .ppt 的目录：

    setx ACADEMY_COURSE_DIR "D:\course-ppt"

未设置该变量时，原页定位不可用，其余功能不受影响。课件原件、私有全文索引与学习档案不在本仓库内。课程代码库保留页码、标题、程序与判分初值，不含课件原文摘录。

## 项目文档

[应用架构](docs/ARCHITECTURE.md) · [设计决策](docs/TECHNICAL_DECISIONS.md) · [开发进度](docs/PROGRESS.md) · [后续计划](docs/DEVELOPMENT_ROADMAP.md) · [执行器比较](docs/EMULATOR_COMPARISON.md) · [课程指令测试](docs/INSTRUCTION_TEST_PLAN.md)
