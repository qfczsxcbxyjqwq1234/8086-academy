# 8086 Academy 0.6.1 快速接手

## 先选入口

1. 解开交接源码 ZIP，根目录应有 package.json、src、src-tauri、third-party、tests 和 docs。保留相对路径和双锁文件。用旁附 SHA-256 清单确认版本。当前工作区没有 Academy Git 元数据。
2. 想先体验，解开原 Windows x64 0.6.1 便携包，保持 EXE、JWasm.exe 与随附许可文件的原目录结构，启动 academy8086.exe。Windows 需已安装 WebView2 Runtime。
3. 进「实验工作台 → 联合调试」。用默认程序验证 10030h 由 5Ah 到 5Bh。分别尝试「单步」「电路单步」「周期单步」。查看运行/回放面板的时钟区别及当前硬件板。
4. 在「硬件实验室」选最大模式并应用，当前程序重新编译装载后查看 8288。切换 8255A，载入该板的示例，核对端口配置、PA 逻辑输出和 PB 指定输入。桌面测试应使用独立 WebView 数据目录。

## 已验证的 Windows 环境

| 项目 | 此次值 |
| --- | --- |
| 操作系统和 WebView | Windows 11 Pro x64 10.0.26300，WebView2 158.0.4370.45 |
| Node 与包工具 | Node 24.21.0、npm 11.19.0。使用 package-lock.json 和 npm.cmd ci |
| Rust | rustc / Cargo 1.100.1，stable-x86_64-pc-windows-msvc |
| C++ 构建工具 | VS Build Tools 18.11.12306.390，Windows SDK 10.0.26100.0 |
| 前端 | React / React DOM 19.3.1、Monaco 0.52.2、TypeScript 5.9.3、Vite 7.3.8、React Vite 插件 5.2.0 |
| 桌面和 IPC | Tauri JS API 2.12.0、CLI 2.13.0、Rust Tauri 2.12.7、Tokio 1.54.1 |
| 汇编与执行 | JWasm 2.21，内置固定并打补丁的 MartyPC，Intel8086 核 |
| 端口与工具 | 开发服务器仅 127.0.0.1:8426。桌面 E2E 另用 Playwright Core 与每次隔离的 WebView 配置 |

版本来源为 [Node 锁文件](../package-lock.json)、[Rust 锁文件](../src-tauri/Cargo.lock) 与当前机器的实际工具输出。不把本机验证版本当成依赖的最低兼容版本。

## 从项目根目录执行

    npm.cmd ci
    npm.cmd run tauri -- dev

浏览器端可用 npm.cmd run dev 检查 Vite 页面。真实汇编、PowerPoint 和原生保存依赖 Tauri 命令。在此次机器上，现有 Rustup 工具链及 Cargo 缓存位于同级 work/phase2-tools/{rustup,cargo}，只有沿用这台机器的缓存时才需要按实际路径配置 RUSTUP_HOME、CARGO_HOME 和 PATH。

    npm.cmd run build
    node --experimental-strip-types --test tests/adapter.test.ts tests/circuit.test.ts tests/propagation.test.ts tests/learning-content.test.mjs
    cargo test --release --locked --manifest-path src-tauri/Cargo.toml
    npm.cmd run tauri -- build --bundles nsis

前端输出为 dist。Rust Release 主程序为 src-tauri/target/release/academy8086.exe。Windows 包输出为 src-tauri/target/release/bundle/nsis。发布便携包及安装包可在同级 outputs/phase61 找到。NSIS 配置的 WebView2 安装模式为 downloadBootstrapper。在已有运行时的 Windows 上可以离线运行核心课程和实验。首次安装需按需事先准备适用的 WebView2 运行时。当前包未签名，安装向导和跨机升级仍需实测。 [Tauri 构建配置](../src-tauri/tauri.conf.json)

## 跑发布版桌面测试

    ./tests/native-check.ps1 -Executable '<解包目录>/academy8086.exe' -PlaywrightDir '<playwright-core目录>' -EvidenceDir '<独立证据目录>' -Port 8480 -ValidationScript phase61-check.mjs -ProfileDirectory '<独立配置目录>'
    ./tests/native-check.ps1 -Executable '<解包目录>/academy8086.exe' -PlaywrightDir '<playwright-core目录>' -EvidenceDir '<独立证据目录>' -Port 8481 -ValidationScript phase61-restore.mjs -ProfileDirectory '<同一个独立配置目录>'

第二条脚本需要前一条保存的布局和自定义板。保存对话框与课件定位回归另有历史输入、Office 和本地源依赖，见 [测试状态](TEST_STATUS.md)。使用临时 WebView，禁止把用户日常档案目录当作测试配置目录。

## 课程原件和许可

内置目录、前两章和多数实验可离线使用。原页索引与原文件有独立边界。PowerPoint 自动打开依赖 ACADEMY_COURSE_DIR 指向目录中的同名 .ppt 和已安装可自动化的 PowerPoint。私有 PPT-index.local.json 可放到 EXE 同目录或从原页弹窗导入。接手教材时向用户取得本地原件和私有索引的受控访问。MartyPC 修改见 [补丁说明](../third-party/martypc/ACADEMY_PATCH.md)，可分发资源的许可入口见 [第三方声明](../src-tauri/resources/THIRD_PARTY_NOTICES.txt)。
