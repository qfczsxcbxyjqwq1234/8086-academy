# Tauri Windows 桌面验证

第三阶段 0.3.0 的 Windows 构建、NSIS 包内程序实测和运行时要求见[第三阶段实验说明](MEMORY_READ_LAB.md#交付验证)。以下为 0.2.0 的验证记录。

## 环境与产物

| 项目 | 实际结果 |
| --- | --- |
| 测试平台 | Windows x64，OS 版本 10.0.26300.0。Visual Studio 2026 18.11、MSVC 14.51、Windows SDK 10.0.26100.0。 |
| 构建链 | Node 24.21.0、Vite 7.3.8、TypeScript 5.9.3、React 19.3.1、Rust 1.100.1 x86_64-pc-windows-msvc、Tauri 2.13.0。 |
| 预览和发布构建 | TypeScript 检查和 Vite 构建完成。Tauri 完成 Windows Release 编译和 NSIS 打包。 |
| 原生程序 | `academy8086.exe`，约 9.59 MiB。 |
| 安装包 | `8086 Academy_0.2.0_x64-setup.exe`，3,103,699 字节，约 2.96 MiB。该原型安装包未经签名。 |
| WebView2 | 注册表中已有 Evergreen WebView2 Runtime 158.0.4370.45。实际原生窗口连接到同版本。 |

## 原生验证结果

| 检查 | 结果 |
| --- | --- |
| 启动与关闭 | Release EXE 建立主窗口，测试结束向窗口正常发出关闭请求，进程退出码为 0。 |
| 本地课节 | 从 Tauri 的本地应用地址打开课节，显示了老师 PPT 第2章的原页索引以及自编汇编示例。 |
| Monaco | 可编辑汇编文本并显示着色。本地 Worker 在 WebView2 中成功启动，可通过浏览器调试协议连接验证。 |
| SVG | 两个视图正常显示。检查 40 脚编号、悬停读脚、点击、键盘选中、模式切换和缩放，以及 T1–T4 切换、T3 箭头和地址层显隐。 |
| 外部网络不可用 | 以新的 WebView2 用户数据目录冷启动，测试用代理只放行本地回环及 Tauri 应用地址。交互测试附加外部请求阻断。课节、Monaco 和图形可用，记录到的外部请求、错误及失败请求均为 0。测试没有修改系统网络。 |

本次验证从 Release EXE 启动。安装包完成生成，目标机上实际安装、升级卸载和缺少 WebView2 的干净系统路径另行测试。当前 NSIS 配置选用 `downloadBootstrapper`。目标机若已有可用的 Evergreen Runtime，安装后的课节由本地资源提供。目标机缺少 Runtime 且离线时，可预装 Evergreen Runtime 或制作包含 `offlineInstaller` 的包。Windows 的 Tauri 运行环境依赖 WebView2，编译机另需 MSVC 和 Windows SDK。[Tauri Windows 前置依赖](https://v2.tauri.app/start/prerequisites/) [NSIS 与 WebView2 安装选项](https://v2.tauri.app/distribute/windows-installer/) [WebView2 分发](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)

## 复现

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run tauri -- build --bundles nsis
```

使用 `tests/native-check.ps1` 指定 Release EXE、Playwright Core 目录和验证输出目录可复现。Edge 静态预览与原生 WebView2 均使用 `tests/workbench-check.mjs`。Vite 报 Monaco 入口 chunk 大于 500 kB，原型的主 JS 约 3.55 MB，压缩约 927 kB。

交付安装包的 SHA-256 为 `4a222ae873450611510ea84d8b0c25aba577cde8964879b8a259eba1fdf95c41`。安装包包含 `THIRD_PARTY_NOTICES.txt`。
