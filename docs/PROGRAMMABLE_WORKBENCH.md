# 8086 Academy 0.4.0

## 第一次运行

在 Windows x64 上打开应用，保留默认的 SRAM 读改写示例。点击「编译并装载」。可点击第 4 行左侧边缘或在该行按 F9 设置断点。点击「运行」，确认停在第 4 行。依次单步读、加、写，确认 AL 与物理地址 10030h 最终为 5Bh。点底部第 6 步可再次查看写入的时间轴记录。

在「装载初始条件」输入内存字节。例如 10031=90。将 BX 改为 0031h，ADD 操作数改为 2。编译并执行后，10031h 和 AL 应为 92h。点击「重置」可回到本次编译所用的初始寄存器和内存。Hex 地址栏可输入 10031 或 1000:0031。

「完整电路」「真实引脚」「CPU 结构」「总线时序」「执行日志」各自有面板，左侧可切换专注和并排布局。监视器默认跟随操作数访问。选择历史条目可查看当时记录的寄存器、标志和访问前后值。Hex 窗口及堆栈面板显示当前模拟器状态。

## 汇编语法与装载

JWasm 2.21 是实际汇编器。短程序采用 MASM 16 位语法与平面映像，缺省入口为 1000:0100。正式的 SEGMENT、ENDS、ASSUME、END 或非 TINY 的 .MODEL 分段程序使用 MZ 入口、栈信息和重定位。DB、DW 由汇编器编码。源码列表负责地址映射和断点。编辑已编译源码后需要重新编译及装载。如果编译失败，编辑器 Problems 保留 JWasm 的原始诊断和对应用户行号。

支持裸机的普通 8086 指令及已初始化的中断向量。DOS 与 BIOS 服务需要相应环境。缺少向量的 INT 会给出具体中断号。较新 CPU、x87、外部 INCLUDE / INCBIN、外部 OBJ 链接和未接入的外设会给出明确的编译或运行提示。单次文件映像上限 FF00h。连续运行每轮最多 2000 次执行，可以继续。MartyPC 的 REP 微迭代会作为可观察的执行步呈现。编译前后使用同一份源文件内容，工作台用于装载的外层模板单独注入。

[JWasm 使用手册](https://baron-von-riedesel.github.io/JWasm/Html/Manual.html) · [JWasm v2.21 对应源码](https://github.com/Baron-von-Riedesel/JWasm/tree/v2.21)

## 模拟器与电路

- Tauri 后台线程持有持续的 MartyPC Intel8086。每次执行保存处理器前后状态、源码行、反汇编、真实物理总线事件和 RAM 数据。写入记录显示执行前的字节和最终由核心读取的结果。未由核心记录的时钟拍会在原始观测窗显示缺失。
- 外部电路由同一份 Phase 3 网表驱动。原始观测列出预取和操作数访问。默认高亮优先跟随写入、I/O 或读取。无操作数访存的指令不会自动选中预取事件。教学模型使用 T1–T4 展示读、写、方向、片选与高低字节，Intel 1979 图 4-7、图 4-8 与图 4-12 提供依据。
- LPT 示例使用 MartyPC 自身的 0378h–037Ah 并行端口。运行工作台的 LPT 示例可用 OUT 写入 5Ah，再用 IN 读回。LPT 以独立外设目标呈现，SRAM 译码器在 I/O 周期保持禁止。
- 原有固定读实验保留入口，可继续按引脚跟踪、展开总线、移动器件、平移缩放和运行偶奇地址实验。

[Intel 8086 Family User’s Manual](https://www.inf.pucrs.br/~calazans/undergrad/orgcomp_EC/mat_microproc/intel-8086_family_Users_Manual.pdf) · [原始电路与器件资料](MEMORY_READ_LAB.md)

## 老师课件代码库

「课程代码库」按原始章节顺序显示，从关键词、页码、知识点、指令类型和状态检索。点「查看原页」会在本机 PowerPoint 中打开 ACADEMY_COURSE_DIR 指向目录下的对应原文件，并定位该页。点击「一键运行」「单步学习」或「载入编辑器」后可直接编译、修改、查看结果和恢复课件摘录。课程内容、摘录上下文与工作台补充初值同时可见。

本地提取覆盖全部 10 份、1132 张幻灯片。递归读取原生对象与表格，其中有 6698 个文本对象、712 个表格文本单元。352 个导出的图像均完成本地 OCR。索引含 557 条候选，含 20 条 OCR 代码候选。48 条配置通过 JWasm 与 MartyPC 实跑，43 条标为需 DOS / BIOS 或中断环境，466 条处于待核验。候选匹配有漏检与误检可能，OCR 原始识别结果和置信度用于回查原页。代码窗口中的课件摘录保留文字。用于独立运行的寄存器、内存和预期结果附在实验配置中。

例题可从「已配置实验」开始。第 4 章第 122 页的循环题可直接运行，AX=000Fh、BX=0006h、CX=0000h。第 3 章第 129 页的 AND 例题可单步观察 AL 与 FLAGS。课件摘录随本机交付，根据原课件的使用范围管理。

## Windows 验收结果

| 路径 | 实测结果 |
| --- | --- |
| 默认 SRAM 程序 | 在第 4 行断住。10030h 从 5Ah 变为 5Bh，AL=5Bh。 |
| 修改源码和初始值 | BX=0031h，ADD AL,2，修改种子为 90h，最终 AL 和 10031h 为 92h。重置恢复 90h。 |
| CALL / PUSH / POP 及条件分支 | 可观察真实栈顶，程序最终 AX=1235h、BX=1234h。 |
| 端口 | OUT 到 0378h 后，MartyPC LPT 数据口和 IN 读回均为 5Ah。 |
| 文件 | 在 Windows 保存对话框写出 .asm，重新从磁盘载入并执行。 |
| 老师例题 | 第 4 章第 122 页程序一键运行。查看原页打开本机 PowerPoint 并定位 122 页。 |

安装包经 NSIS 构建和解包完整性校验。使用包内 EXE，在 Windows WebView2 158.0.4370.45 回环配置下验证主要交互和正常关窗。安装包未签名，系统安装向导尚未执行。便携版解压后从同一目录运行 8086-Academy.exe，并保留 JWasm.exe。直接运行需要已安装的 WebView2。

## 复跑

Node 24、MSVC Rust x64、Windows SDK 和 WebView2 Runtime。源码包的原生资源包括 JWasm.exe 与上游许可证。

    npm.cmd ci
    npm.cmd run test:circuit
    npm.cmd run test:adapter
    cargo test --release --locked --manifest-path src-tauri/Cargo.toml
    npm.cmd run tauri -- build --bundles nsis

课件管线脚本在 tools/。export-course.ps1 以只读方式在本地 PowerPoint 提取，ocr-course.py 使用本地 RapidOCR，build-library.py 生成索引和原生验证批次。指定 ACADEMY_CANDIDATES 和 ACADEMY_VERIFIED 后运行 Rust 用例 classroom_catalog_verification 可回归课件样例。发布证据包含原生测试输出与桌面回归截图。
