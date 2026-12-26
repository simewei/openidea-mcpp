<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src-tauri/icons/source/openidea-wordmark-mcpp-dark.svg">
    <img src="src-tauri/icons/source/openidea-wordmark-mcpp.svg" alt="OpenIDEA MCPP Edition" height="88">
  </picture>
</h1>

<a href="README.md">English</a> · 简体中文 · <a href="README.tr.md">Türkçe</a> · <a href="README.ru.md">Русский</a> · <a href="README.ja.md">日本語</a> · <a href="README.ar.md">العربية</a>

**OpenIDEA MCPP Edition** 基于 [OpenIDEA](https://github.com/l0ng-ai/openidea) 二次开发，专门面向 [MCPP](https://github.com/mcpp-community/mcpp) 工程做了深度适配，目标是在日常现代 C++ 开发中替代 **CLion**。它运行在轻快的 Rust + Tauri 原生桌面内核上，同时保留了 JetBrains 风格的界面布局、工具窗口和快捷键习惯。

打开包含 `mcpp.toml` 的目录，就能在一个窗口里浏览 C++ 模块、查看依赖图、管理第三方包、构建多目标程序、运行单条用例并用 LLDB 调试。已有的 CMake、Makefile 和 Xcode 工程也能直接继续使用。

[下载最新版](https://github.com/simewei/openidea-mcpp/releases/latest) · [快速上手](docs/zh/guide/quickstart.mdx) · [C 与 C++ 指南](docs/zh/languages/cpp.mdx) · [使用与开发说明](MCPP.md) · [改造记录](MCPP_CHANGELOG.md) · [CI](https://github.com/simewei/openidea-mcpp/actions/workflows/mcpp.yml)

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/mcpp-workbench-dark.webp">
    <img src="docs/images/mcpp-workbench-light.webp" alt="OpenIDEA MCPP Edition 主工作台：C++23 模块语义着色、行内参数提示与右侧 MCPP 工程面板">
  </picture>
</p>

---

## 核心功能

### 现代 C++ 模块一等支持
- **模块语法、语义着色与行内提示**：完整识别 `.cpp`、`.cppm`、`.ixx`、`.mpp` 与头文件，提供语义着色、行内参数提示与 `Find Usages` CodeLens，区分模块名、命名空间、类型、模板参数、宏名与静态成员，并兼容内置主题以及导入的 `.icls` / IntelliJ 配色方案。
- **模块导航与重构**：在右侧 **C++ 模块（C++ Modules）** 工具窗口查看接口、实现与导入行号，支持跟随当前编辑器，并可从顶部图标一键打开交互式 **模块依赖图**；光标停在未声明符号上按 `Alt+Enter`（macOS 为 `⌥↵`）即可补上 `import`，按 `Shift+F6` 可预览并跨文件安全重命名模块。
- **开箱即用的模块识别**：首次打开受信任工程时先离线读取编译配置，缺少工具链或依赖时会弹出通知，点一次“下载并继续”就能按需补齐并在构建后自动刷新模块状态。
- **贴合模块的 C++ 代码生成**：按 `⌘N` / `Alt+Insert` 生成构造函数、Getter/Setter、`operator==`、`operator<<` 以及 `/**` 文档注释，自动复用已有的 `import std;` 或把所需标准头文件放入全局模块片段。

![C++23 模块依赖图与右侧 C++ Modules 模块导航](docs/images/mcpp-module-graph.webp)

### 专属 MCPP 工具窗口与环境控制
- **四个独立停靠的工具窗口**：
  - **MCPP 工程（右侧）**：查看成员概览、上次构建状态、**构建配置（Project default / dev / release）**、工具链、**Lifecycle**（`build`、`test`、`clean`、`fetch`）、**Build targets** 与 **Test programs**，支持多成员工程快速切换。
  - **C++ 模块（右侧）**：按模块名或文件名过滤浏览具名模块的接口、实现和导入位置，顶部图标直达 **模块依赖图**。
  - **MCPP 包管理（底部）**：左侧列出当前工程依赖与可搜索的官方索引库，右侧展示版本、许可证、仓库并直接完成添加依赖、更换版本、更新锁文件与移除依赖，顶部图标直达 **包依赖图** 与 `mcpp.toml`。
  - **MCPP 缓存（底部）**：查看全局构建缓存总占用、按类别统计条与大项列表，提供「获取缺失依赖」与「导入离线依赖…」（`mcpp fetch --from`）。
- **构建配置与环境状态栏**：可在顶部工具栏或右侧 **MCPP 工程** 面板直接切换 `Project default` / `dev` / `release` 构建配置；点击右下角状态栏的 **`MCPP · <配置>`** 按钮可查看当前主机、工具链及 `mcpp`、`mcpp-ide`、`mcppls`、`lldb-dap`、`clang++`、`g++` 状态。
- **清单与构建脚本提示**：编辑 `mcpp.toml` 和 `build.mcpp` 时无需先保存，即可获得实时补全、悬停说明、C++ 类型检查和 MCPP 专用规则诊断。

![MCPP Packages 依赖管理面板与 mcpp.toml 清单编辑](docs/images/mcpp-packages.webp)

### 构建、编译耗时、单条用例与 LLDB 调试
- **多目标构建与编译耗时**：自动识别 `[targets.*]` 可执行目标与 `build.mcpp` 动态生成的程序，提供 `MCPP · build`、`MCPP · run`、`MCPP · test` 和 `MCPP · clean`（清理所选成员的 `target/`，保留全局缓存）；构建完成后可在 **构建（Build）** 工具窗口切换到 **编译耗时（Compile times）** 标签页，按耗时排序排查慢文件并点击直达源码。
- **单条用例运行与调试**：通过行旁图标直接运行或调试单条 `UTest` 用例（支持 `mtest` 协议），在 **运行（Run）** 用例树中查看每条用例耗时与预期/实际值对比，支持一键重跑失败用例。
- **原生 LLDB 调试**：接入 `lldb-dap`，支持断点、单步、调用栈、局部变量、监视表达式与行内值显示；**构建** 窗口的编译报错可直接点击跳到对应行列并附带常见修改提示。

![UTest 行旁运行图标与 MCPP 用例结果树](docs/images/mcpp-testing.webp)

### 多构建系统共存与轻快工作台
- **兼容 CMake、Makefile 与 Xcode**：支持 CMake（含 CMake Presets）、Makefile 以及带 `buildServer.json` 的 Xcode 工程。同一目录同时包含 `mcpp.toml` 和 `CMakeLists.txt` 时，可通过“选择构建系统…”明确指定并随时切换。
- **内置轻量 Go 工程支持**：自动识别 `go.mod` 与 `go.work`，提供 `go run`、`go test` 与调试入口；`gopls` 默认关闭，可全局或按单个项目按需开启。
- **专注 C++ 的精简桌面端**：基于 Rust + Tauri 轻量内核，保留 Islands 浅色/深色主题、JetBrains 快捷键（`Shift+Shift`、`⌘O`、`⇧⌘F`）、Git 版本控制、集成终端、SSH 远程开发、项目信任保护和 WebAssembly 插件能力。

---

## 从 CLion 切换过来

| 日常操作 | 在 OpenIDEA MCPP Edition 中怎么做 |
| --- | --- |
| 新建应用或模块库 | 在“新建项目”选择 **MCPP**。向导会自动检查 `mcpp`、内置服务和 C++ 编译器，缺失时提供可直接复制的安装命令。 |
| 查找模块、引用与依赖图 | 打开右侧 **C++ 模块** 工具窗口，从模块名跳到接口、实现和导入行号；点击窗口顶部图谱图标打开 **模块依赖图**。 |
| 补导入、改模块名 | 按 `Alt+Enter`（macOS 为 `⌥↵`）补上缺失的模块 `import`；按 `Shift+F6` 预览并跨文件重命名模块。 |
| 管理依赖、缓存与编译耗时 | 在底部 **MCPP 包管理** 中搜索添加包、换版本、更新锁文件并打开 **包依赖图**；在底部 **MCPP 缓存** 查看缓存或导入离线包；在 **构建 → 编译耗时** 查看各文件编译时长。 |
| 编辑 `mcpp.toml` / `build.mcpp` | 直接编辑即可获得语法高亮、字段补全、悬停说明、C++ 检查和 MCPP 规则诊断。 |
| 切配置、构建、单测与调试 | 在顶部工具栏或右侧 **MCPP 工程** 面板切换 `Project default` / `dev` / `release` 并执行 `build` / `test` / `clean` / `fetch`，从行旁运行或调试单条 `UTest` 用例，使用 LLDB 查看断点与变量。 |
| 混合使用 CMake 与 MCPP | 已有 CMake 工程继续沿用 CMake，同目录含双清单时随时通过“选择构建系统…”切换。 |

---

## 安装与环境要求

### 预编译安装包

在 [发布页](https://github.com/simewei/openidea-mcpp/releases/latest) 下载对应平台的安装包。两端安装包都已内置 **`mcpp-ide`** 工程服务和 **`mcppls`** 语言服务，无需手动配置这两个服务。

| 平台 | 安装包 | 说明 |
| --- | --- | --- |
| **macOS（Apple 芯片）** | `OpenIDEA-MCPP-<version>-macos-aarch64.dmg` | 打开后拖入“应用程序”。安装包采用本地签名，未经 Apple 公证。 |
| **Windows x64** | `OpenIDEA-MCPP-<version>-windows-x64-setup.exe` | NSIS 安装程序。未做 Authenticode 签名，安装时系统可能会提示发布者未知。 |

### 本机前置工具

| 工具 | 要求 | 安装与检查方式 |
| --- | --- | --- |
| **MCPP 命令行工具** | **`2026.12.20.2` 或更高版本** | 运行 `mcpp --version` 核对版本；可按 [MCPP 官方指南](https://github.com/mcpp-community/mcpp#install) 或 IDE 内的“新建项目”向导安装。 |
| **C++ 编译器** | LLVM 或 GCC 工具链 | 运行 `mcpp toolchain list` 查看；macOS 可用 `mcpp toolchain install llvm 22`，Windows / Linux 可用 `mcpp toolchain install gcc 16`，也可让首次构建自动下载。 |
| **LLDB（`lldb-dap`）** | 本机调试需要 | 随 LLVM 提供，用于断点、调用栈和变量查看。 |

> 已有工程可在 **设置 → 构建、执行、部署 → MCPP**（或点击右下角状态栏的 **`MCPP · <配置>`** 弹窗）中指定自定义 `mcpp` 路径、查看已安装工具链与配套服务状态。普通文件编辑和 CMake 工程可独立使用。

---

## 快速上手

1. **新建或打开工程**：在欢迎页点击 **新建项目 → MCPP**（应用或模块库），或者直接打开包含 `mcpp.toml` 的已有目录。
2. **确认信任与工具状态**：确认来源可靠后选择 **信任项目**，点击右下角状态栏的 **`MCPP · <配置>`** 按钮（或进入 **设置 → 构建、执行、部署 → MCPP**）核对 `mcpp`、工具链与配套服务状态。
3. **浏览模块与管理依赖**：在右侧 **C++ 模块** 窗口查看模块并打开 **模块依赖图**，在底部 **MCPP 包管理** 窗口搜索、添加或升级依赖。
4. **构建、单测与调试**：在顶部工具栏或右侧 **MCPP 工程** 面板切换构建配置并运行目标，也可点击入口函数或 `UTest` 行旁图标启动运行或 LLDB 调试，构建后可在 **构建 → 编译耗时** 查看各文件耗时。

---

## 从源码启动

沿用仓库的 `mise.toml` 与 [开发环境说明](docs/zh/contribute/setup.mdx)，在仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

在同一个终端里可以核对本机 MCPP 工具链与服务状态：

```sh
mcpp --version
mcpp toolchain list
mcpp-ide self-check --json
mcppls --version
```

完整的本地打包（macOS Apple Silicon 预览包）和定向验证命令见 [MCPP.md](MCPP.md)。

---

## 更多文档

| 文档 | 内容说明 |
| --- | --- |
| [docs/zh/guide/install.mdx](docs/zh/guide/install.mdx) | 安装步骤与更新说明 |
| [docs/zh/guide/quickstart.mdx](docs/zh/guide/quickstart.mdx) | 新建项目、信任机制、常用快捷键、运行与调试入门 |
| [docs/zh/languages/cpp.mdx](docs/zh/languages/cpp.mdx) | MCPP 模块、clangd、CMake、Xcode、代码生成与实时模板 |
| [MCPP.md](MCPP.md) | MCPP 完整使用指南、本地开发与预览打包说明 |
| [MCPP_CHANGELOG.md](MCPP_CHANGELOG.md) | MCPP 版自创建以来的完整改造记录 |
| [DESIGN.md](DESIGN.md) | OpenIDEA Islands 界面设计规范与配色变量 |

---

## 上游与许可

感谢 [OpenIDEA](https://github.com/l0ng-ai/openidea) 社区提供编辑器、工具窗口、Git、终端与远程开发基础能力，也感谢 [MCPP](https://github.com/mcpp-community/mcpp)、[mcpp-ide](https://github.com/mcpp-community/mcpp-ide) 与 [mcppls](https://github.com/Sunrisepeak/mcpp-language-server) 提供现代 C++ 工具链与语言服务支持。本仓库独立维护 MCPP 适配和安装包，通用版说明见 [上游项目](https://github.com/l0ng-ai/openidea#readme)。

本项目采用 [Apache 2.0](LICENSE) 协议开源。随附的第三方资源列在 [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) 中。

<sub>与 JetBrains 无关联。IntelliJ IDEA 与 CLion 是 JetBrains s.r.o. 的商标。</sub>
